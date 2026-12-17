import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  client: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  operator: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  admin: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  conflict: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};
const sessions = {
  first: "11111111-1111-4111-8111-111111111111",
  second: "22222222-2222-4222-8222-222222222222",
};

async function as(user, session, sql, aal = "aal1") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}';
    set request.jwt.claims = '{"aal":"${aal}","session_id":"${session}"}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
}

async function queryBoolean(user, session, sql, aal = "aal1") {
  const { rows } = await as(user, session, sql, aal);
  return Object.values(rows[0])[0];
}

async function main() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text,
      email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid(), auth.jwt() to authenticated;
    -- PGlite does not ship pgcrypto. This deterministic stand-in exercises
    -- authorization only; production uses the real bcrypt extension.
    create schema extensions;
    create function extensions.gen_salt(text, integer) returns text
      language sql immutable as $$ select '$test$'::text $$;
    create function extensions.crypt(text, text) returns text
      language sql immutable as $$ select '$test$' || md5($1) $$;
  `);
  const migrations = (await readdir(migrationDir))
    .filter((file) => file.endsWith(".sql") && file < "20261217000002")
    .sort();
  for (const file of migrations) {
    let sql = await readFile(new URL(file, migrationDir), "utf8");
    if (file === "20261217000001_internal_code.sql") {
      sql = sql.replace("create extension if not exists pgcrypto with schema extensions;", "");
    }
    await db.exec(sql);
  }
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${users.client}','client@example.test',now()),
      ('${users.operator}','operator@example.test',now()),
      ('${users.admin}','admin@example.test',now()),
      ('${users.conflict}','conflict@example.test',now());
    insert into enpulse_bombeio.clientes(cnpj,razao_social)
      values ('11111111000191','Cliente A');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.client}',id,'client@example.test'
      from enpulse_bombeio.clientes;
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.conflict}',id,'conflict@example.test'
      from enpulse_bombeio.clientes;
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.operator}','operator@example.test','operador'),
        ('${users.admin}','admin@example.test','administrador'),
        ('${users.conflict}','conflict@example.test','operador');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select ue.user_id,b.id from enpulse_bombeio.usuarios_enpulse ue
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
  `);
  const base = (await db.query("select id from enpulse_bombeio.bases where codigo='PAULINIA'")).rows[0].id;
  const verified = "select enpulse_bombeio.codigo_interno_verificado() as allowed";
  const baseRole = `select enpulse_bombeio.papel_na_base('${base}') as papel`;
  assert.equal(await queryBoolean(users.operator, sessions.first, verified), false);
  assert.equal(await queryBoolean(users.operator, sessions.first, baseRole), null);
  await assert.rejects(() => as(users.operator, sessions.first,
    "select enpulse_bombeio.exportar_pedidos(current_date, null)"),
    /Exportação não autorizada/);
  assert.equal((await as(users.operator, sessions.first,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 0);
  assert.equal((await as(users.client, sessions.first,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 3);
  assert.equal((await as(users.conflict, sessions.first,
    "select count(*)::int as n from enpulse_bombeio.clientes")).rows[0].n, 0,
    "vínculo conflitante não usa ramo de cliente para ler dados sem código");
  const initial = (await db.query(`select codigo_hash,
    extensions.crypt('123456', codigo_hash) = codigo_hash as matches
    from enpulse_bombeio.configuracao_acesso_interno`)).rows[0];
  assert.equal(initial.matches, true, "código inicial disponível para o piloto");
  assert.ok(!initial.codigo_hash.includes("123456"), "código inicial não fica em texto claro");
  const version = (await db.query("select enpulse_bombeio.configurar_codigo_interno('654321') as version")).rows[0].version;
  assert.equal(version, 2);
  const config = (await db.query("select codigo_hash from enpulse_bombeio.configuracao_acesso_interno")).rows[0];
  assert.ok(!config.codigo_hash.includes("654321"), "código não é persistido em claro");
  assert.equal(await queryBoolean(users.client, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "forbidden");
  for (let index = 0; index < 5; index++) {
    assert.equal(await queryBoolean(users.operator, sessions.first,
      "select enpulse_bombeio.verificar_codigo_interno('111111') as result"), "invalid");
  }
  assert.equal(await queryBoolean(users.operator, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "locked");
  assert.equal(await queryBoolean(users.operator, sessions.second,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "locked",
    "nova sessão Auth não reinicia o limite do usuário");
  await db.exec(`update enpulse_bombeio.tentativas_codigo_interno
    set janela_inicio = now() - interval '16 minutes'
    where user_id='${users.operator}'`);
  assert.equal(await queryBoolean(users.operator, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "verified");
  assert.equal(await queryBoolean(users.operator, sessions.first, verified), true);
  assert.equal(await queryBoolean(users.operator, sessions.second, verified), false,
    "outra sessão não herda a validação");
  assert.equal(await queryBoolean(users.operator, sessions.first, baseRole), "operador");
  assert.deepEqual(await queryBoolean(users.operator, sessions.first,
    "select enpulse_bombeio.exportar_pedidos(current_date, null) as pedidos"), []);
  assert.equal((await as(users.operator, sessions.first,
    "select count(*)::int as n from enpulse_bombeio.produtos")).rows[0].n, 3);
  assert.equal(await queryBoolean(users.admin, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "verified");
  assert.equal(await queryBoolean(users.admin, sessions.first,
    "select enpulse_bombeio.admin_autorizado() as allowed"), false);
  assert.equal(await queryBoolean(users.admin, sessions.first,
    "select enpulse_bombeio.admin_autorizado() as allowed", "aal2"), true);
  assert.equal(await queryBoolean(users.conflict, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321') as result"), "forbidden");
  await as(users.operator, sessions.first,
    "select enpulse_bombeio.revogar_codigo_interno()");
  assert.equal(await queryBoolean(users.operator, sessions.first, verified), false);
  await as(users.operator, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321')");
  await db.exec(`update enpulse_bombeio.sessoes_codigo_interno
    set expira_em=now()-interval '1 second'
    where user_id='${users.operator}'`);
  assert.equal(await queryBoolean(users.operator, sessions.first, verified), false);
  await as(users.operator, sessions.first,
    "select enpulse_bombeio.verificar_codigo_interno('654321')");
  assert.equal((await db.query("select enpulse_bombeio.configurar_codigo_interno('123789') as version")).rows[0].version, 3);
  assert.equal(await queryBoolean(users.operator, sessions.first, verified), false,
    "rotação invalida sessões anteriores");
  assert.equal(await queryBoolean(users.admin, sessions.first,
    "select enpulse_bombeio.admin_autorizado() as allowed", "aal2"), false);
  console.log("Código interno: RLS, sessão, bloqueio, MFA, revogação e rotação verificados.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
