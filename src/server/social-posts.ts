import "server-only";
import { asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { socialPosts, type SocialPost } from "@/db/schema";
import { invalidateDeliveries } from "./social-deliveries";
import { postStoredMedia, removePostObjects } from "./social-media";
import { alreadyPublishedError, nextFreeSlot, SOCIAL_BRANDS, SOCIAL_FORMATS, SOCIAL_NETWORKS, SOCIAL_STAGES, stageError, type SocialNetwork, type SocialStage } from "@/lib/social-pipeline";

const optionalText = (max: number) => z.string().trim().max(max).transform(v => v || null).nullable().optional();
const optionalUrl = z.string().trim().max(2000).transform(v => v || null).nullable().optional().refine(v => !v || /^https?:\/\//.test(v), "Use um link http(s).");

export const socialPostSchema = z.object({
  brand: z.enum(SOCIAL_BRANDS),
  network: z.enum(SOCIAL_NETWORKS),
  format: z.enum(SOCIAL_FORMATS),
  title: z.string().trim().min(1).max(200),
  hook: optionalText(300),
  caption: optionalText(70000),
  cta: optionalText(300),
  mediaUrl: optionalUrl,
  referenceUrl: optionalUrl,
  publishedUrl: optionalUrl,
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  checks: z.object({
    keyword: z.string().trim().max(40).regex(/^[\p{L}\d_-]*$/u, "Palavra-chave sem espaços.").transform(v => v.toUpperCase() || null).nullable().optional(),
    pageUrl: optionalUrl,
    deliveryMessage: optionalText(1000),
    mediaId: z.string().trim().regex(/^\d{0,30}$/, "media_id do Instagram é numérico.").transform(v => v || null).nullable().optional(),
  }).optional(),
  notes: optionalText(5000),
});
export type SocialPostInput = z.input<typeof socialPostSchema>;

const asQuality = (p: Pick<SocialPost, "brand" | "network" | "hook" | "caption" | "cta" | "mediaUrl" | "referenceUrl" | "scheduledAt" | "checks">) => ({ ...p, network: p.network as SocialNetwork });

export async function listSocialPosts(): Promise<SocialPost[]> {
  const db = await getDb();
  // Publicados antigos saem da visão operacional para manter a tela leve.
  return db.select().from(socialPosts)
    .where(sql`${socialPosts.stage} <> 'publicado' OR ${socialPosts.updatedAt} > now() - interval '30 days'`)
    .orderBy(asc(socialPosts.scheduledAt), desc(socialPosts.updatedAt)).limit(300);
}

export async function createSocialPost(raw: unknown) {
  const data = socialPostSchema.parse(raw);
  const db = await getDb();
  invalidateDeliveries();
  // Sem data, entra no próximo dia livre da marca às 20h (1 post por dia).
  const scheduledAt = data.scheduledAt ? new Date(data.scheduledAt) : nextFreeSlot(await db.select({ id: socialPosts.id, brand: socialPosts.brand, stage: socialPosts.stage, scheduledAt: socialPosts.scheduledAt }).from(socialPosts), data.brand);
  const [row] = await db.insert(socialPosts).values({ ...data, scheduledAt, checks: data.checks ?? {} }).returning();
  return row;
}

async function current(id: string) {
  const db = await getDb();
  const [row] = await db.select().from(socialPosts).where(eq(socialPosts.id, z.string().uuid().parse(id)));
  if (!row) throw new Error("Post não encontrado.");
  return row;
}

export async function updateSocialPost(id: string, raw: unknown) {
  const before = await current(id);
  const data = socialPostSchema.parse(raw);
  // Campos gravados pelo sistema (Postiz, n8n) nunca são apagados por uma edição do post.
  const sys = Object.fromEntries((["postiz", "n8nCodeDone", "n8nPostDone", "arquivo", "agendamento", "vinculadoPeloFechamento"] as const).filter(k => before.checks?.[k] !== undefined).map(k => [k, before.checks![k]]));
  const next = { ...data, scheduledAt: data.scheduledAt ? new Date(data.scheduledAt) : before.scheduledAt, checks: { ...(data.checks ?? {}), ...sys } };
  // Post já criado no Postiz sai na data de lá: trocar só aqui deixaria a Órbita mostrando um horário que não vale.
  const moved = next.scheduledAt && before.scheduledAt && Math.abs(next.scheduledAt.getTime() - before.scheduledAt.getTime()) >= 60_000;
  if (moved && before.checks?.postiz && ["agendado", "publicado"].includes(before.stage)) throw new Error("Este post já está no Postiz: a data só muda lá. A Órbita acompanha o horário do Postiz.");
  // Editar um post já aprovado não pode deixá-lo sem os requisitos de qualidade.
  const error = stageError(asQuality({ ...before, ...next }), before.stage as SocialStage);
  if (error && ["aprovado", "agendado", "publicado"].includes(before.stage)) throw new Error(error);
  const db = await getDb();
  invalidateDeliveries();
  const [row] = await db.update(socialPosts).set({ ...next, updatedAt: new Date() }).where(eq(socialPosts.id, before.id)).returning();
  return row;
}

export async function moveSocialPost(id: string, stage: SocialStage) {
  const to = z.enum(SOCIAL_STAGES).parse(stage);
  const before = await current(id);
  // Aprovar = agendar: post que já saiu nem muda de etapa, para não parecer que falta agendar.
  const error = (to === "aprovado" ? alreadyPublishedError(before) : null) ?? stageError(asQuality(before), to);
  if (error) throw new Error(error);
  const db = await getDb();
  invalidateDeliveries();
  const [row] = await db.update(socialPosts).set({ stage: to, updatedAt: new Date() }).where(eq(socialPosts.id, before.id)).returning();
  return row;
}

/** Revisão reprovada com motivo: volta para Rascunho, guarda a nota no post e em checks.ajuste para o agente achar. */
export async function requestSocialAdjustment(id: string, nota: string) {
  const text = z.string().trim().min(3, "Diga o que precisa mudar.").max(2000).parse(nota);
  const before = await current(id);
  if (!["revisao", "aprovado", "falhou"].includes(before.stage)) throw new Error("Só dá para pedir ajuste de post em Revisão, Aprovado ou Falhou. Agendado já está no Postiz.");
  const at = new Date();
  const stamp = at.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const db = await getDb();
  invalidateDeliveries();
  const [row] = await db.update(socialPosts).set({
    stage: "rascunho", checks: { ...before.checks, ajuste: { nota: text, at: at.toISOString() } },
    notes: `${before.notes ?? ""}

[Ajuste pedido ${stamp}] ${text}`.trim(), updatedAt: at,
  }).where(eq(socialPosts.id, before.id)).returning();
  return row;
}

/** Apaga o post; as linhas de mídia saem em cascata e os objetos do bucket logo depois (o que falhar, a limpeza diária pega). */
export async function deleteSocialPost(id: string) {
  const postId = z.string().uuid().parse(id);
  const db = await getDb();
  invalidateDeliveries();
  const stored = await postStoredMedia(postId);
  await db.delete(socialPosts).where(eq(socialPosts.id, postId));
  await removePostObjects(stored);
}

/** Cria adaptação do post para outra rede, voltando para rascunho e exigindo nova revisão. */
export async function duplicateSocialPost(id: string, network: SocialNetwork) {
  const src = await current(id);
  const to = z.enum(SOCIAL_NETWORKS).parse(network);
  const db = await getDb();
  invalidateDeliveries();
  const [row] = await db.insert(socialPosts).values({
    brand: src.brand, network: to, format: src.format, stage: "rascunho", title: src.title, hook: src.hook, caption: src.caption, cta: src.cta,
    mediaUrl: src.mediaUrl, referenceUrl: src.referenceUrl, scheduledAt: src.scheduledAt, checks: {}, notes: `Adaptado de ${src.network} (${src.id}).`,
  }).returning();
  return row;
}
