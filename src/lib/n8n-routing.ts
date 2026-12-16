// Lê apenas a referência estática e o tipo do gatilho publicado.
// Não expor configurações, nós, parâmetros, credenciais ou identificadores de destino.
type Trigger = "enabled" | "disabled" | "absent" | "unknown";
export type ErrorRoute = "linked" | "internal" | "unset" | "unseen" | "inactive" | "disabled" | "missing" | "unknown";
type Signal = { active: boolean; trigger: Trigger; target?: string | null; archived: boolean };
type Row = { active: boolean; errorRoute?: ErrorRoute };

export const routeLabels: Record<ErrorRoute, string> = {
  linked: "Destino ativo com gatilho de erro",
  internal: "Gatilho de erro no próprio fluxo",
  unset: "Sem destino direto de erro",
  unseen: "Destino fora do inventário visível",
  inactive: "Destino inativo ou arquivado",
  disabled: "Gatilho de erro desativado",
  missing: "Destino sem gatilho de erro",
  unknown: "Rota de erro por confirmar",
};

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function targetOf(settings: unknown): string | null | undefined {
  if (!object(settings)) return undefined;
  const ref = settings.errorWorkflow;
  if (ref == null || ref === "" || ref === "DEFAULT") return null;
  // O n8n não trata expressões como IDs estáticos.
  return typeof ref === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(ref) ? ref : undefined;
}

function publishedTrigger(w: Record<string, unknown>): Trigger {
  const version = w.activeVersion;
  let nodes: unknown;
  if (object(version)) {
    if (version.workflowId !== w.id || !validText(version.versionId) ||
        (w.activeVersionId !== undefined && version.versionId !== w.activeVersionId)) return "unknown";
    nodes = version.nodes;
  } else if (version === undefined && validText(w.versionId) && w.versionId === w.activeVersionId) {
    nodes = w.nodes;
  }
  if (!Array.isArray(nodes)) return "unknown";
  let disabled = false, enabled = false;
  for (const node of nodes) {
    if (!object(node) || !validText(node.type)) return "unknown";
    if (node.type !== "n8n-nodes-base.errorTrigger") continue;
    if (node.disabled === true) disabled = true;
    else if (node.disabled === false || node.disabled === undefined) enabled = true;
    else return "unknown";
  }
  if (enabled) return "enabled";
  return disabled ? "disabled" : "absent";
}

// O mapa existe apenas durante a leitura de uma instância. IDs de VPS diferentes podem coincidir.
export function errorRouteIndex() {
  const byId = new Map<string, Signal>();
  const ambiguous = new Set<string>();
  return {
    record(w: { id: string; active: boolean } & Record<string, unknown>) {
      if (byId.has(w.id) || !validText(w.id) || (w.isArchived !== undefined && typeof w.isArchived !== "boolean")) {
        ambiguous.add(w.id);
        return;
      }
      byId.set(w.id, {
        active: w.active, archived: w.isArchived === true,
        trigger: w.active ? publishedTrigger(w) : "unknown", target: targetOf(w.settings),
      });
    },
    route(id: string, partial: boolean): ErrorRoute {
      const origin = byId.get(id);
      if (!origin || !origin.active || origin.archived || origin.trigger === "unknown" || ambiguous.has(id) || origin.target === undefined) return "unknown";
      const ref = origin.target ?? id;
      const local = ref === id;
      if (!local && ambiguous.has(ref)) return "unknown";
      const target = local ? origin : byId.get(ref);
      if (!target) return partial ? "unknown" : "unseen";
      if (!target.active || target.archived) return "inactive";
      if (target.trigger === "unknown") return "unknown";
      if (target.trigger === "disabled") return "disabled";
      if (target.trigger === "absent") return origin.target === null ? "unset" : "missing";
      return local ? "internal" : "linked";
    },
  };
}

export function routeSummary(rows: readonly Row[], partial: boolean) {
  const active = rows.filter(w => w.active);
  if (!active.length) return "";
  const counts = { linked: 0, internal: 0, unset: 0, check: 0, unknown: 0 };
  for (const row of active) {
    const status = row.errorRoute ?? "unknown";
    if (status === "linked" || status === "internal" || status === "unset" || status === "unknown") counts[status]++;
    else counts.check++;
  }
  const parts = [
    [counts.linked, "com destino ativo e gatilho"],
    [counts.internal, "com gatilho no próprio fluxo"],
    [counts.unset, "sem destino direto"],
    [counts.check, "com destino a revisar"],
    [counts.unknown, "sem confirmação"],
  ] as const;
  return `Rotas de erro nos fluxos ativos${partial ? " da amostra" : ""} · ${parts.filter(([n]) => n > 0).map(([n, text]) => `${n} ${text}`).join(" · ")}. A configuração não comprova a entrega de avisos.`;
}
