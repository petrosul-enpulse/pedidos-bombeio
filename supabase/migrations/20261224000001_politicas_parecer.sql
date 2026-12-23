begin;
set local search_path=enpulse_bombeio,pg_catalog;
create table ia_politicas (
  id integer generated always as identity primary key,
  publicada boolean not null, prompt text not null check(length(trim(prompt)) between 10 and 6000),
  regras jsonb not null, motivo text not null, autor uuid, criada_em timestamptz not null default now()
);
alter table ia_politicas enable row level security;
revoke all on ia_politicas from public,anon,authenticated,service_role;
grant select on ia_politicas to authenticated,service_role;
create policy ler_politicas on ia_politicas for select to authenticated using(exists(
 select 1 from usuarios_enpulse where user_id=auth.uid() and ativo and papel in ('administrador','gestor')));
insert into ia_politicas(publicada,prompt,regras,motivo) values(true,
 'Avalie cada produto pelo volume solicitado, previsão, saldo atual e histórico comparável. Ausência de justificativa é normal. Volume atípico isolado não fundamenta reprovação. Explique exceções e contradições com evidências. A decisão é humana.',
 '[{"produto":"*","dias":3,"orientacao":"Compare a cobertura com a referência e considere a previsão extraordinária antes de recomendar."}]','Política inicial para o piloto Enpulse');
create function ia_salvar_politica(p_revisao int,p_publicar boolean,p_prompt text,p_regras jsonb,p_motivo text)
returns integer language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
declare r jsonb; nova int;
begin
 if not exists(select 1 from usuarios_enpulse where user_id=auth.uid() and ativo and papel='administrador')
 or not acesso_interno_liberado() then raise exception 'Acesso restrito' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(68425031);
 if p_revisao is distinct from (select max(id) from ia_politicas) then raise exception 'Revisão desatualizada' using errcode='40001'; end if;
 if p_prompt is null or length(trim(p_prompt)) not between 10 and 6000 or p_regras is null or jsonb_typeof(p_regras)<>'array'
 or jsonb_array_length(p_regras) not between 1 and 20 or length(coalesce(p_motivo,''))>400 or (p_publicar and nullif(trim(p_motivo),'') is null)
 then raise exception 'Configuração inválida' using errcode='22023'; end if;
 for r in select value from jsonb_array_elements(p_regras) loop
 if not (r ?& array['produto','dias','orientacao']) or not(coalesce(r->>'produto','')='*' or exists(select 1 from produtos where codigo=r->>'produto' and ativo))
 or jsonb_typeof(r->'dias')<>'number' or (r->>'dias')::numeric not between 0.01 and 365
 or jsonb_typeof(r->'orientacao')<>'string' or length(trim(r->>'orientacao')) not between 3 and 500 then
 raise exception 'Regra inválida' using errcode='22023'; end if; end loop;
 if jsonb_array_length(p_regras)<>(select count(distinct value->>'produto') from jsonb_array_elements(p_regras)) or not p_regras @> '[{"produto":"*"}]' then
 raise exception 'Informe regra geral e no máximo uma por produto' using errcode='22023'; end if;
 insert into ia_politicas(publicada,prompt,regras,motivo,autor) values(p_publicar,trim(p_prompt),p_regras,coalesce(trim(p_motivo),''),auth.uid()) returning id into nova;
 return nova;
end $$;
revoke all on function ia_salvar_politica(integer,boolean,text,jsonb,text) from public,anon;
grant execute on function ia_salvar_politica(integer,boolean,text,jsonb,text) to authenticated;
alter table pareceres_ia add column politica_id integer references ia_politicas(id);
create function ia_fixar_versao() returns trigger language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
begin
 select id into strict new.politica_id from ia_politicas where publicada order by id desc limit 1;
 new.politica:='Enpulse v'||new.politica_id;
 return new;
end $$;
create trigger ia_versao before insert on pareceres_ia for each row execute function ia_fixar_versao();
revoke all on function ia_fixar_versao() from public,anon,authenticated;
alter function ia_reservar(uuid) rename to ia_reservar_base;
revoke all on function ia_reservar_base(uuid) from service_role;
create function ia_reservar(p_id uuid default null) returns jsonb language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
declare job jsonb; itens jsonb; cfg ia_politicas;
begin
 job:=ia_reservar_base(p_id);
 if job is null then return null; end if;
 select pol.* into cfg from pareceres_ia a join ia_politicas pol on pol.id=coalesce(a.politica_id,1) where a.pedido_id=(job->>'id')::uuid;
 select jsonb_agg(case when s.id is null then i else jsonb_set(i,'{saldo}',(i->'saldo') || jsonb_build_object(
 'media_dia',s.saida_media_dia_m3,'periodo',s.periodo_media_dias,'origem',s.origem,'cobertura',case when s.periodo_media_dias=7 and s.saida_media_dia_m3>0 then round(s.saldo_m3/s.saida_media_dia_m3,3) end)) end order by n)
 into itens from jsonb_array_elements(job->'itens') with ordinality x(i,n)
 left join snapshots_operacionais s on s.id=(i->'saldo'->>'ref')::uuid;
 update pareceres_ia set contexto=itens where pedido_id=(job->>'id')::uuid;
 return job || jsonb_build_object('itens',itens,'config',jsonb_build_object('id',cfg.id,'prompt',cfg.prompt,'regras',cfg.regras));
end $$;
revoke all on function ia_reservar(uuid) from public,anon,authenticated;
grant execute on function ia_reservar(uuid) to service_role;
-- A lease expiring after a crash must also resolve to an actionable human review.
create function ia_contingencia() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if new.estado='indisponivel' then
 new.estado:='concluido'; new.recomendacao:='revisar'; new.modelo:='Contingência técnica'; new.concluido_em:=now();
 new.resumo:='Análise automática indisponível. Conferir os volumes e os dados operacionais neste protocolo.';
 new.achados:='[]'::jsonb; new.reserva:=null;
 end if;
 return new;
end $$;
create trigger ia_contingencia before update of estado on pareceres_ia for each row execute function ia_contingencia();
revoke all on function ia_contingencia() from public,anon,authenticated;
update pareceres_ia set estado='indisponivel' where estado='indisponivel' and decisao_humana is null;
commit;
