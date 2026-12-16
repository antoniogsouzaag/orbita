import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Page from "@/app/(app)/operacao/automacoes/page";

const fixtures = vi.hoisted(() => ({
  failures: vi.fn(),
  overview: vi.fn(),
  time: Date.parse("2026-01-10T12:00:00Z"),
}));
vi.mock("@/server/ops", () => ({ n8nOverview: fixtures.overview }));
vi.mock("@/server/workflow-failures", () => ({ workflowFailures: fixtures.failures }));
vi.mock("@/server/ops-live", () => ({ liveOps: async () => ({ events: [], generatedAt: fixtures.time }) }));
vi.mock("@/server/vault", () => ({ getVaultIndexSafe: async () => null }));
vi.mock("@/components/vault/vault-banner", () => ({ VaultBanner: () => null }));
vi.mock("@/components/ops/incident-resolution", () => ({ IncidentResolution: () => "Registrar resolução" }));
vi.mock("@/components/ui/widget-board", () => ({
  WidgetBoard: ({ panels }: { panels: Record<string, ReactNode> }) => panels.list,
}));

const instance = {
  name: "Exemplo", workflows: [], workflowsAvailable: false, workflowsPartial: false,
  errors: [], executionsAvailable: true, errorsPartial: false,
};

it("mostra vínculos, pendências e histórico na mesma região acessível da lista", async () => {
  const row = { key: "current", name: "Exemplo A", createdAt: new Date(fixtures.time), resolvedAt: null, alert: "unlinked" };
  const past = { ...row, key: "old", name: "Exemplo B", resolvedAt: new Date(fixtures.time), alert: "history" };
  fixtures.overview.mockResolvedValueOnce({ configured: true, instances: [instance] });
  fixtures.failures.mockResolvedValueOnce({ all: [row, past], pending: [row], resolved: [past] });
  const html = renderToStaticMarkup(await Page());
  expect(html).toContain("1 sem alerta vinculado");
  expect(html).toContain('aria-label="Falhas pendentes e resolvidas"');
  expect(html).toMatch(/role="region"[^>]*tab[Ii]ndex="0"[^>]*overflow-y-auto/);
  expect(html).toMatch(/Exemplo A.*Sem alerta vinculado.*Registrar resolução.*Resolvidas · 1.*Exemplo B.*Só no histórico consultado/);
});

it("preserva o aviso de consulta parcial sem transformar a indisponibilidade em zero", async () => {
  fixtures.overview.mockResolvedValueOnce({ configured: true, instances: [{ ...instance, executionsAvailable: false }] });
  fixtures.failures.mockResolvedValueOnce({ all: [], pending: [], resolved: [] });
  const html = renderToStaticMarkup(await Page());
  expect(html).toContain("Amostra parcial");
  expect(html).toContain("A consulta de falhas está indisponível");
  expect(html).not.toMatch(/0 sem resolução|Nenhuma falha pendente|Alertas das falhas/);
});
