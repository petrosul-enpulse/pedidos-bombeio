export type DataAlvoProgramada = { dataAlvo: string; bombeios: number | null };

export type ProgramacaoAtual = {
  id: string;
  baseId: string;
  dataEnvio: string;
  janelaInicio: string;
  janelaFim: string;
  fuso: string;
  modoVolume: "por_data" | "total_periodo";
  estado: "publicada" | "cancelada";
  datas: DataAlvoProgramada[];
  agora: string;
  abreEm: string;
  fechaEm: string;
  situacao: "agendada" | "aberta" | "encerrada";
  dataOperacional?: string;
  origem?: "manual" | "automatica";
  proximaData?: string;
  proximaAbertura?: string;
  liberarProximoAposCorte?: boolean;
};

export function dataLegivel(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "long", year: "numeric", timeZone: "UTC",
  }).format(date);
}

export function dataCurta(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("pt-BR", {
    weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC",
  }).format(date);
}

export function horarioLegivel(value: string | undefined, fuso = "America/Sao_Paulo") {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: fuso,
  }).format(date);
}

export async function consultarProgramacao(baseId: string, signal?: AbortSignal): Promise<ProgramacaoAtual | null> {
  const response = await fetch(`/api/v1/programacoes/atual?baseId=${encodeURIComponent(baseId)}`, {
    cache: "no-store", signal,
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "mensagem" in body &&
      typeof body.mensagem === "string" ? body.mensagem : "Não foi possível consultar a programação.";
    throw new Error(message);
  }
  if (!body || typeof body !== "object" || !("programacao" in body)) throw new Error("Resposta de programação inválida.");
  return (body as { programacao: ProgramacaoAtual | null }).programacao;
}
