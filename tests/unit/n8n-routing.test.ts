import { afterEach, describe, expect, it, vi } from "vitest";
import { errorRouteIndex, routeLabels, routeSummary, type ErrorRoute } from "@/lib/n8n-routing";

vi.mock("@/server/vault", () => ({ getVaultIndexSafe: vi.fn(async () => null) }));
import { n8nInstanceSummary, n8nOverview } from "@/server/ops";

const trigger = { type: "n8n-nodes-base.errorTrigger" };
const step = { type: "n8n-nodes-base.noOp" };
function wf(id: string, target?: unknown, activeNodes: unknown = [step]) {
  return {
    id, name: "Exemplo", active: true, updatedAt: "2026-10-28T12:00:00Z",
    settings: { errorWorkflow: target }, activeVersionId: "v2", versionId: "v3",
    activeVersion: { versionId: "v2", workflowId: id, nodes: activeNodes },
  };
}
const inspect = (target: Record<string, unknown>, partial = false) => {
  const index = errorRouteIndex();
  index.record(wf("origem", "fim"));
  index.record({ ...wf("fim", undefined, [trigger]), ...target });
  return index.route("origem", partial);
};

describe("destino de falhas por instância", () => {
  it.each([undefined, null, "", "DEFAULT"])("sem referência externa (%s)", ref => {
    const index = errorRouteIndex();
    index.record(wf("a", ref)); index.record(wf("b", ref, [trigger]));
    expect(index.route("a", false)).toBe("unset");
    expect(index.route("b", false)).toBe("internal");
  });
  it.each(["={{ teste }}", "  ", 14, {}, true, ["fim"], "a/b"])("recusa referência inconclusiva %j", ref => {
    const index = errorRouteIndex();
    index.record(wf("a", ref));
    expect(index.route("a", false)).toBe("unknown");
  });
  it("a ordem de um nó inválido ou de um segundo gatilho não muda o diagnóstico", () => {
    for (const mixed of [[{}, trigger], [trigger, {}], [trigger, { ...trigger, disabled: "false" }]]) {
      expect(inspect(wf("fim", undefined, mixed))).toBe("unknown");
    }
    const off = { ...trigger, disabled: true };
    for (const pair of [[off, trigger], [trigger, off]]) {
      expect(inspect(wf("fim", undefined, pair))).toBe("linked");
    }
  });
  it("o gatilho precisa estar na publicação, não só no rascunho", () => {
    const index = errorRouteIndex();
    index.record({ ...wf("a", undefined, [step]), nodes: [trigger] });
    index.record({ ...wf("b", "b", [trigger]), nodes: [] });
    index.record(wf("c", "c"));
    index.record(wf("d", null, [{ ...trigger, disabled: true }]));
    expect(index.route("a", false)).toBe("unset");
    expect(index.route("b", false)).toBe("internal");
    expect(index.route("c", false)).toBe("missing");
    expect(index.route("d", false)).toBe("disabled");
  });
  it("não mistura um inventário incompleto com ausência no escopo", () => {
    const index = errorRouteIndex();
    index.record(wf("a", "não utilizado")); index.record(wf("b", "outro"));
    expect(index.route("b", true)).toBe("unknown");
    expect(index.route("b", false)).toBe("unseen");
    expect(index.route("a", false)).toBe("unknown");
    expect(index.route("sem-id", false)).toBe("unknown");
  });
  it("não afirma que um ID duplicado é um destino válido", () => {
    for (const key of ["a", "b"]) {
      const index = errorRouteIndex();
      index.record(wf("a", "b")); index.record(wf("b", null, [trigger]));
      index.record(wf(key, "b", [trigger]));
      expect(index.route("a", false)).toBe("unknown");
    }
  });
  it("ignora o rascunho quando não é possível confirmar a versão publicada", () => {
    expect(inspect({ activeVersion: null, nodes: [trigger] })).toBe("unknown");
    expect(inspect({ activeVersion: undefined, nodes: [trigger] })).toBe("unknown");
    expect(inspect({ versionId: "v2", activeVersion: undefined, nodes: [trigger] })).toBe("linked");
    expect(inspect({ activeVersionId: "v8" })).toBe("unknown");
    expect(inspect({ activeVersion: wf("outra", null, [trigger]).activeVersion })).toBe("unknown");
  });
  it("exige dados coerentes na origem mesmo com um destino confirmado", () => {
    for (const change of [
      { activeVersion: null }, { activeVersionId: "v9" }, { isArchived: "false" },
      { activeVersion: { workflowId: "a", versionId: "  ", nodes: [] }, activeVersionId: "  " },
    ]) {
      const index = errorRouteIndex();
      index.record({ ...wf("a", "b"), ...change }); index.record(wf("b", null, [trigger]));
      expect(index.route("a", false)).toBe("unknown");
    }
  });
  it("mantém incerto o destino com arquivo ou tipo de nó inválido", () => {
    for (const isArchived of [null, "", "false", 1]) expect(inspect({ isArchived })).toBe("unknown");
    for (const type of [" ", " exemplo", trigger.type + " "]) {
      expect(inspect(wf("fim", null, [trigger, { type }]))).toBe("unknown");
    }
  });
  it("considera gatilho, atividade, arquivo e dados incompletos", () => {
    expect(inspect({})).toBe("linked");
    expect(inspect({}, true)).toBe("linked");
    expect(inspect({ active: false })).toBe("inactive");
    expect(inspect({ isArchived: true })).toBe("inactive");
    expect(inspect(wf("fim", null, []))).toBe("missing");
    expect(inspect(wf("fim", null, [{ ...trigger, disabled: true }]))).toBe("disabled");
    expect(inspect(wf("fim", null, [{ ...trigger, disabled: true }, trigger]))).toBe("linked");
    for (const nodes of [null, 3, "[]", [false], [null], [{}], [{ ...trigger, disabled: "false" }]]) {
      expect(inspect(wf("fim", null, nodes))).toBe("unknown");
    }
  });
  it("não confunde falta de metadados e ausência de destino", () => {
    for (const settings of [null, undefined, "{}", [], false]) {
      const index = errorRouteIndex();
      index.record({ ...wf("a"), settings });
      expect(index.route("a", false)).toBe("unknown");
    }
  });
  it("todas as classes são exclusivas e o resumo exclui inativos", () => {
    const list = (Object.keys(routeLabels) as ErrorRoute[]).map(errorRoute => ({ active: true, errorRoute }));
    expect(routeSummary([], false)).toBe("");
    const partial = routeSummary([...list, { active: false }, { active: true }], true);
    for (const s of ["da amostra", "1 com destino ativo", "1 com gatilho", "1 sem destino direto", "4 com destino a revisar", "2 sem confirmação", "não comprova"]) expect(partial).toContain(s);
    expect(routeSummary([{ active: false }], true)).toBe("");
  });
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("resumo no servidor", () => {
  it("lê só as páginas esperadas e nunca expõe os dados auxiliares", async () => {
    vi.stubEnv("N8N_INSTANCES", JSON.stringify(["um", "dois"].map(name => ({ name, url: "https://" + name + ".example", apiKey: "credencial-exemplo" }))));
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes("/executions?")) return Response.json({ data: [] });
      const origem = { ...wf("inicial", "fim"), settings: { errorWorkflow: "fim", timezone: "oculto-exemplo" },
        nodes: [{ name: "oculto-exemplo" }], pinData: { privado: "oculto-exemplo" } };
      if (url.includes("dois.example")) return Response.json({ data: [origem] });
      if (url.includes("cursor=")) return Response.json({ data: [wf("fim", null, [{ ...trigger, parameters: { aviso: "oculto-exemplo" } }])] });
      return Response.json({ data: [origem], nextCursor: "seguinte" });
    });
    vi.stubGlobal("fetch", fetcher);
    const r = await n8nOverview();
    expect(fetcher).toHaveBeenCalledTimes(5);
    for (const [url] of fetcher.mock.calls.filter(([path]) => path.includes("/workflows?"))) expect(new URL(url).searchParams.get("excludePinnedData")).toBe("true");
    expect(r.instances[0].workflows.map(w => w.errorRoute)).toEqual(["linked", "internal"]);
    expect(r.instances[1].workflows[0].errorRoute).toBe("unseen");
    expect(n8nInstanceSummary(r.instances[0])).toContain("1 com destino ativo");
    expect(n8nInstanceSummary(r.instances[1])).toContain("1 com destino a revisar");
    expect(JSON.stringify(r)).not.toMatch(/oculto-exemplo|credencial-exemplo|nodes|settings|activeVersion|pinData|errorWorkflow|parameters/);
  });
  it("preserva resultados parciais quando a próxima página falha", async () => {
    vi.stubEnv("N8N_INSTANCES", JSON.stringify([{ name: "um", url: "https://um.example", apiKey: "exemplo" }]));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("cursor=")) return Response.json({ erro: "exemplo" }, { status: 502 });
      if (url.includes("/executions?")) return Response.json({ data: [] });
      return Response.json({ data: [wf("a", "falta"), wf("b", null), { ...wf("c"), active: false }], nextCursor: "b" });
    }));
    const [i] = (await n8nOverview()).instances;
    expect(i).toMatchObject({ workflowsAvailable: false, workflowsPartial: true, executionsAvailable: true });
    expect(i.workflows.map(w => w.errorRoute)).toEqual(["unknown", "unset", undefined]);
    expect(n8nInstanceSummary(i)).toContain("1 sem confirmação");
    expect(n8nInstanceSummary(i)).toContain("1 sem destino direto");
  });
});
