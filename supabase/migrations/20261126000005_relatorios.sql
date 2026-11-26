-- Registro de solicitação de CSV com filtros e ator. A entrega do arquivo HTTP
-- é observada pela aplicação; o banco registra a solicitação autorizada.
begin;

create table enpulse_bombeio.exportacoes_relatorios (
  id bigint generated always as identity primary key,
  ator_id uuid not null references auth.users(id),
  inicio date not null,
  fim date not null,
  base_id uuid references enpulse_bombeio.bases(id),
  status text,
  incluir_substituidos boolean not null,
  quantidade_pedidos integer not null check (quantidade_pedidos between 0 and 1000),
  quantidade_itens integer not null check (quantidade_itens between 0 and 10000),
  criado_em timestamptz not null default now(),
  check (inicio <= fim and fim - inicio <= 30),
  check (status is null or status in
    ('recebido', 'em_analise', 'confirmado', 'recusado', 'substituido'))
);
create index exportacoes_relatorios_criado_idx
  on enpulse_bombeio.exportacoes_relatorios(criado_em desc);
alter table enpulse_bombeio.exportacoes_relatorios enable row level security;
revoke all on enpulse_bombeio.exportacoes_relatorios from public, anon, authenticated;
grant select on enpulse_bombeio.exportacoes_relatorios to authenticated;
create policy exportacoes_relatorios_admin on enpulse_bombeio.exportacoes_relatorios
  for select to authenticated using (enpulse_bombeio.admin_autorizado());

create function enpulse_bombeio.registrar_exportacao_relatorio(
  p_inicio date, p_fim date, p_base_id uuid, p_status text,
  p_incluir_substituidos boolean, p_quantidade_pedidos integer,
  p_quantidade_itens integer
) returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  if auth.uid() is null or not exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = auth.uid() and ue.ativo
      and (ue.papel <> 'administrador' or
        coalesce(auth.jwt()->>'aal', '') = 'aal2')
  ) or exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    where uc.user_id = auth.uid() and uc.ativo
  ) then
    raise exception 'Exportação não autorizada' using errcode = '42501';
  end if;
  if p_inicio is null or p_fim is null or p_inicio > p_fim or
    p_fim - p_inicio > 30 or p_incluir_substituidos is null or
    p_quantidade_pedidos is null or
    p_quantidade_pedidos not between 0 and 1000 or
    p_quantidade_itens is null or
    p_quantidade_itens not between 0 and 10000 or
    (p_status is not null and p_status not in
      ('recebido', 'em_analise', 'confirmado', 'recusado', 'substituido')) then
    raise exception 'Filtros de exportação inválidos' using errcode = '22023';
  end if;
  if (p_base_id is not null and
      enpulse_bombeio.papel_na_base(p_base_id) is null) or
    (p_base_id is null and not exists (
      select 1 from enpulse_bombeio.bases b
      where enpulse_bombeio.papel_na_base(b.id) is not null
    )) then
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

revoke execute on function enpulse_bombeio.registrar_exportacao_relatorio(
  date, date, uuid, text, boolean, integer, integer) from public, anon;
grant execute on function enpulse_bombeio.registrar_exportacao_relatorio(
  date, date, uuid, text, boolean, integer, integer) to authenticated;

commit;
