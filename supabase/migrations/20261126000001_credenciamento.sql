-- Credenciamento administrativo. Auth cria a identidade; estas funções vinculam
-- o UUID já existente à empresa/equipe e registram a concessão de acesso.
-- Nunca persistir senha, token de convite ou segredo neste schema.
begin;

alter table enpulse_bombeio.usuarios_enpulse
  add column email text,
  add column atualizado_em timestamptz not null default now();
alter table enpulse_bombeio.usuarios_cliente
  add column email text,
  add column papel text not null default 'solicitante'
    check (papel in ('solicitante', 'leitura')),
  add column atualizado_em timestamptz not null default now();

-- Backfill conservador para vínculos criados antes deste módulo.
update enpulse_bombeio.usuarios_enpulse ue
  set email = lower(btrim(u.email)) from auth.users u where u.id = ue.user_id;
update enpulse_bombeio.usuarios_cliente uc
  set email = lower(btrim(u.email)) from auth.users u where u.id = uc.user_id;
do $$ begin
  if exists (select 1 from enpulse_bombeio.usuarios_enpulse where ativo and nullif(email, '') is null)
    or exists (select 1 from enpulse_bombeio.usuarios_cliente where ativo and nullif(email, '') is null) then
    raise exception 'Reconcilie vínculos ativos sem e-mail no Auth antes da migração';
  end if;
  if exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    join enpulse_bombeio.usuarios_cliente uc on uc.user_id = ue.user_id
    where ue.ativo and uc.ativo
  ) then
    raise exception 'Reconcilie identidades com vínculo interno e de cliente ativos antes da migração';
  end if;
end $$;
create index usuarios_enpulse_email_idx on enpulse_bombeio.usuarios_enpulse(email);
create index usuarios_cliente_email_idx on enpulse_bombeio.usuarios_cliente(email);

create table enpulse_bombeio.convites_acesso (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('interno', 'cliente')),
  user_id uuid not null references auth.users(id),
  cliente_id uuid references enpulse_bombeio.clientes(id),
  email text not null,
  estado text not null default 'pendente' check (estado in ('pendente', 'aceito', 'cancelado')),
  criado_por uuid not null references auth.users(id),
  criado_em timestamptz not null default now(),
  ultimo_envio_em timestamptz not null default now(),
  aceito_em timestamptz,
  cancelado_em timestamptz,
  check ((tipo = 'interno' and cliente_id is null) or
         (tipo = 'cliente' and cliente_id is not null))
);
create unique index convites_interno_unico on enpulse_bombeio.convites_acesso(user_id)
  where tipo = 'interno';
create unique index convites_cliente_unico on enpulse_bombeio.convites_acesso(user_id, cliente_id)
  where tipo = 'cliente';
create index convites_acesso_estado_idx on enpulse_bombeio.convites_acesso(estado, criado_em desc);

create table enpulse_bombeio.eventos_administrativos (
  id bigint generated always as identity primary key,
  tipo text not null,
  -- Somente o bootstrap inicial, feito fora da aplicação, não tem ator anterior.
  origem text not null default 'plataforma'
    check (origem in ('plataforma', 'bootstrap')),
  ator_id uuid references auth.users(id),
  alvo_user_id uuid references auth.users(id),
  cliente_id uuid references enpulse_bombeio.clientes(id),
  antes jsonb,
  depois jsonb,
  criado_em timestamptz not null default now(),
  check ((origem = 'plataforma' and ator_id is not null) or
    (origem = 'bootstrap' and ator_id is null and
      tipo = 'bootstrap_administrador' and alvo_user_id is not null))
);
create index eventos_administrativos_criado_idx
  on enpulse_bombeio.eventos_administrativos(criado_em desc);

alter table enpulse_bombeio.convites_acesso enable row level security;
alter table enpulse_bombeio.eventos_administrativos enable row level security;

-- AAL2 é validado no banco além da API. O PostgREST só aceita JWTs válidos;
-- um e-mail com domínio Enpulse sem vínculo ativo não satisfaz esta função.
create function enpulse_bombeio.admin_autorizado()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal', '') = 'aal2' and exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = auth.uid() and ue.papel = 'administrador' and ue.ativo
  ) and not exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    where uc.user_id = auth.uid() and uc.ativo
  );
$$;
revoke execute on function enpulse_bombeio.admin_autorizado() from public, anon;
grant execute on function enpulse_bombeio.admin_autorizado() to authenticated;

-- Administrador sem segundo fator ainda não tem escopo operacional global.
create or replace function enpulse_bombeio.papel_na_base(p_base_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select ue.papel
  from enpulse_bombeio.usuarios_enpulse ue
  where ue.user_id = auth.uid() and ue.ativo
    and not exists (
      select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.user_id = ue.user_id and uc.ativo
    )
    and (ue.papel <> 'administrador' or
      coalesce(auth.jwt()->>'aal', '') = 'aal2')
    and (ue.papel = 'administrador' or exists (
      select 1 from enpulse_bombeio.acessos_base ab
      where ab.user_id = ue.user_id and ab.base_id = p_base_id and ab.ativo
    ))
  limit 1;
$$;

create or replace function enpulse_bombeio.cliente_autorizado(
  p_cliente_id uuid, p_base_id uuid
) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = auth.uid() and ue.ativo
  ) and exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    join enpulse_bombeio.clientes c on c.id = uc.cliente_id and c.ativo
    join enpulse_bombeio.clientes_bases cb on cb.cliente_id = c.id and cb.ativo
    join enpulse_bombeio.bases b on b.id = cb.base_id and b.ativo
    where uc.user_id = auth.uid() and uc.ativo
      and uc.cliente_id = p_cliente_id and cb.base_id = p_base_id
  );
$$;

create policy admin_ver_clientes on enpulse_bombeio.clientes
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_clientes_bases on enpulse_bombeio.clientes_bases
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_usuarios_cliente on enpulse_bombeio.usuarios_cliente
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_usuarios_enpulse on enpulse_bombeio.usuarios_enpulse
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_acessos_base on enpulse_bombeio.acessos_base
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_bases on enpulse_bombeio.bases
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_convites on enpulse_bombeio.convites_acesso
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
create policy admin_ver_eventos on enpulse_bombeio.eventos_administrativos
  for select to authenticated using (enpulse_bombeio.admin_autorizado());
grant select on enpulse_bombeio.convites_acesso,
  enpulse_bombeio.eventos_administrativos to authenticated;

-- O legado permitia ler o cadastro da própria empresa após suspensão.
drop policy clientes_visiveis on enpulse_bombeio.clientes;
create policy clientes_visiveis on enpulse_bombeio.clientes
  for select to authenticated using (
    (ativo and exists (
      select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.cliente_id = id and uc.user_id = auth.uid() and uc.ativo
    ) and not exists (
      select 1 from enpulse_bombeio.usuarios_enpulse ue
      where ue.user_id = auth.uid() and ue.ativo
    ))
    or exists (
      select 1 from enpulse_bombeio.clientes_bases cb
      where cb.cliente_id = id and cb.ativo
        and enpulse_bombeio.papel_na_base(cb.base_id) is not null
    )
  );

drop policy bases_visiveis on enpulse_bombeio.bases;
create policy bases_visiveis on enpulse_bombeio.bases
  for select to authenticated using (
    (not exists (
      select 1 from enpulse_bombeio.usuarios_enpulse ue
      where ue.user_id = auth.uid() and ue.ativo
    ) and exists (
      select 1 from enpulse_bombeio.clientes_bases cb
      join enpulse_bombeio.usuarios_cliente uc
        on uc.cliente_id = cb.cliente_id and uc.ativo
      where cb.base_id = id and cb.ativo and uc.user_id = auth.uid()
    )) or enpulse_bombeio.papel_na_base(id) is not null
  );

-- CNPJ alfanumérico: mesmos pesos e valor ASCII-48 da validação de entrada.
-- A RPC precisa conferir os dígitos também quando chamada direto pela Data API.
create function enpulse_bombeio.cnpj_valido(p_valor text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_cnpj text := upper(regexp_replace(coalesce(p_valor, ''), '[^A-Za-z0-9]', '', 'g'));
  v_pesos1 integer[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  v_pesos2 integer[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  v_soma integer := 0;
  v_resto integer;
  v_dv1 integer;
  v_dv2 integer;
  v_base13 text;
begin
  if v_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$'
    or translate(v_cnpj, left(v_cnpj, 1), '') = '' then
    return false;
  end if;
  for i in 1..12 loop
    v_soma := v_soma + (ascii(substr(v_cnpj, i, 1)) - 48) * v_pesos1[i];
  end loop;
  v_resto := v_soma % 11;
  v_dv1 := case when v_resto < 2 then 0 else 11 - v_resto end;
  v_base13 := left(v_cnpj, 12) || v_dv1::text;
  v_soma := 0;
  for i in 1..13 loop
    v_soma := v_soma + (ascii(substr(v_base13, i, 1)) - 48) * v_pesos2[i];
  end loop;
  v_resto := v_soma % 11;
  v_dv2 := case when v_resto < 2 then 0 else 11 - v_resto end;
  return right(v_cnpj, 2) = v_dv1::text || v_dv2::text;
end;
$$;
revoke execute on function enpulse_bombeio.cnpj_valido(text) from public, anon, authenticated;

create function enpulse_bombeio.admin_cadastrar_cliente(
  p_cnpj text, p_razao_social text, p_base_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_cnpj text := upper(regexp_replace(coalesce(p_cnpj, ''), '[^A-Za-z0-9]', '', 'g'));
  v_nome text := btrim(coalesce(p_razao_social, ''));
  v_criado boolean;
  v_ativo boolean;
  v_bases uuid[];
  v_atuais uuid[];
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  if not enpulse_bombeio.cnpj_valido(v_cnpj) or length(v_nome) < 2 then
    raise exception 'Dados do cliente inválidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_bases
    from unnest(coalesce(p_base_ids, '{}'::uuid[])) as x;
  if cardinality(v_bases) = 0 or exists (
    select 1 from unnest(v_bases) as x
    left join enpulse_bombeio.bases b on b.id = x and b.ativo where b.id is null
  ) then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  insert into enpulse_bombeio.clientes(cnpj, razao_social)
    values (v_cnpj, v_nome) on conflict (cnpj) do nothing returning id into v_id;
  v_criado := found;
  if not v_criado then
    select id, ativo into v_id, v_ativo
      from enpulse_bombeio.clientes where cnpj = v_cnpj;
    select coalesce(array_agg(base_id order by base_id), '{}'::uuid[])
      into v_atuais from enpulse_bombeio.clientes_bases
      where cliente_id = v_id and ativo;
    if not v_ativo or
      (select razao_social from enpulse_bombeio.clientes where id = v_id) <> v_nome
      or v_atuais is distinct from v_bases then
      raise exception 'CNPJ já cadastrado com dados diferentes' using errcode = '23505';
    end if;
  else
    v_ativo := true;
    insert into enpulse_bombeio.clientes_bases(cliente_id, base_id)
      select v_id, x from unnest(v_bases) as x;
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, cliente_id, depois)
      values ('cliente_criado', auth.uid(), v_id,
        jsonb_build_object('cnpj', v_cnpj, 'razao_social', v_nome, 'base_ids', v_bases));
  end if;
  return jsonb_build_object('id', v_id, 'cnpj', v_cnpj,
    'razao_social', v_nome, 'ativo', v_ativo, 'base_ids', v_bases);
end;
$$;

create function enpulse_bombeio.admin_atualizar_cliente(
  p_cliente_id uuid, p_ativo boolean, p_base_ids uuid[],
  p_razao_social text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cliente enpulse_bombeio.clientes%rowtype;
  v_antes jsonb;
  v_depois jsonb;
  v_bases uuid[];
  v_bases_antes uuid[];
  v_nome text;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  select * into v_cliente from enpulse_bombeio.clientes
    where id = p_cliente_id for update;
  if not found then
    raise exception 'Cliente não encontrado' using errcode = '22023';
  end if;
  v_nome := coalesce(nullif(btrim(p_razao_social), ''), v_cliente.razao_social);
  v_antes := to_jsonb(v_cliente);
  select coalesce(array_agg(base_id order by base_id), '{}'::uuid[])
    into v_bases_antes from enpulse_bombeio.clientes_bases
    where cliente_id = p_cliente_id and ativo;
  if p_base_ids is null then
    v_bases := v_bases_antes;
  else
    select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_bases
      from unnest(p_base_ids) as x;
  end if;
  if cardinality(v_bases) = 0 or exists (
    select 1 from unnest(v_bases) as x
    left join enpulse_bombeio.bases b on b.id = x and b.ativo where b.id is null
  ) then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  update enpulse_bombeio.clientes set ativo = coalesce(p_ativo, ativo),
    razao_social = v_nome where id = p_cliente_id;
  update enpulse_bombeio.clientes_bases set ativo = false
    where cliente_id = p_cliente_id;
  insert into enpulse_bombeio.clientes_bases(cliente_id, base_id, ativo)
    select p_cliente_id, x, true from unnest(v_bases) as x
    on conflict (cliente_id, base_id) do update set ativo = true;
  select to_jsonb(c) || jsonb_build_object('base_ids', v_bases) into v_depois
    from enpulse_bombeio.clientes c where c.id = p_cliente_id;
  if (v_antes || jsonb_build_object('base_ids', v_bases_antes))
    is distinct from v_depois then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, cliente_id, antes, depois)
      values ('cliente_atualizado', auth.uid(), p_cliente_id,
        v_antes || jsonb_build_object('base_ids', v_bases_antes), v_depois);
  end if;
  return jsonb_build_object('id', p_cliente_id, 'ativo', v_depois->'ativo',
    'razao_social', v_nome, 'base_ids', v_bases);
end;
$$;

create function enpulse_bombeio.admin_salvar_integrante(
  p_user_id uuid, p_email text, p_papel text, p_ativo boolean, p_base_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_email_informado text := lower(btrim(coalesce(p_email, '')));
  v_antes jsonb;
  v_depois jsonb;
  v_existe boolean;
  v_bases uuid[];
  v_bases_antes uuid[];
  v_confirmado timestamptz;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  if p_papel is null or p_papel not in ('leitura', 'operador', 'gestor', 'administrador')
    or p_ativo is null then
    raise exception 'Papel ou estado inválido' using errcode = '22023';
  end if;
  -- Serializa dois administradores que tentem conceder papéis opostos ao mesmo UUID.
  perform 1 from auth.users where id = p_user_id for update;
  select lower(btrim(email)), email_confirmed_at into v_email, v_confirmado
    from auth.users where id = p_user_id;
  if not found or nullif(v_email, '') is null or
    (not exists (select 1 from enpulse_bombeio.usuarios_enpulse
      where user_id = p_user_id) and v_email_informado <> v_email) then
    raise exception 'Identidade e e-mail não conferem' using errcode = '22023';
  end if;
  if p_ativo and exists (
    select 1 from enpulse_bombeio.usuarios_cliente
    where user_id = p_user_id and ativo
  ) then
    raise exception 'Identidade já vinculada a cliente' using errcode = '23505';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_bases
    from unnest(coalesce(p_base_ids, '{}'::uuid[])) as x;
  if (p_ativo and p_papel <> 'administrador' and cardinality(v_bases) = 0)
    or exists (
      select 1 from unnest(v_bases) as x
      left join enpulse_bombeio.bases b on b.id = x and b.ativo where b.id is null
    ) then
    raise exception 'Base indisponível' using errcode = '22023';
  end if;
  -- Serializa alterações concorrentes dos administradores existentes.
  perform user_id from enpulse_bombeio.usuarios_enpulse
    where papel = 'administrador' and ativo order by user_id for update;
  select to_jsonb(ue), true into v_antes, v_existe
    from enpulse_bombeio.usuarios_enpulse ue where user_id = p_user_id;
  select coalesce(array_agg(base_id order by base_id), '{}'::uuid[])
    into v_bases_antes from enpulse_bombeio.acessos_base
    where user_id = p_user_id and ativo;
  if v_existe and (v_antes->>'papel') = 'administrador'
    and (v_antes->>'ativo') = 'true'
    and (p_papel <> 'administrador' or not p_ativo)
    and (select count(*) from enpulse_bombeio.usuarios_enpulse
      where papel = 'administrador' and ativo) <= 1 then
    raise exception 'Último administrador ativo não pode ser removido'
      using errcode = '42501';
  end if;
  insert into enpulse_bombeio.usuarios_enpulse
    (user_id, email, papel, ativo) values (p_user_id, v_email, p_papel, p_ativo)
    on conflict (user_id) do update set email = excluded.email,
      papel = excluded.papel, ativo = excluded.ativo, atualizado_em = now()
      where (usuarios_enpulse.email, usuarios_enpulse.papel, usuarios_enpulse.ativo)
        is distinct from (excluded.email, excluded.papel, excluded.ativo);
  update enpulse_bombeio.acessos_base set ativo = false where user_id = p_user_id;
  insert into enpulse_bombeio.acessos_base(user_id, base_id, ativo)
    select p_user_id, x, p_ativo from unnest(v_bases) as x
    on conflict (user_id, base_id) do update set ativo = excluded.ativo;
  if not coalesce(v_existe, false) then
    insert into enpulse_bombeio.convites_acesso
      (tipo, user_id, email, estado, criado_por, aceito_em)
      values ('interno', p_user_id, v_email,
        case when not p_ativo then 'cancelado'
          when v_confirmado is not null then 'aceito' else 'pendente' end,
        auth.uid(), case when p_ativo then v_confirmado else null end)
      on conflict do nothing;
  elsif not p_ativo then
    update enpulse_bombeio.convites_acesso set estado = 'cancelado',
      cancelado_em = now() where tipo = 'interno' and user_id = p_user_id
      and estado = 'pendente';
  else
    update enpulse_bombeio.convites_acesso set
      estado = case when v_confirmado is not null then 'aceito' else 'pendente' end,
      aceito_em = case when v_confirmado is not null then now() else null end,
      cancelado_em = null
      where tipo = 'interno' and user_id = p_user_id and estado = 'cancelado';
  end if;
  update enpulse_bombeio.convites_acesso set email = v_email
    where tipo = 'interno' and user_id = p_user_id and estado = 'pendente'
      and email is distinct from v_email;
  select to_jsonb(ue) || jsonb_build_object('base_ids', v_bases)
    into v_depois from enpulse_bombeio.usuarios_enpulse ue
    where user_id = p_user_id;
  if (coalesce(v_antes, '{}'::jsonb) ||
      jsonb_build_object('base_ids', v_bases_antes)) is distinct from v_depois then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, alvo_user_id, antes, depois)
      values ('integrante_salvo', auth.uid(), p_user_id,
        coalesce(v_antes, '{}'::jsonb) ||
          jsonb_build_object('base_ids', v_bases_antes), v_depois);
  end if;
  return jsonb_build_object('user_id', p_user_id, 'email', v_email,
    'papel', p_papel, 'ativo', p_ativo, 'base_ids', v_bases);
end;
$$;

create function enpulse_bombeio.admin_salvar_usuario_cliente(
  p_user_id uuid, p_email text, p_cliente_id uuid, p_papel text, p_ativo boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_email_informado text := lower(btrim(coalesce(p_email, '')));
  v_antes jsonb;
  v_depois jsonb;
  v_existe boolean;
  v_confirmado timestamptz;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  if p_papel is null or p_papel not in ('solicitante', 'leitura') or p_ativo is null then
    raise exception 'Papel ou estado inválido' using errcode = '22023';
  end if;
  perform 1 from auth.users where id = p_user_id for update;
  select lower(btrim(email)), email_confirmed_at into v_email, v_confirmado
    from auth.users where id = p_user_id;
  if not found or nullif(v_email, '') is null or
    (not exists (select 1 from enpulse_bombeio.usuarios_cliente
      where user_id = p_user_id and cliente_id = p_cliente_id)
      and v_email_informado <> v_email) then
    raise exception 'Identidade e e-mail não conferem' using errcode = '22023';
  end if;
  if p_ativo and not exists (
    select 1 from enpulse_bombeio.clientes where id = p_cliente_id and ativo
  ) then
    raise exception 'Cliente indisponível' using errcode = '22023';
  end if;
  if p_ativo and exists (
    select 1 from enpulse_bombeio.usuarios_enpulse
    where user_id = p_user_id and ativo
  ) then
    raise exception 'Identidade já vinculada à equipe interna' using errcode = '23505';
  end if;
  select to_jsonb(uc), true into v_antes, v_existe
    from enpulse_bombeio.usuarios_cliente uc
    where user_id = p_user_id and cliente_id = p_cliente_id for update;
  insert into enpulse_bombeio.usuarios_cliente
    (user_id, cliente_id, email, papel, ativo)
    values (p_user_id, p_cliente_id, v_email, p_papel, p_ativo)
    on conflict (user_id, cliente_id) do update set
      email = excluded.email, papel = excluded.papel,
      ativo = excluded.ativo, atualizado_em = now()
      where (usuarios_cliente.email, usuarios_cliente.papel, usuarios_cliente.ativo)
        is distinct from (excluded.email, excluded.papel, excluded.ativo);
  if not coalesce(v_existe, false) then
    insert into enpulse_bombeio.convites_acesso
      (tipo, user_id, cliente_id, email, estado, criado_por, aceito_em)
      values ('cliente', p_user_id, p_cliente_id, v_email,
        case when not p_ativo then 'cancelado'
          when v_confirmado is not null then 'aceito' else 'pendente' end,
        auth.uid(), case when p_ativo then v_confirmado else null end)
      on conflict do nothing;
  elsif not p_ativo then
    update enpulse_bombeio.convites_acesso set estado = 'cancelado',
      cancelado_em = now() where tipo = 'cliente' and user_id = p_user_id
      and cliente_id = p_cliente_id and estado = 'pendente';
  else
    update enpulse_bombeio.convites_acesso set
      estado = case when v_confirmado is not null then 'aceito' else 'pendente' end,
      aceito_em = case when v_confirmado is not null then now() else null end,
      cancelado_em = null
      where tipo = 'cliente' and user_id = p_user_id
        and cliente_id = p_cliente_id and estado = 'cancelado';
  end if;
  update enpulse_bombeio.convites_acesso set email = v_email
    where tipo = 'cliente' and user_id = p_user_id
      and cliente_id = p_cliente_id and estado = 'pendente'
      and email is distinct from v_email;
  select to_jsonb(uc) into v_depois from enpulse_bombeio.usuarios_cliente uc
    where user_id = p_user_id and cliente_id = p_cliente_id;
  if v_antes is distinct from v_depois or not v_existe then
    insert into enpulse_bombeio.eventos_administrativos
      (tipo, ator_id, alvo_user_id, cliente_id, antes, depois)
      values ('usuario_cliente_salvo', auth.uid(), p_user_id,
        p_cliente_id, v_antes, v_depois);
  end if;
  return jsonb_build_object('user_id', p_user_id, 'cliente_id', p_cliente_id,
    'email', v_email, 'papel', p_papel, 'ativo', p_ativo);
end;
$$;

create function enpulse_bombeio.registrar_aceite_convite()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_count integer;
begin
  if v_user is null then
    raise exception 'Sessão obrigatória' using errcode = '42501';
  end if;
  select lower(btrim(email)) into v_email from auth.users
    where id = v_user and email_confirmed_at is not null;
  if v_email is null then
    raise exception 'E-mail ainda não confirmado' using errcode = '42501';
  end if;
  update enpulse_bombeio.convites_acesso set estado = 'aceito', aceito_em = now()
    where user_id = v_user and email = v_email and estado = 'pendente'
      and ((tipo = 'interno' and exists (
        select 1 from enpulse_bombeio.usuarios_enpulse ue
        where ue.user_id = v_user and ue.ativo
      )) or (tipo = 'cliente' and exists (
        select 1 from enpulse_bombeio.usuarios_cliente uc
        join enpulse_bombeio.clientes c on c.id = uc.cliente_id and c.ativo
        where uc.user_id = v_user and uc.cliente_id = convites_acesso.cliente_id
          and uc.ativo
      )));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Reserva ANTES de chamar o provedor: o bloqueio da linha impede envios
-- concorrentes. Se o provedor falhar, o cooldown curto continua e a API
-- registra a falha separadamente; o evento abaixo nunca afirma entrega.
create function enpulse_bombeio.admin_reservar_reenvio_convite(
  p_convite_id bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_convite enpulse_bombeio.convites_acesso%rowtype;
  v_agora timestamptz := clock_timestamp();
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administração não autorizada' using errcode = '42501';
  end if;
  select * into v_convite from enpulse_bombeio.convites_acesso
    where id = p_convite_id for update;
  if not found then
    raise exception 'Convite não encontrado' using errcode = '22023';
  end if;
  if v_convite.estado <> 'pendente' or exists (
    select 1 from auth.users u where u.id = v_convite.user_id
      and u.email_confirmed_at is not null
  ) then
    raise exception 'Convite não está pendente' using errcode = '22023';
  end if;
  if not ((v_convite.tipo = 'interno' and exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = v_convite.user_id and ue.ativo
  )) or (v_convite.tipo = 'cliente' and exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    join enpulse_bombeio.clientes c on c.id = uc.cliente_id and c.ativo
    where uc.user_id = v_convite.user_id and uc.cliente_id = v_convite.cliente_id
      and uc.ativo
  ))) then
    raise exception 'Acesso do convite está inativo' using errcode = '42501';
  end if;
  if v_convite.ultimo_envio_em > v_agora - interval '60 seconds' then
    raise exception 'Aguarde 60 segundos antes de reenviar' using errcode = '22023';
  end if;
  update enpulse_bombeio.convites_acesso set ultimo_envio_em = v_agora
    where id = p_convite_id;
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, antes, depois)
    values ('convite_reenvio_reservado', auth.uid(), v_convite.user_id,
      v_convite.cliente_id,
      jsonb_build_object('convite_id', v_convite.id,
        'ultimo_envio_em', v_convite.ultimo_envio_em),
      jsonb_build_object('convite_id', v_convite.id,
        'ultimo_envio_em', v_agora));
  return jsonb_build_object('id', p_convite_id,
    'user_id', v_convite.user_id, 'email', v_convite.email,
    'tipo', v_convite.tipo, 'cliente_id', v_convite.cliente_id,
    'ultimo_envio_em', v_agora);
end;
$$;

-- Usuário cliente de leitura não pode enviar pedido. A função antiga foi
-- mantida internamente; o contrato público passa por esta guarda adicional.
alter function enpulse_bombeio.criar_pedido(uuid, uuid, uuid, jsonb, uuid)
  rename to criar_pedido_base;
revoke execute on function enpulse_bombeio.criar_pedido_base(uuid, uuid, uuid, jsonb, uuid)
  from public, anon, authenticated;
create function enpulse_bombeio.criar_pedido(
  p_cliente_id uuid, p_base_id uuid, p_chave_idempotencia uuid,
  p_itens jsonb, p_pedido_substituido_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    where uc.user_id = auth.uid() and uc.cliente_id = p_cliente_id
      and uc.ativo and uc.papel = 'solicitante'
  ) then
    raise exception 'Usuário não autorizado a solicitar' using errcode = '42501';
  end if;
  return enpulse_bombeio.criar_pedido_base(
    p_cliente_id, p_base_id, p_chave_idempotencia,
    p_itens, p_pedido_substituido_id);
end;
$$;

revoke execute on function enpulse_bombeio.admin_cadastrar_cliente(text, text, uuid[])
  from public, anon;
revoke execute on function enpulse_bombeio.admin_atualizar_cliente(uuid, boolean, uuid[], text)
  from public, anon;
revoke execute on function enpulse_bombeio.admin_salvar_integrante(uuid, text, text, boolean, uuid[])
  from public, anon;
revoke execute on function enpulse_bombeio.admin_salvar_usuario_cliente(uuid, text, uuid, text, boolean)
  from public, anon;
revoke execute on function enpulse_bombeio.registrar_aceite_convite()
  from public, anon;
revoke execute on function enpulse_bombeio.admin_reservar_reenvio_convite(bigint)
  from public, anon;
revoke execute on function enpulse_bombeio.criar_pedido(uuid, uuid, uuid, jsonb, uuid)
  from public, anon;
grant execute on function enpulse_bombeio.admin_cadastrar_cliente(text, text, uuid[])
  to authenticated;
grant execute on function enpulse_bombeio.admin_atualizar_cliente(uuid, boolean, uuid[], text)
  to authenticated;
grant execute on function enpulse_bombeio.admin_salvar_integrante(uuid, text, text, boolean, uuid[])
  to authenticated;
grant execute on function enpulse_bombeio.admin_salvar_usuario_cliente(uuid, text, uuid, text, boolean)
  to authenticated;
grant execute on function enpulse_bombeio.registrar_aceite_convite()
  to authenticated;
grant execute on function enpulse_bombeio.admin_reservar_reenvio_convite(bigint)
  to authenticated;
grant execute on function enpulse_bombeio.criar_pedido(uuid, uuid, uuid, jsonb, uuid)
  to authenticated;

commit;
