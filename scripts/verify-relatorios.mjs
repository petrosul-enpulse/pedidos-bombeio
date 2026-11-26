import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  admin: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  operator: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  client: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  outside: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

async function as(user, aal, sql) {
  await db.exec(`set role authenticated;
    set request.jwt.claim.sub = '${user}';
    set request.jwt.claims = '{"aal":"${aal}"}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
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
  `);
  for (const file of [
    "20261118000001_enpulse_bombeio_namespace.sql",
    "20261118000002_enpulse_bombeio_core.sql",
    "20261118000003_criar_pedido.sql",
    "20261118000004_operacao.sql",
    "20261118000005_exportacao.sql",
    "20261118000006_notificacoes.sql",
    "20261126000001_credenciamento.sql",
    "20261126000002_programacoes.sql",
    "20261126000003_pedidos_programados.sql",
    "20261126000004_operacao_dados_e_marcos.sql",
    "20261126000005_relatorios.sql",
    "20261126000006_importacao_legado.sql",
  ]) {
    await db.exec(await readFile(new URL(file, migrationDir), "utf8"));
  }
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${users.admin}','admin@example.test',now()),
      ('${users.operator}','operador@example.test',now()),
      ('${users.client}','cliente@example.test',now()),
      ('${users.outside}','fora@example.test',now());
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.admin}','admin@example.test','administrador'),
        ('${users.operator}','operador@example.test','operador'),
        ('${users.outside}','fora@example.test','leitura');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select '${users.operator}', id from enpulse_bombeio.bases
      where codigo='PAULINIA';
    insert into enpulse_bombeio.bases(codigo,nome)
      values ('OUTRA','Base não atribuída');
    insert into enpulse_bombeio.clientes(cnpj,razao_social)
      values ('11111111000191','Distribuidora A');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.client}', id, 'cliente@example.test'
      from enpulse_bombeio.clientes;
  `);
  const { rows: [base] } = await db.query(`
    select
      (select id from enpulse_bombeio.bases where codigo='PAULINIA') as propria,
      (select id from enpulse_bombeio.bases where codigo='OUTRA') as fora;
  `);
  const call = (baseId, count = 3) => `select enpulse_bombeio.registrar_exportacao_relatorio(
    date '2026-11-01', date '2026-11-26', ${baseId ? `'${baseId}'` : "null"},
    null, false, ${count ?? "null"}, 9) as id`;

  await assert.rejects(() => as(users.client, "aal1", call(base.propria)),
    /não autorizada/i, "cliente não registra exportação interna");
  await assert.rejects(() => as(users.admin, "aal1", call(base.propria)),
    /não autorizada/i, "admin sem MFA não exporta");
  await assert.rejects(() => as(users.operator, "aal1", call(base.fora)),
    /Base não autorizada/i, "base fora do escopo é negada no banco");
  await assert.rejects(() => as(users.outside, "aal1", call(null)),
    /Base não autorizada/i, "integrante sem base não exporta tudo");
  await assert.rejects(() => as(users.operator, "aal1", call(base.propria, null)),
    /inválidos/i, "contagem nula é rejeitada");
  await assert.rejects(() => as(users.operator, "aal1", `select
    enpulse_bombeio.registrar_exportacao_relatorio(
      date '2026-11-01', date '2026-12-02', '${base.propria}',
      null, false, 3, 9)`), /inválidos/i, "período longo é rejeitado");

  const { rows: [audit] } = await as(users.operator, "aal1", call(base.propria));
  assert.ok(audit.id, "exportação autorizada gera id de auditoria");
  const operatorRead = await as(users.operator, "aal1",
    "select id from enpulse_bombeio.exportacoes_relatorios");
  assert.equal(operatorRead.rows.length, 0,
    "trilha de exportação não fica aberta ao operador");
  const adminRead = await as(users.admin, "aal2", `select ator_id, base_id,
    quantidade_pedidos, quantidade_itens from enpulse_bombeio.exportacoes_relatorios`);
  assert.deepEqual(adminRead.rows, [{
    ator_id: users.operator, base_id: base.propria,
    quantidade_pedidos: 3, quantidade_itens: 9,
  }], "admin com MFA vê filtros, ator e contagens da auditoria");
  await assert.rejects(() => as(users.client, "aal1",
    `insert into enpulse_bombeio.exportacoes_relatorios
      (ator_id,inicio,fim,incluir_substituidos,quantidade_pedidos,quantidade_itens)
      values ('${users.client}','2026-11-01','2026-11-02',false,0,0)`),
    /permission denied/i, "cliente não grava auditoria diretamente");

  console.log("Relatórios: migração, autorização por base e auditoria verificados localmente.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
