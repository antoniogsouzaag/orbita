import { expect, it } from "vitest";
import { executionCoverage, groupReceipts } from "@/lib/execution-coverage";

const now = Date.parse("2026-12-15T03:00:00Z");
const row = (age: number, domain = "a.example") => ({
  id: String(age), workflowId: "w", workflowName: "Cadastro\nlinha", status: "error", stoppedAt: null,
  instance: "A", startedAt: new Date(now - age).toISOString(), url: `https://${domain}/workflow/w/executions/${age}`,
});

it("não converte uma indisponibilidade em contagem zero ou modo automático", () => {
  const text = executionCoverage([{ ...row(1), mode: "texto-privado" }], null, now).join("\n");
  expect(text).toContain("Conferência de alertas indisponível");
  expect(text).toContain("modo não informado · vínculo não verificado");
  expect(text).not.toMatch(/com alerta vinculado|sem alerta correspondente|texto-privado/);
  expect(executionCoverage([], null, now)).toEqual([]);
});

it("compara a URL exata entre instâncias e preserva a resolução em qualquer ordem", () => {
  const receipt = { url: row(1).url, linked: true, resolved: false };
  const resolution = { url: row(1).url, linked: false, resolved: true };
  for (const rows of [[receipt, resolution], [resolution, receipt]]) {
    const text = executionCoverage([row(1), row(1, "b.example")], groupReceipts(rows), now).join("\n");
    expect(text).toContain("1 com alerta vinculado e 1 sem alerta correspondente");
    expect(text).toContain("alerta vinculado · resolvida · https://a.example");
    expect(text).toContain("sem alerta correspondente · https://b.example");
  }
});

it("conta a página antes de cortar a lista, sem incluir datas futuras ou a borda de 24h", () => {
  const rows = [row(86_400_000), row(-1), ...Array.from({ length: 11 }, (_, i) => row((10 - i) * 1000))];
  const lines = executionCoverage(rows, groupReceipts([]), now);
  expect(lines[0]).toContain("11 iniciadas nas últimas 24h");
  expect(lines[0]).toContain("Exibindo 10 de 13");
  expect(lines.filter(line => line.startsWith("- "))).toHaveLength(10);
  expect(lines[1]).toContain("13 sem alerta correspondente");
  expect(lines[2]).toContain("Cadastro linha");
  expect(lines.at(-1)).toContain(row(8000).url);
});
