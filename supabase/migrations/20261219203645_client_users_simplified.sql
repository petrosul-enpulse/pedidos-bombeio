-- A experiência de cliente usa um único papel: solicitante.
-- Registra a conversão com origem de migração, sem atribuir a um administrador.
alter table enpulse_bombeio.eventos_administrativos
  drop constraint eventos_administrativos_origem_check,
  drop constraint eventos_administrativos_check;
alter table enpulse_bombeio.eventos_administrativos
  add constraint eventos_administrativos_origem_check
    check (origem in ('plataforma', 'bootstrap', 'migracao')),
  add constraint eventos_administrativos_check
    check ((origem = 'plataforma' and ator_id is not null) or
      (origem = 'bootstrap' and ator_id is null and tipo = 'bootstrap_administrador' and alvo_user_id is not null) or
      (origem = 'migracao' and ator_id is null and tipo = 'usuarios_cliente_convertidos'));

do $$
declare v_convertidos integer;
begin
  update enpulse_bombeio.usuarios_cliente
    set papel = 'solicitante', atualizado_em = now()
    where papel = 'leitura';
  get diagnostics v_convertidos = row_count;
  insert into enpulse_bombeio.eventos_administrativos (tipo, origem, depois)
    values ('usuarios_cliente_convertidos', 'migracao',
      jsonb_build_object('convertidos', v_convertidos, 'papel_final', 'solicitante'));
end;
$$;

alter table enpulse_bombeio.usuarios_cliente
  add constraint usuarios_cliente_papel_unico_check check (papel = 'solicitante');
