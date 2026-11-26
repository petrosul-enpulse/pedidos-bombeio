import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  admin: "11111111-1111-4111-8111-111111111111",
  gestor: "22222222-2222-4222-8222-222222222222",
  clientA: "33333333-3333-4333-8333-333333333333",
  clientB: "44444444-4444-4444-8444-444444444444",
};

async function as(user, sql, aal = "aal1") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'; set request.jwt.claims = '{"aal":"${aal}"}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
}

function plusDays(day, count) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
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
  ]) await db.exec(await readFile(new URL(file, migrationDir), "utf8"));

  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${users.admin}','admin@example.test',now()),
      ('${users.gestor}','gestor@example.test',now()),
      ('${users.clientA}','cliente-a@example.test',now()),
      ('${users.clientB}','cliente-b@example.test',now());
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel) values
      ('${users.admin}','admin@example.test','administrador'),
      ('${users.gestor}','gestor@example.test','gestor');
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Cliente A'),('22222222000191','Cliente B');
    insert into enpulse_bombeio.bases(codigo,nome,fuso) values
      ('OUTRA','Outra base','America/Sao_Paulo');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select '${users.gestor}',id from enpulse_bombeio.bases where codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.clientA}',id,'cliente-a@example.test'
        from enpulse_bombeio.clientes where razao_social='Cliente A';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.clientB}',id,'cliente-b@example.test'
        from enpulse_bombeio.clientes where razao_social='Cliente B';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      join enpulse_bombeio.bases b on
        (c.razao_social='Cliente A' and b.codigo='PAULINIA') or
        (c.razao_social='Cliente B' and b.codigo='OUTRA');
  `);
  const { rows: [ids] } = await db.query(`select
    (select id from enpulse_bombeio.bases where codigo='PAULINIA') as base_a,
    (select id from enpulse_bombeio.bases where codigo='OUTRA') as base_b`);
  const { rows: [clock] } = await db.query(`select
    (clock_timestamp() at time zone 'America/Sao_Paulo')::date::text as hoje`);
  const weekday = new Date(`${clock.hoje}T12:00:00Z`).getUTCDay();
  const friday = plusDays(clock.hoje, ((5 - weekday + 7) % 7) + 7);
  const saturday = plusDays(friday, 1);
  const sunday = plusDays(friday, 2);
  const monday = plusDays(friday, 3);
  const futureRule = plusDays(clock.hoje, 1);

  const timeTests = await db.query(`select
    enpulse_bombeio.programacao_situacao('2026-01-05','08:00','12:00',
      'America/Sao_Paulo','2026-01-05T10:59:59Z') as antes,
    enpulse_bombeio.programacao_situacao('2026-01-05','08:00','12:00',
      'America/Sao_Paulo','2026-01-05T11:00:00Z') as inicio,
    enpulse_bombeio.programacao_situacao('2026-01-05','08:00','12:00',
      'America/Sao_Paulo','2026-01-05T15:00:00Z') as corte`);
  assert.deepEqual(timeTests.rows[0],
    { antes: "agendada", inicio: "aberta", corte: "encerrada" });

  const changeRule = `select enpulse_bombeio.admin_configurar_janela(
    '${ids.base_a}','${futureRule}','09:00','11:00') as regra`;
  await assert.rejects(() => as(users.admin, changeRule), /não autorizada/i,
    "MFA é obrigatório para alterar a janela");
  await assert.rejects(() => as(users.gestor, changeRule, "aal2"), /não autorizada/i,
    "gestor não altera regra da base");
  const { rows: [rule] } = await as(users.admin, changeRule, "aal2");
  assert.equal(rule.regra.horarioInicio, "09:00:00");
  const { rows: [ruleRetry] } = await as(users.admin, changeRule, "aal2");
  assert.equal(ruleRetry.regra.id, rule.regra.id, "mesma regra é idempotente");
  await assert.rejects(() => as(users.admin,
    `select enpulse_bombeio.admin_configurar_janela('${ids.base_a}',
      '${futureRule}','08:00','12:00')`, "aal2"), /Já existe regra diferente/i);

  const targets = JSON.stringify([
    { dataAlvo: saturday, bombeios: 1 },
    { dataAlvo: sunday, bombeios: 1 },
    { dataAlvo: monday, bombeios: 1 },
  ]);
  const publish = (userMode = "por_data", dates = targets) =>
    `select enpulse_bombeio.publicar_programacao('${ids.base_a}',
      '${friday}','${userMode}','${dates}'::jsonb) as programacao`;
  await assert.rejects(() => as(users.clientA, publish()), /não autorizada/i,
    "cliente não publica programação");
  await assert.rejects(() => as(users.gestor,
    publish("por_data", JSON.stringify([{ dataAlvo: plusDays(friday, 4), bombeios: 1 }]))),
    /fora do horizonte/i);
  const { rows: [published] } = await as(users.gestor, publish());
  assert.equal(published.programacao.janelaInicio, "09:00:00");
  assert.equal(published.programacao.janelaFim, "11:00:00");
  assert.equal(published.programacao.datas.length, 3);
  const { rows: [retry] } = await as(users.gestor, publish());
  assert.equal(retry.programacao.id, published.programacao.id,
    "retry não duplica programação");
  await assert.rejects(() => as(users.gestor, publish("total_periodo")),
    /já publicada/i, "modo diferente exige revisão, não sobrescreve publicação");

  const { rows: visible } = await as(users.clientA,
    `select id from enpulse_bombeio.programacoes where id='${published.programacao.id}'`);
  const { rows: hidden } = await as(users.clientB,
    `select id from enpulse_bombeio.programacoes where id='${published.programacao.id}'`);
  assert.equal(visible.length, 1);
  assert.equal(hidden.length, 0, "cliente de outra base não lê programação");
  await assert.rejects(() => as(users.clientB,
    `select enpulse_bombeio.programacao_atual('${ids.base_a}')`),
    /não autorizada/i, "RPC também nega a outra base");
  await assert.rejects(() => as(users.clientA,
    `insert into enpulse_bombeio.programacoes
      (base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
        modo_volume,payload_hash,publicado_por)
      values ('${ids.base_a}','${friday}','${rule.regra.id}',
        '08:00','12:00','America/Sao_Paulo','por_data','x','${users.clientA}')`),
    /permission denied/i, "cliente não escreve tabelas de programação");
  console.log("Programação, janela, papéis e RLS verificados localmente.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
