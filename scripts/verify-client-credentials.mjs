import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrations = new URL("../supabase/migrations/", import.meta.url);
const user = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const admin = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const adminSession = "55555555-5555-4555-8555-555555555555";
const oldSession = "11111111-1111-4111-8111-111111111111";
const newSession = "22222222-2222-4222-8222-222222222222";
const proof = createHash("sha256").update("synthetic-temporary-secret-40chars-A1B2C3D4").digest("hex");
const reissueProof = createHash("sha256").update("synthetic-reissued-secret-40chars-E5F6G7H8").digest("hex");
const recoveredProof = createHash("sha256").update("synthetic-recovered-secret-40chars-I9J0K1L2").digest("hex");

async function as(uid, session, sql, aal = "aal1", method = "password") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${uid}';
    set request.jwt.claims = '{"aal":"${aal}","session_id":"${session}","amr":[{"method":"${method}"}]}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
}

async function service(sql) {
  await db.exec("set role service_role;");
  try { return await db.query(sql); }
  finally { await db.exec("reset role;"); }
}

async function main() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text,
      email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid not null,
      created_at timestamptz not null);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid(), auth.jwt() to authenticated;
    create schema extensions;
    create function extensions.gen_salt(text, integer) returns text
      language sql immutable as $$ select '$test$'::text $$;
    create function extensions.crypt(text, text) returns text
      language sql immutable as $$ select '$test$' || md5($1) $$;
  `);
  for (const file of (await readdir(migrations))
    .filter((name) => name.endsWith(".sql") && name < "20261217000004_").sort()) {
    let sql = await readFile(new URL(file, migrations), "utf8");
    if (file === "20261217000001_internal_code.sql") {
      sql = sql.replace("create extension if not exists pgcrypto with schema extensions;", "");
    }
    await db.exec(sql);
  }
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${user}','client@example.test',now()),
      ('${admin}','admin@example.test',now());
    insert into auth.sessions(id,user_id,created_at) values
      ('${oldSession}','${user}',now() - interval '1 hour'),
      ('${newSession}','${user}',now() + interval '1 hour');
    insert into enpulse_bombeio.clientes(cnpj,razao_social)
      values ('11111111000191','Cliente A');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c cross join enpulse_bombeio.bases b;
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${user}',id,'client@example.test' from enpulse_bombeio.clientes;
    insert into enpulse_bombeio.credenciais_cliente
      (user_id,cliente_id,reserva_id,senha_temporaria_sha256,estado,expira_em,criado_por)
      select '${user}',id,'33333333-3333-4333-8333-333333333333',
        '${proof}','pendente',now() + interval '1 hour','${admin}'
      from enpulse_bombeio.clientes;
  `);
  const { rows: [ids] } = await db.query(`select
    (select id from enpulse_bombeio.clientes limit 1) as cliente,
    (select id from enpulse_bombeio.bases limit 1) as base`);

  assert.equal((await as(user, oldSession,
    "select count(*)::int as n from enpulse_bombeio.usuarios_cliente")).rows[0].n, 1,
    "o vinculo minimo permite direcionar o login");
  assert.equal((await as(user, oldSession,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 0,
    "catalogo fica fechado durante a troca");
  assert.equal((await as(user, oldSession,
    `select enpulse_bombeio.cliente_autorizado('${ids.cliente}','${ids.base}') as allowed`)).rows[0].allowed, false);
  await assert.rejects(() => as(user, oldSession,
    `select enpulse_bombeio.criar_pedido('${ids.cliente}','${ids.base}',
      '44444444-4444-4444-8444-444444444444','[]'::jsonb,null)`),
  /permission denied|autorizad/i, "pedido direto tambem exige troca da senha");
  await assert.rejects(() => as(user, oldSession,
    "select senha_temporaria_sha256 from enpulse_bombeio.credenciais_cliente"),
  /permission denied/i, "a prova da senha nao e legivel pelo titular");
  await assert.rejects(() => as(user, oldSession,
    `select enpulse_bombeio.concluir_troca_senha_cliente('${user}','${proof}')`),
  /permission denied/i, "o cliente nao pode limpar o marcador diretamente");
  assert.equal((await service(`select enpulse_bombeio.verificar_senha_temporaria_cliente('${user}',
    '${"0".repeat(64)}') as valid`)).rows[0].valid, false,
  "link sem senha temporaria nao prova a credencial");
  assert.equal((await service(`select enpulse_bombeio.verificar_senha_temporaria_cliente('${user}',
    '${proof}') as valid`)).rows[0].valid, true);
  await assert.rejects(() => service(`select enpulse_bombeio.concluir_troca_senha_cliente('${user}',
    '${"0".repeat(64)}')`), /nao pode ser concluida/i);
  await service(`select enpulse_bombeio.concluir_troca_senha_cliente('${user}','${proof}')`);
  assert.equal((await service(`select enpulse_bombeio.bloquear_credencial_cliente('${user}') as blocked`)).rows[0].blocked,
    false, "uma falha de resposta apos commit nao desfaz o marcador concluido");
  assert.equal((await as(user, oldSession,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 0,
    "a sessao criada pelo link antes da troca continua bloqueada");
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 3,
    "somente uma nova sessao apos a troca acessa o catalogo");
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.produtos", "aal1", "magiclink")).rows[0].n, 0,
    "um novo link de email nao substitui o login por senha");
  const stored = (await db.query(`select senha_temporaria_sha256 from enpulse_bombeio.credenciais_cliente
    where user_id='${user}'`)).rows[0];
  assert.equal(stored.senha_temporaria_sha256, null, "prova temporaria apagada apos a troca");
  await db.exec(`update enpulse_bombeio.credenciais_cliente
    set estado='pendente', trocada_em=null, senha_temporaria_sha256='${proof}',
      emitida_em=now() - interval '48 hours', expira_em=now() - interval '24 hours'
    where user_id='${user}'`);
  assert.equal((await service(`select enpulse_bombeio.verificar_senha_temporaria_cliente(
    '${user}','${proof}') as valid`)).rows[0].valid, false,
  "senha provisoria expirada nao pode ser comprovada");
  await assert.rejects(() => service(`select enpulse_bombeio.concluir_troca_senha_cliente(
    '${user}','${proof}')`), /nao pode ser concluida/i);
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 0,
  "JWT novo nao supera credencial vencida");
  await db.exec(`
    insert into enpulse_bombeio.usuarios_enpulse(user_id,papel,email)
      values ('${admin}','administrador','admin@example.test');
    insert into auth.sessions(id,user_id,created_at)
      values ('${adminSession}','${admin}',now());
    insert into enpulse_bombeio.sessoes_codigo_interno
      (user_id,session_id,versao,expira_em)
      values ('${admin}','${adminSession}',1,now() + interval '1 hour');
  `);
  const adminRpc = (sql) => as(admin, adminSession, sql, "aal2");
  const reissue = (reservation, hash) => adminRpc(`select
    enpulse_bombeio.admin_reemitir_credencial_cliente(
      '${user}','${ids.cliente}','${reservation}','${hash}') as prepared`);
  const firstReservation = "66666666-6666-4666-8666-666666666666";
  const secondReservation = "77777777-7777-4777-8777-777777777777";

  const expired = await service("select user_id from enpulse_bombeio.reservar_credenciais_vencidas(10)");
  assert.equal(expired.rows.some((row) => row.user_id === user), true,
    "o trabalhador reserva uma credencial vencida para invalidar a senha Auth");
  await assert.rejects(() => reissue(firstReservation, reissueProof),
    /nao pode ser reemitida/i,
    "o admin nao pode reemitir antes de confirmar a invalidacao da senha Auth");
  assert.equal((await service(`select enpulse_bombeio.confirmar_credencial_invalidada('${user}')
    as confirmed`)).rows[0].confirmed, true);
  assert.equal((await reissue(firstReservation, reissueProof)).rows[0].prepared, true,
    "apos invalidacao, a credencial vencida pode ser preparada novamente");
  assert.equal((await adminRpc(`select enpulse_bombeio.admin_marcar_credencial_cliente(
    '${user}','falha','${firstReservation}') as marked`)).rows[0].marked, true);
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.usuarios_cliente")).rows[0].n, 0,
    "falha na entrega suspende o vinculo do cliente");
  await assert.rejects(() => reissue(secondReservation, recoveredProof),
    /nao pode ser reemitida/i,
    "a falha na entrega exige nova invalidacao Auth antes de outra reemissao");
  assert.equal((await service(`select enpulse_bombeio.confirmar_credencial_invalidada('${user}')
    as confirmed`)).rows[0].confirmed, true);
  assert.equal((await reissue(secondReservation, recoveredProof)).rows[0].prepared, true);
  assert.equal((await adminRpc(`select enpulse_bombeio.admin_marcar_credencial_cliente(
    '${user}','pendente','${secondReservation}') as marked`)).rows[0].marked, true);
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.usuarios_cliente")).rows[0].n, 1,
    "a reemissao concluida reativa somente o vinculo do cliente original");
  assert.equal((await service(`select enpulse_bombeio.verificar_senha_temporaria_cliente(
    '${user}','${reissueProof}') as valid`)).rows[0].valid, false,
    "a prova da tentativa que falhou deixa de valer");
  assert.equal((await service(`select enpulse_bombeio.verificar_senha_temporaria_cliente(
    '${user}','${recoveredProof}') as valid`)).rows[0].valid, true,
    "somente a prova da nova senha temporaria fica pendente");

  // A fase seguinte remove o requisito de ativacao por link. Mantemos os
  // ensaios acima para provar a transicao a partir da migration existente.
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 0,
    "marcador pendente bloqueia o cliente antes da migracao de acesso direto");
  await db.exec(await readFile(new URL("20261217000004_acesso_direto.sql", migrations), "utf8"));
  await db.exec(`
    insert into enpulse_bombeio.clientes(cnpj,razao_social)
      values ('22222222000191','Cliente B');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c cross join enpulse_bombeio.bases b
      where c.razao_social='Cliente B';
  `);
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 1,
    "cliente com vinculo ativo e sessao por senha acessa sem credencial_cliente");
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.clientes", "aal1", "magiclink")).rows[0].n, 0,
    "sessao criada por link nao concede acesso direto");
  assert.equal((await as(user, "88888888-8888-4888-8888-888888888888",
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 0,
    "id de sessao ausente em auth.sessions nao concede acesso");
  assert.equal((await as(admin, adminSession,
    "select count(*)::int as n from enpulse_bombeio.clientes", "aal1")).rows[0].n, 0,
    "admin sem TOTP continua sem ver clientes");
  assert.equal((await adminRpc(
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 2,
    "admin com codigo e TOTP conserva o escopo global");
  await db.exec(`update enpulse_bombeio.usuarios_cliente set ativo=false
    where user_id='${user}'`);
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 0,
    "suspensao do vinculo bloqueia o cliente com sessao aberta");
  await db.exec(`update enpulse_bombeio.usuarios_cliente set ativo=true
    where user_id='${user}'`);
  await assert.rejects(() => as(user, newSession, `select
    enpulse_bombeio.admin_registrar_redefinicao_senha_cliente('${user}','${ids.cliente}')`),
  /Administracao nao autorizada/i,
  "cliente nao pode registrar evento administrativo");
  assert.equal((await adminRpc(`select enpulse_bombeio.admin_registrar_redefinicao_senha_cliente(
    '${user}','${ids.cliente}') as logged`)).rows[0].logged, true,
  "redefinicao pelo admin gera comprovante sem guardar a senha");
  assert.equal((await db.query(`select count(*)::int as n from auth.sessions
    where user_id='${user}'`)).rows[0].n, 0,
    "redefinicao do cliente revoga todas as sessoes Auth anteriores");
  assert.equal((await as(user, newSession,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 0,
    "JWT antigo deixa de acessar dados apos redefinicao");
  assert.equal((await adminRpc(`select enpulse_bombeio.admin_registrar_redefinicao_senha_interna(
    '${admin}') as logged`)).rows[0].logged, true,
  "redefinicao de integrante tambem gera comprovante");
  assert.equal((await db.query(`select count(*)::int as n from auth.sessions
    where user_id='${admin}'`)).rows[0].n, 0,
    "redefinicao interna revoga a sessao Auth");
  assert.equal((await db.query(`select count(*)::int as n
    from enpulse_bombeio.sessoes_codigo_interno where user_id='${admin}'`)).rows[0].n, 0,
    "redefinicao interna revoga o codigo da Central");
  assert.equal((await adminRpc("select enpulse_bombeio.admin_autorizado() as allowed")).rows[0].allowed,
    false, "JWT antigo do administrador nao conserva acesso a Central");
  assert.equal((await db.query(`select count(*)::int as n from enpulse_bombeio.eventos_administrativos
    where tipo in ('senha_cliente_redefinida','senha_interna_redefinida')
      and depois = '{"origem":"auth_admin"}'::jsonb`)).rows[0].n, 2,
    "eventos registram somente a operacao Auth Admin");
  await assert.rejects(() => adminRpc(`select enpulse_bombeio.admin_reemitir_credencial_cliente(
    '${user}','${ids.cliente}','${firstReservation}','${proof}')`),
  /permission denied/i,
  "RPC de senha por link fica indisponivel depois da migracao");
  await db.exec(await readFile(new URL("20261218132601_acesso_direto_senha.sql", migrations), "utf8"));
  const freshAdminSession = "99999999-9999-4999-8999-999999999999";
  await db.exec(`insert into auth.sessions(id,user_id,created_at)
    values ('${freshAdminSession}','${admin}',now())`);
  assert.equal((await as(admin, freshAdminSession,
    "select enpulse_bombeio.admin_autorizado() as allowed")).rows[0].allowed, true,
    "administrador entra apenas com sessao de senha, sem codigo ou MFA");
  assert.equal((await as(admin, adminSession,
    "select enpulse_bombeio.admin_autorizado() as allowed")).rows[0].allowed, false,
    "sessao revogada nao volta a funcionar apos retirar o codigo");
  assert.equal((await as(user, newSession,
    "select enpulse_bombeio.admin_autorizado() as allowed")).rows[0].allowed, false,
    "cliente nao recebe permissao interna");
  assert.equal((await as(admin, freshAdminSession,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 2,
    "admin com login por senha enxerga os clientes autorizados");
  assert.equal((await db.query("select ativo from enpulse_bombeio.configuracao_acesso_interno")).rows[0].ativo,
    false, "codigo compartilhado fica desativado");
  console.log("Credencial provisoria: isolamento, prova e sessao posterior verificados.");
  console.log("Acesso direto: sessao password, isolamento, suspensao e auditoria verificados.");
  console.log("Equipe interna: login direto sem codigo ou MFA verificado.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
