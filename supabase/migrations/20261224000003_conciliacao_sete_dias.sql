begin;
set local search_path=enpulse_bombeio,pg_catalog;
create table ia_series_saida (
 cliente_id uuid not null references clientes(id),base_id uuid not null references bases(id),produto text not null,
 coleta timestamptz not null, referencia date not null, origem text not null, saldo numeric not null, saidas jsonb not null,
 snapshot_id uuid not null references snapshots_operacionais(id),
 primary key(cliente_id,base_id,produto,coleta)
);
alter table ia_series_saida enable row level security;
revoke all on ia_series_saida from public,anon,authenticated,service_role;
grant select on ia_series_saida to authenticated;
create policy equipe_serie on ia_series_saida for select to authenticated using(papel_na_base(base_id) is not null);
create function importar_serie_saida(p_cliente uuid,p_base uuid,p_produto text,p_coleta timestamptz,p_data date,p_origem text,p_saldo numeric,p_saidas jsonb)
returns uuid language plpgsql security definer set search_path=enpulse_bombeio,pg_catalog as $$
declare anterior ia_series_saida; media numeric; snap uuid;
begin
 if coalesce(papel_na_base(p_base)::text,'') not in ('operador','gestor','administrador') then raise exception 'Base restrita' using errcode='42501'; end if;
 if p_saidas is null or jsonb_typeof(p_saidas)<>'array' or jsonb_array_length(p_saidas)<>7 or exists(select 1 from jsonb_array_elements(p_saidas) x(v) where jsonb_typeof(v)<>'number' or (v::text)::numeric not between 0 and 999999999.999)
 then raise exception 'Informe sete saídas em m³, inclusive zero' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtext(p_cliente::text||p_base::text||p_produto));
 select * into anterior from ia_series_saida where cliente_id=p_cliente and base_id=p_base and produto=p_produto and coleta=p_coleta;
 if found then
 if anterior.saidas=p_saidas and anterior.saldo=p_saldo and anterior.referencia=p_data and anterior.origem=p_origem then return anterior.snapshot_id; end if;
 raise exception 'Divergência com coleta já registrada' using errcode='40001'; end if;
 select round(avg((v::text)::numeric),3) into media from jsonb_array_elements(p_saidas) x(v);
 snap:=(registrar_snapshot_operacional(p_cliente,p_base,p_produto,p_data,p_saldo,media,7,p_origem,p_coleta,
 'Série de sete dias completos anteriores à referência, em ordem cronológica.')->>'id')::uuid;
 insert into ia_series_saida values(p_cliente,p_base,p_produto,p_coleta,p_data,p_origem,p_saldo,p_saidas,snap);
 return snap;
end $$;
revoke all on function importar_serie_saida(uuid,uuid,text,timestamptz,date,text,numeric,jsonb) from public,anon;
grant execute on function importar_serie_saida(uuid,uuid,text,timestamptz,date,text,numeric,jsonb) to authenticated;
commit;
