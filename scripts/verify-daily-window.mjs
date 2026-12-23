import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrations = new URL("../supabase/migrations/", import.meta.url);
const ids = {
  admin: "11111111-1111-4111-8111-111111111111",
  gestor: "22222222-2222-4222-8222-222222222222",
  cliente: "33333333-3333-4333-8333-333333333333",
  estranho: "44444444-4444-4444-8444-444444444444",
};

async function as(user, sql, aal = "aal1") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'; set request.jwt.claims = '{"aal":"${aal}"}';`);
  try { return await db.query(sql); }
  finally { await db.exec("reset role; reset request.jwt.claim.sub; reset request.jwt.claims;"); }
}

async function main() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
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
    "20261126000007_clientes_produtos.sql",
    "20261218200737_automatic_daily_window.sql",
  ]) await db.exec(await readFile(new URL(file, migrations), "utf8"));

  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${ids.admin}','admin@example.test',now()),
      ('${ids.gestor}','gestor@example.test',now()),
      ('${ids.cliente}','cliente@example.test',now()),
      ('${ids.estranho}','estranho@example.test',now());
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel) values
      ('${ids.admin}','admin@example.test','administrador'),
      ('${ids.gestor}','gestor@example.test','gestor');
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Cliente autorizado'),('22222222000191','Cliente sem acesso');
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${ids.cliente}',id,'cliente@example.test' from enpulse_bombeio.clientes
      where razao_social='Cliente autorizado';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c cross join enpulse_bombeio.bases b
      where c.razao_social='Cliente autorizado' and b.codigo='PAULINIA';
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select '${ids.gestor}',id from enpulse_bombeio.bases where codigo='PAULINIA';
  `);
  await db.exec(`update enpulse_bombeio.usuarios_cliente set papel='leitura' where user_id='${ids.cliente}'`);
  await db.exec(await readFile(new URL("20261219203645_client_users_simplified.sql", migrations), "utf8"));
  await db.exec(await readFile(new URL("20261219204012_client_password_attempt.sql", migrations), "utf8"));
  const { rows: [access] } = await db.query(`select papel from enpulse_bombeio.usuarios_cliente where user_id='${ids.cliente}'`);
  assert.equal(access.papel, "solicitante", "usuário de leitura foi convertido");
  await assert.rejects(() => db.exec(`update enpulse_bombeio.usuarios_cliente set papel='leitura' where user_id='${ids.cliente}'`), /check constraint/i);
  const { rows: [customer] } = await db.query(`select cliente_id from enpulse_bombeio.usuarios_cliente where user_id='${ids.cliente}'`);
  await assert.rejects(() => as(ids.gestor, `select enpulse_bombeio.admin_registrar_tentativa_senha_cliente('${ids.cliente}','${customer.cliente_id}')`), /nao autorizada|não autorizada/i);
  const { rows: [attempt] } = await as(ids.admin,
    `select enpulse_bombeio.admin_registrar_tentativa_senha_cliente('${ids.cliente}','${customer.cliente_id}') as ok`, "aal2");
  assert.equal(attempt.ok, true, "tentativa auditada antes da mudança no Auth");
  const { rows: [context] } = await db.query(`select
    (select id from enpulse_bombeio.bases where codigo='PAULINIA') as base,
    (clock_timestamp() at time zone 'America/Sao_Paulo')::date::text as hoje`);
  const query = `select enpulse_bombeio.programacao_atual('${context.base}') as ciclo`;
  const { rows: [first] } = await as(ids.cliente, query);
  const { rows: [second] } = await as(ids.cliente, query);
  assert.equal(first.ciclo.id, second.ciclo.id, "leituras não duplicam ciclo");
  assert.equal(first.ciclo.origem, "automatica");
  assert.equal(first.ciclo.dataOperacional, context.hoje);
  assert.deepEqual(first.ciclo.datas, [{ dataAlvo: context.hoje, bombeios: null }]);
  await assert.rejects(() => as(ids.estranho, query), /não autorizada/i);

  const { rows: [rule] } = await db.query(`select id from enpulse_bombeio.regras_operacionais
    where base_id='${context.base}' order by vigencia_desde desc limit 1`);
  await db.exec(`insert into enpulse_bombeio.programacoes
    (base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
     modo_volume,payload_hash,publicado_por)
    values ('${context.base}','${context.hoje}','${rule.id}',
      '08:00','12:00','America/Sao_Paulo','por_data','manual-legado','${ids.admin}')`);
  const { rows: [count] } = await db.query(`select count(*)::int as total
    from enpulse_bombeio.programacoes
    where base_id='${context.base}' and data_envio='${context.hoje}'`);
  assert.equal(count.total, 2, "ciclo manual histórico coexiste com o automático");
  const { rows: [third] } = await as(ids.cliente, query);
  assert.equal(third.ciclo.id, first.ciclo.id, "a leitura prefere o automático");

  const nextDay = new Date(`${context.hoje}T12:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const tomorrow = nextDay.toISOString().slice(0, 10);
  const update = `select enpulse_bombeio.admin_configurar_janela_diaria(
    '${context.base}','${tomorrow}','08:00','12:00',true) as regra`;
  await assert.rejects(() => as(ids.gestor, update, "aal2"), /não autorizada/i);
  const { rows: [saved] } = await as(ids.admin, update, "aal2");
  assert.equal(saved.regra.liberarProximoAposCorte, true);
  const { rows: [retry] } = await as(ids.admin, update, "aal2");
  assert.equal(retry.regra.id, saved.regra.id, "regra idempotente");

  await db.exec(`
    insert into enpulse_bombeio.bases(codigo,nome,fuso)
      values ('TEST_DAY','Base diária de teste','America/Sao_Paulo');
    insert into enpulse_bombeio.regras_operacionais
      (base_id,vigencia_desde,horario_inicio,horario_corte)
      select id,'2020-01-01','00:00','23:59' from enpulse_bombeio.bases
      where codigo='TEST_DAY';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b
      where c.razao_social='Cliente autorizado' and b.codigo='TEST_DAY';
  `);
  const { rows: [orderContext] } = await db.query(`select
    (select id from enpulse_bombeio.bases where codigo='TEST_DAY') as base,
    (select id from enpulse_bombeio.clientes where razao_social='Cliente autorizado') as cliente`);
  const { rows: [open] } = await as(ids.cliente,
    `select enpulse_bombeio.programacao_atual('${orderContext.base}') as ciclo`);
  assert.equal(open.ciclo.situacao, "aberta");
  const { rows: [payload] } = await db.query(`select jsonb_agg(jsonb_build_object(
    'produto_codigo', p.codigo, 'data_alvo', '${context.hoje}',
    'volume_solicitado', case when p.codigo=(select min(codigo) from enpulse_bombeio.produtos where ativo) then '1' else '0' end,
    'previsao_saida', null) order by p.codigo) as itens
    from enpulse_bombeio.produtos p where p.ativo`);
  const submit = `select enpulse_bombeio.criar_pedido_programado(
    '${open.ciclo.id}','${orderContext.cliente}',
    '99999999-9999-4999-8999-999999999999',
    '${JSON.stringify(payload.itens)}'::jsonb) as pedido`;
  await db.exec(await readFile(new URL("20261223000001_parecer_ia.sql", migrations), "utf8"));
  await db.exec(await readFile(new URL("20261224000001_politicas_parecer.sql", migrations), "utf8"));
  await db.exec(`insert into enpulse_bombeio.ia_clientes_piloto values ('${orderContext.cliente}')`);
  const { rows: [created] } = await as(ids.cliente, submit);
  assert.equal((await as(ids.cliente,"select pedido_id from enpulse_bombeio.pareceres_ia")).rows.length,0);
  assert.equal((await as(ids.gestor,"select pedido_id from enpulse_bombeio.pareceres_ia")).rows.length,0);
  await db.exec(`insert into enpulse_bombeio.acessos_base(user_id,base_id) values ('${ids.gestor}','${orderContext.base}')`);
  assert.equal((await as(ids.gestor,"select pedido_id from enpulse_bombeio.pareceres_ia")).rows.length,1);
  await assert.rejects(()=>as(ids.gestor,"select enpulse_bombeio.ia_reservar()"),/permission denied/i);
  const {rows:[{job}]} = await db.query("select enpulse_bombeio.ia_reservar() job");
  assert.equal(job.config.id,1);
  assert.equal(job.id,created.pedido.id);
  assert.equal(job.itens.length,payload.itens.length);
  assert.equal((await db.query("select enpulse_bombeio.ia_reservar() job")).rows[0].job,null);
  assert.equal(created.pedido.data_operacional, context.hoje);
  const { rows: [same] } = await as(ids.cliente, submit);
  assert.equal(same.pedido.id, created.pedido.id, "envio idempotente");
  await assert.rejects(() => as(ids.estranho, submit), /não autorizad/i);

  const now = new Date();
  const zones = ["UTC", "America/Sao_Paulo", "Asia/Tokyo"];
  const zone = zones.find((candidate) => {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: candidate, hour: "2-digit", hourCycle: "h23" }).format(now));
    return hour >= 3 && hour <= 22;
  });
  assert.ok(zone, "um fuso de teste precisa estar entre 03h e 22h");
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  const rolloverDay = `${part("year")}-${part("month")}-${part("day")}`;
  const rolloverTomorrow = new Date(`${rolloverDay}T12:00:00Z`);
  rolloverTomorrow.setUTCDate(rolloverTomorrow.getUTCDate() + 1);
  const cutHour = String(Number(part("hour")) - 1).padStart(2, "0");
  await db.exec(`
    insert into enpulse_bombeio.bases(codigo,nome,fuso)
      values ('TEST_ROLLOVER','Base de passagem','${zone}');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b
      where c.razao_social='Cliente autorizado' and b.codigo='TEST_ROLLOVER';
    insert into enpulse_bombeio.regras_operacionais
      (base_id,vigencia_desde,horario_inicio,horario_corte,liberar_proximo_apos_corte)
      select id,'2020-01-01','00:00','${cutHour}:00',false
      from enpulse_bombeio.bases where codigo='TEST_ROLLOVER';
    insert into enpulse_bombeio.regras_operacionais
      (base_id,vigencia_desde,horario_inicio,horario_corte,liberar_proximo_apos_corte)
      select id,'${rolloverTomorrow.toISOString().slice(0, 10)}','00:00','23:59',true
      from enpulse_bombeio.bases where codigo='TEST_ROLLOVER';
  `);
  const { rows: [rolloverBase] } = await db.query(`select id from enpulse_bombeio.bases where codigo='TEST_ROLLOVER'`);
  const { rows: [rolled] } = await as(ids.cliente,
    `select enpulse_bombeio.programacao_atual('${rolloverBase.id}') as ciclo`);
  assert.equal(rolled.ciclo.dataOperacional, rolloverTomorrow.toISOString().slice(0, 10),
    "após o corte configurado, a data avança");
  assert.equal(rolled.ciclo.situacao, "aberta", "próximo dia imediato aceita pedido");
  console.log("Ciclo diário, coexistência manual, autorização e regra futura verificados.");
  await db.exec(await readFile(new URL("20261224000002_revisao_operacional.sql", migrations), "utf8"));
  await assert.rejects(()=>db.exec(`update enpulse_bombeio.regras_operacionais set liberar_proximo_apos_corte=true`),/próxima abertura/i);
  await db.exec(await readFile(new URL("20261224000003_conciliacao_sete_dias.sql", migrations), "utf8"));
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
