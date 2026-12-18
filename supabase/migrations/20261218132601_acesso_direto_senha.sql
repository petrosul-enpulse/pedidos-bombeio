-- Login direto por senha, mantendo os vínculos e a segregação por RLS.
begin;

create function enpulse_bombeio.acesso_interno_liberado()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and exists (select 1 from enpulse_bombeio.usuarios_enpulse ue
      where ue.user_id = auth.uid() and ue.ativo)
    and not exists (select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.user_id = auth.uid() and uc.ativo)
    and exists (select 1 from auth.sessions s
      where s.user_id = auth.uid() and s.id::text = auth.jwt()->>'session_id')
    and exists (select 1 from jsonb_array_elements(
      coalesce(auth.jwt()->'amr', '[]'::jsonb)) amr
      where amr->>'method' = 'password');
$$;
revoke execute on function enpulse_bombeio.acesso_interno_liberado()
  from public, anon;
grant execute on function enpulse_bombeio.acesso_interno_liberado()
  to authenticated;

create or replace function enpulse_bombeio.admin_autorizado()
returns boolean language sql stable security definer set search_path = '' as $$
  select enpulse_bombeio.acesso_interno_liberado() and exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = auth.uid() and ue.papel = 'administrador' and ue.ativo);
$$;

create or replace function enpulse_bombeio.papel_na_base(p_base_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select ue.papel from enpulse_bombeio.usuarios_enpulse ue
  where enpulse_bombeio.acesso_interno_liberado()
    and ue.user_id = auth.uid() and ue.ativo
    and (ue.papel = 'administrador' or exists (
      select 1 from enpulse_bombeio.acessos_base ab
      where ab.user_id = ue.user_id and ab.base_id = p_base_id and ab.ativo))
  limit 1;
$$;

-- O código compartilhado deixa de restringir a leitura. As políticas
-- existentes de papel e cliente continuam a determinar o escopo.
do $$
declare v_table text;
begin
  foreach v_table in array array[
    'bases', 'clientes', 'clientes_bases', 'acessos_base', 'produtos',
    'regras_operacionais', 'pedidos', 'pedido_itens', 'pedido_eventos',
    'programacoes', 'programacao_datas', 'pedido_itens_programados',
    'parametros_analise', 'snapshots_operacionais', 'checkpoints_externos',
    'notificacoes_outbox', 'exportacoes_relatorios', 'clientes_produtos',
    'convites_acesso', 'eventos_administrativos'
  ] loop
    execute format('drop policy if exists codigo_interno_dados on enpulse_bombeio.%I', v_table);
  end loop;
end;
$$;

drop policy if exists acessos_base_proprios on enpulse_bombeio.acessos_base;
create policy acessos_base_proprios on enpulse_bombeio.acessos_base
  for select to authenticated using
    (user_id = auth.uid() and ativo and enpulse_bombeio.acesso_interno_liberado());

drop policy if exists produtos_visiveis on enpulse_bombeio.produtos;
create policy produtos_visiveis on enpulse_bombeio.produtos
  for select to authenticated using (
    ativo and (
      enpulse_bombeio.acesso_interno_liberado()
      or exists (select 1 from enpulse_bombeio.clientes_bases cb
        where enpulse_bombeio.cliente_autorizado(cb.cliente_id, cb.base_id))
    )
  );

create or replace function enpulse_bombeio.exportar_pedidos(p_data date, p_base_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not enpulse_bombeio.acesso_interno_liberado() then
    raise exception 'Exportação não autorizada' using errcode = '42501';
  end if;
  return enpulse_bombeio.exportar_pedidos_apos_codigo(p_data, p_base_id);
end;
$$;

-- Função antiga permanece privada; o ponto de entrada acima já aplica o
-- novo controle de identidade e a função antiga ainda filtra por base.
create or replace function enpulse_bombeio.registrar_exportacao_relatorio(
  p_inicio date, p_fim date, p_base_id uuid, p_status text,
  p_incluir_substituidos boolean, p_quantidade_pedidos integer,
  p_quantidade_itens integer
) returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not enpulse_bombeio.acesso_interno_liberado() then
    raise exception 'Exportação não autorizada' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim or
    p_fim - p_inicio > 30 or p_incluir_substituidos is null or
    p_quantidade_pedidos is null or p_quantidade_pedidos not between 0 and 1000 or
    p_quantidade_itens is null or p_quantidade_itens not between 0 and 10000 or
    (p_status is not null and p_status not in
      ('recebido', 'em_analise', 'confirmado', 'recusado', 'substituido')) then
    raise exception 'Filtros de exportação inválidos' using errcode = '22023';
  end if;
  if (p_base_id is not null and enpulse_bombeio.papel_na_base(p_base_id) is null) or
    (p_base_id is null and not exists (
      select 1 from enpulse_bombeio.bases b
      where enpulse_bombeio.papel_na_base(b.id) is not null)) then
    raise exception 'Base não autorizada' using errcode = '42501';
  end if;
  insert into enpulse_bombeio.exportacoes_relatorios
    (ator_id, inicio, fim, base_id, status, incluir_substituidos,
      quantidade_pedidos, quantidade_itens)
    values (auth.uid(), p_inicio, p_fim, p_base_id, p_status,
      p_incluir_substituidos, p_quantidade_pedidos, p_quantidade_itens)
    returning id into v_id;
  return v_id;
end;
$$;

-- Desativa o mecanismo legado, inclusive para chamadas diretas ao RPC.
update enpulse_bombeio.configuracao_acesso_interno set ativo = false where id;
revoke execute on function enpulse_bombeio.codigo_interno_verificado(),
  enpulse_bombeio.verificar_codigo_interno(text),
  enpulse_bombeio.revogar_codigo_interno() from authenticated;
comment on function enpulse_bombeio.credencial_cliente_liberada() is
  'Cliente ativo com sessão Auth por senha; identidades internas não usam o portal do cliente.';

commit;
