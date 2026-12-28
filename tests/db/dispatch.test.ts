import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { getDb } from "@/db";
import { dispatches, opsEvents } from "@/db/schema";
import { createAgentToken } from "@/server/agents";
import { dispatchOpenclaw } from "@/server/openclaw";
import { isSilent, listDispatches, createDispatch, updateDispatch } from "@/server/dispatch";

const TOKEN = "a".repeat(64);
let n = 0;
async function call(token: string, name: string, args: object = {}) {
  const res = await POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }));
  const body = (await res.json()) as { result?: { content: { text: string }[]; isError?: boolean } };
  return { text: body.result?.content.map((c) => c.text).join("\n") ?? JSON.stringify(body), isError: !!body.result?.isError };
}

beforeAll(async () => {
  const db = await getDb();
  await db.delete(dispatches);
  await db.delete(opsEvents);
});
beforeEach(() => {
  vi.stubEnv("OPENCLAW_DISPATCH_ENABLED", "true");
  vi.stubEnv("OPENCLAW_HOOK_URL", "https://tom.example/hooks/orbita");
  vi.stubEnv("OPENCLAW_HOOK_TOKEN", TOKEN);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("legado Tom/OpenClaw", () => {
 it("recusa novos envios mesmo com credenciais antigas e não grava reservas", async()=>{
  const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
  const before=(await listDispatches({target:"openclaw"})).length;
  await expect(dispatchOpenclaw({action:"request.tom",params:{texto:"Pedido antigo"}})).rejects.toThrow(/aposentada/);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await listDispatches({target:"openclaw"})).toHaveLength(before);
 });
 it("preserva histórico e recusa callbacks ou coleta de pedidos pelo protocolo antigo",async()=>{
  const id=crypto.randomUUID();
  await createDispatch({id,target:"openclaw",action:"incident.diagnose",params:{assunto:"Histórico"}});
  await updateDispatch(id,{status:"accepted",runId:"fixture"});
  const tom=await createAgentToken("Tom · OpenClaw",["eventos"]);
  expect((await call(tom,"pedidos_recebidos",{destino:"openclaw"})).text).toContain("aposentado");
  expect((await call(tom,"pedidos_recebidos",{})).text).not.toContain(id);
  expect((await call(tom,"registrar_resultado",{pedido_id:id,estado:"concluido",resumo:"Não deve alterar"})).isError).toBe(true);
  expect((await listDispatches({target:"openclaw"})).find(d=>d.id===id)).toMatchObject({status:"accepted",runId:"fixture"});
 });
  it("marca como sem retorno o pedido aceito parado há mais de duas horas", () => {
    const old = new Date(Date.now() - 3 * 3_600_000);
    expect(isSilent({ status: "accepted", updatedAt: old })).toBe(true);
    expect(isSilent({ status: "completed", updatedAt: old })).toBe(false);
    expect(isSilent({ status: "running", updatedAt: new Date() })).toBe(false);
  });

  it("eventos_recentes devolve o relato do próprio agente com filtro de origem", async () => {
    const token = await createAgentToken("Sys", ["status", "eventos"]);
    await call(token, "registrar_evento", { tipo: "resumo", assunto: "Revisão semanal do VPS-02", detalhe: "Sem pendências críticas" });
    const mine = await call(token, "eventos_recentes", { origem: "agente:sys" });
    expect(mine.text).toContain("Revisão semanal do VPS-02");
    expect(mine.text).toContain("agente_resumo");
    expect((await call(token, "eventos_recentes", { origem: "agente:outro" })).text).toContain("Nenhum evento");
    expect((await call(token, "eventos_recentes", { origem: "agente:%" })).text).toContain("Nenhum evento");
  });
});
