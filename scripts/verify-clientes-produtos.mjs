import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const users = {
  a: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  b: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  admin: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  manager: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

async function as(user, sql, aal = "aal1") {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}';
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
  ]) await db.exec(await readFile(new URL(file, migrationDir), "utf8"));

  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('${users.a}','a@example.test',now()),
      ('${users.b}','b@example.test',now()),
      ('${users.admin}','admin@example.test',now()),
      ('${users.manager}','manager@example.test',now());
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Cliente A'),('22222222000191','Cliente B');
    update enpulse_bombeio.bases set fuso='UTC' where codigo='PAULINIA';
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.a}',id,'a@example.test' from enpulse_bombeio.clientes
      where razao_social='Cliente A';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id,email)
      select '${users.b}',id,'b@example.test' from enpulse_bombeio.clientes
      where razao_social='Cliente B';
    insert into enpulse_bombeio.usuarios_enpulse(user_id,email,papel)
      values ('${users.admin}','admin@example.test','administrador'),
        ('${users.manager}','manager@example.test','gestor');
    insert into enpulse_bombeio.acessos_base(user_id,base_id)
      select '${users.manager}',id from enpulse_bombeio.bases where codigo='PAULINIA';
  `);
  await db.exec(await readFile(new URL(
    "20261126000007_clientes_produtos.sql", migrationDir), "utf8"));

  const { rows: [ids] } = await db.query(`select
    (select id from enpulse_bombeio.clientes where razao_social='Cliente A') as a,
    (select id from enpulse_bombeio.clientes where razao_social='Cliente B') as b,
    (select id from enpulse_bombeio.bases where codigo='PAULINIA') as base,
    (select id from enpulse_bombeio.produtos where codigo='GAS_A') as gas,
    (select id from enpulse_bombeio.produtos where codigo='S500_A') as s500,
    (select id from enpulse_bombeio.produtos where codigo='S10_A') as s10,
    (select id from enpulse_bombeio.regras_operacionais
      where base_id=(select id from enpulse_bombeio.bases where codigo='PAULINIA')
      order by vigencia_desde desc limit 1) as regra`);
  const { rows: initial } = await db.query(`select cliente_id,count(*)::int as total
    from enpulse_bombeio.clientes_produtos where ativo group by cliente_id order by cliente_id`);
  assert.deepEqual(initial.map((row) => row.total), [3, 3],
    "migração mantém os três produtos ativos dos clientes existentes");
  const { rows: own } = await as(users.a,
    "select cliente_id from enpulse_bombeio.clientes_produtos");
  assert.equal(own.length, 3);
  assert.ok(own.every((row) => row.cliente_id === ids.a),
    "cliente não consulta o escopo de outra distribuidora");
  const { rows: adminAal1 } = await as(users.admin,
    "select cliente_id from enpulse_bombeio.clientes_produtos");
  assert.equal(adminAal1.length, 0);
  const { rows: adminAal2 } = await as(users.admin,
    "select cliente_id from enpulse_bombeio.clientes_produtos", "aal2");
  assert.equal(adminAal2.length, 6);
  await assert.rejects(() => as(users.a,
    `update enpulse_bombeio.clientes_produtos set ativo=false
      where cliente_id='${ids.a}'`), /permission denied/i);
  const configure = (items) => `select enpulse_bombeio.admin_configurar_produtos_cliente(
    '${ids.a}',array[${items.map((id) => `'${id}'`).join(",")}]::uuid[]) as escopo`;
  await assert.rejects(() => as(users.manager, configure([ids.gas]), "aal2"),
    /não autorizada/i);
  await assert.rejects(() => as(users.admin, configure([ids.gas])),
    /não autorizada/i);
  const { rows: [configured] } = await as(users.admin,
    configure([ids.gas]), "aal2");
  assert.deepEqual(configured.escopo.produto_ids, [ids.gas]);
  await as(users.admin, configure([ids.gas]), "aal2");
  const { rows: [audits] } = await db.query(`select count(*)::int as total
    from enpulse_bombeio.eventos_administrativos
    where tipo='produtos_cliente_configurados' and cliente_id='${ids.a}'`);
  assert.equal(audits.total, 1, "retry da configuração não duplica evento");

  await db.exec(`insert into enpulse_bombeio.clientes(cnpj,razao_social)
    values ('33333333000191','Cliente C')`);
  const { rows: [newClient] } = await db.query(`select count(*)::int as total
    from enpulse_bombeio.clientes_produtos cp
    join enpulse_bombeio.clientes c on c.id=cp.cliente_id
    where c.razao_social='Cliente C' and cp.ativo`);
  assert.equal(newClient.total, 3,
    "cliente novo recebe catálogo ativo para administração posterior");

  await db.exec(`
    insert into enpulse_bombeio.programacoes
      (base_id,data_envio,regra_id,janela_inicio,janela_fim,fuso,
       modo_volume,payload_hash,publicado_por)
      values ('${ids.base}',current_date,'${ids.regra}','00:00','23:59:59',
        'UTC','por_data','teste-produtos','${users.admin}');
    insert into enpulse_bombeio.programacao_datas(programacao_id,data_alvo,bombeios)
      select id,current_date+1,1 from enpulse_bombeio.programacoes
      where base_id='${ids.base}';
  `);
  const { rows: [program] } = await db.query(`select p.id,
    to_char(pd.data_alvo,'YYYY-MM-DD') as data_alvo
    from enpulse_bombeio.programacoes p
    join enpulse_bombeio.programacao_datas pd on pd.programacao_id=p.id
    where p.base_id='${ids.base}'`);
  const line = (code, volume = "10.000") => ({
    produto_codigo: code, data_alvo: program.data_alvo,
    volume_solicitado: volume, previsao_saida: null,
    justificativa_saida_extraordinaria: null,
  });
  const payload = (items) => JSON.stringify(items).replaceAll("'", "''");
  const submit = (key, items) => `select enpulse_bombeio.criar_pedido_programado(
    '${program.id}','${ids.a}','${key}','${payload(items)}'::jsonb,null) as pedido`;
  await assert.rejects(() => as(users.a,
    submit("11111111-1111-4111-8111-111111111111",
      [line("GAS_A"), line("S500_A", "0"), line("S10_A", "0")])),
    /todos os produtos/i, "matriz global não substitui a lista autorizada");
  await assert.rejects(() => as(users.a,
    submit("22222222-2222-4222-8222-222222222222", [line("S500_A")])),
    /indisponível/i, "produto não autorizado falha no banco");
  const firstCall = submit("33333333-3333-4333-8333-333333333333",
    [line("GAS_A")]);
  const { rows: [first] } = await as(users.a, firstCall);
  assert.ok(first.pedido.id);
  await as(users.admin, configure([]), "aal2");
  const { rows: [retry] } = await as(users.a, firstCall);
  assert.equal(retry.pedido.id, first.pedido.id,
    "repetição conserva protocolo após revogar o produto");
  console.log("Escopo cliente-produto e pedido programado verificados localmente.");
  await db.close();
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
