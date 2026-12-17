-- Código compartilhado transitório da Central. A identidade e o papel continuam
-- sendo individuais no Auth e nos vínculos. Nunca gravar o código em texto claro.
begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table enpulse_bombeio.configuracao_acesso_interno (
  id boolean primary key default true check (id),
  codigo_hash text not null,
  versao integer not null default 1 check (versao > 0),
  ativo boolean not null default true,
  configurado_em timestamptz not null default now(),
  configurado_por uuid references auth.users(id)
);
create table enpulse_bombeio.sessoes_codigo_interno (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  versao integer not null,
  verificado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  primary key (user_id, session_id)
);
create index sessoes_codigo_interno_expira_idx
  on enpulse_bombeio.sessoes_codigo_interno(expira_em);
create table enpulse_bombeio.tentativas_codigo_interno (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null,
  janela_inicio timestamptz not null,
  tentativas smallint not null default 0 check (tentativas between 0 and 5)
);
create table enpulse_bombeio.eventos_codigo_interno (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  resultado text not null check (resultado in
    ('invalido', 'bloqueado', 'validado', 'revogado')),
  criado_em timestamptz not null default now()
);
create index eventos_codigo_interno_user_idx
  on enpulse_bombeio.eventos_codigo_interno(user_id, criado_em desc);

alter table enpulse_bombeio.configuracao_acesso_interno enable row level security;
alter table enpulse_bombeio.sessoes_codigo_interno enable row level security;
alter table enpulse_bombeio.tentativas_codigo_interno enable row level security;
alter table enpulse_bombeio.eventos_codigo_interno enable row level security;
revoke all on enpulse_bombeio.configuracao_acesso_interno,
  enpulse_bombeio.sessoes_codigo_interno,
  enpulse_bombeio.tentativas_codigo_interno,
  enpulse_bombeio.eventos_codigo_interno from public, anon, authenticated;

-- Código inicial solicitado para o piloto. Apenas o hash bcrypt fica no banco;
-- a função abaixo permite girá-lo sem publicar outra migração.
insert into enpulse_bombeio.configuracao_acesso_interno(id, codigo_hash)
values (true, extensions.crypt('123456', extensions.gen_salt('bf', 12)));

-- Invocada apenas pelo operador do banco/serviço durante bootstrap ou rotação.
-- O novo código é parâmetro privado e nunca é persistido em texto claro.
create function enpulse_bombeio.configurar_codigo_interno(p_codigo text)
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_versao integer;
begin
  if p_codigo is null or p_codigo !~ '^[0-9]{6}$' then
    raise exception 'Código deve ter seis dígitos' using errcode = '22023';
  end if;
  insert into enpulse_bombeio.configuracao_acesso_interno
    (id, codigo_hash, configurado_por)
    values (true, extensions.crypt(p_codigo, extensions.gen_salt('bf', 12)), auth.uid())
    on conflict (id) do update set
      codigo_hash = excluded.codigo_hash,
      versao = configuracao_acesso_interno.versao + 1,
      ativo = true,
      configurado_em = now(),
      configurado_por = auth.uid()
    returning versao into v_versao;
  return v_versao;
end;
$$;
revoke execute on function enpulse_bombeio.configurar_codigo_interno(text)
  from public, anon, authenticated;
grant execute on function enpulse_bombeio.configurar_codigo_interno(text) to service_role;
grant select, insert, update on enpulse_bombeio.configuracao_acesso_interno
  to service_role;

-- A única fonte de usuário e sessão é o JWT já validado pelo PostgREST.
create function enpulse_bombeio.codigo_interno_verificado()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    join enpulse_bombeio.configuracao_acesso_interno c on c.id and c.ativo
    join enpulse_bombeio.sessoes_codigo_interno s
      on s.user_id = ue.user_id and s.versao = c.versao
    where ue.user_id = auth.uid() and ue.ativo
      and coalesce(auth.jwt()->>'session_id', '') ~
        '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      and s.session_id::text = auth.jwt()->>'session_id'
      and s.expira_em > now()
      and not exists (select 1 from enpulse_bombeio.usuarios_cliente uc
        where uc.user_id = ue.user_id and uc.ativo)
  );
$$;
revoke execute on function enpulse_bombeio.codigo_interno_verificado()
  from public, anon;
grant execute on function enpulse_bombeio.codigo_interno_verificado()
  to authenticated;

create function enpulse_bombeio.verificar_codigo_interno(p_codigo text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
  v_claim text := auth.jwt()->>'session_id';
  v_hash text;
  v_versao integer;
  v_janela timestamptz;
  v_tentativas integer;
begin
  if v_user is null or coalesce(v_claim, '') !~
    '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or
    not exists (select 1 from enpulse_bombeio.usuarios_enpulse ue
      where ue.user_id = v_user and ue.ativo) or
    exists (select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.user_id = v_user and uc.ativo) then
    return 'forbidden';
  end if;
  v_session := v_claim::uuid;
  -- Serialize attempts for the same user, including new Auth sessions.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user::text, 0));
  select c.codigo_hash, c.versao into v_hash, v_versao
    from enpulse_bombeio.configuracao_acesso_interno c
    where c.id and c.ativo;
  if v_hash is null then return 'unavailable'; end if;

  select janela_inicio, tentativas into v_janela, v_tentativas
    from enpulse_bombeio.tentativas_codigo_interno
    where user_id = v_user for update;
  if v_janela is not null and v_janela + interval '15 minutes' <= now() then
    delete from enpulse_bombeio.tentativas_codigo_interno
      where user_id = v_user;
    v_janela := null;
    v_tentativas := null;
  end if;
  if coalesce(v_tentativas, 0) >= 5 then
    insert into enpulse_bombeio.eventos_codigo_interno
      (user_id, session_id, resultado) values (v_user, v_session, 'bloqueado');
    return 'locked';
  end if;
  if p_codigo is null or p_codigo !~ '^[0-9]{6}$' or
    extensions.crypt(p_codigo, v_hash) <> v_hash then
    insert into enpulse_bombeio.tentativas_codigo_interno
      (user_id, session_id, janela_inicio, tentativas)
      values (v_user, v_session, now(), 1)
      on conflict (user_id) do update set
        session_id = excluded.session_id,
        tentativas = tentativas_codigo_interno.tentativas + 1;
    insert into enpulse_bombeio.eventos_codigo_interno
      (user_id, session_id, resultado) values (v_user, v_session, 'invalido');
    return 'invalid';
  end if;
  delete from enpulse_bombeio.tentativas_codigo_interno
    where user_id = v_user;
  insert into enpulse_bombeio.sessoes_codigo_interno
    (user_id, session_id, versao, expira_em)
    values (v_user, v_session, v_versao, now() + interval '12 hours')
    on conflict (user_id, session_id) do update set
      versao = excluded.versao,
      verificado_em = now(),
      expira_em = excluded.expira_em;
  insert into enpulse_bombeio.eventos_codigo_interno
    (user_id, session_id, resultado) values (v_user, v_session, 'validado');
  return 'verified';
end;
$$;
revoke execute on function enpulse_bombeio.verificar_codigo_interno(text)
  from public, anon;
grant execute on function enpulse_bombeio.verificar_codigo_interno(text)
  to authenticated;

create function enpulse_bombeio.revogar_codigo_interno()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_claim text := auth.jwt()->>'session_id';
  v_session uuid;
begin
  if auth.uid() is null or coalesce(v_claim, '') !~
    '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return;
  end if;
  v_session := v_claim::uuid;
  delete from enpulse_bombeio.sessoes_codigo_interno
    where user_id = auth.uid() and session_id = v_session;
  if found then
    insert into enpulse_bombeio.eventos_codigo_interno
      (user_id, session_id, resultado)
      values (auth.uid(), v_session, 'revogado');
  end if;
end;
$$;
revoke execute on function enpulse_bombeio.revogar_codigo_interno()
  from public, anon;
grant execute on function enpulse_bombeio.revogar_codigo_interno()
  to authenticated;

-- Esta função é consultada por toda política ou RPC administrativa.
create or replace function enpulse_bombeio.admin_autorizado()
returns boolean language sql stable security definer set search_path = '' as $$
  select enpulse_bombeio.codigo_interno_verificado()
    and coalesce(auth.jwt()->>'aal', '') = 'aal2'
    and exists (select 1 from enpulse_bombeio.usuarios_enpulse ue
      where ue.user_id = auth.uid() and ue.papel = 'administrador' and ue.ativo);
$$;
create or replace function enpulse_bombeio.papel_na_base(p_base_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select ue.papel from enpulse_bombeio.usuarios_enpulse ue
  where enpulse_bombeio.codigo_interno_verificado()
    and ue.user_id = auth.uid() and ue.ativo
    and (ue.papel <> 'administrador' or
      coalesce(auth.jwt()->>'aal', '') = 'aal2')
    and (ue.papel = 'administrador' or exists (
      select 1 from enpulse_bombeio.acessos_base ab
      where ab.user_id = ue.user_id and ab.base_id = p_base_id and ab.ativo))
  limit 1;
$$;

-- As políticas que já passam por papel_na_base/admin_autorizado ficam fechadas.
-- Catálogo e escopo próprio não passavam por esses predicados.
drop policy acessos_base_proprios on enpulse_bombeio.acessos_base;
create policy acessos_base_proprios on enpulse_bombeio.acessos_base
  for select to authenticated using
    (user_id = auth.uid() and ativo and enpulse_bombeio.codigo_interno_verificado());
drop policy produtos_visiveis on enpulse_bombeio.produtos;
create policy produtos_visiveis on enpulse_bombeio.produtos
  for select to authenticated using (
    ativo and (enpulse_bombeio.codigo_interno_verificado() or exists (
      select 1 from enpulse_bombeio.clientes_bases cb
      where enpulse_bombeio.cliente_autorizado(cb.cliente_id, cb.base_id)
    ))
  );

-- Restrictive policies are ANDed with every existing permissive policy. This
-- closes direct client-membership branches for a conflicted internal/client
-- identity, including tables added after the original role helpers.
do $$
declare v_table text;
begin
  foreach v_table in array array[
    'bases', 'clientes', 'clientes_bases', 'acessos_base', 'produtos',
    'regras_operacionais', 'pedidos', 'pedido_itens', 'pedido_eventos',
    'programacoes', 'programacao_datas', 'pedido_itens_programados',
    'parametros_analise',
    'snapshots_operacionais', 'checkpoints_externos',
    'notificacoes_outbox', 'exportacoes_relatorios', 'clientes_produtos',
    'convites_acesso', 'eventos_administrativos'
  ] loop
    execute format(
      'create policy codigo_interno_dados on enpulse_bombeio.%I as restrictive
       for select to authenticated using (
         not exists (select 1 from enpulse_bombeio.usuarios_enpulse ue
           where ue.user_id = auth.uid() and ue.ativo)
         or enpulse_bombeio.codigo_interno_verificado()
       )', v_table);
  end loop;
end;
$$;

-- A exportação antiga aceitava base_id nulo e registrava um CSV vazio sem
-- passar por papel_na_base. A função interna mantém a regra histórica, mas
-- só o novo ponto de entrada é invocável por usuários autenticados.
alter function enpulse_bombeio.exportar_pedidos(date, uuid)
  rename to exportar_pedidos_apos_codigo;
revoke execute on function enpulse_bombeio.exportar_pedidos_apos_codigo(date, uuid)
  from public, anon, authenticated;
create function enpulse_bombeio.exportar_pedidos(p_data date, p_base_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not enpulse_bombeio.codigo_interno_verificado() then
    raise exception 'Exportação não autorizada' using errcode = '42501';
  end if;
  return enpulse_bombeio.exportar_pedidos_apos_codigo(p_data, p_base_id);
end;
$$;
revoke execute on function enpulse_bombeio.exportar_pedidos(date, uuid)
  from public, anon;
grant execute on function enpulse_bombeio.exportar_pedidos(date, uuid)
  to authenticated;

commit;
