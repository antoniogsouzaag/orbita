import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AlertStatus, ExecutionAlerts } from "@/components/ops/execution-alerts";

it("não imprime um total vazio quando as únicas ocorrências vieram do histórico", () => {
  expect(ExecutionAlerts({ rows: [] })).toBeNull();
  expect(ExecutionAlerts({ rows: [{ alert: "history" }] })).toBeNull();
});

it("conta apenas a amostra da API e explica os limites do vínculo", () => {
  const rows = [{ alert: "linked" }, { alert: "unlinked" }, { alert: "unlinked" }, { alert: "history" }] as const;
  const html = renderToStaticMarkup(ExecutionAlerts({ rows }));
  expect(html).toContain("1 com alerta vinculado");
  expect(html).toContain("2 sem alerta vinculado");
  expect(html).toContain("pendentes e resolvidas");
  expect(html).toContain("outro caminho");
  expect(html).not.toMatch(/4 (?:falhas|com|sem)|<a |<button|<form/);
});

it("dá nome a cada situação sem depender da cor ou copiar metadados", () => {
  for (const [alert, text] of [
    ["linked", "Alerta vinculado"],
    ["unlinked", "Sem alerta vinculado"],
    ["history", "Só no histórico consultado"],
  ] as const) {
    const source = { alert, url: "https://servico.invalid/nao-exibir", node: "interno", detail: "texto de origem" };
    const html = renderToStaticMarkup(AlertStatus(source));
    expect(html).toContain(text);
    expect(html).not.toMatch(/servico.invalid|interno|texto de origem/);
  }
});
