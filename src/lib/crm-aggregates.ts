import { z } from "zod";

export const CRM_FUNNEL = ["Lead", "Contatado", "Atendimento", "Proposta", "Pagamento"] as const;
export const CRM_ACCOUNTS = ["trial", "trial_encerrado", "ativo", "cancelado"] as const;
export const CRM_EMAIL_CATEGORIES = ["prospeccao", "campanha", "automacao", "transacional", "atendimento"] as const;
export const CRM_PIXEL_NOTE = "Abertura depende de pixel e pode incluir abertura automática do provedor; não comprova leitura humana.";
export const CRM_PRODUCT_COVERAGE = "Funil sem a base fria. Receita considera só pagamentos registrados com o produto; tarefas, só as ligadas a contatos do produto. Contas não comprovam pagamento.";

export const crmProductSchema = z.string().trim().min(2).max(60).regex(/^[a-z0-9][a-z0-9_-]{1,59}$/i);
export const crmSummaryInput = z.object({ produto: crmProductSchema.nullish() });
export const crmEmailInput = crmSummaryInput.extend({
  dias: z.number().int().min(1).max(365).nullish(),
  categoria: z.enum(CRM_EMAIL_CATEGORIES).nullish(),
});
export function crmProductKey(value?: string | null) {
  const key = value?.trim().toLowerCase();
  return key === "barberpro" ? "barberias" : key || undefined;
}

// Só nomes de catálogo saem de um agrupamento automático. O filtro explícito
// continua aceitando os códigos legados e validando o produto devolvido pelo CRM.
const aggregateProducts = new Set([
  "aglabs", "aglabs-app", "mecard", "viajeki", "members", "vibekit", "barberias",
  "localsite", "local-site", "desenvolvimento_web", "desenvolvimento-web", "atendente_ia",
]);
function sourceProduct(value: unknown) {
  if (value == null) return value;
  const key = typeof value === "string" ? crmProductKey(value) : undefined;
  return key && aggregateProducts.has(key) ? key : null;
}

const count = z.number().int().nonnegative();
const amount = z.number().finite();
const counts = <T extends string>(keys: readonly T[]) => z.object(Object.fromEntries(keys.map((key) => [key, count.optional()])) as Record<T, z.ZodOptional<typeof count>>);
export const crmAccountsSchema = counts(CRM_ACCOUNTS);
/** Etapa de uso da conta no produto (CRM account_activation); sem_registro = nenhum marco recebido. */
export const CRM_ACTIVATIONS = ["cadastrada", "configurada", "primeira_reserva", "sem_registro"] as const;
export const crmActivationsSchema = counts(CRM_ACTIVATIONS);
const productTotals = z.object({
  oportunidades_abertas: count.optional(), clientes: count.optional(), base_prospeccao: count.optional(),
  novos_30d: count.optional(), contas: crmAccountsSchema.optional(),
});

// Whitelist: never forward unknown fields, contact records, or free text from the CRM.
const legacyFields = ["clientes", "novos_30d", "oportunidades_abertas", "base_prospeccao"] as const;
const legacyCounts = counts(legacyFields);
function safeProductGroups(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const input = { ...raw } as Record<string, unknown>;
  delete input.totais_sem_slug;
  delete input.agrupamentos_sem_slug;
  const groups = input.por_produto;
  if (!groups || typeof groups !== "object" || Array.isArray(groups)) return input;
  const valid: [string, unknown][] = [];
  const hidden: unknown[] = [];
  for (const [name, group] of Object.entries(groups)) {
    // Não fundir a chave legada e sua sucessora, que podem coexistir em bases antigas.
    if (name === "sem_produto" || name === "barberpro" || aggregateProducts.has(name)) valid.push([name, group]);
    else hidden.push(group);
  }
  // Só somar uma coluna quando todos os grupos ocultos a informam. Nunca propagar seus nomes.
  const totals: Partial<Record<typeof legacyFields[number], number>> = {};
  if (hidden.length) for (const field of legacyFields) {
    let sum = 0;
    for (const row of hidden) {
      const value = row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>)[field] : null;
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) { sum = NaN; break; }
      sum += value;
    }
    if (Number.isSafeInteger(sum)) totals[field] = sum;
  }
  return { ...input, por_produto: Object.fromEntries(valid), agrupamentos_sem_slug: hidden.length,
    ...(Object.keys(totals).length ? { totais_sem_slug: totals } : {}) };
}
export const crmSummarySchema = z.preprocess(safeProductGroups, z.object({
  consultado_em: z.iso.datetime().optional(), pagamentos_mes: count.optional(), pagantes_mes: count.optional(), pagamentos_sem_contato_mes: count.optional(),
  hoje: z.iso.date().optional(), produto: crmProductSchema.nullish(),
  funil: counts(CRM_FUNNEL).optional(), contas_no_produto: crmAccountsSchema.optional(),
  ativacao_no_produto: crmActivationsSchema.optional(), testes_encerrados_por_ativacao: crmActivationsSchema.optional(),
  oportunidades_abertas: count.optional(), clientes: count.optional(), clientes_inativos: count.optional(),
  contatos_a_qualificar: count.optional(), base_prospeccao: count.optional(), novos_7d: count.optional(), novos_30d: count.optional(),
  pagamentos_sem_data: count.optional(), receita_sem_data: amount.nonnegative().optional(),
  receita_total: amount.optional(), receita_mes: amount.optional(), receita_mes_anterior: amount.optional(),
  tarefas: z.object({ pendentes: count.optional(), vencidas: count.optional(), para_hoje: count.optional(), por_responsavel: counts(["maia", "leo", "antonio", "tecnico", "sem_responsavel"]).optional() }).optional(),
  por_produto: z.record(z.string().regex(/^[a-z0-9][a-z0-9_-]{1,59}$/), productTotals).optional(),
  agrupamentos_sem_slug: count.optional(), totais_sem_slug: legacyCounts.optional(),
}));
const rate = z.number().finite().nonnegative().nullable().optional();
export const crmEmailTotalsSchema = z.object({
  enviados: count.optional(), entregues: count.optional(), abertos: count.optional(), cliques: count.optional(), respostas: count.optional(),
  entregues_com_data: count.optional(), sinais_sem_entrega: count.optional(),
  falhas: count.optional(), descadastros: count.optional(),
  taxa_entrega: rate, taxa_abertura: rate, taxa_clique: rate, taxa_resposta: rate,
});
const crmEmailSourceSchema = crmEmailTotalsSchema.extend({ origem: z.string().regex(/^[a-z0-9][a-z0-9._:-]{1,119}$/), categoria: z.enum(CRM_EMAIL_CATEGORIES), produto: z.preprocess(sourceProduct, crmProductSchema.nullish()) });
export const crmEmailSchema = z.object({
  consultado_em: z.iso.datetime().optional(), ultima_mensagem_em: z.iso.datetime({ offset: true }).transform(value => new Date(value).toISOString()).nullable().optional(),
  falhas_temporarias: count.optional(), aguardando_entrega: count.optional(), entregues_sem_resposta: count.optional(), agendados_na_janela: count.optional(),
  grupos_de_origem: count.optional(),
  por_origem: z.preprocess((raw) => {
    if (!Array.isArray(raw)) return undefined;
    const clean = raw.slice(0,15).flatMap(item => {
      const parsed = crmEmailSourceSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    });
    return clean.length ? clean : undefined;
  }, z.array(crmEmailSourceSchema).max(15).optional()),
  produto: crmProductSchema.nullish(), categoria: z.enum(CRM_EMAIL_CATEGORIES).nullish(),
  desde: z.iso.datetime().optional(), dias: z.number().int().min(1).max(365).optional(),
  total: crmEmailTotalsSchema.optional(), campanhas: count.optional(), respostas_recebidas: count.optional(),
  por_categoria: z.object(Object.fromEntries(CRM_EMAIL_CATEGORIES.map((key) => [key, crmEmailTotalsSchema.optional()])) as Record<typeof CRM_EMAIL_CATEGORIES[number], z.ZodOptional<typeof crmEmailTotalsSchema>>).optional(),
}).transform((data) => {
  // No CRM antigo a categoria e o produto de cada origem vinham da primeira
  // mensagem. Só os filtros da consulta e os totais por categoria são fiéis.
  if (!data.por_origem || (data.grupos_de_origem !== undefined && data.grupos_de_origem >= data.por_origem.length)) return data;
  const por_origem = data.por_origem;
  return {
    ...data,
    grupos_de_origem: undefined,
    agrupamento_legado: "somente_origem" as const,
    por_origem: por_origem.map(row => ({ ...row, categoria: undefined, produto: undefined })),
  };
});

export type CrmAccounts = z.infer<typeof crmAccountsSchema>;
export type CrmAggregateSummary = z.infer<typeof crmSummarySchema>;
export type CrmEmailFunnel = z.infer<typeof crmEmailSchema>;
export type CrmAggregateResult<T> = {
  source: "CRM MCP · crm_resumo" | "CRM MCP · crm_funil_emails";
  checkedAt: string;
  updatedAt: null; // The current CRM contract does not expose a source refresh timestamp.
  status: "ok" | "unavailable" | "not_configured";
  data: T | null;
  message?: string;
};
