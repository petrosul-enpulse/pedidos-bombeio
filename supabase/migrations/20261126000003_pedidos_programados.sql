-- Expansao aditiva para pedidos ligados a programacao publicada.
-- O pedido legado permanece legivel; o endpoint novo usa apenas a RPC abaixo.
begin;

alter table enpulse_bombeio.pedidos
  add column programacao_id uuid references enpulse_bombeio.programacoes(id),
  add column modo_volume_aplicado text
    check (modo_volume_aplicado in ('por_data', 'total_periodo')),
  add column datas_alvo_aplicadas jsonb
    check (datas_alvo_aplicadas is null or
      jsonb_typeof(datas_alvo_aplicadas) = 'array');
alter table enpulse_bombeio.pedido_itens
  alter column previsao_venda_d1 drop not null;

create unique index pedidos_vigente_por_programacao_idx
  on enpulse_bombeio.pedidos(cliente_id, programacao_id)
  where programacao_id is not null and status <> 'substituido';
create index pedidos_programacao_idx
  on enpulse_bombeio.pedidos(programacao_id, cliente_id, enviado_em desc)
  where programacao_id is not null;

create table enpulse_bombeio.pedido_itens_programados (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references enpulse_bombeio.pedidos(id),
  produto_id uuid not null references enpulse_bombeio.produtos(id),
  produto_codigo text not null,
  produto_nome text not null,
  unidade text not null,
  -- NULL significa total para todo o periodo; data explicita no modo por_data.
  data_alvo date,
  volume_solicitado numeric(12,3) not null check (volume_solicitado >= 0),
  -- NULL = nao informado; zero = previsao declarada como zero.
  previsao_saida numeric(12,3) check (previsao_saida >= 0),
  justificativa_saida_extraordinaria text,
  volume_confirmado numeric(12,3) check (volume_confirmado >= 0),
  motivo_ajuste text,
  criado_em timestamptz not null default now(),
  check (justificativa_saida_extraordinaria is null or
    char_length(justificativa_saida_extraordinaria) <= 500),
  check (volume_confirmado is null or volume_confirmado = volume_solicitado or
    nullif(btrim(motivo_ajuste), '') is not null)
);
create unique index pedido_itens_programados_data_idx
  on enpulse_bombeio.pedido_itens_programados(pedido_id, produto_id, data_alvo)
  where data_alvo is not null;
create unique index pedido_itens_programados_periodo_idx
  on enpulse_bombeio.pedido_itens_programados(pedido_id, produto_id)
  where data_alvo is null;
create index pedido_itens_programados_pedido_idx
  on enpulse_bombeio.pedido_itens_programados(pedido_id, data_alvo, produto_codigo);

alter table enpulse_bombeio.pedido_itens_programados enable row level security;
create policy pedido_itens_programados_visiveis
  on enpulse_bombeio.pedido_itens_programados
  for select to authenticated using (
    exists (select 1 from enpulse_bombeio.pedidos p where p.id = pedido_id)
  );
grant select on enpulse_bombeio.pedido_itens_programados to authenticated;
revoke insert, update, delete on enpulse_bombeio.pedido_itens_programados
  from public, anon, authenticated;

create function enpulse_bombeio.criar_pedido_programado(
  p_programacao_id uuid,
  p_cliente_id uuid,
  p_chave_idempotencia uuid,
  p_itens jsonb,
  p_pedido_substituido_id uuid default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_autor uuid := auth.uid();
  v_programacao enpulse_bombeio.programacoes%rowtype;
  v_agora timestamptz := clock_timestamp();
  v_data_local date;
  v_hora_local time;
  v_esperados integer;
  v_datas integer;
  v_produtos integer;
  v_item jsonb;
  v_codigo text;
  v_produto enpulse_bombeio.produtos%rowtype;
  v_data date;
  v_chave_item text;
  v_vistos text[] := '{}'::text[];
  v_solicitado numeric;
  v_previsao numeric;
  v_total numeric := 0;
  v_justificativa text;
  v_hash text;
  v_id uuid := gen_random_uuid();
  v_pedido enpulse_bombeio.pedidos%rowtype;
  v_anterior enpulse_bombeio.pedidos%rowtype;
  v_datas_alvo jsonb;
begin
  if v_autor is null then
    raise exception 'Sessão obrigatória' using errcode = '42501';
  end if;
  if p_programacao_id is null or p_cliente_id is null or
    p_chave_idempotencia is null then
    raise exception 'Identificadores obrigatórios' using errcode = '22023';
  end if;
  select * into v_programacao from enpulse_bombeio.programacoes
    where id = p_programacao_id for share;
  if not found then
    raise exception 'Programação não encontrada' using errcode = '22023';
  end if;
  if not enpulse_bombeio.cliente_autorizado(p_cliente_id, v_programacao.base_id)
    or not exists (
      select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.user_id = v_autor and uc.cliente_id = p_cliente_id
        and uc.ativo and uc.papel = 'solicitante'
    ) then
    raise exception 'Cliente ou papel não autorizado' using errcode = '42501';
  end if;

  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'Itens inválidos' using errcode = '22023';
  end if;
  select md5(p_programacao_id::text || p_cliente_id::text ||
    coalesce(p_pedido_substituido_id::text, '') ||
    (select jsonb_agg(value order by value->>'data_alvo',
      value->>'produto_codigo')::text from jsonb_array_elements(p_itens)))
    into v_hash;
  select coalesce(jsonb_agg(pd.data_alvo order by pd.data_alvo), '[]'::jsonb)
    into v_datas_alvo from enpulse_bombeio.programacao_datas pd
    where pd.programacao_id = p_programacao_id;

  -- A mesma tentativa conserva o comprovante mesmo se o catálogo ou a janela
  -- forem alterados depois do primeiro envio. A autorização atual ainda vale.
  perform 1 from enpulse_bombeio.clientes where id = p_cliente_id for update;
  perform 1 from enpulse_bombeio.usuarios_cliente uc
    where uc.user_id = v_autor and uc.cliente_id = p_cliente_id
      and uc.ativo and uc.papel = 'solicitante' for share;
  if not found then
    raise exception 'Solicitante não autorizado' using errcode = '42501';
  end if;
  perform 1 from enpulse_bombeio.clientes_bases cb
    where cb.cliente_id = p_cliente_id and cb.base_id = v_programacao.base_id
      and cb.ativo for share;
  if not found or not enpulse_bombeio.cliente_autorizado(
    p_cliente_id, v_programacao.base_id) then
    raise exception 'Cliente ou base não autorizado' using errcode = '42501';
  end if;
  select * into v_pedido from enpulse_bombeio.pedidos
    where autor_id = v_autor and chave_idempotencia = p_chave_idempotencia;
  if found then
    if v_pedido.payload_hash is distinct from v_hash then
      raise exception 'Chave de idempotência reutilizada com outro pedido'
        using errcode = '23505';
    end if;
    return jsonb_build_object('id', v_pedido.id, 'protocolo', v_pedido.protocolo,
      'programacao_id', v_pedido.programacao_id,
      'data_operacional', v_pedido.data_operacional,
      'enviado_em', v_pedido.enviado_em, 'status', v_pedido.status,
      'modo_volume', v_pedido.modo_volume_aplicado,
      'datas_alvo', v_pedido.datas_alvo_aplicadas);
  end if;

  select count(*) into v_produtos from enpulse_bombeio.produtos where ativo;
  select count(*) into v_datas from enpulse_bombeio.programacao_datas
    where programacao_id = p_programacao_id;
  v_esperados := v_produtos *
    case when v_programacao.modo_volume = 'por_data' then v_datas else 1 end;
  if v_produtos = 0 or v_datas = 0 or
    jsonb_array_length(p_itens) <> v_esperados then
    raise exception 'Informe todos os produtos e datas da programação'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Item inválido' using errcode = '22023';
    end if;
    v_codigo := v_item->>'produto_codigo';
    select * into v_produto from enpulse_bombeio.produtos
      where codigo = v_codigo and ativo;
    if not found then
      raise exception 'Produto indisponível' using errcode = '22023';
    end if;
    if v_programacao.modo_volume = 'por_data' then
      if jsonb_typeof(v_item->'data_alvo') <> 'string' or
        (v_item->>'data_alvo') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Data alvo obrigatória' using errcode = '22023';
      end if;
      v_data := (v_item->>'data_alvo')::date;
      if not exists (
        select 1 from enpulse_bombeio.programacao_datas pd
        where pd.programacao_id = p_programacao_id and pd.data_alvo = v_data
      ) then
        raise exception 'Data alvo fora da programação' using errcode = '22023';
      end if;
    else
      if not (v_item ? 'data_alvo') or
        jsonb_typeof(v_item->'data_alvo') <> 'null' then
        raise exception 'Volume total não pode informar data alvo'
          using errcode = '22023';
      end if;
      v_data := null;
    end if;
    v_chave_item := v_codigo || '|' || coalesce(v_data::text, 'PERIODO');
    if v_chave_item = any(v_vistos) then
      raise exception 'Produto e data repetidos' using errcode = '22023';
    end if;
    v_vistos := array_append(v_vistos, v_chave_item);

    if jsonb_typeof(v_item->'volume_solicitado') <> 'string' or
      (v_item->>'volume_solicitado') !~ '^[0-9]{1,6}(\.[0-9]{1,3})?$' then
      raise exception 'Volume solicitado inválido' using errcode = '22023';
    end if;
    v_solicitado := (v_item->>'volume_solicitado')::numeric;
    if v_solicitado > v_produto.limite_m3 then
      raise exception 'Volume solicitado acima do limite' using errcode = '22023';
    end if;
    if not (v_item ? 'previsao_saida') then
      raise exception 'Previsão deve ser informada ou nula'
        using errcode = '22023';
    end if;
    if jsonb_typeof(v_item->'previsao_saida') = 'null' then
      v_previsao := null;
    elsif jsonb_typeof(v_item->'previsao_saida') = 'string' and
      (v_item->>'previsao_saida') ~ '^[0-9]{1,6}(\.[0-9]{1,3})?$' then
      v_previsao := (v_item->>'previsao_saida')::numeric;
      if v_previsao > v_produto.limite_m3 then
        raise exception 'Previsão acima do limite' using errcode = '22023';
      end if;
    else
      raise exception 'Previsão inválida' using errcode = '22023';
    end if;
    if v_item ? 'justificativa_saida_extraordinaria' and
      jsonb_typeof(v_item->'justificativa_saida_extraordinaria') not in ('null', 'string') then
      raise exception 'Justificativa inválida' using errcode = '22023';
    end if;
    v_justificativa := nullif(btrim(v_item->>'justificativa_saida_extraordinaria'), '');
    if char_length(v_justificativa) > 500 then
      raise exception 'Justificativa muito longa' using errcode = '22023';
    end if;
    v_total := v_total + v_solicitado;
  end loop;
  if v_total <= 0 then
    raise exception 'Informe ao menos um volume solicitado' using errcode = '22023';
  end if;

  v_agora := clock_timestamp();
  v_data_local := (v_agora at time zone v_programacao.fuso)::date;
  v_hora_local := (v_agora at time zone v_programacao.fuso)::time;
  if v_programacao.estado <> 'publicada' or
    v_data_local <> v_programacao.data_envio or
    v_hora_local < v_programacao.janela_inicio or
    v_hora_local >= v_programacao.janela_fim then
    raise exception 'Janela de envio encerrada ou indisponível'
      using errcode = '22023';
  end if;

  if p_pedido_substituido_id is not null then
    select * into v_anterior from enpulse_bombeio.pedidos
      where id = p_pedido_substituido_id for update;
    if not found or v_anterior.cliente_id <> p_cliente_id or
      v_anterior.programacao_id <> p_programacao_id then
      raise exception 'Pedido anterior não autorizado' using errcode = '42501';
    end if;
    if v_anterior.status <> 'recebido' then
      raise exception 'Pedido já está em análise ou foi encerrado'
        using errcode = '40001';
    end if;
    update enpulse_bombeio.pedidos
      set status = 'substituido', versao = versao + 1, atualizado_em = v_agora
      where id = v_anterior.id;
  elsif exists (
    select 1 from enpulse_bombeio.pedidos
    where cliente_id = p_cliente_id and programacao_id = p_programacao_id
      and status <> 'substituido'
  ) then
    raise exception 'Já existe pedido vigente para esta programação'
      using errcode = '23505';
  end if;

  insert into enpulse_bombeio.pedidos (
    id, protocolo, cliente_id, base_id, data_operacional, status,
    enviado_em, dentro_prazo, corte_aplicado, fuso_aplicado, regra_id,
    autor_id, chave_idempotencia, payload_hash, pedido_substituido_id,
    programacao_id, modo_volume_aplicado, datas_alvo_aplicadas
  ) values (
    v_id, 'PB-' || upper(replace(v_id::text, '-', '')),
    p_cliente_id, v_programacao.base_id, v_programacao.data_envio, 'recebido',
    v_agora, true, v_programacao.janela_fim, v_programacao.fuso,
    v_programacao.regra_id, v_autor, p_chave_idempotencia, v_hash,
    p_pedido_substituido_id, p_programacao_id, v_programacao.modo_volume,
    v_datas_alvo
  ) returning * into v_pedido;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    v_codigo := v_item->>'produto_codigo';
    select * into v_produto from enpulse_bombeio.produtos where codigo = v_codigo;
    v_data := case when v_programacao.modo_volume = 'por_data'
      then (v_item->>'data_alvo')::date else null end;
    insert into enpulse_bombeio.pedido_itens_programados (
      pedido_id, produto_id, produto_codigo, produto_nome, unidade,
      data_alvo, volume_solicitado, previsao_saida,
      justificativa_saida_extraordinaria
    ) values (
      v_pedido.id, v_produto.id, v_produto.codigo, v_produto.nome,
      v_produto.unidade, v_data,
      (v_item->>'volume_solicitado')::numeric,
      (v_item->>'previsao_saida')::numeric,
      nullif(btrim(v_item->>'justificativa_saida_extraordinaria'), '')
    );
  end loop;

  insert into enpulse_bombeio.pedido_itens (
    pedido_id, produto_id, produto_codigo, produto_nome, unidade,
    volume_solicitado, previsao_venda_d1
  ) select pedido_id, produto_id, max(produto_codigo), max(produto_nome),
      max(unidade), sum(volume_solicitado), sum(previsao_saida)
    from enpulse_bombeio.pedido_itens_programados
    where pedido_id = v_pedido.id group by pedido_id, produto_id;

  insert into enpulse_bombeio.pedido_eventos(pedido_id, tipo, ator_id, dados)
    values (v_pedido.id, 'pedido_recebido', v_autor,
      jsonb_build_object('programacao_id', p_programacao_id,
        'modo_volume', v_programacao.modo_volume,
        'datas_alvo', v_datas_alvo,
        'pedido_substituido_id', p_pedido_substituido_id));
  if p_pedido_substituido_id is not null then
    insert into enpulse_bombeio.pedido_eventos(pedido_id, tipo, ator_id, dados)
      values (p_pedido_substituido_id, 'pedido_substituido', v_autor,
        jsonb_build_object('novo_pedido_id', v_pedido.id));
  end if;
  return jsonb_build_object('id', v_pedido.id, 'protocolo', v_pedido.protocolo,
    'programacao_id', v_pedido.programacao_id,
    'data_operacional', v_pedido.data_operacional,
    'enviado_em', v_pedido.enviado_em, 'status', v_pedido.status,
    'modo_volume', v_pedido.modo_volume_aplicado, 'datas_alvo', v_datas_alvo);
end;
$$;

revoke execute on function enpulse_bombeio.criar_pedido_programado(
  uuid, uuid, uuid, jsonb, uuid) from public, anon;
grant execute on function enpulse_bombeio.criar_pedido_programado(
  uuid, uuid, uuid, jsonb, uuid) to authenticated;

commit;
