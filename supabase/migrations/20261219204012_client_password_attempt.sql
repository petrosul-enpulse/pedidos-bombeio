-- Registra a intenção antes da chamada externa ao Auth Admin.
create function enpulse_bombeio.admin_registrar_tentativa_senha_cliente(
  p_user_id uuid, p_cliente_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administracao nao autorizada' using errcode = '42501';
  end if;
  if not exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    join enpulse_bombeio.clientes c on c.id = uc.cliente_id and c.ativo
    where uc.user_id = p_user_id and uc.cliente_id = p_cliente_id and uc.ativo
  ) or exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = p_user_id and ue.ativo
  ) then
    raise exception 'Vinculo de cliente indisponivel' using errcode = '42501';
  end if;
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, depois)
    values ('senha_cliente_tentativa', auth.uid(), p_user_id, p_cliente_id,
      jsonb_build_object('origem', 'auth_admin'));
  return true;
end;
$$;
revoke execute on function enpulse_bombeio.admin_registrar_tentativa_senha_cliente(uuid,uuid) from public, anon;
grant execute on function enpulse_bombeio.admin_registrar_tentativa_senha_cliente(uuid,uuid) to authenticated;
