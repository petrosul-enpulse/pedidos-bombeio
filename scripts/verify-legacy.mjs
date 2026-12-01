import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { reconcileLegacy } from "./legacy-reconcile.mjs";

const original = [
  {
    id: "1", criado_em: "2026-11-18T10:00:00Z", data_pedido: "2026-11-18",
    hora_envio_local: "07:00:00", dentro_prazo: true,
    cnpj: "11111111000191", gas_a_bombeio: "10.000",
    gas_a_previsao_venda: "4.000", s500_a_bombeio: "3.250",
    s500_a_previsao_venda: "1.500", s10_a_bombeio: "0.000",
    s10_a_previsao_venda: "0.000", status: "recebido",
    origem: "formulario_web",
  },
  {
    id: "2", criado_em: "2026-11-18T11:00:00Z", data_pedido: "2026-11-18",
    hora_envio_local: "08:00:00", dentro_prazo: true,
    cnpj: "11111111000191", gas_a_bombeio: "12.000",
    gas_a_previsao_venda: "5.000", s500_a_bombeio: "3.250",
    s500_a_previsao_venda: "1.500", s10_a_bombeio: "0.000",
    s10_a_previsao_venda: "0.000", status: "ajustado",
    origem: "formulario_web",
  },
  {
    id: "3", criado_em: "2026-11-18T12:00:00Z", data_pedido: "2026-11-18",
    hora_envio_local: "09:00:00", dentro_prazo: true,
    cnpj: "22222222000191", gas_a_bombeio: "0.000",
    gas_a_previsao_venda: "0.000", s500_a_bombeio: "0.000",
    s500_a_previsao_venda: "0.000", s10_a_bombeio: "7.125",
    s10_a_previsao_venda: "2.000", status: "confirmado",
    origem: "formulario_web",
  },
];

function validateDryRun() {
  const report = reconcileLegacy({
    legacy: original, clients: ["11111111000191", "22222222000191"],
  });
  assert.equal(report.origem.linhas, 3);
  assert.equal(report.origem.ultimos_envios_por_cliente_dia, 2);
  assert.equal(report.origem.volumes_m3.gas_a_bombeio, "22.000");
  assert.equal(report.origem.volumes_ultimos_envios_m3.gas_a_bombeio, "12.000");
  assert.equal(report.problemas.length, 0);
  assert.equal(report.conciliado, null);
  const missing = reconcileLegacy({ legacy: original, clients: ["11111111000191"] });
  assert.deepEqual(missing.problemas, [{ id_antigo: "3", campo: "cliente_ausente" }]);
  assert.throws(() => reconcileLegacy({ legacy: [...original, original[0]] }), /duplicado/);
  assert.throws(() => reconcileLegacy({ legacy: [{ ...original[0], gas_a_bombeio: "-1" }] }), /volume inválido/);
  assert.throws(() => reconcileLegacy({ legacy: [{ ...original[0], id: 9007199254740992 }] }), /seguro/);
}

async function validateBatchPreparation() {
  const directory = await mkdtemp(join(tmpdir(), "enpulse-legacy-test-"));
  try {
    const source = join(directory, "origem.json");
    const clients = join(directory, "clientes.json");
    const batches = join(directory, "lotes");
    const records = Array.from({ length: 101 }, (_, index) => ({
      ...original[0], id: String(index + 1), user_agent: "não importar",
    }));
    await writeFile(source, JSON.stringify(records));
    await writeFile(clients, JSON.stringify(["11111111000191"]));
    const preflight = JSON.parse(execFileSync(process.execPath, [
      fileURLToPath(new URL("./legacy-reconcile.mjs", import.meta.url)),
      "--legacy", source, "--clients", clients,
    ], { encoding: "utf8" }));
    assert.equal(preflight.origem.linhas, 101);
    assert.equal(preflight.problemas.length, 0);
    execFileSync(process.execPath, [
      fileURLToPath(new URL("./legacy-prepare-batches.mjs", import.meta.url)),
      "--legacy", source, "--out-dir", batches,
    ], { encoding: "utf8" });
    const manifest = JSON.parse(await readFile(join(batches, "manifesto.json"), "utf8"));
    assert.equal(manifest.total_linhas, 101);
    assert.deepEqual(manifest.lotes.map((batch) => batch.linhas), [100, 1]);
    const first = JSON.parse(await readFile(join(batches, "lote-0001.json"), "utf8"));
    assert.equal(first.length, 100);
    assert.equal(first[0].user_agent, undefined);
  } finally {
    const target = resolve(directory);
    if (relative(tmpdir(), target).startsWith("..")) throw new Error("Pasta temporária inválida");
    await rm(target, { recursive: true, force: true });
  }
}

async function validateSql() {
  const db = new PGlite();
  const dir = new URL("../supabase/migrations/", import.meta.url);
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text,
      email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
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
  ]) await db.exec(await readFile(new URL(file, dir), "utf8"));

  await db.exec(`
    insert into auth.users(id,email,email_confirmed_at) values
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','a@example.test',now()),
      ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','b@example.test',now());
    insert into enpulse_bombeio.clientes(cnpj,razao_social) values
      ('11111111000191','Cliente A'),('22222222000191','Cliente B');
    insert into enpulse_bombeio.clientes_bases(cliente_id,base_id)
      select c.id,b.id from enpulse_bombeio.clientes c
      cross join enpulse_bombeio.bases b where b.codigo='PAULINIA';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id)
      select 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id
      from enpulse_bombeio.clientes where cnpj='11111111000191';
    insert into enpulse_bombeio.usuarios_cliente(user_id,cliente_id)
      select 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id
      from enpulse_bombeio.clientes where cnpj='22222222000191';
  `);
  const { rows: [ids] } = await db.query(`
    select b.id as base_id, r.id as rule_id from enpulse_bombeio.bases b
    join enpulse_bombeio.regras_operacionais r on r.base_id=b.id
    where b.codigo='PAULINIA' limit 1`);
  async function importRows(rows, role = "service_role", corte = "12:00") {
    await db.exec(`set role ${role}`);
    try {
      return await db.query(`
        select enpulse_bombeio.importar_legado_lote(
          $1, $2::uuid, $3::uuid, $4::time, 'America/Sao_Paulo', $5::jsonb
        ) as resultado`, ["public.pedidos_bombeio", ids.base_id, ids.rule_id,
        corte, JSON.stringify(rows)]);
    } finally { await db.exec("reset role"); }
  }
  await assert.rejects(() => importRows(original, "authenticated"), /permission denied/i);
  const first = await importRows(original);
  assert.deepEqual(first.rows[0].resultado, { importados: 3, ignorados: 0 });
  const retry = await importRows(original);
  assert.deepEqual(retry.rows[0].resultado, { importados: 0, ignorados: 3 });
  await assert.rejects(() => importRows([{ ...original[0], gas_a_bombeio: "11.000" }]), /mudaram/);
  await assert.rejects(() => importRows([original[0]], "service_role", "11:00"), /metadados mudaram/);
  await assert.rejects(() => importRows([{ ...original[0], id: "4", cnpj: "99999999000191" }]), /Cliente não credenciado/);
  await assert.rejects(() => importRows([{ ...original[0], id: "4", gas_a_bombeio: "1.1234" }]), /Volume legado inválido/);
  await assert.rejects(() => importRows([{ ...original[0], id: "4", criado_em: "2026-11-18T10:00:00" }]), /fuso explícito/);
  await assert.rejects(() => importRows([
    { ...original[0], id: "4" },
    { ...original[0], id: "5", cnpj: "99999999000191" },
  ]), /Cliente não credenciado/);
  await assert.rejects(() => importRows([original[0], original[0]]), /duplicada/);
  const { rows: [counts] } = await db.query(`
    select (select count(*)::int from enpulse_bombeio.pedidos) as pedidos,
      (select count(*)::int from enpulse_bombeio.pedido_itens) as itens,
      (select count(*)::int from enpulse_bombeio.migracao_legado) as mapeamentos,
      (select count(*)::int from enpulse_bombeio.pedido_eventos) as eventos`);
  assert.deepEqual(counts, { pedidos: 3, itens: 9, mapeamentos: 3, eventos: 3 });
  const { rows: imported } = await db.query(`
    select m.id_antigo, p.id as pedido_id, p.origem_sistema, p.status,
      p.cliente_id, e.dados->>'status_original' as status_original,
      (select count(*)::int from enpulse_bombeio.pedido_itens i
        where i.pedido_id=p.id) as itens
    from enpulse_bombeio.migracao_legado m
    join enpulse_bombeio.pedidos p on p.id=m.pedido_id
    join enpulse_bombeio.pedido_eventos e on e.pedido_id=p.id
    order by m.id_antigo`);
  assert.equal(imported[1].status, "em_analise");
  assert.equal(imported[1].status_original, "ajustado");
  assert(imported.every((row) => row.origem_sistema === "legado" && row.itens === 3));
  const asClient = async (user) => {
    await db.exec(`set role authenticated;
      set request.jwt.claim.sub='${user}';`);
    try { return await db.query("select id from enpulse_bombeio.pedidos order by id"); }
    finally { await db.exec("reset role; reset request.jwt.claim.sub"); }
  };
  assert.equal((await asClient("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).rows.length, 2);
  assert.equal((await asClient("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).rows.length, 1);

  const runbook = await readFile(new URL("../docs/plataforma/CORTE_LEGADO.md", import.meta.url), "utf8");
  const exportSql = runbook.split("Salve o valor de `historico_importado_json`")[1]
    .match(/```sql\r?\n([\s\S]*?)\r?\n```/)[1];
  const { rows: [exported] } = await db.query(exportSql);
  assert.equal(reconcileLegacy({ legacy: original,
    clients: ["11111111000191", "22222222000191"],
    imported: exported.historico_importado_json }).conciliado, true);
  const mismatch = exported.historico_importado_json.map((row) => ({ ...row }));
  mismatch[0].gas_a_bombeio = "9.000";
  assert.deepEqual(reconcileLegacy({ legacy: original,
    clients: ["11111111000191", "22222222000191"], imported: mismatch }).problemas,
    [{ id_antigo: "1", campo: "gas_a_bombeio" }]);
  await db.close();
}

try {
  validateDryRun();
  await validateBatchPreparation();
  await validateSql();
  console.log("Importação legada: dry-run, idempotência, reconciliação e RLS verificados.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
