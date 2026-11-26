-- Preparação aditiva para a importação controlada do histórico em public.
-- Não lê nem altera public.pedidos_bombeio. O lote é fornecido após backup e conferência.
begin;

alter table enpulse_bombeio.pedidos
  add column origem_sistema text not null default 'plataforma'
    check (origem_sistema in ('plataforma', 'legado'));
alter table enpulse_bombeio.pedidos
  add column data_envio_legado date,
  add constraint pedidos_data_envio_legado_obrigatoria
    check (origem_sistema <> 'legado' or data_envio_legado is not null);

comment on column enpulse_bombeio.pedidos.origem_sistema is
  'Distingue pedidos nativos de linhas históricas importadas do formulário legado.';
comment on column enpulse_bombeio.pedidos.data_envio_legado is
  'Data de envio do legado; não é a data alvo operacional de bombeio.';

create function enpulse_bombeio.importar_legado_lote(
  p_origem text,
  p_base_id uuid,
  p_regra_id uuid,
  p_corte time,
  p_fuso text,
  p_lote jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_campo text;
  v_src record;
  v_cliente_id uuid;
  v_pedido_id uuid;
  v_hash text;
  v_anterior enpulse_bombeio.pedidos%rowtype;
  v_digest text;
  v_chave uuid;
  v_gas uuid;
  v_s500 uuid;
  v_s10 uuid;
  v_importados integer := 0;
  v_ignorados integer := 0;
  v_ids bigint[] := array[]::bigint[];
begin
  if p_origem is null or length(btrim(p_origem)) not between 1 and 100
    or p_origem <> btrim(p_origem) then
    raise exception 'Identificador de origem inválido';
  end if;
  if p_base_id is null or p_regra_id is null or p_corte is null
    or p_fuso is null or length(btrim(p_fuso)) not between 3 and 80 then
    raise exception 'Base, regra, corte e fuso históricos são obrigatórios';
  end if;
  if not exists (
    select 1 from enpulse_bombeio.regras_operacionais r
    where r.id = p_regra_id and r.base_id = p_base_id
  ) then
    raise exception 'Regra não pertence à base informada';
  end if;
  if p_lote is null or jsonb_typeof(p_lote) <> 'array'
    or jsonb_array_length(p_lote) not between 1 and 100 then
    raise exception 'Lote deve conter de 1 a 100 linhas';
  end if;

  select id into v_gas from enpulse_bombeio.produtos where codigo = 'GAS_A';
  select id into v_s500 from enpulse_bombeio.produtos where codigo = 'S500_A';
  select id into v_s10 from enpulse_bombeio.produtos where codigo = 'S10_A';
  if v_gas is null or v_s500 is null or v_s10 is null then
    raise exception 'Catálogo de produtos incompleto';
  end if;

  for v_item in select value from jsonb_array_elements(p_lote) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Linha do lote não é um objeto';
    end if;
    if jsonb_typeof(v_item->'criado_em') <> 'string'
      or (v_item->>'criado_em') !~ '(Z|[+-][0-9]{2}(:?[0-9]{2})?)$' then
      raise exception 'Timestamp legado exige fuso explícito';
    end if;
    foreach v_campo in array array[
      'gas_a_bombeio', 'gas_a_previsao_venda',
      's500_a_bombeio', 's500_a_previsao_venda',
      's10_a_bombeio', 's10_a_previsao_venda'
    ] loop
      if (v_item->>v_campo) is null
        or (v_item->>v_campo) !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
        raise exception 'Volume legado inválido: %', v_campo;
      end if;
    end loop;
    select * into v_src from jsonb_to_record(v_item) as x(
      id bigint,
      criado_em timestamptz,
      data_pedido date,
      hora_envio_local time,
      dentro_prazo boolean,
      cnpj text,
      gas_a_bombeio numeric(12,3),
      gas_a_previsao_venda numeric(12,3),
      s500_a_bombeio numeric(12,3),
      s500_a_previsao_venda numeric(12,3),
      s10_a_bombeio numeric(12,3),
      s10_a_previsao_venda numeric(12,3),
      status text,
      origem text
    );
    if v_src.id is null or v_src.id <= 0 or v_src.id = any(v_ids)
      or v_src.criado_em is null or v_src.data_pedido is null
      or v_src.hora_envio_local is null or v_src.dentro_prazo is null
      or v_src.cnpj is null or v_src.cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$'
      or v_src.status not in ('recebido','em_analise','ajustado','confirmado','recusado')
      or v_src.status is null or v_src.origem is null or btrim(v_src.origem) = ''
      or v_src.gas_a_bombeio is null or v_src.gas_a_bombeio < 0
      or v_src.gas_a_previsao_venda is null or v_src.gas_a_previsao_venda < 0
      or v_src.s500_a_bombeio is null or v_src.s500_a_bombeio < 0
      or v_src.s500_a_previsao_venda is null or v_src.s500_a_previsao_venda < 0
      or v_src.s10_a_bombeio is null or v_src.s10_a_bombeio < 0
      or v_src.s10_a_previsao_venda is null or v_src.s10_a_previsao_venda < 0 then
      raise exception 'Linha legada inválida ou duplicada: id %', v_src.id;
    end if;
    v_ids := array_append(v_ids, v_src.id);

    select id into v_cliente_id from enpulse_bombeio.clientes
      where cnpj = v_src.cnpj;
    if v_cliente_id is null then
      raise exception 'Cliente não credenciado para id legado %', v_src.id;
    end if;

    -- O hash usa somente colunas de negócio presentes no esquema legado.
    -- Campos adicionados ao arquivo de exportação não alteram a idempotência.
    v_hash := md5(jsonb_build_object(
      'id', v_src.id, 'criado_em', v_src.criado_em,
      'data_pedido', v_src.data_pedido,
      'hora_envio_local', v_src.hora_envio_local,
      'dentro_prazo', v_src.dentro_prazo, 'cnpj', v_src.cnpj,
      'gas_a_bombeio', v_src.gas_a_bombeio,
      'gas_a_previsao_venda', v_src.gas_a_previsao_venda,
      's500_a_bombeio', v_src.s500_a_bombeio,
      's500_a_previsao_venda', v_src.s500_a_previsao_venda,
      's10_a_bombeio', v_src.s10_a_bombeio,
      's10_a_previsao_venda', v_src.s10_a_previsao_venda,
      'status', v_src.status, 'origem', v_src.origem
    )::text);

    v_pedido_id := null;
    select p.* into v_anterior
      from enpulse_bombeio.migracao_legado m
      join enpulse_bombeio.pedidos p on p.id = m.pedido_id
      where m.origem = p_origem and m.id_antigo = v_src.id;
    if found then
      if v_anterior.payload_hash is distinct from v_hash
        or v_anterior.cliente_id is distinct from v_cliente_id
        or v_anterior.base_id is distinct from p_base_id
        or v_anterior.regra_id is distinct from p_regra_id
        or v_anterior.corte_aplicado is distinct from p_corte
        or v_anterior.fuso_aplicado is distinct from p_fuso
        or v_anterior.data_envio_legado is distinct from v_src.data_pedido
        or v_anterior.origem_sistema <> 'legado' then
        raise exception 'Linha legada % ou metadados mudaram desde a importação', v_src.id;
      end if;
      v_ignorados := v_ignorados + 1;
      continue;
    end if;

    v_digest := md5(p_origem || ':' || v_src.id::text);
    v_chave := (substr(v_digest,1,8) || '-' || substr(v_digest,9,4) || '-'
      || substr(v_digest,13,4) || '-' || substr(v_digest,17,4) || '-'
      || substr(v_digest,21,12))::uuid;

    insert into enpulse_bombeio.pedidos (
      protocolo, cliente_id, base_id, data_operacional, status,
      enviado_em, dentro_prazo, corte_aplicado, fuso_aplicado,
      regra_id, autor_id, chave_idempotencia, payload_hash,
      atualizado_em, origem_sistema, data_envio_legado
    ) values (
      'LG-' || md5(p_origem) || '-' || v_src.id::text,
      v_cliente_id, p_base_id, v_src.data_pedido,
      case when v_src.status = 'ajustado' then 'em_analise' else v_src.status end,
      v_src.criado_em, v_src.dentro_prazo, p_corte, p_fuso,
      p_regra_id, null, v_chave, v_hash, v_src.criado_em, 'legado',
      v_src.data_pedido
    ) returning id into v_pedido_id;

    insert into enpulse_bombeio.pedido_itens (
      pedido_id, produto_id, produto_codigo, produto_nome, unidade,
      volume_solicitado, previsao_venda_d1
    )
    select v_pedido_id, p.id, p.codigo, p.nome, p.unidade,
      case p.codigo
        when 'GAS_A' then v_src.gas_a_bombeio
        when 'S500_A' then v_src.s500_a_bombeio
        else v_src.s10_a_bombeio end,
      case p.codigo
        when 'GAS_A' then v_src.gas_a_previsao_venda
        when 'S500_A' then v_src.s500_a_previsao_venda
        else v_src.s10_a_previsao_venda end
    from enpulse_bombeio.produtos p
    where p.id in (v_gas, v_s500, v_s10);

    insert into enpulse_bombeio.pedido_eventos
      (pedido_id, tipo, ator_id, criado_em, publico, dados)
    values (v_pedido_id, 'historico_legado_importado', null,
      v_src.criado_em, true, jsonb_build_object(
        'origem', p_origem, 'id_antigo', v_src.id,
        'status_original', v_src.status,
        'origem_formulario', v_src.origem,
        'hora_envio_local', v_src.hora_envio_local
      ));

    insert into enpulse_bombeio.migracao_legado(origem, id_antigo, pedido_id)
    values (p_origem, v_src.id, v_pedido_id);
    v_importados := v_importados + 1;
  end loop;

  return jsonb_build_object('importados', v_importados, 'ignorados', v_ignorados);
end;
$$;

revoke all on function enpulse_bombeio.importar_legado_lote(
  text, uuid, uuid, time, text, jsonb) from public, anon, authenticated;
grant execute on function enpulse_bombeio.importar_legado_lote(
  text, uuid, uuid, time, text, jsonb) to service_role;

commit;
