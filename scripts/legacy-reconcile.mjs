#!/usr/bin/env node
/**
 * Conferência local e somente leitura dos dados do formulário antigo.
 * Os arquivos de entrada devem ficar fora do repositório; nenhuma credencial é usada.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const VOLUMES = [
  "gas_a_bombeio", "gas_a_previsao_venda",
  "s500_a_bombeio", "s500_a_previsao_venda",
  "s10_a_bombeio", "s10_a_previsao_venda",
];
const STATUSES = new Set([
  "recebido", "em_analise", "ajustado", "confirmado", "recusado",
]);

function idString(value, label) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new Error(`${label}: id numérico fora do intervalo seguro; exporte como texto`);
  }
  const id = String(value ?? "");
  if (!/^[1-9]\d*$/.test(id)) throw new Error(`${label}: id inválido`);
  return id;
}

function quantity(value, label) {
  const raw = String(value ?? "");
  if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(raw)) {
    throw new Error(`${label}: volume inválido`);
  }
  const [whole, fraction = ""] = raw.split(".");
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0") || "0");
}

function decimal(milli) {
  const whole = milli / 1000n;
  const fraction = String(milli % 1000n).padStart(3, "0");
  return `${whole}.${fraction}`;
}

function dateString(value, label) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) {
    throw new Error(`${label}: data inválida`);
  }
  return value;
}

function timestamp(value, label) {
  if (typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value)
    || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label}: timestamp inválido ou sem fuso`);
  }
  return new Date(value).toISOString();
}

function localTime(value, label) {
  if (typeof value !== "string") throw new Error(`${label}: hora inválida`);
  const match = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59
    || Number(match[3]) > 59) throw new Error(`${label}: hora inválida`);
  return `${match[1]}:${match[2]}:${match[3]}.${(match[4] || "").padEnd(6, "0")}`;
}

export function normalizeLegacyRow(row, imported = false) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error("Linha não é um objeto");
  }
  const id = idString(imported ? row.id_antigo : row.id, "Linha");
  const label = `Linha ${id}`;
  if (typeof row.cnpj !== "string" || !/^[A-Z0-9]{12}[0-9]{2}$/.test(row.cnpj)) {
    throw new Error(`${label}: CNPJ inválido`);
  }
  if (typeof row.dentro_prazo !== "boolean") {
    throw new Error(`${label}: dentro_prazo inválido`);
  }
  const status = imported ? row.status_original : row.status;
  if (!STATUSES.has(status)) throw new Error(`${label}: status legado inválido`);
  if (typeof row.origem !== "string" || !row.origem.trim()) {
    throw new Error(`${label}: origem do formulário inválida`);
  }
  const normalized = {
    id,
    cnpj: row.cnpj,
    data_pedido: dateString(row.data_pedido, label),
    criado_em: timestamp(row.criado_em, label),
    hora_envio_local: localTime(row.hora_envio_local, label),
    dentro_prazo: row.dentro_prazo,
    status_original: status,
    origem: row.origem,
  };
  for (const field of VOLUMES) normalized[field] = quantity(row[field], `${label} ${field}`);
  if (imported) {
    if (typeof row.pedido_id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(row.pedido_id)) {
      throw new Error(`${label}: pedido_id ausente`);
    }
    const targetStatus = status === "ajustado" ? "em_analise" : status;
    if (row.status !== targetStatus) throw new Error(`${label}: status de destino incorreto`);
    if (row.origem_sistema !== "legado") throw new Error(`${label}: origem_sistema incorreta`);
  }
  return normalized;
}

function normalizedRows(rows, imported) {
  if (!Array.isArray(rows)) throw new Error("O arquivo deve conter um array JSON");
  const seen = new Set();
  return rows.map((row) => {
    const normalized = normalizeLegacyRow(row, imported);
    if (seen.has(normalized.id)) throw new Error(`Id legado duplicado: ${normalized.id}`);
    seen.add(normalized.id);
    return normalized;
  });
}

function totals(rows) {
  const result = Object.fromEntries(VOLUMES.map((key) => [key, 0n]));
  for (const row of rows) for (const key of VOLUMES) result[key] += row[key];
  return Object.fromEntries(VOLUMES.map((key) => [key, decimal(result[key])]));
}

function effectiveRows(rows) {
  const byDayAndClient = new Map();
  for (const row of rows) {
    const key = `${row.data_pedido}:${row.cnpj}`;
    const previous = byDayAndClient.get(key);
    if (!previous || row.criado_em > previous.criado_em
      || (row.criado_em === previous.criado_em
        && BigInt(row.id) > BigInt(previous.id))) {
      byDayAndClient.set(key, row);
    }
  }
  return [...byDayAndClient.values()];
}

function summary(rows) {
  const active = effectiveRows(rows);
  const statusCounts = {};
  for (const row of rows) {
    statusCounts[row.status_original] = (statusCounts[row.status_original] || 0) + 1;
  }
  return {
    linhas: rows.length,
    clientes_distintos: new Set(rows.map((row) => row.cnpj)).size,
    status: statusCounts,
    volumes_m3: totals(rows),
    ultimos_envios_por_cliente_dia: active.length,
    volumes_ultimos_envios_m3: totals(active),
  };
}

export function reconcileLegacy({ legacy, clients, imported } = {}) {
  const source = normalizedRows(legacy, false);
  const target = imported === undefined ? null : normalizedRows(imported, true);
  const issues = [];
  const clientSet = clients === undefined ? null : new Set();
  if (clients !== undefined) {
    if (!Array.isArray(clients)) throw new Error("Clientes devem ser um array JSON");
    for (const client of clients) {
      const cnpj = typeof client === "string" ? client : client?.cnpj;
      if (typeof cnpj !== "string" || !/^[A-Z0-9]{12}[0-9]{2}$/.test(cnpj)) {
        throw new Error("Arquivo de clientes contém CNPJ inválido");
      }
      clientSet.add(cnpj);
    }
  }
  if (clientSet) {
    for (const row of source) {
      if (!clientSet.has(row.cnpj)) issues.push({ id_antigo: row.id, campo: "cliente_ausente" });
    }
  }
  if (target) {
    const sourceById = new Map(source.map((row) => [row.id, row]));
    const targetById = new Map(target.map((row) => [row.id, row]));
    for (const row of source) {
      const importedRow = targetById.get(row.id);
      if (!importedRow) {
        issues.push({ id_antigo: row.id, campo: "pedido_ausente" });
        continue;
      }
      for (const field of ["cnpj", "data_pedido", "criado_em", "hora_envio_local",
        "dentro_prazo", "status_original", "origem", ...VOLUMES]) {
        if (row[field] !== importedRow[field]) {
          issues.push({ id_antigo: row.id, campo: field });
        }
      }
    }
    for (const row of target) {
      if (!sourceById.has(row.id)) issues.push({ id_antigo: row.id, campo: "pedido_extra" });
    }
  }
  return {
    origem: summary(source),
    destino: target === null ? null : summary(target),
    clientes_conferidos: clientSet !== null,
    destino_conferido: target !== null,
    linhas_destino: target?.length ?? null,
    conciliado: target === null ? null : clientSet !== null && issues.length === 0,
    problemas: issues,
  };
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!["--legacy", "--clients", "--imported", "--report"].includes(flag)
      || !argv[i + 1]) throw new Error(`Argumento inválido: ${flag || "ausente"}`);
    parsed[flag.slice(2)] = argv[i + 1];
  }
  if (!parsed.legacy) throw new Error("Informe --legacy arquivo.json");
  return parsed;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const readJson = async (filename) => {
    const content = await readFile(resolve(filename), "utf8");
    try { return JSON.parse(content); }
    catch { throw new Error("Arquivo JSON inválido"); }
  };
  const report = reconcileLegacy({
    legacy: await readJson(args.legacy),
    clients: args.clients ? await readJson(args.clients) : undefined,
    imported: args.imported ? await readJson(args.imported) : undefined,
  });
  const output = `${JSON.stringify(report, null, 2)}\n`;
  if (args.report) await writeFile(resolve(args.report), output, { flag: "wx" });
  process.stdout.write(output);
  if (report.problemas.length) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
