-- F4: programação publicada com janela oficial, horizonte e modo de volume.
-- Os pedidos futuros referenciam a programação; o pedido legado segue intacto.
begin;

alter table enpulse_bombeio.regras_operacionais
  add column horario_inicio time not null default time '08:00';
alter table enpulse_bombeio.regras_operacionais
  add constraint regras_janela_valida check (horario_inicio < horario_corte);

create table enpulse_bombeio.programacoes (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references enpulse_bombeio.bases(id),
  data_envio date not null,
  regra_id uuid not null references enpulse_bombeio.regras_operacionais(id),
  janela_inicio time not null,
  janela_fim time not null,
  fuso text not null,
  modo_volume text not null check (modo_volume in ('por_data', 'total_periodo')),
  estado text not null default 'publicada' check (estado in ('publicada', 'cancelada')),
  payload_hash text not null,
  publicado_por uuid not null references auth.users(id),
  publicado_em timestamptz not null default now(),
  unique (base_id, data_envio),
  check (janela_inicio < janela_fim)
);
create index programacoes_base_data_idx on enpulse_bombeio.programacoes(base_id, data_envio desc);

create table enpulse_bombeio.programacao_datas (
  programacao_id uuid not null references enpulse_bombeio.programacoes(id),
  data_alvo date not null,
  bombeios smallint not null check (bombeios between 1 and 3),
  primary key (programacao_id, data_alvo)
);

alter table enpulse_bombeio.programacoes enable row level security;
alter table enpulse_bombeio.programacao_datas enable row level security;
create policy programacoes_visiveis on enpulse_bombeio.programacoes
  for select to authenticated using (
    enpulse_bombeio.papel_na_base(base_id) is not null
    or exists (
      select 1 from enpulse_bombeio.clientes_bases cb
      where cb.base_id = programacoes.base_id and cb.ativo
        and enpulse_bombeio.cliente_autorizado(cb.cliente_id, programacoes.base_id)
    )
  );
create policy programacao_datas_visiveis on enpulse_bombeio.programacao_datas
  for select to authenticated using (
    exists (select 1 from enpulse_bombeio.programacoes p
      where p.id = programacao_datas.programacao_id)
  );
revoke all on enpulse_bombeio.programacoes, enpulse_bombeio.programacao_datas
  from public, anon, authenticated;
grant select on enpulse_bombeio.programacoes, enpulse_bombeio.programacao_datas
  to authenticated;

create function enpulse_bombeio.programacao_situacao(
  p_data date, p_inicio time, p_fim time, p_fuso text, p_agora timestamptz
) returns text language sql stable set search_path = '' as $$
  select case
    when p_agora < ((p_data + p_inicio) at time zone p_fuso) then 'agendada'
    when p_agora < ((p_data + p_fim) at time zone p_fuso) then 'aberta'
    else 'encerrada'
  end;
$$;
revoke execute on function enpulse_bombeio.programacao_situacao(date,time,time,text,timestamptz)
  from public, anon;
grant execute on function enpulse_bombeio.programacao_situacao(date,time,time,text,timestamptz)
  to authenticated;

create function enpulse_bombeio.admin_configurar_janela(
  p_base_id uuid, p_vigencia_desde date, p_horario_inicio time, p_horario_fim time
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_fuso text;
  v_regra enpulse_bombeio.regras_operacionais%rowtype;
  v_criada boolean := false;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  select fuso into v_fuso from enpulse_bombeio.bases
    where id = p_base_id and ativo;
  if not found then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  if p_vigencia_desde is null or p_vigencia_desde <=
      (clock_timestamp() at time zone v_fuso)::date
    or p_horario_inicio is null or p_horario_fim is null
    or p_horario_inicio >= p_horario_fim then
    raise exception 'Vigência futura e janela válida obrigatórias' using errcode = '22023';
  end if;
  insert into enpulse_bombeio.regras_operacionais
    (base_id, vigencia_desde, horario_inicio, horario_corte)
    values (p_base_id, p_vigencia_desde, p_horario_inicio, p_horario_fim)
    on conflict (base_id, vigencia_desde) do nothing
    returning * into v_regra;
  v_criada := v_regra.id is not null;
  if v_regra.id is null then
    select * into v_regra from enpulse_bombeio.regras_operacionais
      where base_id = p_base_id and vigencia_desde = p_vigencia_desde;
    if v_regra.horario_inicio is distinct from p_horario_inicio
      or v_regra.horario_corte is distinct from p_horario_fim then
      raise exception 'Já existe regra diferente nessa vigência' using errcode = '23505';
    end if;
  end if;
  if v_criada then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, depois)
      values ('regra_janela_criada', auth.uid(),
        jsonb_build_object('base_id', p_base_id, 'regra_id', v_regra.id,
          'vigencia_desde', p_vigencia_desde, 'horario_inicio', p_horario_inicio,
          'horario_fim', p_horario_fim));
  end if;
  return jsonb_build_object('id', v_regra.id,
    'baseId', p_base_id, 'vigenciaDesde', v_regra.vigencia_desde,
    'horarioInicio', v_regra.horario_inicio,
    'horarioFim', v_regra.horario_corte);
end;
$$;

create function enpulse_bombeio.publicar_programacao(
  p_base_id uuid, p_data_envio date, p_modo_volume text, p_datas jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base enpulse_bombeio.bases%rowtype;
  v_regra enpulse_bombeio.regras_operacionais%rowtype;
  v_programacao enpulse_bombeio.programacoes%rowtype;
  v_agora timestamptz := clock_timestamp();
  v_hoje date;
  v_dia integer;
  v_item jsonb;
  v_data date;
  v_bombeios integer;
  v_total integer := 0;
  v_datas date[] := '{}'::date[];
  v_canonico jsonb;
  v_hash text;
  v_papel text;
  v_criada boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sessão obrigatória' using errcode = '42501';
  end if;
  select * into v_base from enpulse_bombeio.bases
    where id = p_base_id and ativo;
  if not found then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  v_papel := enpulse_bombeio.papel_na_base(p_base_id);
  if v_papel is null or v_papel not in ('gestor', 'administrador') then
    raise exception 'Publicação não autorizada' using errcode = '42501';
  end if;
  v_hoje := (v_agora at time zone v_base.fuso)::date;
  if p_data_envio is null or p_data_envio < v_hoje then
    raise exception 'Data de envio anterior à data local' using errcode = '22023';
  end if;
  v_dia := extract(isodow from p_data_envio)::integer;
  if v_dia not between 1 and 5 then
    raise exception 'Programação somente de segunda a sexta' using errcode = '22023';
  end if;
  if p_modo_volume is null or p_modo_volume not in ('por_data', 'total_periodo') then
    raise exception 'Modo de volume inválido' using errcode = '22023';
  end if;
  if v_dia <> 5 and p_modo_volume <> 'por_data' then
    raise exception 'Total do período é exclusivo da sexta' using errcode = '22023';
  end if;
  if p_datas is null or jsonb_typeof(p_datas) <> 'array'
    or jsonb_array_length(p_datas) not between 1 and 3 then
    raise exception 'Informe de uma a três datas alvo' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_datas) loop
    if jsonb_typeof(v_item) <> 'object'
      or (v_item->>'dataAlvo') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or (v_item->>'bombeios') !~ '^[1-3]$' then
      raise exception 'Data alvo ou bombeios inválidos' using errcode = '22023';
    end if;
    begin
      v_data := (v_item->>'dataAlvo')::date;
    exception when others then
      raise exception 'Data alvo inválida' using errcode = '22023';
    end;
    v_bombeios := (v_item->>'bombeios')::integer;
    if v_data = any(v_datas) then
      raise exception 'Data alvo repetida' using errcode = '22023';
    end if;
    if (v_dia <> 5 and (v_data <> p_data_envio + 1 or v_bombeios <> 1))
      or (v_dia = 5 and v_data not in
        (p_data_envio + 1, p_data_envio + 2, p_data_envio + 3)) then
      raise exception 'Data alvo fora do horizonte' using errcode = '22023';
    end if;
    v_datas := array_append(v_datas, v_data);
    v_total := v_total + v_bombeios;
  end loop;
  if (v_dia <> 5 and cardinality(v_datas) <> 1)
    or v_total not between 1 and 3 then
    raise exception 'Quantidade de bombeios inválida' using errcode = '22023';
  end if;
  select * into v_regra from enpulse_bombeio.regras_operacionais
    where base_id = p_base_id and vigencia_desde <= p_data_envio
    order by vigencia_desde desc limit 1;
  if not found then
    raise exception 'Janela não configurada' using errcode = '22023';
  end if;
  if p_data_envio = v_hoje and v_agora >=
    ((p_data_envio + v_regra.horario_corte) at time zone v_base.fuso) then
    raise exception 'Janela de hoje encerrada' using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('dataAlvo',
      (x.value->>'dataAlvo')::date, 'bombeios', (x.value->>'bombeios')::integer)
      order by (x.value->>'dataAlvo')::date)
    into v_canonico from jsonb_array_elements(p_datas) as x(value);
  v_hash := md5(p_base_id::text || p_data_envio::text || p_modo_volume ||
    v_canonico::text);
  insert into enpulse_bombeio.programacoes
    (base_id, data_envio, regra_id, janela_inicio, janela_fim, fuso,
      modo_volume, payload_hash, publicado_por)
    values (p_base_id, p_data_envio, v_regra.id,
      v_regra.horario_inicio, v_regra.horario_corte, v_base.fuso,
      p_modo_volume, v_hash, auth.uid())
    on conflict (base_id, data_envio) do nothing
    returning * into v_programacao;
  v_criada := v_programacao.id is not null;
  if v_programacao.id is null then
    select * into v_programacao from enpulse_bombeio.programacoes
      where base_id = p_base_id and data_envio = p_data_envio;
    if v_programacao.payload_hash is distinct from v_hash
      or v_programacao.estado <> 'publicada' then
      raise exception 'Programação já publicada com outra configuração'
        using errcode = '23505';
    end if;
  else
    insert into enpulse_bombeio.programacao_datas
      (programacao_id, data_alvo, bombeios)
      select v_programacao.id, (x.value->>'dataAlvo')::date,
        (x.value->>'bombeios')::smallint
      from jsonb_array_elements(p_datas) as x(value);
  end if;
  if v_criada then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, depois)
      values ('programacao_publicada', auth.uid(),
        jsonb_build_object('programacao_id', v_programacao.id,
          'base_id', p_base_id, 'data_envio', p_data_envio,
          'modo_volume', p_modo_volume, 'datas', v_canonico));
  end if;
  return jsonb_build_object('id', v_programacao.id,
    'baseId', v_programacao.base_id,
    'dataEnvio', v_programacao.data_envio,
    'janelaInicio', v_programacao.janela_inicio,
    'janelaFim', v_programacao.janela_fim,
    'fuso', v_programacao.fuso,
    'modoVolume', v_programacao.modo_volume,
    'estado', v_programacao.estado,
    'datas', v_canonico);
end;
$$;

create function enpulse_bombeio.programacao_atual(p_base_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_base enpulse_bombeio.bases%rowtype;
  v_programacao enpulse_bombeio.programacoes%rowtype;
  v_agora timestamptz := clock_timestamp();
  v_datas jsonb;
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
  select * into v_programacao from enpulse_bombeio.programacoes
    where base_id = p_base_id
      and data_envio = (v_agora at time zone v_base.fuso)::date
      and estado = 'publicada';
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('dataAlvo', data_alvo,
    'bombeios', bombeios) order by data_alvo), '[]'::jsonb)
    into v_datas from enpulse_bombeio.programacao_datas
    where programacao_id = v_programacao.id;
  return jsonb_build_object('id', v_programacao.id,
    'baseId', v_programacao.base_id,
    'dataEnvio', v_programacao.data_envio,
    'janelaInicio', v_programacao.janela_inicio,
    'janelaFim', v_programacao.janela_fim,
    'fuso', v_programacao.fuso,
    'modoVolume', v_programacao.modo_volume,
    'estado', v_programacao.estado,
    'datas', v_datas,
    'agora', v_agora,
    'situacao', enpulse_bombeio.programacao_situacao(
      v_programacao.data_envio, v_programacao.janela_inicio,
      v_programacao.janela_fim, v_programacao.fuso, v_agora),
    'abreEm', (v_programacao.data_envio + v_programacao.janela_inicio)
      at time zone v_programacao.fuso,
    'fechaEm', (v_programacao.data_envio + v_programacao.janela_fim)
      at time zone v_programacao.fuso);
end;
$$;

revoke execute on function enpulse_bombeio.admin_configurar_janela(uuid,date,time,time)
  from public, anon;
revoke execute on function enpulse_bombeio.publicar_programacao(uuid,date,text,jsonb)
  from public, anon;
revoke execute on function enpulse_bombeio.programacao_atual(uuid)
  from public, anon;
grant execute on function enpulse_bombeio.admin_configurar_janela(uuid,date,time,time)
  to authenticated;
grant execute on function enpulse_bombeio.publicar_programacao(uuid,date,text,jsonb)
  to authenticated;
grant execute on function enpulse_bombeio.programacao_atual(uuid)
  to authenticated;

commit;
