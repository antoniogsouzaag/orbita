import type { WorkflowFailure } from "@/lib/workflow-failures";

type AlertRow = Pick<WorkflowFailure, "alert">;

const labels = {
  linked: "Alerta vinculado",
  unlinked: "Sem alerta vinculado",
  history: "Só no histórico consultado",
} satisfies Record<AlertRow["alert"], string>;

export function AlertStatus({ alert }: AlertRow) {
  return (
    <span className={`block text-[11.5px] ${alert === "unlinked" ? "text-amber-800 dark:text-amber-300" : "text-muted"}`}>
      {labels[alert]}
    </span>
  );
}

/** A lista já está deduplicada. O histórico local fora da consulta não vira ausência de alerta. */
export function ExecutionAlerts({ rows }: { rows: readonly AlertRow[] }) {
  const linked = rows.filter(row => row.alert === "linked").length;
  const unlinked = rows.filter(row => row.alert === "unlinked").length;
  if (!linked && !unlinked) return null;
  return (
    <details className="card px-4 py-3 text-[12.5px]">
      <summary className="cursor-pointer font-medium">
        Alertas das falhas na amostra do n8n
        <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-normal tabular-nums">
          <span>{linked} com alerta vinculado</span>
          <span className={unlinked ? "text-amber-800 dark:text-amber-300" : undefined}>{unlinked} sem alerta vinculado</span>
        </span>
      </summary>
      <p className="mt-2 max-w-prose text-muted">
        A Órbita compara o endereço de cada execução do n8n com os alertas recebidos.
        A contagem inclui falhas pendentes e resolvidas. Registros que aparecem só no histórico ficam de fora.
        Um alerta pode ter chegado por outro caminho. Confira a execução antes de repetir uma ação.
      </p>
    </details>
  );
}
