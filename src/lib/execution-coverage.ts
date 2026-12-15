import type { N8nExecution } from "@/server/ops";

type Receipt = { url: string; linked: boolean; resolved: boolean };
type Coverage = ReadonlyMap<string, Pick<Receipt, "linked" | "resolved">> | null;

/** Duas linhas antigas ou uma resolução avulsa não podem multiplicar a falha. */
export function groupReceipts(rows: Receipt[]) {
  const map = new Map<string, Pick<Receipt, "linked" | "resolved">>();
  for (const row of rows) {
    const prev = map.get(row.url);
    map.set(row.url, { linked: row.linked || !!prev?.linked, resolved: row.resolved || !!prev?.resolved });
  }
  return map;
}

const modes = new Set(["webhook", "trigger", "manual", "retry", "error", "integrated", "cli", "internal", "evaluation"]);
export function executionCoverage(errors: N8nExecution[], receipts: Coverage, now: number) {
  if (!errors.length) return [];
  const rows = [...errors].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const recent = rows.filter(row => {
    const age = now - Date.parse(row.startedAt);
    return age >= 0 && age < 86_400_000;
  });
  const linked = rows.filter(row => receipts?.get(row.url)?.linked).length;
  const limited = rows.slice(0, 10);
  return [
    `Das ${rows.length} falhas retornadas, ${recent.length} iniciadas nas últimas 24h (${recent.filter(row => row.mode === "manual").length} em modo manual). Exibindo ${limited.length} de ${rows.length}.`,
    receipts
      ? `${linked} com alerta vinculado e ${rows.length - linked} sem alerta correspondente pela URL da execução. A ausência de vínculo não comprova falha de entrega.`
      : "Conferência de alertas indisponível. As execuções abaixo vieram do n8n.",
    ...limited.map(row => {
      const receipt = receipts?.get(row.url);
      const mode = row.mode && modes.has(row.mode) ? row.mode : "modo não informado";
      const match = !receipts ? "vínculo não verificado" : receipt?.linked ? "alerta vinculado" : "sem alerta correspondente";
      const name = row.workflowName.replace(/\s+/g, " ").trim().slice(0, 160);
      return `- ${name} · ${row.startedAt} · ${mode} · ${match}${receipt?.resolved ? " · resolvida" : ""} · ${row.url}`;
    }),
  ];
}
