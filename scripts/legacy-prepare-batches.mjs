#!/usr/bin/env node
/** Prepara lotes locais de até 100 linhas, sem conexão de rede ou escrita no banco. */
import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { reconcileLegacy } from "./legacy-reconcile.mjs";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));
const fields = [
  "id", "criado_em", "data_pedido", "hora_envio_local", "dentro_prazo",
  "cnpj", "gas_a_bombeio", "gas_a_previsao_venda", "s500_a_bombeio",
  "s500_a_previsao_venda", "s10_a_bombeio", "s10_a_previsao_venda",
  "status", "origem",
];

function outsideRepository(path) {
  const rel = relative(root, path);
  if (!rel || (!rel.startsWith("..") && !isAbsolute(rel))) {
    throw new Error("Arquivos de exportação e lotes devem ficar fora do repositório");
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== "--legacy" || args[2] !== "--out-dir") {
    throw new Error("Uso: node scripts/legacy-prepare-batches.mjs --legacy origem.json --out-dir pasta-externa");
  }
  const sourceFile = resolve(args[1]);
  const outDir = resolve(args[3]);
  outsideRepository(sourceFile);
  outsideRepository(outDir);
  outsideRepository(await realpath(sourceFile));
  const sourceText = await readFile(sourceFile, "utf8");
  let raw;
  try { raw = JSON.parse(sourceText); }
  catch { throw new Error("Arquivo JSON inválido"); }
  reconcileLegacy({ legacy: raw });
  await mkdir(outDir, { recursive: true });
  outsideRepository(await realpath(outDir));
  const manifest = { total_linhas: raw.length, lotes: [] };
  for (let start = 0, index = 1; start < raw.length; start += 100, index++) {
    const rows = raw.slice(start, start + 100).map((row) =>
      Object.fromEntries(fields.map((field) => [field, field === "id"
        ? String(row.id) : row[field]])));
    const content = `${JSON.stringify(rows, null, 2)}\n`;
    const name = `lote-${String(index).padStart(4, "0")}.json`;
    await writeFile(resolve(outDir, name), content, { flag: "wx" });
    manifest.lotes.push({ arquivo: name, linhas: rows.length,
      primeiro_id: String(rows[0].id), ultimo_id: String(rows.at(-1).id),
      sha256: createHash("sha256").update(content).digest("hex") });
  }
  await writeFile(resolve(outDir, "manifesto.json"),
    `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx" });
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
