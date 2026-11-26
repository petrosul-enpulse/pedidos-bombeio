import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  client: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  foreign: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  operator: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
};

async function as(user, sql) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}';
    set request.jwt.claims = '{"aal":"aal1"}';`);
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
  ]) {
    await db.exec(await readFile(new URL(file, migrationDir), "utf8"));
  }
  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${users.client}','cliente@example.test',now()),
      ('${users.foreign}','outro@example.test',now()),
      ('${users.operator}','operador@example.test',now());
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Distribuidora A'),
      ('22222222000191','Distribuidora B');
    update enpulse_bombeio.bases set fuso='UTC' where codigo='PAULINIA';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.client}',id,'cliente@example.test'
      from enpulse_bombeio.clientes where razao_social='Distribuidora A';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.foreign}',id,'outro@example.test'
      from enpulse_bombeio.clientes where razao_social='Distribuidora B';
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.operator}','operador@example.test','operador');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select '${users.operator}',id from enpulse_bombeio.bases where codigo='PAULINIA';
  `);
  const { rows: [ids] } = await db.query(`
    select (select id from enpulse_bombeio.clientes
      where razao_social='Distribuidora A') as client_id,
      (select id from enpulse_bombeio.clientes
      where razao_social='Distribuidora B') as foreign_id,
      (select id from enpulse_bombeio.bases where codigo='PAULINIA') as base_id,
      (select r.id from enpulse_bombeio.regras_operacionais r
        join enpulse_bombeio.bases b on b.id=r.base_id
        where b.codigo='PAULINIA' order by r.vigencia_desde desc limit 1) as rule_id;
  `);
  await db.exec(`
    insert into enpulse_bombeio.programacoes
      (base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
        modo_volume,payload_hash,publicado_por)
      values ('${ids.base_id}',current_date,'${ids.rule_id}',
        '00:00','23:59:59','UTC','por_data','teste',
        '${users.operator}');
    insert into enpulse_bombeio.programacao_datas(programacao_id,data_alvo,bombeios)
      select id,current_date+1,1 from enpulse_bombeio.programacoes
      where base_id='${ids.base_id}' and data_envio=current_date;
  `);
  const { rows: [program] } = await db.query(`
    select p.id, to_char(pd.data_alvo,'YYYY-MM-DD') as data_alvo
    from enpulse_bombeio.programacoes p
    join enpulse_bombeio.programacao_datas pd on pd.programacao_id=p.id
    where p.base_id='${ids.base_id}'`);

  const lines = [
    { produto_codigo: "GAS_A", data_alvo: program.data_alvo,
      volume_solicitado: "10.000", previsao_saida: null,
      justificativa_saida_extraordinaria: null },
    { produto_codigo: "S500_A", data_alvo: program.data_alvo,
      volume_solicitado: "0", previsao_saida: "0",
      justificativa_saida_extraordinaria: null },
    { produto_codigo: "S10_A", data_alvo: program.data_alvo,
      volume_solicitado: "0", previsao_saida: null,
      justificativa_saida_extraordinaria: null },
  ];
  const payload = (items) => JSON.stringify(items).replaceAll("'", "''");
  const key1 = "11111111-1111-4111-8111-111111111111";
  const key2 = "22222222-2222-4222-8222-222222222222";
  const call = (key, items, previous = null, client = ids.client_id) =>
    `select enpulse_bombeio.criar_pedido_programado('${program.id}',
      '${client}','${key}','${payload(items)}'::jsonb,
      ${previous ? `'${previous}'` : "null"}) as pedido`;

  await assert.rejects(() => as(users.foreign, call(key1, lines)), /não autorizado/i,
    "cliente B não envia pela empresa A");
  const { rows: [first] } = await as(users.client, call(key1, lines));
  const { rows: [retry] } = await as(users.client, call(key1, lines));
  assert.equal(first.pedido.id, retry.pedido.id,
    "retry da mesma tentativa conserva o protocolo");
  await db.exec(`update enpulse_bombeio.produtos set ativo=false
    where codigo='S500_A'`);
  const { rows: [retryAfterCatalogChange] } = await as(users.client,
    call(key1, lines));
  assert.equal(retryAfterCatalogChange.pedido.id, first.pedido.id,
    "retry conserva protocolo mesmo se o catálogo mudar depois do envio");
  await db.exec(`update enpulse_bombeio.produtos set ativo=true
    where codigo='S500_A'`);
  assert.equal(first.pedido.modo_volume, "por_data");
  await assert.rejects(() => as(users.client,
    call(key1, [{ ...lines[0], volume_solicitado: "11" }, ...lines.slice(1)])),
    /idempotência reutilizada/i);
  const { rows: [saved] } = await db.query(`
    select count(*)::int as total,
      count(previsao_saida)::int as previsoes_informadas,
      count(*) filter (where previsao_saida=0)::int as previsoes_zero
    from enpulse_bombeio.pedido_itens_programados
    where pedido_id='${first.pedido.id}'`);
  assert.deepEqual(saved, { total: 3, previsoes_informadas: 1, previsoes_zero: 1 },
    "NULL é diferente de previsão explicitamente zero");
  const { rows: [aggregate] } = await db.query(`
    select previsao_venda_d1 from enpulse_bombeio.pedido_itens
    where pedido_id='${first.pedido.id}' and produto_codigo='GAS_A'`);
  assert.equal(aggregate.previsao_venda_d1, null,
    "agregado legado não inventa previsão ausente");
  const foreignRead = await as(users.foreign,
    `select id from enpulse_bombeio.pedido_itens_programados
      where pedido_id='${first.pedido.id}'`);
  assert.equal(foreignRead.rows.length, 0, "RLS esconde itens de outra empresa");
  const internalRead = await as(users.operator,
    `select id from enpulse_bombeio.pedido_itens_programados
      where pedido_id='${first.pedido.id}'`);
  assert.equal(internalRead.rows.length, 3,
    "integrante da base consulta os itens para análise");
  await assert.rejects(() => as(users.client,
    `update enpulse_bombeio.pedido_itens_programados
      set volume_solicitado=999 where pedido_id='${first.pedido.id}'`),
    /permission denied/i, "cliente não altera pedido persistido diretamente");
  await assert.rejects(() => as(users.client,
    call(key2, lines)), /pedido vigente/i,
    "segundo envio sem reenvio deliberado não duplica pedido");

  const { rows: [resend] } = await as(users.client,
    call(key2, [{ ...lines[0], volume_solicitado: "12" }, ...lines.slice(1)],
      first.pedido.id));
  assert.notEqual(resend.pedido.id, first.pedido.id);
  const { rows: [original] } = await db.query(`
    select status from enpulse_bombeio.pedidos where id='${first.pedido.id}'`);
  assert.equal(original.status, "substituido", "reenvio preserva versão anterior");
  const { rows: [resendRetry] } = await as(users.client,
    call(key2, [{ ...lines[0], volume_solicitado: "12" }, ...lines.slice(1)],
      first.pedido.id));
  assert.equal(resendRetry.pedido.id, resend.pedido.id);

  await db.exec(`update enpulse_bombeio.programacoes
    set janela_fim='00:00:01' where id='${program.id}'`);
  const { rows: [retryAfterClose] } = await as(users.client,
    call(key2, [{ ...lines[0], volume_solicitado: "12" }, ...lines.slice(1)],
      first.pedido.id));
  assert.equal(retryAfterClose.pedido.id, resend.pedido.id,
    "retry conserva protocolo mesmo após o corte");
  await assert.rejects(() => as(users.client,
    call("33333333-3333-4333-8333-333333333333", lines,
      resend.pedido.id)), /Janela de envio encerrada/i,
    "novo reenvio depois do corte é bloqueado");

  await db.exec(`update enpulse_bombeio.programacoes
    set janela_fim='23:59:59' where id='${program.id}'`);
  await as(users.operator, `select enpulse_bombeio.assumir_pedido(
    '${resend.pedido.id}',1)`);
  await assert.rejects(() => as(users.client,
    call("44444444-4444-4444-8444-444444444444", lines,
      resend.pedido.id)), /já está em análise/i,
    "reenvio durante análise espera regra operacional explícita");

  await db.exec(`
    insert into enpulse_bombeio.bases(codigo,nome,fuso)
      values ('TESTE_TOTAL','Base de teste','UTC');
    insert into enpulse_bombeio.regras_operacionais
      (base_id,vigencia_desde,horario_inicio,horario_corte)
      select id,date '2020-01-01','00:00','23:59:59'
      from enpulse_bombeio.bases where codigo='TESTE_TOTAL';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select '${ids.client_id}',id from enpulse_bombeio.bases
      where codigo='TESTE_TOTAL';
    insert into enpulse_bombeio.programacoes
      (base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
        modo_volume,payload_hash,publicado_por)
      select b.id,current_date,r.id,'00:00','23:59:59','UTC',
        'total_periodo','teste-total','${users.operator}'
      from enpulse_bombeio.bases b
      join enpulse_bombeio.regras_operacionais r on r.base_id=b.id
      where b.codigo='TESTE_TOTAL';
    insert into enpulse_bombeio.programacao_datas
      (programacao_id,data_alvo,bombeios)
      select id,current_date+1,1 from enpulse_bombeio.programacoes
      where base_id=(select id from enpulse_bombeio.bases
        where codigo='TESTE_TOTAL');
    insert into enpulse_bombeio.programacao_datas
      (programacao_id,data_alvo,bombeios)
      select id,current_date+2,1 from enpulse_bombeio.programacoes
      where base_id=(select id from enpulse_bombeio.bases
        where codigo='TESTE_TOTAL');
  `);
  const { rows: [totalProgram] } = await db.query(`
    select id from enpulse_bombeio.programacoes
    where base_id=(select id from enpulse_bombeio.bases
      where codigo='TESTE_TOTAL')`);
  const periodLines = lines.map((line) => ({ ...line, data_alvo: null }));
  const totalCall = (items, key) => `select enpulse_bombeio.criar_pedido_programado(
    '${totalProgram.id}','${ids.client_id}','${key}',
    '${payload(items)}'::jsonb,null) as pedido`;
  await assert.rejects(() => as(users.client,
    totalCall(lines, "55555555-5555-4555-8555-555555555555")),
    /não pode informar data alvo/i,
    "modo total não aceita matriz por data");
  const { rows: [periodOrder] } = await as(users.client,
    totalCall(periodLines, "66666666-6666-4666-8666-666666666666"));
  assert.equal(periodOrder.pedido.modo_volume, "total_periodo");
  const { rows: [periodItems] } = await db.query(`
    select count(*)::int as total from enpulse_bombeio.pedido_itens_programados
    where pedido_id='${periodOrder.pedido.id}' and data_alvo is null`);
  assert.equal(periodItems.total, 3,
    "total do período guarda uma linha por produto sem alocação automática");

  console.log("Pedidos programados, idempotência e RLS verificados localmente.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
