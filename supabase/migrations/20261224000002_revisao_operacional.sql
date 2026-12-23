begin;
set local search_path=enpulse_bombeio,pg_catalog;
create function validar_previsao_item() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if new.previsao_saida is null then raise exception 'Informe a previsão de saída, inclusive zero' using errcode='22023'; end if;
 return new;
end $$;
create trigger exigir_previsao before insert on pedido_itens_programados for each row execute function validar_previsao_item();
revoke all on function validar_previsao_item() from public,anon,authenticated;
-- Preserva regras históricas; cria uma vigência para a política de fechamento aprovada.
insert into regras_operacionais(base_id,vigencia_desde,horario_inicio,horario_corte,liberar_proximo_apos_corte)
 select b.id,(now() at time zone b.fuso)::date,r.horario_inicio,r.horario_corte,false from bases b
 cross join lateral (select * from regras_operacionais where base_id=b.id and vigencia_desde<=(now() at time zone b.fuso)::date order by vigencia_desde desc limit 1) r
 where r.liberar_proximo_apos_corte
 on conflict(base_id,vigencia_desde) do update set liberar_proximo_apos_corte=false;
update regras_operacionais r set liberar_proximo_apos_corte=false from bases b where b.id=r.base_id and r.vigencia_desde>(now() at time zone b.fuso)::date and r.liberar_proximo_apos_corte;
update programacoes p set janela_abre_em=((p.data_envio+p.janela_inicio) at time zone p.fuso)
 where p.origem='automatica' and p.data_envio >= (now() at time zone p.fuso)::date
 and p.janela_abre_em<((p.data_envio+p.janela_inicio) at time zone p.fuso);
create function validar_regra_fechamento() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if new.liberar_proximo_apos_corte then raise exception 'Após o corte, aguarde a próxima abertura' using errcode='22023'; end if;
 return new;
end $$;
create trigger fechamento_diario before insert or update of liberar_proximo_apos_corte on regras_operacionais for each row execute function validar_regra_fechamento();
revoke all on function validar_regra_fechamento() from public,anon,authenticated;

create table ia_reprocessamentos (id bigint generated always as identity primary key,pedido_id uuid not null references pedidos(id),autor uuid not null,criado_em timestamptz not null default now(),anterior jsonb not null);
alter table ia_reprocessamentos enable row level security;
revoke all on ia_reprocessamentos from public,anon,authenticated,service_role;
create function ia_reprocessar(p_id uuid) returns boolean language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
declare p pedidos; a pareceres_ia;
begin
 select * into p from pedidos where id=p_id for update;
 if not found or coalesce(papel_na_base(p.base_id)::text,'') not in ('gestor','administrador') then raise exception 'Acesso restrito' using errcode='42501'; end if;
 select * into a from pareceres_ia where pedido_id=p_id for update;
 if not found or p.status not in ('recebido','em_analise') or a.estado not in ('concluido','indisponivel')
 then raise exception 'Pedido encerrado ou processamento em andamento' using errcode='40001'; end if;
 insert into ia_reprocessamentos(pedido_id,autor,anterior) values(p_id,auth.uid(),to_jsonb(a)-'contexto'-'reserva');
 update pareceres_ia set estado='aguardando',reserva=null,recomendacao=null,resumo=null,achados=null,erro=null,modelo=null,consumo=null,concluido_em=null,disponivel_em=now(),tentativas=0 where pedido_id=p_id;
 return true;
end $$;
revoke all on function ia_reprocessar(uuid) from public,anon;
grant execute on function ia_reprocessar(uuid) to authenticated;
commit;
