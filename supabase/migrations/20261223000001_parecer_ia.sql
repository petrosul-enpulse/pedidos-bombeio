begin;
set local search_path = enpulse_bombeio, pg_catalog;
create table ia_clientes_piloto (
  cliente_id uuid primary key references clientes(id)
);
create table pareceres_ia (
  pedido_id uuid primary key references pedidos(id),
  estado text not null default 'aguardando' check (estado in ('aguardando','processando','concluido','indisponivel','encerrado')),
  recomendacao text check (recomendacao in ('pre_aprovar','pre_reprovar','revisar')),
  resumo text, achados jsonb, contexto jsonb, modelo text, consumo jsonb,
  politica text not null default 'piloto-1',
  tentativas integer not null default 0, reserva uuid,
  disponivel_em timestamptz not null default now(), concluido_em timestamptz,
  erro text, decisao_humana text, decidido_por uuid, decidido_em timestamptz
);
alter table ia_clientes_piloto enable row level security;
alter table pareceres_ia enable row level security;
revoke all on ia_clientes_piloto, pareceres_ia from public, anon, authenticated, service_role;
grant select (pedido_id,estado,recomendacao,resumo,achados,modelo,politica,concluido_em,decisao_humana) on pareceres_ia to authenticated;
create policy equipe_parecer on pareceres_ia for select to authenticated using (
  exists(select 1 from pedidos p where p.id=pedido_id and papel_na_base(p.base_id) is not null)
);
create index pareceres_ia_pendentes on pareceres_ia(disponivel_em) where estado in ('aguardando','processando');

create function ia_acompanhar_pedido() returns trigger language plpgsql security definer
set search_path=enpulse_bombeio,pg_catalog as $$
begin
  if tg_op='INSERT' then
    if new.programacao_id is not null and new.status='recebido' and exists(select 1 from ia_clientes_piloto where cliente_id=new.cliente_id) then
      insert into pareceres_ia(pedido_id) values(new.id) on conflict do nothing;
    end if;
  elsif new.status in ('confirmado','recusado','substituido') and new.status is distinct from old.status then
    update pareceres_ia set estado=case when estado='concluido' then estado else 'encerrado' end,
      reserva=null, decisao_humana=new.status::text, decidido_por=auth.uid(), decidido_em=now() where pedido_id=new.id;
  end if;
  return new;
end $$;
create trigger ia_pedido after insert or update of status on pedidos for each row execute function ia_acompanhar_pedido();

create function ia_reservar(p_id uuid default null) returns jsonb language plpgsql security definer
set search_path=enpulse_bombeio,pg_catalog as $$
declare j pareceres_ia; p pedidos; ctx jsonb;
begin
  select a.* into j from pareceres_ia a
    join pedidos x on x.id=a.pedido_id join ia_clientes_piloto c on c.cliente_id=x.cliente_id
    where a.estado in ('aguardando','processando') and a.disponivel_em<=now()
    and (p_id is null or a.pedido_id=p_id) and x.status in ('recebido','em_analise')
    order by a.disponivel_em limit 1 for update of a skip locked;
  if not found then return null; end if;
  if j.tentativas>=3 then
    update pareceres_ia set estado='indisponivel',reserva=null where pedido_id=j.pedido_id;
    return null;
  end if;
  select * into strict p from pedidos where id=j.pedido_id;
  select jsonb_agg(jsonb_build_object('item',i.id,'produto',i.produto_codigo,'data',i.data_alvo,'unidade',i.unidade,
    'solicitado',i.volume_solicitado,'previsao',i.previsao_saida,'justificativa',i.justificativa_saida_extraordinaria,
    'saldo',saldo.dados,'historico',coalesce(h.dados,'[]'::jsonb)) order by i.id) into ctx
    from pedido_itens_programados i
    left join lateral (select jsonb_build_object('ref',s.id,'saldo_m3',s.saldo_m3,'coleta',s.coletado_em,
      'atual',s.coletado_em >= p.enviado_em - make_interval(hours=>coalesce((select limite_frescor_horas from parametros_analise where base_id=p.base_id),24))) dados
      from snapshots_operacionais s where s.cliente_id=p.cliente_id and s.base_id=p.base_id
      and s.produto_codigo=i.produto_codigo and s.criado_em<=p.enviado_em and s.coletado_em<=p.enviado_em
      and s.data_referencia<=p.data_operacional order by s.coletado_em desc limit 1) saldo on true
    left join lateral (select jsonb_agg(to_jsonb(t)) dados from (select pi.id ref, pi.volume_solicitado solicitado,
      pi.volume_confirmado confirmado, anterior.status, anterior.data_operacional dia, pi.motivo_ajuste motivo
      from pedidos anterior join pedido_itens_programados pi on pi.pedido_id=anterior.id
      where anterior.cliente_id=p.cliente_id and anterior.base_id=p.base_id and anterior.status in ('confirmado','recusado')
      and anterior.atualizado_em < p.enviado_em and anterior.enviado_em < p.enviado_em
      and anterior.modo_volume_aplicado=p.modo_volume_aplicado and pi.produto_codigo=i.produto_codigo
      and (pi.data_alvo-anterior.data_operacional) is not distinct from (i.data_alvo-p.data_operacional)
      order by anterior.enviado_em desc,pi.id limit 5) t) h on true
    where i.pedido_id=p.id;
  update pareceres_ia set reserva=gen_random_uuid(),estado='processando',tentativas=tentativas+1,
    contexto=coalesce(contexto,ctx),disponivel_em=now()+interval '2 minutes'
    where pedido_id=p.id returning * into j;
  return jsonb_build_object('id',p.id,'reserva',j.reserva,'itens',j.contexto);
end $$;
create function ia_finalizar(p_id uuid,p_reserva uuid,p_resultado jsonb,p_erro text) returns boolean
language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
begin
  update pareceres_ia set estado=case when p_erro is null then 'concluido' when tentativas>=3 then 'indisponivel' else 'aguardando' end,
    recomendacao=p_resultado->>'recomendacao',resumo=p_resultado->>'resumo',achados=p_resultado->'achados',modelo=p_resultado->>'modelo',
    consumo=p_resultado->'consumo',concluido_em=case when p_erro is null then now() end,erro=p_erro,
    reserva=null,disponivel_em=now()+interval '1 minute'*tentativas
    where pedido_id=p_id and reserva=p_reserva and estado='processando';
  return found;
end $$;
revoke all on function ia_acompanhar_pedido(), ia_reservar(uuid), ia_finalizar(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function ia_reservar(uuid), ia_finalizar(uuid,uuid,jsonb,text) to service_role;
commit;
