import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { opsEvents, opsStatus } from "@/db/schema";
import { coherence, IngestSchema, ingest, liveOps } from "@/server/ops-live";

it("compara a cobertura com o horário da leitura e distingue vault indisponível", () => {
  const generatedAt = Date.parse("2026-11-28T15:00:00Z");
  const current = { url: "https://ATUAL.example/", name: "Atual", group: "AG LABS", priority: "P1" };
  const stale = { ...current, url: "https://antigo.example/", name: "Antigo" };
  const extra = { url: "https://fora.example/", name: "Fora", source: "n8n" };
  const status = [
    { url: "https://atual.example", name: "Atual", source: "n8n", checkedAt: new Date(generatedAt) },
    { url: stale.url, name: stale.name, source: "n8n", checkedAt: new Date(generatedAt - 6 * 3_600_000) },
    { ...extra, checkedAt: new Date(generatedAt - 1) },
  ];
  expect(coherence([current, stale], status, generatedAt)).toEqual({
    vaultCount: 2,
    monitoredCount: 2,
    notMonitored: [stale],
    notInVault: [extra],
  });
  expect(coherence(null, status, generatedAt)).toBeNull();
});

const run = (links: object[], extra: object = {}) => ingest(IngestSchema.parse({ source: "n8n-vps03", label: "ping my links", everyMinutes: 15, links, ...extra }));

describe("ingestão de status (n8n → Órbita)", () => {
  beforeAll(async () => {
    const db = await getDb();
    await db.delete(opsEvents);
    await db.delete(opsStatus);
  });

  it("confirma queda só na 2ª falha e registra a volta", async () => {
    const url = "https://barberias.com.br/";
    await run([{ url, nome: "Barberias", grupo: "AG LABS", status: 200 }]);
    let s = (await liveOps()).status.find((x) => x.url === url)!;
    expect(s.ok).toBe(true);

    await run([{ url, nome: "Barberias", status: 0, erro: "timeout" }]);
    s = (await liveOps()).status.find((x) => x.url === url)!;
    expect(s).toMatchObject({ ok: true, fails: 1 });
    expect((await liveOps()).events.filter((e) => e.kind === "site_down")).toHaveLength(0);

    await run([{ url, nome: "Barberias", status: 502 }]);
    const live = await liveOps();
    s = live.status.find((x) => x.url === url)!;
    expect(s).toMatchObject({ ok: false, fails: 2, statusCode: 502 });
    expect(live.events.filter((e) => e.kind === "site_down")).toHaveLength(1);

    await run([{ url, nome: "Barberias", status: 503 }]);
    expect((await liveOps()).events.filter((e) => e.kind === "site_down")).toHaveLength(1); // sem duplicar

    await run([{ url, nome: "Barberias", status: 301 }]);
    const after = await liveOps();
    expect(after.status.find((x) => x.url === url)!.ok).toBe(true);
    expect(after.events.find((e) => e.kind === "site_down")!.resolvedAt).not.toBeNull();
    expect(after.events.filter((e) => e.kind === "site_up")).toHaveLength(1);
  });

  it("resolve somente o endereço recuperado, mesmo com nomes iguais ou alterados", async () => {
    const first = "https://um.monitor-fixture.example/";
    const second = "https://dois.monitor-fixture.example/";
    const links = [first, second].map(url => ({ url, nome: "Mesmo nome", status: 503 }));
    await run(links);
    await run(links);
    await run([{ url: first, nome: "Nome atualizado", status: 503 }]);
    await run([{ url: first, nome: "Nome atualizado", status: 200 }]);
    const events = (await liveOps()).events.filter(event => event.kind === "site_down" && [first, second].includes(String(event.detail.url)));
    expect(events.find(event => event.detail.url === first)?.resolvedAt).not.toBeNull();
    expect(events.find(event => event.detail.url === second)?.resolvedAt).toBeNull();
    expect((await liveOps()).status.find(site => site.url === second)?.ok).toBe(false);
    await run([{ url: second, nome: "Mesmo nome", status: 200 }]);
    expect((await liveOps()).events.find(event => event.kind === "site_down" && event.detail.url === second)?.resolvedAt).not.toBeNull();
  });

  it("registra domínios, falhas de workflow e a batida do monitor", async () => {
    await ingest(IngestSchema.parse({ source: "n8n-vps03-dominios", everyMinutes: 60 * 24 * 3, domains: [{ dominio: "AGLABS.IA.BR", depende: "Institucional", expiracao: "2027-01-10T00:00:00Z" }] }));
    await ingest(IngestSchema.parse({ source: "n8n-vps01-erros", workflowError: { workflow: "Comentários do Instagram", node: "HTTP Request", message: "401" } }));
    const live = await liveOps();
    expect(live.domains[0]).toMatchObject({ domain: "aglabs.ia.br", depends: "Institucional" });
    expect(live.events.some((e) => e.kind === "workflow_error" && e.subject === "Comentários do Instagram")).toBe(true);
    const m = live.monitors.find((x) => x.source === "n8n-vps03")!;
    expect(m).toMatchObject({ label: "ping my links", silent: false });
    // alerta avulso de falha não vira "monitor" (não pode acusar silêncio)
    expect(live.monitors.some((x) => x.source === "n8n-vps01-erros")).toBe(false);
    expect(live.monitors.some((x) => x.source === "n8n-vps03-dominios")).toBe(true);
  });

  it("rejeita payload inválido", () => {
    expect(IngestSchema.safeParse({ source: "", links: [{ url: "nao-e-url" }] }).success).toBe(false);
  });
});

describe("limpeza automática", () => {
  it("deduplica atomicamente entregas concorrentes e reenvios após 24 horas", async () => {
    const payload = IngestSchema.parse({ source: "parallel-fixture", workflowError: { workflow: "Original", message: "falhou", executionUrl: "https://n8n.example/executions/parallel" } });
    const results = await Promise.all([ingest(payload), ingest(payload)]);
    expect(results.reduce((sum, result) => sum + result.events, 0)).toBe(1);
    const db = await getDb();
    const { eq } = await import("drizzle-orm");
    await db.update(opsEvents).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(opsEvents.source, payload.source));
    expect((await ingest({ ...payload, workflowError: { ...payload.workflowError!, workflow: "Renamed" } })).events).toBe(0);
  });
  it("não duplica reenvio da mesma execução de workflow", async () => {
    const payload = IngestSchema.parse({ source: "retry-fixture", workflowError: { workflow: "Retry fixture", message: "falhou", executionUrl: "https://n8n.example/executions/123" } });
    expect((await ingest(payload)).events).toBe(1);
    expect((await ingest(payload)).events).toBe(0);
    expect((await ingest(IngestSchema.parse({ ...payload, workflowError: { ...payload.workflowError, executionUrl: "https://n8n.example/executions/124" } }))).events).toBe(1);
  });

  it("apaga só o que envelheceu e mantém incidentes abertos", async () => {
    const { pruneOld } = await import("@/server/ops-live");
    const db = await getDb();
    const old = new Date(Date.now() - 120 * 86_400_000);
    await db.insert(opsEvents).values([
      { kind: "site_down", severity: "critical", source: "t", subject: "resolvido antigo", createdAt: old, resolvedAt: old },
      { kind: "site_down", severity: "critical", source: "t", subject: "aberto antigo", createdAt: old },
      { kind: "workflow_error", severity: "warning", source: "t", subject: "workflow aberto antigo", createdAt: old },
    ]);
    await db.insert(opsStatus).values({ url: "https://saiu-do-monitor.example/", name: "x", ok: true, source: "t", checkedAt: old, changedAt: old });
    const r = await pruneOld(true);
    expect(r!.eventos).toBeGreaterThanOrEqual(1);
    expect(r!.enderecos).toBe(1);
    const subjects = (await db.select().from(opsEvents)).map((e) => e.subject);
    expect(subjects).toContain("aberto antigo");
    expect(subjects).toContain("workflow aberto antigo");
    expect((await liveOps()).events.some(event => event.subject === "workflow aberto antigo")).toBe(true);
    expect(subjects).not.toContain("resolvido antigo");
    expect(await pruneOld()).toBeNull(); // só uma vez por dia
  });
});
