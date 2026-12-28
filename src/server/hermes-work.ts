import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, withDbTransaction } from "@/db";
import { dispatches, tasks, settings, type AgentScope } from "@/db/schema";
import { deliverHermesOperation, taskParams, request, hermesConfiguration } from "./hermes";
import { storedHermesOperation } from "./hermes-store";
import { assertMaintenanceTask } from "./hermes-maintenance-tasks";

const uuid = taskParams.shape.task_id;
export const workInput = z.object({ task_id: uuid.optional(), title: z.string().trim().min(1).max(200).optional(), brief: taskParams.shape.brief, acceptance: taskParams.shape.acceptance }).strict().refine(v => !!v.task_id || !!v.title, "Informe tarefa ou título para criar.");
export type WorkInput = z.infer<typeof workInput>;
/** Trusted caller only: MCP identity comes from verified bearer; UI from requireAuth. */
export type WorkActor = { kind: "mcp"; id: string; name: string; scopes: AgentScope[] } | { kind: "ui"; id: "owner"; name: "Antonio"; scopes: ["admin"] };

/** Fixed public refusal messages; provider errors stay private. */
export class HermesWorkRefusal extends Error {
 constructor(public code: "scope_required" | "gate_disabled" | "receiver_unconfigured" | "receiver_not_ready" | "task_unavailable", message: string) { super(message); }
}
export async function hermesReadiness() {
 const config = hermesConfiguration();
 const gateEnabled = await hermesWorkEnabled();
 const configured = config.enabled && config.endpointConfigured && config.secretConfigured;
 const envBlocked = process.env.HERMES_TASK_DISPATCH_ENABLED === "false";
 let receiver: "unconfigured" | "unavailable" | "incompatible" | "ready" = "unconfigured";
 if (configured) {
  try { receiver = (await request(crypto.randomUUID(), "diagnostics.read", {})).task_dispatch_ready === true ? "ready" : "incompatible"; }
  catch { receiver = "unavailable"; }
 }
 return { gateEnabled, envBlocked, receiver, ready: gateEnabled && receiver === "ready" };
}
export async function hermesWorkEnabled() {
 if (process.env.HERMES_TASK_DISPATCH_ENABLED === "false") return false;
 const db = await getDb();
 const [row] = await db.select().from(settings).where(eq(settings.key, "hermes-task-dispatch"));
 return z.object({enabled:z.boolean()}).safeParse(row?.value).data?.enabled === true;
}
export async function configureHermesWork(actor: WorkActor, enabled: boolean) {
 if (!actor.id || !actor.scopes.includes("admin")) throw new HermesWorkRefusal("scope_required","Escopo admin obrigatório para alterar o gate.");
 if (enabled) {
  if (process.env.HERMES_TASK_DISPATCH_ENABLED === "false") throw new HermesWorkRefusal("gate_disabled","Encaminhamento bloqueado pelo operador.");
  const proof = await hermesReadiness();
  if (proof.receiver !== "ready") throw new HermesWorkRefusal("receiver_not_ready","Receptor sem capacidade task_dispatch_ready comprovada.");
 }
 const db = await getDb();
 await db.insert(settings).values({key:"hermes-task-dispatch",value:{enabled}}).onConflictDoUpdate({target:settings.key,set:{value:{enabled}}});
 const [row] = await db.select().from(settings).where(eq(settings.key,"hermes-task-dispatch"));
 if (z.object({enabled:z.boolean()}).safeParse(row?.value).data?.enabled !== enabled) throw new Error("Readback de ativação divergente.");
 return {enabled};
}
export async function dispatchWork(actor: WorkActor, raw: WorkInput) {
 if (!actor.id || !actor.scopes.some(s => s === "tarefas" || s === "admin")) throw new HermesWorkRefusal("scope_required","Escopo tarefas ou admin obrigatório.");
 const input = workInput.parse(raw);
 const requestKey = createHash("sha256").update(JSON.stringify([actor.kind, actor.id, input])).digest("hex");
 const db = await getDb();
 const [existing] = await db.select().from(dispatches).where(eq(dispatches.requestKey,requestKey));
 if (existing) {
   const operation = await storedHermesOperation(existing.id);
   if (!operation) throw new Error("Reserva não encontrada.");
   return operation;
 }
 if (!(await hermesWorkEnabled())) throw new HermesWorkRefusal("gate_disabled","Encaminhamento desativado (gate ou HERMES_TASK_DISPATCH_ENABLED). Consulte estado_encaminhamento_hermes; nenhum trabalho reservado.");
 const config = hermesConfiguration();
 if (!config.enabled || !config.endpointConfigured || !config.secretConfigured) throw new HermesWorkRefusal("receiver_unconfigured", "Receptor não configurado. Nenhum trabalho reservado.");
 const reserved = await withDbTransaction(async tx => {
  const [retry] = await tx.select().from(dispatches).where(eq(dispatches.requestKey, requestKey));
  if (retry) return { id: retry.id, fresh: false };
  const id = crypto.randomUUID(), taskId = input.task_id ?? crypto.randomUUID();
  if (input.task_id) {
   const [task] = await tx.select().from(tasks).where(eq(tasks.id, taskId)).for("update");
   try { assertMaintenanceTask(task); } catch { throw new HermesWorkRefusal("task_unavailable", "Selecione uma tarefa empresarial aberta, livre ou do Hermes Oracle."); }
   const [active] = await tx.select().from(dispatches).where(and(eq(dispatches.target, "hermes"), eq(dispatches.action, "task.dispatch"), sql`${dispatches.params}->>'task_id' = ${taskId}`, inArray(dispatches.status, ["sending", "accepted", "running", "unknown"])));
   if (active) return { id: active.id, fresh: false };
   // Bind authority before network; the runtime must confirm this exact owner via MCP.
   await tx.update(tasks).set({ assignee: "Hermes Oracle" }).where(eq(tasks.id, taskId));
  }
  const params = taskParams.parse({ task_id: taskId, brief: input.brief, acceptance: input.acceptance });
  const [created] = await tx.insert(dispatches).values({ id, target: "hermes", action: "task.dispatch", params, origin: { kind: actor.kind, id: actor.id, name: actor.name }, requestKey, status: "sending", detail: "Trabalho reservado; destino fixo Hermes Oracle VPS03." }).onConflictDoNothing().returning();
  if (!created) {
   const [existing] = await tx.select().from(dispatches).where(or(eq(dispatches.requestKey, requestKey), and(eq(dispatches.action, "task.dispatch"), sql`${dispatches.params}->>'task_id' = ${taskId}`, inArray(dispatches.status, ["sending", "accepted", "running", "unknown"]))));
   if (!existing) throw new Error("Reserva concorrente não encontrada; consulte antes de repetir.");
   return { id: existing.id, fresh: false };
  }
  if (!input.task_id) await tx.insert(tasks).values({ id: taskId, title: input.title!, notes: input.brief, scope: "empresa", status: "todo", assignee: "Hermes Oracle", priority: 0, tags: [] });
  return { id, fresh: true };
 });
 const operation = await storedHermesOperation(reserved.id);
 if (!operation) throw new Error("Reserva não encontrada.");
 if (!reserved.fresh) return operation; // never resend, including commit-before-send crashes
 const [row] = await db.select().from(dispatches).where(eq(dispatches.id, reserved.id));
 return deliverHermesOperation(operation, taskParams.parse(row.params));
}
