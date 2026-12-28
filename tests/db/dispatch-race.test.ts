import { expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { dispatches } from "@/db/schema";
import { createDispatch, reportDispatchResult, updateDispatch } from "@/server/dispatch";
it("preserva resultado histórico quando admissão atrasada é reconciliada",async()=>{
 const id=crypto.randomUUID();
 await createDispatch({id,target:"openclaw",action:"diagnostics.read",params:{}});
 await reportDispatchResult("Tom",{pedido_id:id,estado:"em_execucao",resumo:"Iniciado"});
 await reportDispatchResult("Tom",{pedido_id:id,estado:"concluido",resumo:"Verificação concluída",evidencia:"prova"});
 const row=await updateDispatch(id,{status:"accepted",runId:"run-fast"});
 expect(row).toMatchObject({status:"completed",runId:"run-fast",summary:"Verificação concluída",evidence:"prova"});
 expect(row.finishedAt).toBeInstanceOf(Date);
});
it("admissão atrasada preserva falha final e seu horário", async () => {
  const id = crypto.randomUUID();
  await createDispatch({ id, target: "openclaw", action: "diagnostics.read", params: {} });
  await reportDispatchResult("Tom", { pedido_id: id, estado: "falhou", resumo: "Ferramenta indisponível" });
  const db = await getDb();
  const [before] = await db.select().from(dispatches).where(eq(dispatches.id, id));
  const after = await updateDispatch(id, { status: "accepted", detail: "admitido", runId: "run-late" });
  expect(after.status).toBe("failed");
  expect(after.updatedAt).toEqual(before.updatedAt);
  expect(after.finishedAt).toEqual(before.finishedAt);
});
it("repetição de resultado exige também evidência idêntica", async () => {
  const id = crypto.randomUUID();
  await createDispatch({ id, target: "openclaw", action: "diagnostics.read", params: {} });
  const input = { pedido_id: id, estado: "concluido" as const, resumo: "Tudo verificado", evidencia: "original" };
  expect((await reportDispatchResult("Tom", input)).ok).toBe(true);
  expect((await reportDispatchResult("Tom", input)).ok).toBe(true);
  expect((await reportDispatchResult("Tom", { ...input, evidencia: "outra" })).ok).toBe(false);
});
it("resultados finais concorrentes não sobrescrevem o vencedor", async () => {
  const id = crypto.randomUUID();
  await createDispatch({ id, target: "openclaw", action: "diagnostics.read", params: {} });
  const results = await Promise.all([
    reportDispatchResult("Tom", { pedido_id: id, estado: "concluido", resumo: "Concluído" }),
    reportDispatchResult("Tom", { pedido_id: id, estado: "falhou", resumo: "Falha" }),
  ]);
  expect(results.filter(r => r.ok)).toHaveLength(1);
});
