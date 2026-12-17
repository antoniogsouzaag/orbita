import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearCrmCache, crmOverview } from "@/server/crm";

beforeEach(() => {
  clearCrmCache();
  vi.stubEnv("CRM_MCP_URL", "https://crm.example.test/api/mcp");
  vi.stubEnv("CRM_MCP_TOKEN", "fixture-only");
});
afterEach(() => { clearCrmCache(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function healthyFetch() {
  return vi.fn(async (_url: unknown, init: RequestInit) => {
    const name = JSON.parse(init.body as string).params.name;
    return Response.json({ result: { structuredContent: name === "crm_resumo" ? { clientes: 2 } : { tarefas: [] } } });
  });
}

it("recupera a visão Empresa na próxima leitura após falha transitória", async () => {
  const fetcher = healthyFetch();
  fetcher.mockRejectedValueOnce(new Error("offline"));
  vi.stubGlobal("fetch", fetcher);
  expect(await crmOverview()).toMatchObject({ ok: false, error: "offline" });
  expect(await crmOverview()).toMatchObject({ ok: true, summary: { clientes: 2 } });
  const calls = fetcher.mock.calls.length;
  await crmOverview();
  expect(fetcher).toHaveBeenCalledTimes(calls);
});

it("compartilha leituras simultâneas do painel e permite invalidar o sucesso", async () => {
  const fetcher = healthyFetch();
  vi.stubGlobal("fetch", fetcher);
  const results = await Promise.all(Array.from({ length: 10 }, () => crmOverview()));
  expect(results.every(result => result === results[0])).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(3);
  clearCrmCache();
  expect(await crmOverview()).toMatchObject({ ok: true });
  expect(fetcher).toHaveBeenCalledTimes(6);
});

it("não repovoa o painel com resposta iniciada antes da atualização manual", async () => {
  const fetcher = healthyFetch();
  let release!: (response: Response) => void;
  let held = false;
  const healthy = healthyFetch();
  fetcher.mockImplementation((url, init) => {
    if (JSON.parse(init.body as string).params.name === "crm_resumo" && !held) {
      held = true;
      return new Promise<Response>(resolve => { release = resolve; });
    }
    return healthy(url, init);
  });
  vi.stubGlobal("fetch", fetcher);
  const old = crmOverview();
  await Promise.resolve();
  clearCrmCache();
  const fresh = await crmOverview();
  expect(fresh).toMatchObject({ ok: true, summary: { clientes: 2 } });
  release(Response.json({ result: { structuredContent: { clientes: 1 } } }));
  expect(await old).toMatchObject({ ok: true, summary: { clientes: 1 } });
  expect(await crmOverview()).toBe(fresh);
});
