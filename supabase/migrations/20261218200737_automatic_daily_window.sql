-- Daily operational cycles coexist with immutable manual cycles.
begin;

alter table enpulse_bombeio.regras_operacionais
  add column liberar_proximo_apos_corte boolean not null default false;

alter table enpulse_bombeio.programacoes
  add column origem text not null default 'manual'
    check (origem in ('manual', 'automatica')),
  add column janela_abre_em timestamptz,
  add column janela_fecha_em timestamptz;
alter table enpulse_bombeio.programacoes
  alter column publicado_por drop not null;
alter table enpulse_bombeio.programacoes
  add constraint programacoes_origem_autor_chk check
    ((origem = 'manual' and publicado_por is not null) or
     (origem = 'automatica' and publicado_por is null));
alter table enpulse_bombeio.programacoes
  add constraint programacoes_instantes_chk check
    ((origem = 'manual') or
     (janela_abre_em is not null and janela_fecha_em is not null and
      janela_abre_em < janela_fecha_em));
alter table enpulse_bombeio.programacoes
  drop constraint programacoes_base_id_data_envio_key;
create unique index programacoes_base_data_origem_idx
  on enpulse_bombeio.programacoes(base_id, data_envio, origem);
alter table enpulse_bombeio.programacao_datas
  alter column bombeios drop not null;

create function enpulse_bombeio.admin_configurar_janela_diaria(
  p_base_id uuid, p_vigencia_desde date, p_horario_inicio time,
  p_horario_fim time, p_liberar_proximo_apos_corte boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base enpulse_bombeio.bases%rowtype;
  v_regra enpulse_bombeio.regras_operacionais%rowtype;
  v_criada boolean := false;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  select * into v_base from enpulse_bombeio.bases
    where id = p_base_id and ativo;
  if not found then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  if p_vigencia_desde is null or p_vigencia_desde <=
      (clock_timestamp() at time zone v_base.fuso)::date or
    p_horario_inicio is null or p_horario_fim is null or
    p_horario_inicio >= p_horario_fim or
    p_liberar_proximo_apos_corte is null then
    raise exception 'Vigência futura e janela válida obrigatórias'
      using errcode = '22023';
  end if;
  insert into enpulse_bombeio.regras_operacionais
    (base_id, vigencia_desde, horario_inicio, horario_corte,
     liberar_proximo_apos_corte)
    values (p_base_id, p_vigencia_desde, p_horario_inicio, p_horario_fim,
      p_liberar_proximo_apos_corte)
    on conflict (base_id, vigencia_desde) do nothing
    returning * into v_regra;
  v_criada := v_regra.id is not null;
  if not v_criada then
    select * into v_regra from enpulse_bombeio.regras_operacionais
      where base_id = p_base_id and vigencia_desde = p_vigencia_desde;
    if v_regra.horario_inicio is distinct from p_horario_inicio or
       v_regra.horario_corte is distinct from p_horario_fim or
       v_regra.liberar_proximo_apos_corte is distinct from p_liberar_proximo_apos_corte then
      raise exception 'Já existe regra diferente nessa vigência' using errcode = '23505';
    end if;
  end if;
  if v_criada then
    insert into enpulse_bombeio.eventos_administrativos(tipo, ator_id, depois)
      values ('regra_janela_criada', auth.uid(), jsonb_build_object(
        'base_id', p_base_id, 'regra_id', v_regra.id,
        'vigencia_desde', p_vigencia_desde,
        'horario_inicio', p_horario_inicio, 'horario_fim', p_horario_fim,
        'liberar_proximo_apos_corte', p_liberar_proximo_apos_corte));
  end if;
  return jsonb_build_object('id', v_regra.id, 'baseId', p_base_id,
    'vigenciaDesde', v_regra.vigencia_desde,
    'horarioInicio', v_regra.horario_inicio,
    'horarioFim', v_regra.horario_corte,
    'liberarProximoAposCorte', v_regra.liberar_proximo_apos_corte);
end;
$$;

revoke execute on function enpulse_bombeio.admin_configurar_janela_diaria(
  uuid,date,time,time,boolean) from public, anon;
grant execute on function enpulse_bombeio.admin_configurar_janela_diaria(
  uuid,date,time,time,boolean) to authenticated;

create or replace function enpulse_bombeio.programacao_atual(p_base_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base enpulse_bombeio.bases%rowtype;
  v_regra_hoje enpulse_bombeio.regras_operacionais%rowtype;
  v_regra_selecionada enpulse_bombeio.regras_operacionais%rowtype;
  v_regra_anterior enpulse_bombeio.regras_operacionais%rowtype;
  v_regra_proxima enpulse_bombeio.regras_operacionais%rowtype;
  v_programacao enpulse_bombeio.programacoes%rowtype;
  v_agora timestamptz := clock_timestamp();
  v_hoje date;
  v_data date;
  v_proxima_data date;
  v_abre timestamptz;
  v_fecha timestamptz;
  v_proxima_abertura timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sessão obrigatória' using errcode = '42501';
  end if;
  select * into v_base from enpulse_bombeio.bases where id = p_base_id and ativo;
  if not found then return null; end if;
  if enpulse_bombeio.papel_na_base(p_base_id) is null and not exists (
    select 1 from enpulse_bombeio.clientes_bases cb
    where cb.base_id = p_base_id and cb.ativo
      and enpulse_bombeio.cliente_autorizado(cb.cliente_id, p_base_id)
  ) then
    raise exception 'Base não autorizada' using errcode = '42501';
  end if;
  v_hoje := (v_agora at time zone v_base.fuso)::date;
  select * into v_regra_hoje from enpulse_bombeio.regras_operacionais
    where base_id = p_base_id and vigencia_desde <= v_hoje
    order by vigencia_desde desc limit 1;
  if not found then return null; end if;
  v_data := v_hoje;
  if v_agora >= ((v_hoje + v_regra_hoje.horario_corte) at time zone v_base.fuso)
    and exists (select 1 from enpulse_bombeio.regras_operacionais r
      where r.base_id = p_base_id and r.vigencia_desde <= v_hoje + 1
      order by r.vigencia_desde desc limit 1)
  then
    select * into v_regra_proxima from enpulse_bombeio.regras_operacionais
      where base_id = p_base_id and vigencia_desde <= v_hoje + 1
      order by vigencia_desde desc limit 1;
    if v_regra_proxima.liberar_proximo_apos_corte then v_data := v_hoje + 1; end if;
  end if;
  select * into v_regra_selecionada from enpulse_bombeio.regras_operacionais
    where base_id = p_base_id and vigencia_desde <= v_data
    order by vigencia_desde desc limit 1;
  select * into v_regra_anterior from enpulse_bombeio.regras_operacionais
    where base_id = p_base_id and vigencia_desde <= v_data - 1
    order by vigencia_desde desc limit 1;
  v_abre := case
    when v_regra_selecionada.liberar_proximo_apos_corte and v_regra_anterior.id is not null
      then ((v_data - 1 + v_regra_anterior.horario_corte) at time zone v_base.fuso)
    else ((v_data + v_regra_selecionada.horario_inicio) at time zone v_base.fuso)
  end;
  v_fecha := ((v_data + v_regra_selecionada.horario_corte) at time zone v_base.fuso);

  insert into enpulse_bombeio.programacoes
    (base_id, data_envio, regra_id, janela_inicio, janela_fim, fuso,
     modo_volume, estado, payload_hash, publicado_por, origem,
     janela_abre_em, janela_fecha_em)
    values (p_base_id, v_data, v_regra_selecionada.id,
      v_regra_selecionada.horario_inicio, v_regra_selecionada.horario_corte,
      v_base.fuso, 'por_data', 'publicada',
      md5(p_base_id::text || v_data::text || 'automatica'), null,
      'automatica', v_abre, v_fecha)
    on conflict (base_id, data_envio, origem) do nothing;
  select * into v_programacao from enpulse_bombeio.programacoes
    where base_id = p_base_id and data_envio = v_data
      and origem = 'automatica' and estado = 'publicada';
  if not found then raise exception 'Janela indisponível' using errcode = '22023'; end if;
  insert into enpulse_bombeio.programacao_datas(programacao_id, data_alvo, bombeios)
    values (v_programacao.id, v_data, null)
    on conflict (programacao_id, data_alvo) do nothing;

  v_proxima_data := v_data + 1;
  select * into v_regra_proxima from enpulse_bombeio.regras_operacionais
    where base_id = p_base_id and vigencia_desde <= v_proxima_data
    order by vigencia_desde desc limit 1;
  v_proxima_abertura := case
    when v_regra_proxima.liberar_proximo_apos_corte
      then ((v_data + v_regra_selecionada.horario_corte) at time zone v_base.fuso)
    else ((v_proxima_data + v_regra_proxima.horario_inicio) at time zone v_base.fuso)
  end;
  return jsonb_build_object('id', v_programacao.id,
    'baseId', v_programacao.base_id,
    'dataEnvio', v_programacao.data_envio,
    'dataOperacional', v_programacao.data_envio,
    'janelaInicio', v_programacao.janela_inicio,
    'janelaFim', v_programacao.janela_fim,
    'fuso', v_programacao.fuso,
    'modoVolume', v_programacao.modo_volume,
    'estado', v_programacao.estado,
    'origem', v_programacao.origem,
    'datas', jsonb_build_array(jsonb_build_object('dataAlvo', v_programacao.data_envio,
      'bombeios', null)),
    'agora', v_agora,
    'situacao', case when v_agora < v_programacao.janela_abre_em then 'agendada'
      when v_agora < v_programacao.janela_fecha_em then 'aberta' else 'encerrada' end,
    'abreEm', v_programacao.janela_abre_em,
    'fechaEm', v_programacao.janela_fecha_em,
    'proximaData', v_proxima_data,
    'proximaAbertura', v_proxima_abertura,
    'liberarProximoAposCorte', v_regra_selecionada.liberar_proximo_apos_corte);
end;
$$;

create or replace function enpulse_bombeio.criar_pedido_programado(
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

  select count(*) into v_produtos
    from enpulse_bombeio.produtos p
    join enpulse_bombeio.clientes_produtos cp
      on cp.produto_id = p.id and cp.cliente_id = p_cliente_id and cp.ativo
    where p.ativo;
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
    select p.* into v_produto from enpulse_bombeio.produtos p
      join enpulse_bombeio.clientes_produtos cp
        on cp.produto_id = p.id and cp.cliente_id = p_cliente_id and cp.ativo
      where p.codigo = v_codigo and p.ativo;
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
  if v_programacao.origem <> 'automatica' or
    v_programacao.estado <> 'publicada' or
    v_programacao.janela_abre_em is null or
    v_programacao.janela_fecha_em is null or
    v_agora < v_programacao.janela_abre_em or
    v_agora >= v_programacao.janela_fecha_em then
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
    select p.* into v_produto from enpulse_bombeio.produtos p
      join enpulse_bombeio.clientes_produtos cp
        on cp.produto_id = p.id and cp.cliente_id = p_cliente_id and cp.ativo
      where p.codigo = v_codigo;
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

revoke execute on function enpulse_bombeio.publicar_programacao(uuid,date,text,jsonb)
  from authenticated;

commit;
