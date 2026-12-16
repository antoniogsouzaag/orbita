import { expect, it } from "vitest";
import type { OpsEvent } from "@/db/schema";
import type { N8nExecution } from "@/server/ops";
import { mergeWorkflowFailures } from "@/lib/workflow-failures";

const url = "https://n8n.example/workflow/flow/executions/1";
const execution = { id: "1", workflowId: "flow", workflowName: "Fixture", status: "error", startedAt: "2026-11-17T12:00:00Z", stoppedAt: null, instance: "VPS-01", url } satisfies N8nExecution;
const event = (id: string, resolved = false, executionUrl = url) => ({ id, kind: "workflow_error", severity: "warning", source: "monitor", subject: "Fixture", receiptKey: null, detail: { executionUrl, resolution: "Conferido na origem" }, createdAt: new Date(execution.startedAt), resolvedAt: resolved ? new Date() : null }) satisfies OpsEvent;

it("não reabre resolução pela API e mantém nova execução pendente", () => {
  const result = mergeWorkflowFailures([event("resolved", true)], [execution, { ...execution, id: "2", url: url + "2" }]);
  expect(result.all).toHaveLength(2);
  expect(result.resolved).toHaveLength(1);
  expect(result.pending[0].url).toBe(url + "2");
});
it("deduplica fontes legadas e prefere resolução independente da ordem", () => {
  for (const events of [[event("open"), event("done", true)], [event("done", true), event("open")]]) {
    expect(mergeWorkflowFailures(events, [execution]).pending).toHaveLength(0);
    expect(mergeWorkflowFailures(events, [execution]).all).toHaveLength(1);
  }
});
it("não agrupa execuções sem URL nem workflows de outra instância", () => {
  expect(mergeWorkflowFailures([event("a", false, ""), event("b", false, "")], [execution, { ...execution, url: url.replace("n8n.", "other.") }]).all).toHaveLength(4);
});

it("confere o endereço inteiro sem juntar servidores ou repetir o mesmo registro", () => {
  const other = { ...execution, instance: "VPS-03", url: url.replace("n8n.", "other.") };
  const result = mergeWorkflowFailures([event("a"), event("b")], [execution, other, other]);
  expect(result.all).toHaveLength(2);
  expect(result.all.find(e => e.url === url)?.alert).toBe("linked");
  expect(result.all.find(e => e.url === other.url)?.alert).toBe("unlinked");
});

it("a própria resolução da API não é um alerta e não apaga o alerta recebido depois", () => {
  const closed = { ...event("res", true), source: "n8n-api:https://n8n.example" };
  const manual = mergeWorkflowFailures([closed], [execution]);
  expect(manual.resolved[0].alert).toBe("unlinked");
  for (const pair of [[event("push"), closed], [closed, event("push")]]) {
    const result = mergeWorkflowFailures(pair, [execution]);
    expect(result.all).toHaveLength(1);
    expect(result.resolved[0]).toMatchObject({ id: "res", alert: "linked" });
    expect(result.pending).toHaveLength(0);
  }
});

it("mantém o histórico sem correspondência fora da base de comparação", () => {
  const old = event("old", true, url + "2");
  const missing = event("no-url", false, "");
  const partial = mergeWorkflowFailures([old, missing], [execution]);
  expect(partial.all.filter(r => r.alert === "history")).toHaveLength(2);
  expect(partial.all.filter(r => r.alert === "unlinked")).toHaveLength(1);
  expect(mergeWorkflowFailures([event("legacy")], []).all[0].alert).toBe("history");
});

it("não toma uma anotação de outro tipo ou um endereço diferente como alerta", () => {
  const result = mergeWorkflowFailures([{ ...event("a"), kind: "info" }, event("b", false, url + "?x=1")], [execution]);
  expect(result.all).toHaveLength(2);
  expect(result.pending.find(r => r.url === url)?.alert).toBe("unlinked");
});
