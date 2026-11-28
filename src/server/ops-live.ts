import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { agentActivity, opsDomains, opsEvents, opsHeartbeats, opsStatus } from "@/db/schema";
import { getRawSetting, setRawSetting } from "./security-store";
import type { MonitorTarget } from "./ops";
import { MANUALLY_RESOLVABLE_OPS_EVENTS } from "@/lib/ops-events";
import { reconcileMonitorTargets, reconcileStoredMonitorTargets } from "./monitor-target-replacements";

/* ───────────── Limpeza automática (sem acumular histórico velho) ───────────── */

const DAY = 86_400_000;

/** Apaga o que perdeu valor. Roda no máximo uma vez por dia, embutida na ingestão do n8n. */
let pruneCheckedAt = 0;
export async function pruneOld(force = false) {
  // No VPS o processo é contínuo: evita ler a configuração do banco em toda ingestão.
  if (!force && Date.now() - pruneCheckedAt < DAY) return null;
  pruneCheckedAt = Date.now();
  const last = Number(((await getRawSetting("prune")) as { at?: number } | undefined)?.at ?? 0);
  if (!force && Date.now() - last < DAY) return null;
  const db = await getDb();
  const ago = (d: number) => new Date(Date.now() - d * DAY);
  const r = {
    atividade: (await db.delete(agentActivity).where(lt(agentActivity.createdAt, ago(30))).returning({ id: agentActivity.id })).length,
    eventos: (
      await db
        .delete(opsEvents)
        .where(or(and(isNotNull(opsEvents.resolvedAt), lt(opsEvents.createdAt, ago(90))), and(isNotNull(opsEvents.resolvedAt), eq(opsEvents.kind, "workflow_error"), lt(opsEvents.createdAt, ago(30))), and(eq(opsEvents.severity, "info"), notInArray(opsEvents.kind, ["site_down", "workflow_error", "domain_alert", "monitor_silent", "agente_alerta"]), lt(opsEvents.createdAt, ago(30)))))
        .returning({ id: opsEvents.id })
    ).length,
    enderecos: (await db.delete(opsStatus).where(and(eq(opsStatus.ok, true), lt(opsStatus.checkedAt, ago(90)))).returning({ url: opsStatus.url })).length,
    monitores: 0, // Ausência de batida deve continuar visível; desativação é explícita.
    dominios: (await db.delete(opsDomains).where(and(isNull(opsDomains.expiresAt), isNull(opsDomains.error), lt(opsDomains.checkedAt, ago(90)))).returning({ d: opsDomains.domain })).length,
  };
  await setRawSetting("prune", { at: Date.now() });
  return r;
}

/* ───────────── Ingestão (n8n → Órbita) ───────────── */

const str = z.string().trim().max(2000);
const link = z
  .object({
    url: z.string().url().max(2000),
    nome: str.nullish(),
    name: str.nullish(),
    grupo: str.nullish(),
    group: str.nullish(),
    ok: z.boolean().nullish(),
    status: z.coerce.number().int().min(0).max(999).nullish(),
    statusCode: z.coerce.number().int().min(0).max(999).nullish(),
    erro: str.nullish(),
    error: str.nullish(),
    ms: z.coerce.number().int().min(0).max(600_000).nullish(),
  })
  .transform((l) => {
    const status = l.status ?? l.statusCode ?? 0;
    return { url: l.url, name: l.nome ?? l.name ?? l.url, group: l.grupo ?? l.group ?? null, ok: l.ok ?? (status >= 200 && status < 400), status, error: l.erro ?? l.error ?? null, ms: l.ms ?? null };
  });

const domain = z
  .object({
    dominio: str.nullish(),
    domain: str.nullish(),
    depende: str.nullish(),
    depends: str.nullish(),
    expiracao: str.nullish(),
    dataExpiracao: str.nullish(),
    expiresAt: str.nullish(),
    erro: str.nullish(),
    detalhe: str.nullish(),
    error: str.nullish(),
  })
  .transform((d) => ({ domain: (d.dominio ?? d.domain ?? "").toLowerCase(), depends: d.depende ?? d.depends ?? null, expiresAt: d.expiracao ?? d.dataExpiracao ?? d.expiresAt ?? null, error: d.erro ?? d.detalhe ?? d.error ?? null }))
  .refine((d) => d.domain.length > 0, "domínio vazio");

export const IngestSchema = z.object({
  source: z.string().trim().min(1).max(80),
  label: z.string().trim().max(120).optional(),
  everyMinutes: z.coerce.number().int().min(1).max(60 * 24 * 31).optional(),
  links: z.array(link).max(500).optional(),
  domains: z.array(domain).max(500).optional(),
  workflowError: z
    .object({ workflow: str, workflowId: str.nullish(), node: str.nullish(), message: str, executionUrl: z.string().url().max(2000).nullish() })
    .optional(),
  events: z.array(z.object({ kind: z.string().max(40), severity: z.enum(["info", "warning", "critical"]).default("info"), subject: str, detail: z.record(z.string(), z.unknown()).optional() })).max(50).optional(),
});
export type IngestPayload = z.infer<typeof IngestSchema>;

/** Registra resultados, detecta mudanças de estado e atualiza a batida do monitor. */
export async function ingest(p: IngestPayload) {
  const db = await getDb();
  const now = new Date();
  const counters = { links: 0, domains: 0, events: 0 };

  // Só execuções de monitor (com links ou domínios) contam como batida; alertas avulsos de falha não,
  // senão a fonte "alerta de falhas" apareceria como monitor em silêncio.
  if (p.links || p.domains) {
    await db
      .insert(opsHeartbeats)
      .values({ source: p.source, label: p.label ?? p.source, lastSeen: now, everyMinutes: p.everyMinutes ?? 15 })
      .onConflictDoUpdate({ target: opsHeartbeats.source, set: { lastSeen: now, ...(p.label ? { label: p.label } : {}), ...(p.everyMinutes ? { everyMinutes: p.everyMinutes } : {}) } });
  }

  // Uma leitura e uma escrita para todos os links (antes eram 2 idas ao banco por link a cada execução do monitor).
  const links = [...new Map((p.links ?? []).map(l => [l.url, l])).values()];
  const prevRows = links.length ? await db.select().from(opsStatus).where(inArray(opsStatus.url, links.map(l => l.url))) : [];
  const prevByUrl = new Map(prevRows.map(r => [r.url, r]));
  const statusRows: (typeof opsStatus.$inferInsert)[] = [];
  for (const l of links) {
    const prev = prevByUrl.get(l.url);
    const fails = l.ok ? 0 : (prev?.fails ?? 0) + 1;
    // queda só é confirmada com 2 falhas seguidas (mesmo critério do "ping my links");
    // uma falha isolada aparece como "instável" (ok = true, fails = 1)
    const ok = fails < 2;
    const changed = !prev || prev.ok !== ok;
    const row = {
      url: l.url,
      name: l.name,
      group: l.group,
      ok,
      statusCode: l.status || null,
      error: l.ok ? null : l.error,
      latencyMs: l.ms,
      fails,
      source: p.source,
      checkedAt: now,
      changedAt: changed ? now : prev.changedAt,
    };
    statusRows.push(row);
    if (prev?.ok !== false && !ok) {
      await db.insert(opsEvents).values({ kind: "site_down", severity: "critical", source: p.source, subject: l.name, detail: { url: l.url, status: l.status, error: l.error, group: l.group } });
      counters.events++;
    } else if (prev && !prev.ok && ok) {
      // O nome é apenas apresentação: pode mudar ou ser compartilhado por URLs distintas.
      await db.update(opsEvents).set({ resolvedAt: now }).where(and(eq(opsEvents.kind, "site_down"), isNull(opsEvents.resolvedAt), sql`${opsEvents.detail}->>'url' = ${l.url}`));
      await db.insert(opsEvents).values({ kind: "site_up", severity: "info", source: p.source, subject: l.name, detail: { url: l.url, downSince: prev.changedAt.toISOString() } });
      counters.events++;
    }
    counters.links++;
  }

  if (statusRows.length) {
    const ex = (c: string) => sql.raw(`excluded."${c}"`);
    await db.insert(opsStatus).values(statusRows).onConflictDoUpdate({ target: opsStatus.url, set: {
      name: ex("name"), group: ex("group"), ok: ex("ok"), statusCode: ex("status_code"), error: ex("error"), latencyMs: ex("latency_ms"),
      fails: ex("fails"), source: ex("source"), checkedAt: ex("checked_at"), changedAt: ex("changed_at"),
    } });
  }

  if (p.links?.length) counters.events += await reconcileMonitorTargets(p.source, p.links.map(l => l.url), now);

  for (const d of p.domains ?? []) {
    const expires = d.expiresAt ? new Date(d.expiresAt) : null;
    const row = { domain: d.domain, depends: d.depends, expiresAt: expires && !Number.isNaN(expires.getTime()) ? expires : null, error: d.error, source: p.source, checkedAt: now };
    await db.insert(opsDomains).values(row).onConflictDoUpdate({ target: opsDomains.domain, set: row });
    counters.domains++;
  }

  if (p.workflowError) {
    const e = p.workflowError;
    // A mesma execução reenviada não é outra falha. Execuções distintas continuam visíveis.
    const [existing] = e.executionUrl ? await db.select({ id: opsEvents.id }).from(opsEvents).where(and(
      eq(opsEvents.kind, "workflow_error"), eq(opsEvents.source, p.source),
      sql`${opsEvents.detail}->>'executionUrl' = ${e.executionUrl}`,
    )).limit(1) : [];
    if (!existing) {
      const receiptKey = e.executionUrl ? createHash("sha256").update(JSON.stringify([p.source, e.executionUrl])).digest("hex") : null;
      const inserted = await db.insert(opsEvents).values({ kind: "workflow_error", severity: "warning", source: p.source, subject: e.workflow, receiptKey, detail: { node: e.node, message: e.message, executionUrl: e.executionUrl, workflowId: e.workflowId } })
        .onConflictDoNothing({ target: opsEvents.receiptKey }).returning({ id: opsEvents.id });
      counters.events += inserted.length;
    }
  }
  for (const e of p.events ?? []) {
    await db.insert(opsEvents).values({ kind: e.kind, severity: e.severity, source: p.source, subject: e.subject, detail: e.detail ?? {} });
    counters.events++;
  }
  await pruneOld().catch((e) => console.error("[prune]", e));
  return counters;
}

/* ───────────── Leitura para o painel ───────────── */

export type MonitorHealth = { source: string; label: string; lastSeen: Date; everyMinutes: number; silent: boolean; minutesAgo: number };

export async function liveOps() {
  const db = await getDb();
  const since = new Date(Date.now() - 14 * 86_400_000);
  const [status, recentEvents, pendingEvents, beats, domains] = await Promise.all([
    db.select().from(opsStatus),
    db.select().from(opsEvents).where(and(gte(opsEvents.createdAt, since), ne(opsEvents.kind, "jornal_materia"))).orderBy(desc(opsEvents.createdAt)).limit(80),
    db.select().from(opsEvents).where(and(isNull(opsEvents.resolvedAt), or(eq(opsEvents.severity, "warning"), eq(opsEvents.severity, "critical")))).orderBy(desc(opsEvents.createdAt)).limit(80),
    db.select().from(opsHeartbeats),
    db.select().from(opsDomains),
  ]);
  if (await reconcileStoredMonitorTargets(status, Date.now())) return liveOps();
  const events = [...new Map([...recentEvents, ...pendingEvents].map(event => [event.id, event])).values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const now = Date.now();
  const monitors: MonitorHealth[] = beats.map((b) => {
    const minutesAgo = Math.round((now - b.lastSeen.getTime()) / 60_000);
    return { source: b.source, label: b.label ?? b.source, lastSeen: b.lastSeen, everyMinutes: b.everyMinutes, minutesAgo, silent: minutesAgo > b.everyMinutes * 2.5 + 2 };
  });
  return { generatedAt: now, status, events, monitors, domains: domains.sort((a, b) => (a.expiresAt?.getTime() ?? Infinity) - (b.expiresAt?.getTime() ?? Infinity)) };
}

/** Eventos por dia (fuso de São Paulo) e tipo, sem o limite de linhas da lista. */
export async function opsEventsByDay(days = 14) {
  const db = await getDb();
  const since = new Date(Date.now() - days * DAY);
  const day = sql<string>`to_char(${opsEvents.createdAt} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;
  return db.select({ day, kind: opsEvents.kind, count: sql<number>`count(*)`.mapWith(Number) })
    .from(opsEvents).where(and(gte(opsEvents.createdAt, since), ne(opsEvents.kind, "jornal_materia"))).groupBy(day, opsEvents.kind);
}

/** Alertas, incidentes e resumos que um agente registrou pelo MCP (fonte agente:<id>). */
export async function agentEvents(id: string, limit = 20) {
  const db = await getDb();
  return db.select().from(opsEvents).where(and(eq(opsEvents.source, `agente:${id}`), gte(opsEvents.createdAt, new Date(Date.now() - 30 * DAY)))).orderBy(desc(opsEvents.createdAt)).limit(limit);
}

const norm = (u: string) => u.replace(/\/+$/, "").toLowerCase();

/** Compara a lista canônica do vault com o mesmo recorte exibido no painel. */
export function coherence(
  targets: readonly MonitorTarget[] | null,
  status: readonly Pick<typeof opsStatus.$inferSelect, "url" | "name" | "source" | "checkedAt">[],
  generatedAt: number,
) {
  if (!targets) return null;
  const fresh = status.filter((s) => generatedAt - s.checkedAt.getTime() < 6 * 3_600_000);
  const vault = new Map(targets.map((t) => [norm(t.url), t]));
  const monitored = new Map(fresh.map((s) => [norm(s.url), s]));
  return {
    vaultCount: vault.size,
    monitoredCount: monitored.size,
    notMonitored: [...vault.entries()].filter(([u]) => !monitored.has(u)).map(([, t]) => t),
    notInVault: [...monitored.entries()].filter(([u]) => !vault.has(u)).map(([, s]) => ({ url: s.url, name: s.name, source: s.source })),
  };
}

/* ───────────── Resolução de ocorrências (tela e MCP usam a mesma regra) ───────────── */

/** Encerra uma ocorrência aberta com evidência. Não sobrescreve resolução anterior nem alcança eventos reconciliados pela coleta. */
export async function resolveOpsEvent(id: string, evidence: string, resolvedBy: string) {
  const db = await getDb();
  const now = new Date();
  const rows = await db
    .update(opsEvents)
    .set({ resolvedAt: now, detail: sql`${opsEvents.detail} || ${JSON.stringify({ resolution: evidence, resolvedBy, resolvedAt: now.toISOString() })}::jsonb` })
    .where(and(eq(opsEvents.id, id), isNull(opsEvents.resolvedAt), inArray(opsEvents.kind, [...MANUALLY_RESOLVABLE_OPS_EVENTS])))
    .returning({ id: opsEvents.id });
  return rows.length > 0;
}

/** Ocorrências que esperam resolução, das mais antigas para as mais novas, sem limite de idade. */
export async function openResolvableOpsEvents(limit = 50) {
  const db = await getDb();
  return db.select().from(opsEvents).where(and(isNull(opsEvents.resolvedAt), inArray(opsEvents.kind, [...MANUALLY_RESOLVABLE_OPS_EVENTS]))).orderBy(opsEvents.createdAt).limit(limit);
}
