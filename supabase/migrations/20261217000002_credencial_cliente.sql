-- Credencial provisoria do cliente. Senhas e links permanecem exclusivamente no Auth.
begin;

create table enpulse_bombeio.credenciais_cliente (
  user_id uuid primary key references auth.users(id),
  cliente_id uuid not null references enpulse_bombeio.clientes(id),
  reserva_id uuid not null,
  -- Prova de posse da senha temporaria aleatoria (240 bits), nunca da senha final.
  -- A coluna nao e concedida a authenticated e e apagada na troca ou falha.
  senha_temporaria_sha256 text check (senha_temporaria_sha256 ~ '^[0-9a-f]{64}$'),
  estado text not null check (estado in ('preparando', 'pendente', 'trocada', 'vencida', 'falha')),
  emitida_em timestamptz not null default now(),
  expira_em timestamptz not null,
  trocada_em timestamptz,
  invalidada_em timestamptz,
  criado_por uuid not null references auth.users(id),
  atualizado_em timestamptz not null default now(),
  tentativas_invalidacao integer not null default 0,
  proxima_invalidacao_em timestamptz not null default now(),
  check (expira_em > emitida_em),
  check (estado <> 'trocada' or
    (trocada_em is not null and senha_temporaria_sha256 is null)),
  check (estado not in ('preparando', 'pendente') or
    senha_temporaria_sha256 is not null)
);
create index credenciais_cliente_vencimento_idx
  on enpulse_bombeio.credenciais_cliente(expira_em)
  where estado in ('preparando', 'pendente', 'vencida');
alter table enpulse_bombeio.credenciais_cliente enable row level security;
revoke all on enpulse_bombeio.credenciais_cliente from public, anon, authenticated;
grant select (user_id, cliente_id, estado, expira_em) on enpulse_bombeio.credenciais_cliente to authenticated;
grant select (user_id, estado, reserva_id) on enpulse_bombeio.credenciais_cliente to service_role;
create policy credencial_propria_ou_admin on enpulse_bombeio.credenciais_cliente
  for select to authenticated using (
    user_id = (select auth.uid()) or enpulse_bombeio.admin_autorizado()
  );

-- Identidades antigas sem credencial provisoria conservam o acesso existente.
-- Uma conta nova fica fechada desde a preparacao ate a troca efetiva da senha.
create function enpulse_bombeio.credencial_cliente_liberada()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from enpulse_bombeio.credenciais_cliente cc
    where cc.user_id = auth.uid() and (
      cc.estado <> 'trocada' or not exists (
        select 1 from auth.sessions s
        where s.user_id = auth.uid()
          and s.id::text = auth.jwt()->>'session_id'
          and s.created_at > cc.trocada_em
          and exists (
            select 1 from jsonb_array_elements(
              coalesce(auth.jwt()->'amr', '[]'::jsonb)) amr
            where amr->>'method' = 'password'
          )
      )
    )
  );
$$;
revoke execute on function enpulse_bombeio.credencial_cliente_liberada()
  from public, anon;
grant execute on function enpulse_bombeio.credencial_cliente_liberada()
  to authenticated;

-- Restricao transversal para consultas diretas a Data API. O vinculo proprio
-- em usuarios_cliente e a linha de credencial ficam legiveis para orientar login.
do $$
declare v_table text;
begin
  foreach v_table in array array[
    'bases', 'clientes', 'clientes_bases', 'produtos', 'regras_operacionais',
    'pedidos', 'pedido_itens', 'pedido_eventos', 'programacoes',
    'programacao_datas', 'pedido_itens_programados', 'clientes_produtos',
    'exportacoes_relatorios', 'snapshots_operacionais', 'checkpoints_externos',
    'parametros_analise', 'notificacoes_outbox'
  ] loop
    execute format('create policy credencial_cliente_exigida on enpulse_bombeio.%I '
      || 'as restrictive for select to authenticated '
      || 'using (enpulse_bombeio.credencial_cliente_liberada())', v_table);
  end loop;
end $$;

create or replace function enpulse_bombeio.cliente_autorizado(
  p_cliente_id uuid, p_base_id uuid
) returns boolean language sql stable security definer set search_path = '' as $$
  select enpulse_bombeio.credencial_cliente_liberada() and not exists (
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

-- Apenas administradores com MFA e codigo interno ja validado podem preparar.
-- A concessao de vinculo e a barreira de senha acontecem na mesma transacao.
create function enpulse_bombeio.admin_preparar_credencial_cliente(
  p_user_id uuid, p_email text, p_cliente_id uuid, p_papel text,
  p_reserva_id uuid, p_prova_sha256 text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_usuario jsonb;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administracao nao autorizada' using errcode = '42501';
  end if;
  if p_reserva_id is null or p_prova_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Reserva ou prova invalida' using errcode = '22023';
  end if;
  if exists (select 1 from enpulse_bombeio.credenciais_cliente where user_id = p_user_id)
    then raise exception 'Credencial ja registrada' using errcode = '23505';
  end if;
  v_usuario := enpulse_bombeio.admin_salvar_usuario_cliente(
    p_user_id, p_email, p_cliente_id, p_papel, true);
  insert into enpulse_bombeio.credenciais_cliente
    (user_id, cliente_id, reserva_id, senha_temporaria_sha256,
      estado, expira_em, criado_por)
    values (p_user_id, p_cliente_id, p_reserva_id, p_prova_sha256, 'preparando',
      clock_timestamp() + interval '24 hours', auth.uid());
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, depois)
    values ('credencial_cliente_preparada', auth.uid(), p_user_id, p_cliente_id,
      jsonb_build_object('estado', 'preparando'));
  return v_usuario;
end;
$$;

create function enpulse_bombeio.admin_marcar_credencial_cliente(
  p_user_id uuid, p_estado text, p_reserva_id uuid
) returns boolean language plpgsql security definer set search_path = '' as $$
declare v_cliente_id uuid;
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administracao nao autorizada' using errcode = '42501';
  end if;
  if p_estado not in ('pendente', 'falha') then
    raise exception 'Estado invalido' using errcode = '22023';
  end if;
  update enpulse_bombeio.credenciais_cliente
    set estado = p_estado, atualizado_em = clock_timestamp(),
      senha_temporaria_sha256 = case when p_estado = 'falha'
        then null else senha_temporaria_sha256 end
    where user_id = p_user_id and estado = 'preparando'
      and reserva_id = p_reserva_id;
  if not found then
    raise exception 'Credencial nao esta em preparacao' using errcode = '22023';
  end if;
  select cliente_id into v_cliente_id from enpulse_bombeio.credenciais_cliente
    where user_id = p_user_id;
  if p_estado = 'falha' then
    update enpulse_bombeio.usuarios_cliente set ativo = false, atualizado_em = now()
      where user_id = p_user_id and cliente_id = v_cliente_id;
    update enpulse_bombeio.convites_acesso
      set estado = 'cancelado', cancelado_em = now()
      where user_id = p_user_id and cliente_id = v_cliente_id
        and tipo = 'cliente' and estado = 'pendente';
  end if;
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, depois)
    values ('credencial_cliente_' || p_estado, auth.uid(), p_user_id,
      v_cliente_id, jsonb_build_object('estado', p_estado));
  return true;
end;
$$;

-- Recuperacao explicita de conta que ficou sem entrega ou expirou. A senha
-- Auth nova e o link de confirmacao sao preparados pelo servidor antes da
-- chamada. A transacao reativa somente o vinculo original.
create function enpulse_bombeio.admin_reemitir_credencial_cliente(
  p_user_id uuid, p_cliente_id uuid, p_reserva_id uuid,
  p_prova_sha256 text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not enpulse_bombeio.admin_autorizado() then
    raise exception 'Administracao nao autorizada' using errcode = '42501';
  end if;
  if p_reserva_id is null or p_prova_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Reserva ou prova invalida' using errcode = '22023';
  end if;
  update enpulse_bombeio.credenciais_cliente
    set estado = 'preparando', emitida_em = clock_timestamp(),
      expira_em = clock_timestamp() + interval '24 hours', trocada_em = null,
      invalidada_em = null, atualizado_em = clock_timestamp(),
      tentativas_invalidacao = 0,
      proxima_invalidacao_em = clock_timestamp(), criado_por = auth.uid(),
      reserva_id = p_reserva_id,
      senha_temporaria_sha256 = p_prova_sha256
    where user_id = p_user_id and cliente_id = p_cliente_id
      and estado in ('falha', 'vencida') and invalidada_em is not null;
  if not found then
    raise exception 'Credencial nao pode ser reemitida' using errcode = '42501';
  end if;
  update enpulse_bombeio.usuarios_cliente set ativo = true, atualizado_em = now()
    where user_id = p_user_id and cliente_id = p_cliente_id
      and exists (select 1 from enpulse_bombeio.clientes
        where id = p_cliente_id and ativo);
  if not found then
    raise exception 'Vinculo ou cliente indisponivel' using errcode = '42501';
  end if;
  update enpulse_bombeio.convites_acesso
    set estado = 'pendente', cancelado_em = null, ultimo_envio_em = now()
    where user_id = p_user_id and cliente_id = p_cliente_id and tipo = 'cliente'
      and estado = 'cancelado';
  insert into enpulse_bombeio.eventos_administrativos
    (tipo, ator_id, alvo_user_id, cliente_id, depois)
    values ('credencial_cliente_reemitida', auth.uid(), p_user_id,
      p_cliente_id, jsonb_build_object('estado', 'preparando'));
  return true;
end;
$$;

-- A prova e conferida antes de alterar Auth e novamente na conclusao.
-- O segredo foi gerado com 240 bits de entropia e entregue fora do e-mail.
create function enpulse_bombeio.verificar_senha_temporaria_cliente(
  p_user_id uuid, p_prova_sha256 text
) returns boolean language sql volatile security definer set search_path = '' as $$
  select exists (
    select 1 from enpulse_bombeio.credenciais_cliente cc
    where cc.user_id = p_user_id and cc.estado = 'pendente'
      and cc.expira_em > clock_timestamp()
      and cc.senha_temporaria_sha256 = p_prova_sha256
  );
$$;

-- Chamadas somente pelo servidor, depois de Auth Admin confirmar a mudanca.
create function enpulse_bombeio.concluir_troca_senha_cliente(
  p_user_id uuid, p_prova_sha256 text
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update enpulse_bombeio.credenciais_cliente
    set estado = 'trocada', trocada_em = clock_timestamp(),
      atualizado_em = clock_timestamp(), senha_temporaria_sha256 = null
    where user_id = p_user_id and estado = 'pendente'
      and expira_em > clock_timestamp()
      and senha_temporaria_sha256 = p_prova_sha256
      and exists (select 1 from auth.users u where u.id = p_user_id
        and u.email_confirmed_at is not null);
  if not found then
    raise exception 'Credencial nao pode ser concluida' using errcode = '42501';
  end if;
  return true;
end;
$$;

-- Falha irrecuperavel entre Auth e banco: revoga o vinculo ate a reemissao.
create function enpulse_bombeio.bloquear_credencial_cliente(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_cliente_id uuid;
begin
  update enpulse_bombeio.credenciais_cliente
    set estado = 'falha', senha_temporaria_sha256 = null,
      atualizado_em = clock_timestamp()
    where user_id = p_user_id and estado in ('preparando', 'pendente')
    returning cliente_id into v_cliente_id;
  if not found then return false; end if;
  update enpulse_bombeio.usuarios_cliente set ativo = false, atualizado_em = now()
    where user_id = p_user_id and cliente_id = v_cliente_id;
  return true;
end;
$$;

-- Recupera uma preparacao abandonada sem depender do agendador. O lease curto
-- impede que dois administradores disputem a senha enquanto o envio acontece.
create function enpulse_bombeio.reconciliar_credencial_preparando(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update enpulse_bombeio.credenciais_cliente
    set estado = 'falha', senha_temporaria_sha256 = null,
      atualizado_em = clock_timestamp(),
      proxima_invalidacao_em = clock_timestamp() + interval '5 minutes'
    where user_id = p_user_id and estado = 'preparando'
      and atualizado_em < clock_timestamp() - interval '5 minutes';
  return found;
end;
$$;

-- Vencimento bloqueia o dominio primeiro; a invalidação da senha no Auth e
-- repetida pelo trabalhador ate ser confirmada.
create function enpulse_bombeio.reservar_credenciais_vencidas(p_limite integer)
returns table(user_id uuid) language plpgsql security definer set search_path = '' as $$
begin
  if p_limite is null or p_limite not between 1 and 100 then
    raise exception 'Limite invalido' using errcode = '22023';
  end if;
  update enpulse_bombeio.credenciais_cliente cc
    set estado = 'vencida', atualizado_em = clock_timestamp(),
      senha_temporaria_sha256 = null
    where cc.estado in ('preparando', 'pendente') and cc.expira_em <= clock_timestamp();
  -- Reconciliacao de preparacao interrompida antes da confirmacao do envio.
  update enpulse_bombeio.credenciais_cliente cc
    set estado = 'falha', atualizado_em = clock_timestamp(),
      senha_temporaria_sha256 = null
    where cc.estado = 'preparando'
      and cc.atualizado_em < clock_timestamp() - interval '5 minutes';
  return query
    update enpulse_bombeio.credenciais_cliente cc
      set tentativas_invalidacao = cc.tentativas_invalidacao + 1,
        proxima_invalidacao_em = clock_timestamp() + interval '5 minutes'
      where cc.user_id in (
        select c.user_id from enpulse_bombeio.credenciais_cliente c
        where c.estado in ('vencida', 'falha') and c.invalidada_em is null
          and c.proxima_invalidacao_em <= clock_timestamp()
        order by c.expira_em for update skip locked limit p_limite
      )
      returning cc.user_id;
end;
$$;

create function enpulse_bombeio.confirmar_credencial_invalidada(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update enpulse_bombeio.credenciais_cliente
    set invalidada_em = clock_timestamp(), atualizado_em = clock_timestamp()
    where user_id = p_user_id and estado in ('vencida', 'falha')
      and invalidada_em is null;
  return found;
end;
$$;

revoke execute on function enpulse_bombeio.admin_preparar_credencial_cliente(uuid,text,uuid,text,uuid,text),
  enpulse_bombeio.admin_marcar_credencial_cliente(uuid,text,uuid),
  enpulse_bombeio.admin_reemitir_credencial_cliente(uuid,uuid,uuid,text) from public, anon;
grant execute on function enpulse_bombeio.admin_preparar_credencial_cliente(uuid,text,uuid,text,uuid,text),
  enpulse_bombeio.admin_marcar_credencial_cliente(uuid,text,uuid),
  enpulse_bombeio.admin_reemitir_credencial_cliente(uuid,uuid,uuid,text) to authenticated;
revoke execute on function enpulse_bombeio.verificar_senha_temporaria_cliente(uuid,text),
  enpulse_bombeio.concluir_troca_senha_cliente(uuid,text),
  enpulse_bombeio.bloquear_credencial_cliente(uuid),
  enpulse_bombeio.reconciliar_credencial_preparando(uuid),
  enpulse_bombeio.reservar_credenciais_vencidas(integer),
  enpulse_bombeio.confirmar_credencial_invalidada(uuid)
  from public, anon, authenticated;
grant execute on function enpulse_bombeio.verificar_senha_temporaria_cliente(uuid,text),
  enpulse_bombeio.concluir_troca_senha_cliente(uuid,text),
  enpulse_bombeio.bloquear_credencial_cliente(uuid),
  enpulse_bombeio.reconciliar_credencial_preparando(uuid),
  enpulse_bombeio.reservar_credenciais_vencidas(integer),
  enpulse_bombeio.confirmar_credencial_invalidada(uuid) to service_role;

commit;
