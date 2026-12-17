-- O administrador entrega email e senha inicial ao cliente por canal separado.
-- A liberacao depende de vinculo ativo e de uma sessao Auth por senha; nao ha
-- mais etapa de link, comprovante de senha provisoria ou prazo de ativacao.
begin;

-- Mantem o nome da funcao por compatibilidade com as politicas RLS da versao
-- anterior, mas elimina qualquer dependencia de credenciais_cliente.
create or replace function enpulse_bombeio.credencial_cliente_liberada()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    -- Integrantes sem vinculo de cliente continuam regidos pelo codigo interno
    -- e pelas politicas de papel da Central, sem exigir sessao por senha aqui.
    not exists (
      select 1 from enpulse_bombeio.usuarios_cliente uc
      where uc.user_id = auth.uid() and uc.ativo
    )
    or (
      -- Uma identidade interna ativa nao pode usar o ramo de cliente.
      not exists (
        select 1 from enpulse_bombeio.usuarios_enpulse ue
        where ue.user_id = auth.uid() and ue.ativo
      )
      and exists (
        select 1 from auth.sessions s
        where s.user_id = auth.uid()
          and s.id::text = auth.jwt()->>'session_id'
      )
      and exists (
        select 1 from jsonb_array_elements(
          coalesce(auth.jwt()->'amr', '[]'::jsonb)) amr
        where amr->>'method' = 'password'
      )
    )
  );
$$;
comment on function enpulse_bombeio.credencial_cliente_liberada() is
  'Gate de acesso direto: cliente ativo com sessao Auth existente por senha; integrantes internos continuam sob codigo e papel.';

-- Fecha os RPCs de provisionamento por link para contas novas. Os registros
-- antigos ficam preservados para auditoria; a nova politica nao os consulta.
revoke execute on function
  enpulse_bombeio.admin_preparar_credencial_cliente(uuid,text,uuid,text,uuid,text),
  enpulse_bombeio.admin_marcar_credencial_cliente(uuid,text,uuid),
  enpulse_bombeio.admin_reemitir_credencial_cliente(uuid,uuid,uuid,text)
  from authenticated;

-- O servidor altera a senha pelo Auth Admin e registra somente o fato, nunca
-- o valor. A autorizacao do administrador e novamente verificada no banco.
create function enpulse_bombeio.admin_registrar_redefinicao_senha_cliente(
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
  -- O Auth Admin ja trocou a senha. Derruba refresh tokens e impede que JWTs
  -- anteriores continuem satisfazendo o gate de sessao do cliente.
  delete from auth.sessions where user_id = p_user_id;
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, depois)
    values ('senha_cliente_redefinida', auth.uid(), p_user_id, p_cliente_id,
      jsonb_build_object('origem', 'auth_admin'));
  return true;
end;
$$;
revoke execute on function
  enpulse_bombeio.admin_registrar_redefinicao_senha_cliente(uuid,uuid)
  from public, anon;
grant execute on function
  enpulse_bombeio.admin_registrar_redefinicao_senha_cliente(uuid,uuid)
  to authenticated;

create function enpulse_bombeio.admin_registrar_redefinicao_senha_interna(
  p_user_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administracao nao autorizada' using errcode = '42501';
  end if;
  if not exists (
    select 1 from enpulse_bombeio.usuarios_enpulse ue
    where ue.user_id = p_user_id and ue.ativo
  ) or exists (
    select 1 from enpulse_bombeio.usuarios_cliente uc
    where uc.user_id = p_user_id and uc.ativo
  ) then
    raise exception 'Vinculo interno indisponivel' using errcode = '42501';
  end if;
  -- A Central confere sessoes_codigo_interno; remover ambos os marcadores
  -- revoga imediatamente o acesso antigo mesmo com JWT ainda nao expirado.
  delete from enpulse_bombeio.sessoes_codigo_interno where user_id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, depois)
    values ('senha_interna_redefinida', auth.uid(), p_user_id,
      jsonb_build_object('origem', 'auth_admin'));
  return true;
end;
$$;
revoke execute on function
  enpulse_bombeio.admin_registrar_redefinicao_senha_interna(uuid)
  from public, anon;
grant execute on function
  enpulse_bombeio.admin_registrar_redefinicao_senha_interna(uuid)
  to authenticated;

commit;
