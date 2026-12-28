import "server-only";
import { z } from "zod";
/** Comandos legados: somente recusa explícita de clientes antigos, sem rede ou gravação. */
export const openclawCommand = z.discriminatedUnion("action", [
 z.object({ action: z.literal("diagnostics.read"), params: z.object({}).strict() }).strict(),
 z.object({ action: z.literal("incident.diagnose"), params: z.object({ assunto:z.string(), detalhe:z.string().optional(), evento_id:z.uuid().optional() }).strict() }).strict(),
 z.object({ action: z.literal("request.tom"), params: z.object({ texto:z.string() }).strict() }).strict(),
]);
export type OpenclawCommand = z.infer<typeof openclawCommand>;
export async function dispatchOpenclaw(input: OpenclawCommand): Promise<never> {
 openclawCommand.parse(input);
 throw new Error("Integração Tom/OpenClaw aposentada. Consulte o histórico; encaminhe novos trabalhos ao agente autorizado.");
}
