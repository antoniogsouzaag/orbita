import { AlertTriangle, CheckCircle2, CircleDashed, Workflow } from "lucide-react";
import Link from "next/link";
import { Card, PageHeader, SectionLabel } from "@/components/ui/card";
import { BarRows, Big, ColumnBars, Legend, ShareStrip, WidgetShell, dayKey, lastDays } from "@/components/ui/mini-charts";
import { WidgetBoard } from "@/components/ui/widget-board";
import type { WidgetItem } from "@/components/ui/draggable-widget-grid";
import { n8nOverview } from "@/server/ops";
import { routeLabels, routeSummary } from "@/lib/n8n-routing";
import { liveOps } from "@/server/ops-live";
import { VaultBanner } from "@/components/vault/vault-banner";
import { getVaultIndexSafe } from "@/server/vault";
import { workflowFailures } from "@/server/workflow-failures";
import type { WorkflowFailure } from "@/lib/workflow-failures";
import { IncidentResolution } from "@/components/ops/incident-resolution";
import { AlertStatus, ExecutionAlerts } from "@/components/ops/execution-alerts";

export const metadata = { title: "Automações" };

const when = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default async function Page() {
  const [n8n, live] = await Promise.all([n8nOverview(), liveOps()]);
  const notePath = (await getVaultIndexSafe())?.resolve("Automações Ativas") ?? null;
  const sourcesVerified = n8n.configured && n8n.instances.every((instance) => instance.executionsAvailable && !instance.errorsPartial);
  const failures = await workflowFailures(live.events, n8n.instances.flatMap(i => i.errors));

  const workflows = n8n.instances.flatMap((i) => i.workflows);
  const active = workflows.filter((w) => w.active);

  // Falhas por dia (ingestão + API), 14 dias.
  const days = lastDays(14, live.generatedAt);
  const failDays = days.map((d) => ({
    label: d.label,
    segments: [
      { name: "pendentes", tone: "warn" as const, value: failures.pending.filter(e => dayKey(e.createdAt) === d.key).length },
      { name: "resolvidas", tone: "ok" as const, value: failures.resolved.filter(e => dayKey(e.createdAt) === d.key).length },
    ],
  }));
  const failTotal = failures.pending.length;
  const recentFailTotal = failDays.reduce((total, day) => total + day.segments.reduce((sum, segment) => sum + segment.value, 0), 0);
  const inventoryAvailable = n8n.instances.some(instance => instance.workflowsAvailable || instance.workflows.length > 0);

  // Última alteração dos workflows, por mês (6 meses).
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(live.generatedAt);
    d.setDate(1);
    d.setMonth(d.getMonth() - (5 - i));
    return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") };
  });
  const monthKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}`; };
  const updated = months.map((m) => ({
    label: m.label,
    segments: [
      { name: "ativos", tone: "accent" as const, value: active.filter((w) => monthKey(w.updatedAt) === m.key).length },
      { name: "inativos", tone: "idle" as const, value: workflows.filter((w) => !w.active && monthKey(w.updatedAt) === m.key).length },
    ],
  }));

  const tags = [...workflows.flatMap((w) => w.tags).reduce((m, t) => m.set(t, (m.get(t) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 6);

  const renderFailures = (rows: WorkflowFailure[]) => (
    <ul className="space-y-0.5">
      {rows.map((e) => {
        return (
          <li key={e.key} className="flex gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-2">
            {e.resolvedAt ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />}
            <div className="min-w-0 flex-1"><span className="block truncate text-[12.5px] font-medium">{e.name}</span><span className="block truncate text-[11.5px] text-faint">{e.node ? `nó ${e.node} · ` : ""}{e.instance}</span>
              <AlertStatus alert={e.alert} />
              {e.resolvedAt ? <p className="mt-1 wrap-anywhere text-[11.5px] text-muted">Resolvida em {when(e.resolvedAt)} · {e.resolution}</p> : <IncidentResolution id={e.id} executionUrl={e.url} />}
            </div>
            <span className="shrink-0 text-right text-[11px] tabular-nums text-faint">{when(e.createdAt)}{e.url && <a href={e.url} target="_blank" rel="noreferrer" className="block text-accent hover:underline">abrir ↗</a>}</span>
          </li>
        );
      })}
    </ul>
  );

  const panels: Record<string, React.ReactNode> = {
    overview: (
      <WidgetShell title="Workflows" meta={`${n8n.instances.length} instância${n8n.instances.length === 1 ? "" : "s"}`}>
        <Big unit="ativos">{inventoryAvailable ? `${active.length}/${workflows.length}` : "—"}</Big>
        <ShareStrip className="mt-3" label={`${active.length} ativos e ${workflows.length - active.length} inativos`} parts={[{ name: "Ativos", value: active.length, tone: "accent" }, { name: "Inativos", value: workflows.length - active.length, tone: "idle" }]} />
        <Legend className="mt-2" items={[{ name: "ativos", tone: "accent", value: active.length }, { name: "inativos", tone: "idle", value: workflows.length - active.length }]} />
        <BarRows className="mt-auto" label="Workflows ativos por instância" max={Math.max(1, ...n8n.instances.map((i) => i.workflows.length))}
          rows={n8n.instances.map((i) => ({ key: i.name, label: i.name, value: i.workflows.filter((w) => w.active).length, display: i.workflowsAvailable ? `${i.workflows.filter((w) => w.active).length}/${i.workflows.length}` : "erro", tone: i.workflowsAvailable ? "accent" : "err", hint: i.workflowsAvailable ? undefined : i.error }))} />
      </WidgetShell>
    ),
    failures: (
      <WidgetShell title="Falhas pendentes" meta="amostra; inclui antigas">
        <Big tone={failTotal ? "warn" : undefined} unit={failTotal === 1 ? "pendente" : "pendentes"}>{failTotal || sourcesVerified ? failTotal : "—"}</Big>
        <Legend className="mt-2" items={[{ name: "pendentes", tone: "warn" }, { name: "resolvidas", tone: "ok" }]} />
        <ColumnBars className="mt-auto" axis={[days[0].label, "hoje"]} label={`Falhas de workflow por dia na amostra dos últimos 14 dias: ${recentFailTotal}.`} columns={failDays} />
      </WidgetShell>
    ),
    list: (
      <WidgetShell title="Ocorrências" meta={sourcesVerified || failTotal ? `${failTotal} sem resolução` : "Amostra parcial"}>
        <div role="region" aria-label="Falhas pendentes e resolvidas" tabIndex={0} className="-mx-2 min-h-0 flex-1 overflow-y-auto rounded-lg focus-visible:outline-2 focus-visible:outline-accent">
          {failTotal ? (
            <>
              <p className="mb-1 px-2 text-[11.5px] text-muted">Confira a correção antes de registrar a resolução.</p>
              {renderFailures(failures.pending)}
            </>
          ) : (
            <p className="px-2 text-[12.5px] text-muted">
              {sourcesVerified ? "Nenhuma falha pendente nas consultas atuais." : "Nenhuma pendência carregada. A consulta às APIs do n8n está incompleta."}
            </p>
          )}
          {failures.resolved.length > 0 && (
            <details className="mt-3 border-t border-border pt-2">
              <summary className="cursor-pointer px-2 text-[12px] text-muted">Resolvidas · {failures.resolved.length}</summary>
              {renderFailures(failures.resolved)}
            </details>
          )}
        </div>
      </WidgetShell>
    ),
    tags: (
      <WidgetShell title="Etiquetas" meta={`${tags.length ? "mais usadas" : ""}`}>
        {tags.length === 0 ? <p className="text-[12.5px] text-muted">{inventoryAvailable ? "Nenhuma etiqueta nos workflows carregados." : "Etiquetas indisponíveis; inventário não recebido."}</p> : (
          <BarRows className="min-h-0 flex-1 overflow-y-auto pr-1" label="Etiquetas mais usadas nos workflows" rows={tags.map(([t, n]) => ({ key: t, label: t, value: n, display: n }))} />
        )}
      </WidgetShell>
    ),
    updated: (
      <WidgetShell title="Última alteração" meta="workflows por mês">
        <Legend items={[{ name: "ativos", tone: "accent" }, { name: "inativos", tone: "idle" }]} />
        <div className="mt-auto">
          <ColumnBars height={88} label={`Workflows por mês da última alteração, últimos 6 meses.`} columns={updated} />
          <div aria-hidden className="mt-1.5 flex text-[10.5px] capitalize text-faint">{months.map((m) => <span key={m.key} className="flex-1 text-center">{m.label}</span>)}</div>
        </div>
      </WidgetShell>
    ),
  };

  const items: WidgetItem[] = n8n.configured
    ? [
        { id: "overview", size: "wide", label: "Workflows" },
        { id: "failures", size: "sm", label: "Falhas" },
        { id: "list", size: "lg", label: "Falhas recentes" },

        { id: "tags", size: "sm", label: "Etiquetas" },
        { id: "updated", size: "wide", label: "Última alteração" },
      ]
    : [
        { id: "failures", size: "wide", label: "Falhas" },
        { id: "list", size: "wide", label: "Falhas recentes" },
      ];

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 sm:px-6">
      <PageHeader
        icon={<Workflow />}
        title="Automações"
        description={<>Workflows das instâncias n8n conectadas e falhas recebidas. Documentação: <Link className="text-accent hover:underline" href={notePath ? `/vault?p=${encodeURIComponent(notePath)}` : "/vault"}>Automações Ativas</Link> no vault.</>}
      />
      <VaultBanner />

      {!n8n.configured && (
        <Card className="p-5 text-[13px] text-muted">
          Para listar os workflows ao vivo (ativos, inativos e quais não estão documentados no vault), crie uma chave em cada n8n (Settings → n8n API) e defina <code>N8N_INSTANCES</code>. Veja <Link href="/integracoes" className="text-accent hover:underline">Integrações</Link>.
        </Card>
      )}

      {n8n.instances.some((instance) => !instance.workflowsAvailable || instance.workflowsPartial) && <Card className="p-4 text-[13px] text-amber-800 dark:text-amber-300">A consulta de workflows está incompleta em pelo menos uma instância. Os totais representam somente os dados carregados.</Card>}
      {n8n.configured && !sourcesVerified && <Card className="p-4 text-[13px] text-amber-800 dark:text-amber-300">A consulta de falhas está indisponível ou tem mais páginas em pelo menos uma instância. Os registros exibidos são uma amostra. Ainda pode haver outras falhas.</Card>}
      <ExecutionAlerts rows={failures.all} />
      <WidgetBoard storageKey={n8n.configured ? "automacoes" : "automacoes-min"} items={items} panels={panels} />

      {n8n.configured && n8n.instances.map((inst) => (
        <section key={inst.name} className="space-y-3">
          <SectionLabel>n8n · {inst.name}</SectionLabel>
          {inst.error && <Card className="p-4 text-[13px] text-danger">Inventário: {inst.error}</Card>}
          {inst.executionsError && <Card className="p-4 text-[13px] text-danger">Falhas: {inst.executionsError}</Card>}
          {(inst.workflowsAvailable || inst.workflows.length > 0) && (
            <>
              {inst.workflowsPartial && <Card className="p-4 text-[13px] text-amber-800 dark:text-amber-300">A consulta ficou incompleta. Os totais consideram apenas os fluxos carregados.</Card>}
              {inst.workflows.some(w => w.active) && (
                <p className="text-[13px] leading-relaxed text-muted">
                  {routeSummary(inst.workflows, inst.workflowsPartial || !inst.workflowsAvailable)}
                </p>
              )}
              <WorkflowTable url={inst.url} rows={inst.workflows.filter((w) => w.active)} documentationAvailable={n8n.documentationAvailable} />
              {inst.workflows.some((w) => !w.active) && (
                <details className="card group">
                  <summary className="cursor-pointer list-none px-5 py-3 text-[12.5px] text-muted [&::-webkit-details-marker]:hidden">Inativos · {inst.workflows.filter((w) => !w.active).length}<span className="ml-2 text-faint group-open:hidden">mostrar</span></summary>
                  <div className="border-t border-border"><WorkflowTable url={inst.url} rows={inst.workflows.filter((w) => !w.active)} documentationAvailable={n8n.documentationAvailable} bare /></div>
                </details>
              )}
            </>
          )}
        </section>
      ))}
    </div>
  );
}

function WorkflowTable({ url, rows, documentationAvailable, bare = false }: { url: string; rows: Awaited<ReturnType<typeof n8nOverview>>["instances"][number]["workflows"]; documentationAvailable: boolean; bare?: boolean }) {
  const table = (
    <table className="w-full text-[13px]">
      <thead><tr className="border-b border-border text-left text-[11.5px] text-muted"><th className="px-5 py-2.5 font-medium">Workflow</th><th className="hidden px-3 py-2.5 font-medium sm:table-cell">Estado</th><th className="hidden px-3 py-2.5 font-medium sm:table-cell">Vault</th><th className="hidden px-5 py-2.5 text-right font-medium sm:table-cell">Atualizado</th></tr></thead>
      <tbody>
        {[...rows].sort((a, b) => a.name.localeCompare(b.name)).map((w) => (
          <tr key={w.id} className="border-b border-border transition last:border-0 hover:bg-surface-2/60">
            <td className="max-w-0 px-4 py-3 sm:w-1/2 sm:px-5 sm:py-2.5">
              <a href={`${url}/workflow/${encodeURIComponent(w.id)}`} target="_blank" rel="noreferrer" className="block font-medium [overflow-wrap:anywhere] hover:underline">{w.name}</a>
              <span className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-muted sm:hidden">
                <span>{w.active ? "Ativo" : "Inativo"}</span>
                <span>Atualizado em {new Date(w.updatedAt).toLocaleDateString("pt-BR")}</span>
              </span>
              {w.errorRoute && (
                <span className={`mt-1 block text-[12px] leading-snug ${w.errorRoute === "internal" || w.errorRoute === "linked" ? "text-muted" : "text-amber-800 dark:text-amber-300"}`}>
                  {routeLabels[w.errorRoute]}
                </span>
              )}
            </td>
            <td className="hidden px-3 py-2.5 sm:table-cell">{w.active ? <span className="inline-flex items-center gap-1 text-[12px] text-emerald-800 dark:text-emerald-300"><CheckCircle2 className="size-3.5" />ativo</span> : <span className="inline-flex items-center gap-1 text-[12px] text-muted"><CircleDashed className="size-3.5" />inativo</span>}</td>
            <td className="hidden px-3 py-2.5 text-[12px] sm:table-cell">{!documentationAvailable ? <span className="text-muted">indisponível</span> : w.documented ? <span className="text-muted">documentado</span> : w.active ? <span className="text-amber-800 dark:text-amber-300">não documentado</span> : <span className="text-muted">—</span>}</td>
            <td className="hidden px-5 py-2.5 text-right text-[12px] text-muted tabular-nums sm:table-cell">{new Date(w.updatedAt).toLocaleDateString("pt-BR")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return bare ? <div className="overflow-x-auto">{table}</div> : <Card className="overflow-x-auto">{table}</Card>;
}
