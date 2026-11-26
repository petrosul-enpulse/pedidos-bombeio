-- Dados de análise e marcos externos são fatos auditáveis. A entrada manual
-- não constitui integração com Petrol/Flux, Petrobras ou base de distribuição.
begin;

create table enpulse_bombeio.parametros_analise (
  base_id uuid primary key references enpulse_bombeio.bases(id),
  limite_frescor_horas integer not null default 24
    check (limite_frescor_horas between 1 and 168),
  atualizado_por uuid references auth.users(id),
  atualizado_em timestamptz not null default now()
);
insert into enpulse_bombeio.parametros_analise(base_id)
  select id from enpulse_bombeio.bases on conflict do nothing;

create table enpulse_bombeio.snapshots_operacionais (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references enpulse_bombeio.clientes(id),
  base_id uuid not null references enpulse_bombeio.bases(id),
  produto_codigo text not null references enpulse_bombeio.produtos(codigo),
  data_referencia date not null,
  saldo_m3 numeric(12,3) not null check (saldo_m3 >= 0),
  saida_media_dia_m3 numeric(12,3) check (saida_media_dia_m3 >= 0),
  periodo_media_dias integer check (periodo_media_dias between 1 and 365),
  origem text not null check (char_length(btrim(origem)) between 2 and 120),
  coletado_em timestamptz not null,
  observacao text check (char_length(observacao) <= 1000),
  autor_id uuid not null references auth.users(id),
  criado_em timestamptz not null default now(),
  check ((saida_media_dia_m3 is null and periodo_media_dias is null) or
    (saida_media_dia_m3 is not null and periodo_media_dias is not null))
);
create index snapshots_operacionais_atual_idx on enpulse_bombeio.snapshots_operacionais
  (cliente_id, base_id, produto_codigo, data_referencia desc, coletado_em desc, criado_em desc);

create table enpulse_bombeio.checkpoints_externos (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references enpulse_bombeio.pedidos(id),
  etapa text not null check (etapa in ('canal_cliente', 'confirmacao_base')),
  ocorrido_em timestamptz not null,
  referencia text check (char_length(referencia) <= 500),
  origem text not null default 'registro_manual' check (origem = 'registro_manual'),
  autor_id uuid not null references auth.users(id),
  criado_em timestamptz not null default now(),
  unique (pedido_id, etapa)
);
create index checkpoints_externos_pedido_idx on enpulse_bombeio.checkpoints_externos(pedido_id);

alter table enpulse_bombeio.parametros_analise enable row level security;
alter table enpulse_bombeio.snapshots_operacionais enable row level security;
alter table enpulse_bombeio.checkpoints_externos enable row level security;

create policy parametros_analise_internos on enpulse_bombeio.parametros_analise
  for select to authenticated using (
    enpulse_bombeio.papel_na_base(base_id) is not null);
create policy snapshots_operacionais_internos on enpulse_bombeio.snapshots_operacionais
  for select to authenticated using (
    enpulse_bombeio.papel_na_base(base_id) is not null);
create policy checkpoints_externos_internos on enpulse_bombeio.checkpoints_externos
  for select to authenticated using (
    exists (select 1 from enpulse_bombeio.pedidos p
      where p.id = pedido_id and enpulse_bombeio.papel_na_base(p.base_id) is not null));
create policy notificacoes_outbox_internos on enpulse_bombeio.notificacoes_outbox
  for select to authenticated using (
    exists (select 1 from enpulse_bombeio.pedido_eventos e
      join enpulse_bombeio.pedidos p on p.id = e.pedido_id
      where e.id = evento_id and enpulse_bombeio.papel_na_base(p.base_id) is not null));

grant select on enpulse_bombeio.parametros_analise,
  enpulse_bombeio.snapshots_operacionais,
  enpulse_bombeio.checkpoints_externos,
  enpulse_bombeio.notificacoes_outbox to authenticated;

create function enpulse_bombeio.configurar_frescor(
  p_base_id uuid, p_limite_horas integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_antes jsonb;
  v_depois jsonb;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  if p_limite_horas is null or p_limite_horas not between 1 and 168 or not exists (
    select 1 from enpulse_bombeio.bases where id = p_base_id and ativo
  ) then
    raise exception 'Parâmetro ou base inválidos' using errcode = '22023';
  end if;
  select to_jsonb(x) into v_antes from enpulse_bombeio.parametros_analise x
    where x.base_id = p_base_id for update;
  insert into enpulse_bombeio.parametros_analise(base_id, limite_frescor_horas, atualizado_por)
    values (p_base_id, p_limite_horas, auth.uid())
    on conflict (base_id) do update set
      limite_frescor_horas = excluded.limite_frescor_horas,
      atualizado_por = excluded.atualizado_por,
      atualizado_em = now()
      where parametros_analise.limite_frescor_horas is distinct from
        excluded.limite_frescor_horas;
  select to_jsonb(x) into v_depois from enpulse_bombeio.parametros_analise x
    where x.base_id = p_base_id;
  if v_antes is distinct from v_depois then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, antes, depois)
      values ('frescor_configurado', auth.uid(), v_antes, v_depois);
  end if;
  return jsonb_build_object('base_id', p_base_id,
    'limite_frescor_horas', p_limite_horas);
end;
$$;

create function enpulse_bombeio.registrar_snapshot_operacional(
  p_cliente_id uuid, p_base_id uuid, p_produto_codigo text,
  p_data_referencia date, p_saldo_m3 numeric, p_saida_media_dia_m3 numeric,
  p_periodo_media_dias integer, p_origem text, p_coletado_em timestamptz,
  p_observacao text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_fuso text;
  v_id uuid;
begin
  if coalesce(enpulse_bombeio.papel_na_base(p_base_id), '') not in
    ('operador', 'gestor', 'administrador') then
    raise exception 'Registro não autorizado' using errcode = '42501';
  end if;
  select b.fuso into v_fuso from enpulse_bombeio.bases b
    join enpulse_bombeio.clientes_bases cb on cb.base_id = b.id and cb.ativo
    join enpulse_bombeio.clientes c on c.id = cb.cliente_id and c.ativo
    where b.id = p_base_id and b.ativo and c.id = p_cliente_id;
  if not found or not exists (
    select 1 from enpulse_bombeio.produtos
    where codigo = p_produto_codigo and ativo
  ) or p_data_referencia is null
    or p_data_referencia > (now() at time zone v_fuso)::date
    or p_saldo_m3 is null or p_saldo_m3 < 0 or p_saldo_m3 > 999999999.999
    or (p_saida_media_dia_m3 is null) <> (p_periodo_media_dias is null)
    or (p_saida_media_dia_m3 is not null and
      (p_saida_media_dia_m3 < 0 or p_saida_media_dia_m3 > 999999999.999 or
       p_periodo_media_dias not between 1 and 365))
    or char_length(btrim(coalesce(p_origem, ''))) not between 2 and 120
    or p_coletado_em is null or p_coletado_em > now() + interval '5 minutes'
    or char_length(coalesce(p_observacao, '')) > 1000 then
    raise exception 'Snapshot inválido' using errcode = '22023';
  end if;
  insert into enpulse_bombeio.snapshots_operacionais
    (cliente_id, base_id, produto_codigo, data_referencia, saldo_m3,
      saida_media_dia_m3, periodo_media_dias, origem, coletado_em,
      observacao, autor_id)
    values (p_cliente_id, p_base_id, p_produto_codigo, p_data_referencia,
      p_saldo_m3, p_saida_media_dia_m3, p_periodo_media_dias,
      btrim(p_origem), p_coletado_em, nullif(btrim(p_observacao), ''), auth.uid())
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'cliente_id', p_cliente_id,
    'base_id', p_base_id, 'produto_codigo', p_produto_codigo,
    'data_referencia', p_data_referencia);
end;
$$;

create function enpulse_bombeio.registrar_checkpoint_externo(
  p_pedido_id uuid, p_etapa text, p_ocorrido_em timestamptz,
  p_referencia text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pedido enpulse_bombeio.pedidos%rowtype;
  v_registro enpulse_bombeio.checkpoints_externos%rowtype;
begin
  select * into v_pedido from enpulse_bombeio.pedidos
    where id = p_pedido_id for update;
  if not found or coalesce(enpulse_bombeio.papel_na_base(v_pedido.base_id), '') not in
    ('operador', 'gestor', 'administrador') then
    raise exception 'Registro não autorizado' using errcode = '42501';
  end if;
  if v_pedido.status <> 'confirmado' or
    p_etapa is null or p_etapa not in ('canal_cliente', 'confirmacao_base') or
    p_ocorrido_em is null or p_ocorrido_em < v_pedido.enviado_em or
    p_ocorrido_em > now() + interval '5 minutes' or
    char_length(coalesce(p_referencia, '')) > 500 then
    raise exception 'Checkpoint inválido' using errcode = '22023';
  end if;
  select * into v_registro from enpulse_bombeio.checkpoints_externos
    where pedido_id = p_pedido_id and etapa = p_etapa for update;
  if found then
    if v_registro.ocorrido_em = p_ocorrido_em and
      coalesce(v_registro.referencia, '') = coalesce(nullif(btrim(p_referencia), ''), '') then
      return jsonb_build_object('id', v_registro.id, 'etapa', v_registro.etapa,
        'ocorrido_em', v_registro.ocorrido_em);
    end if;
    raise exception 'Checkpoint já registrado; correção exige revisão auditada'
      using errcode = '23505';
  end if;
  insert into enpulse_bombeio.checkpoints_externos
    (pedido_id, etapa, ocorrido_em, referencia, autor_id)
    values (p_pedido_id, p_etapa, p_ocorrido_em,
      nullif(btrim(p_referencia), ''), auth.uid())
    returning * into v_registro;
  insert into enpulse_bombeio.pedido_eventos
    (pedido_id, tipo, ator_id, publico, dados)
    values (p_pedido_id, 'checkpoint_externo_registrado', auth.uid(), false,
      jsonb_build_object('etapa', p_etapa, 'ocorrido_em', p_ocorrido_em,
        'origem', 'registro_manual'));
  return jsonb_build_object('id', v_registro.id, 'etapa', v_registro.etapa,
    'ocorrido_em', v_registro.ocorrido_em);
end;
$$;

create function enpulse_bombeio.reprocessar_notificacao(p_id bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_n enpulse_bombeio.notificacoes_outbox%rowtype;
  v_pedido enpulse_bombeio.pedidos%rowtype;
begin
  select * into v_n from enpulse_bombeio.notificacoes_outbox
    where id = p_id for update;
  select p.* into v_pedido from enpulse_bombeio.pedidos p
    join enpulse_bombeio.pedido_eventos e on e.pedido_id = p.id
    where e.id = v_n.evento_id;
  if not found or coalesce(enpulse_bombeio.papel_na_base(v_pedido.base_id), '') not in
    ('operador', 'gestor', 'administrador') then
    raise exception 'Reprocessamento não autorizado' using errcode = '42501';
  end if;
  if v_n.estado = 'enviada' then
    raise exception 'Notificação já enviada' using errcode = '23505';
  end if;
  if v_n.estado = 'pendente' and v_n.tentativas < 10 then
    return jsonb_build_object('id', v_n.id, 'estado', v_n.estado);
  end if;
  update enpulse_bombeio.notificacoes_outbox set
    estado = 'pendente', tentativas = 0, proximo_envio_em = now(),
    reserva_ate = null, ultimo_erro = null where id = p_id;
  insert into enpulse_bombeio.pedido_eventos
    (pedido_id, tipo, ator_id, publico, dados)
    values (v_pedido.id, 'notificacao_reprocessada', auth.uid(), false,
      jsonb_build_object('notificacao_id', p_id));
  return jsonb_build_object('id', p_id, 'estado', 'pendente');
end;
$$;

-- O contrato legado agregado continua apenas para pedidos sem programação.
-- Pedidos novos exigem decisão explícita por data/produto.
alter function enpulse_bombeio.confirmar_pedido(uuid, integer, jsonb, text)
  rename to confirmar_pedido_legado;
revoke execute on function enpulse_bombeio.confirmar_pedido_legado(uuid, integer, jsonb, text)
  from public, anon, authenticated;
create function enpulse_bombeio.confirmar_pedido(
  p_pedido_id uuid, p_versao integer, p_itens jsonb, p_motivo text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from enpulse_bombeio.pedidos
    where id = p_pedido_id and programacao_id is not null) then
    raise exception 'Use a decisão por data e produto para este pedido'
      using errcode = '22023';
  end if;
  return enpulse_bombeio.confirmar_pedido_legado(
    p_pedido_id, p_versao, p_itens, p_motivo);
end;
$$;
revoke execute on function enpulse_bombeio.confirmar_pedido(uuid, integer, jsonb, text)
  from public, anon;
grant execute on function enpulse_bombeio.confirmar_pedido(uuid, integer, jsonb, text)
  to authenticated;

create function enpulse_bombeio.confirmar_pedido_programado(
  p_pedido_id uuid, p_versao integer, p_itens jsonb, p_motivo text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pedido enpulse_bombeio.pedidos%rowtype;
  v_item jsonb;
  v_item_id uuid;
  v_item_atual enpulse_bombeio.pedido_itens_programados%rowtype;
  v_limite numeric;
  v_confirmado numeric;
  v_vistos uuid[] := '{}'::uuid[];
  v_ajustado boolean := false;
  v_evento_id bigint;
begin
  select * into v_pedido from enpulse_bombeio.pedidos
    where id = p_pedido_id for update;
  if not found or v_pedido.programacao_id is null then
    raise exception 'Pedido programado não encontrado' using errcode = '42501';
  end if;
  if coalesce(enpulse_bombeio.papel_na_base(v_pedido.base_id), '') not in
    ('gestor', 'administrador') then
    raise exception 'Decisão não autorizada' using errcode = '42501';
  end if;
  if p_versao is null or v_pedido.versao <> p_versao or
    v_pedido.status <> 'em_analise' then
    raise exception 'Pedido alterado por outro usuário' using errcode = '40001';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or
    jsonb_array_length(p_itens) <> (select count(*)
      from enpulse_bombeio.pedido_itens_programados
      where pedido_id = p_pedido_id) then
    raise exception 'Confirme todos os itens da programação' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    if coalesce(v_item->>'id', '') !~*
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_item->>'volume_confirmado', '') !~
      '^[0-9]+(\.[0-9]{1,3})?$' then
      raise exception 'Item ou volume inválido' using errcode = '22023';
    end if;
    v_item_id := (v_item->>'id')::uuid;
    if v_item_id = any(v_vistos) then
      raise exception 'Item repetido' using errcode = '22023';
    end if;
    v_vistos := array_append(v_vistos, v_item_id);
    select pi.* into v_item_atual from enpulse_bombeio.pedido_itens_programados pi
      where pi.id = v_item_id and pi.pedido_id = p_pedido_id for update;
    if not found then
      raise exception 'Item não pertence ao pedido' using errcode = '22023';
    end if;
    select limite_m3 into v_limite from enpulse_bombeio.produtos
      where id = v_item_atual.produto_id;
    v_confirmado := (v_item->>'volume_confirmado')::numeric;
    if v_confirmado > v_limite then
      raise exception 'Volume acima do limite' using errcode = '22023';
    end if;
    if v_confirmado <> v_item_atual.volume_solicitado then
      v_ajustado := true;
      if nullif(btrim(p_motivo), '') is null then
        raise exception 'Motivo obrigatório para ajuste' using errcode = '22023';
      end if;
    end if;
    update enpulse_bombeio.pedido_itens_programados
      set volume_confirmado = v_confirmado,
        motivo_ajuste = case when v_confirmado <> v_item_atual.volume_solicitado
          then btrim(p_motivo) else null end
      where id = v_item_id;
  end loop;
  update enpulse_bombeio.pedido_itens agregado set
    volume_confirmado = itens.total_confirmado,
    motivo_ajuste = case when itens.ajustado then btrim(p_motivo) else null end
    from (
      select produto_codigo, sum(volume_confirmado) as total_confirmado,
        bool_or(volume_confirmado <> volume_solicitado) as ajustado
      from enpulse_bombeio.pedido_itens_programados
      where pedido_id = p_pedido_id group by produto_codigo
    ) itens
    where agregado.pedido_id = p_pedido_id
      and agregado.produto_codigo = itens.produto_codigo;
  update enpulse_bombeio.pedidos
    set status = 'confirmado', versao = versao + 1, atualizado_em = now()
    where id = p_pedido_id returning * into v_pedido;
  insert into enpulse_bombeio.pedido_eventos(pedido_id, tipo, ator_id, dados)
    values (p_pedido_id, 'pedido_confirmado', auth.uid(),
      jsonb_build_object('ajustado', v_ajustado,
        'motivo_publico', case when v_ajustado then btrim(p_motivo) else null end,
        'modo_volume', v_pedido.modo_volume_aplicado))
    returning id into v_evento_id;
  insert into enpulse_bombeio.notificacoes_outbox(evento_id, destinatario, modelo)
    select v_evento_id, u.email, 'pedido_confirmado'
    from enpulse_bombeio.usuarios_cliente uc
    join auth.users u on u.id = uc.user_id
    where uc.cliente_id = v_pedido.cliente_id and uc.ativo and u.email is not null
    on conflict do nothing;
  return jsonb_build_object('id', v_pedido.id, 'status', v_pedido.status,
    'versao', v_pedido.versao, 'ajustado', v_ajustado);
end;
$$;

revoke execute on function enpulse_bombeio.configurar_frescor(uuid, integer)
  from public, anon;
revoke execute on function enpulse_bombeio.registrar_snapshot_operacional(
  uuid, uuid, text, date, numeric, numeric, integer, text, timestamptz, text)
  from public, anon;
revoke execute on function enpulse_bombeio.registrar_checkpoint_externo(
  uuid, text, timestamptz, text) from public, anon;
revoke execute on function enpulse_bombeio.reprocessar_notificacao(bigint)
  from public, anon;
grant execute on function enpulse_bombeio.configurar_frescor(uuid, integer)
  to authenticated;
grant execute on function enpulse_bombeio.registrar_snapshot_operacional(
  uuid, uuid, text, date, numeric, numeric, integer, text, timestamptz, text)
  to authenticated;
grant execute on function enpulse_bombeio.registrar_checkpoint_externo(
  uuid, text, timestamptz, text) to authenticated;
grant execute on function enpulse_bombeio.reprocessar_notificacao(bigint)
  to authenticated;
revoke execute on function enpulse_bombeio.confirmar_pedido_programado(
  uuid, integer, jsonb, text) from public, anon;
grant execute on function enpulse_bombeio.confirmar_pedido_programado(
  uuid, integer, jsonb, text) to authenticated;

-- O RPC anterior não valida programação nem janela. Somente o fluxo v2
-- permanece autorizado a criar ou reenviar pedidos após esta migração.
revoke execute on function enpulse_bombeio.criar_pedido(
  uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;

commit;
