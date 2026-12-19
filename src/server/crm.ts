import "server-only";
import { createHash } from "node:crypto";
import { createReadCache } from "@/lib/read-cache";
import { crmSummarySchema, type CrmAccounts, type CrmAggregateSummary } from "@/lib/crm-aggregates";

/**
 * Cliente do servidor MCP do CRM (aglabs-core/crm-dash, docs/mcp.md).
 * A Órbita pede, o CRM executa com as regras dele: sem acesso direto ao Supabase,
 * sem e-mail ou telefone dos contatos e sem mudar a etapa do funil.
 */

export type CrmTask = {
  id: string;
  titulo: string;
  descricao: string | null;
  prazo: string | null;
  prioridade: string | null;
  responsavel: "maia" | "leo" | "antonio" | "tecnico" | null;
  contato: { id: string; nome: string | null } | null;
  vencida: boolean;
};

export type CrmSummary = {
  /** Optional additions from CRM #41; legacy CRM remains supported. */
  produto?: string | null;
  contas_no_produto?: CrmAccounts;
  por_produto?: CrmAggregateSummary["por_produto"];
  cobertura?: string;
  hoje: string;
  funil: Record<"Lead" | "Contatado" | "Atendimento" | "Proposta" | "Pagamento", number>;
  oportunidades_abertas: number;
  clientes: number;
  clientes_inativos: number;
  contatos_a_qualificar: number;
  base_prospeccao: number;
  novos_7d: number;
  novos_30d: number;
  receita_total?: number;
  receita_sem_data?: number;
  pagamentos_sem_data?: number;
  agrupamentos_sem_slug?: number;
  totais_sem_slug?: CrmAggregateSummary["totais_sem_slug"];
  receita_mes: number;
  receita_mes_anterior: number;
  tarefas: { pendentes: number; vencidas: number; para_hoje: number; por_responsavel: Record<string, number> };
};

export const CRM_ASSIGNEE: Record<string, string> = { maia: "Maia", leo: "Léo", antonio: "Antonio", tecnico: "Técnico", sem_responsavel: "Sem responsável" };

export function crmConfigured() {
  return !!process.env.CRM_MCP_URL && !!process.env.CRM_MCP_TOKEN;
}

/** Endereço do painel do CRM (mesma origem do servidor MCP), para os links. */
export function crmUrl(path = "") {
  try {
    return new URL(path || "/", process.env.CRM_MCP_URL).toString();
  } catch {
    return null;
  }
}

let seq = 0;
const aggregateCache = createReadCache(60_000);
const cachedTools = new Set(["crm_resumo", "crm_funil_emails", "crm_metricas_produto", "crm_prioridades"]);

/** Chama uma ferramenta do CRM. Erro de validação do CRM vira Error com a mensagem dele. */
export async function crmCall<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!crmConfigured()) throw new Error("CRM não conectado (CRM_MCP_URL e CRM_MCP_TOKEN)");
  if (cachedTools.has(name)) {
    const identity = createHash("sha256").update(`${process.env.CRM_MCP_URL}\n${process.env.CRM_MCP_TOKEN}`).digest("hex");
    return aggregateCache.read(`${identity}:${name}:${JSON.stringify(args)}`, () => requestCrm<T>(name, args), value => {
      if (name !== "crm_metricas_produto") return true;
      const status = (value as { status?: string } | null)?.status;
      return status === "ok" || status === "stale";
    });
  }
  return requestCrm<T>(name, args);
}

async function requestCrm<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(process.env.CRM_MCP_URL!, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${process.env.CRM_MCP_TOKEN}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: "tools/call", params: { name, arguments: args } }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 401) throw new Error("o CRM recusou o token (CRM_MCP_TOKEN)");
  if (res.status === 404) throw new Error("o servidor MCP ainda não está publicado no CRM");
  if (res.status === 503) throw new Error("falta CRM_MCP_TOKENS no ambiente do CRM");
  if (!res.ok) throw new Error(`CRM respondeu ${res.status}`);
  const body = (await res.json()) as { error?: { message: string }; result?: { isError?: boolean; structuredContent?: T; content?: { type: string; text?: string }[] } };
  if (body.error) throw new Error(body.error.message);
  const text = body.result?.content?.find((c) => c.type === "text")?.text ?? "";
  if (body.result?.isError) throw new Error(text || "o CRM recusou o pedido");
  return (body.result?.structuredContent ?? (text ? JSON.parse(text) : {})) as T;
}

let cache: { at: number; value: CrmOverview } | null = null;
let overviewInFlight: Promise<CrmOverview> | null = null;

export type CrmOverview =
  | { configured: false }
  | { configured: true; ok: false; error: string }
  | { configured: true; ok: true; summary: CrmSummary; mine: CrmTask[]; team: CrmTask[]; url: string | null };

/** Resumo para a Empresa e o bom dia: funil, receita e tarefas (as de Antonio e as do time vencidas ou de hoje). */
export async function crmOverview(maxAgeMs = 60_000): Promise<CrmOverview> {
  if (!crmConfigured()) return { configured: false };
  if (cache && Date.now() - cache.at < maxAgeMs) return cache.value;
  if (overviewInFlight) return overviewInFlight;
  const request = loadCrmOverview().then(value => {
    // Uma leitura anterior à atualização manual não pode repovoar o cache.
    if (overviewInFlight === request && value.configured && value.ok) {
      cache = { at: Date.now(), value };
    }
    return value;
  }).finally(() => {
    if (overviewInFlight === request) overviewInFlight = null;
  });
  overviewInFlight = request;
  return request;
}

async function loadCrmOverview(): Promise<CrmOverview> {
  let value: CrmOverview;
  try {
    const [summary, mine, due] = await Promise.all([
      crmCall<CrmSummary>("crm_resumo"),
      crmCall<{ tarefas: CrmTask[] }>("crm_tarefas", { responsavel: "antonio", limite: 8 }),
      crmCall<{ tarefas: CrmTask[] }>("crm_tarefas", { situacao: "ate_hoje", limite: 12 }),
    ]);
    const breakdown = crmSummarySchema.safeParse({ por_produto: summary.por_produto, receita_sem_data: summary.receita_sem_data, pagamentos_sem_data: summary.pagamentos_sem_data });
    const safeSummary = { ...summary, por_produto: breakdown.data?.por_produto, agrupamentos_sem_slug: breakdown.data?.agrupamentos_sem_slug,
      totais_sem_slug: breakdown.data?.totais_sem_slug, receita_sem_data: breakdown.data?.receita_sem_data, pagamentos_sem_data: breakdown.data?.pagamentos_sem_data };
    value = { configured: true, ok: true, summary: safeSummary, mine: mine.tarefas, team: due.tarefas.filter((t) => t.responsavel !== "antonio"), url: crmUrl() };
  } catch (e) {
    value = { configured: true, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return value;
}

export function clearCrmCache() {
  cache = null;
  overviewInFlight = null;
  aggregateCache.clear();
}
