/** Regras puras do agendamento no Postiz (sem rede). Espelham o agendar-fila-postiz.mjs do repo marketing,
 *  que é o caminho validado em produção desde 30/09/2026. */
import type { SocialBrand, SocialNetwork } from "./social-pipeline";

export type PostizChannel = { id: string; name: string; identifier: string; disabled?: boolean; customer?: { id: string; name: string } | null };
export type PostizMedia = { id: string; path: string };

const escapeHtml = (t: string) => t.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** Um <p> por linha e <p>⠀</p> (braille em branco) por linha vazia: o Postiz troca cada <p> por uma quebra e descarta <br>. */
export function captionToHtml(text: string) {
  return text.trim().split(/\r?\n/).map(l => l.trim())
    .map(l => l ? `<p>${escapeHtml(l.replace(/\*\*|__/g, ""))}</p>` : "<p>⠀</p>").join("");
}

// Grupos (customers) do Postiz por marca. Members ainda não tem grupo próprio: cai no nome do canal.
const BRAND_GROUPS: Record<SocialBrand, { groups: string[]; name: RegExp }> = {
  aglabs: { groups: ["8b2560ec-d5c9-4290-9bf7-4b71555ed766"], name: /ag[ _]?labs/i },
  mecard: { groups: ["93b212db-9b05-4841-a6ba-e0bcc2c70837"], name: /mecard/i },
  barberias: { groups: [], name: /barber/i },
  members: { groups: [], name: /members/i },
};
const NETWORK_ID: Record<SocialNetwork, RegExp> = {
  instagram: /^instagram(-standalone)?$/, tiktok: /^tiktok$/, youtube: /^youtube$/, linkedin: /^linkedin(-page)?$/, threads: /^threads$/, facebook: /^facebook$/,
};

/** Marca e rede de um canal do Postiz (caminho inverso do pickChannel). Canal sem marca reconhecida devolve null. */
export function channelIdentity(c: PostizChannel): { brand: SocialBrand; network: SocialNetwork } | null {
  const network = (Object.keys(NETWORK_ID) as SocialNetwork[]).find(n => NETWORK_ID[n].test(c.identifier));
  if (!network) return null;
  const brand = (Object.keys(BRAND_GROUPS) as SocialBrand[]).find(b => {
    const rule = BRAND_GROUPS[b];
    return c.customer?.id ? rule.groups.includes(c.customer.id) || rule.name.test(c.customer.name) : rule.name.test(c.name);
  });
  return brand ? { brand, network } : null;
}

export type RemoteListedPost = { id: string; state?: string; publishDate?: string; releaseURL?: string | null; content?: string | null; integration?: { id?: string } | null; integrationId?: string; deletedAt?: string | null };
export type ExternalPost = { id: string; brand: SocialBrand; network: SocialNetwork; stage: "agendado" | "publicado"; scheduledAt: string; title: string; publishedUrl: string | null };

/**
 * Conciliação: posts do Postiz que não nasceram na Órbita (feitos no painel, pelo OpenClaw etc.).
 * Ignora ids já vinculados, apagados, com erro e canais de marca desconhecida. Não grava nada: só leitura.
 */
export function reconcileExternal(remote: RemoteListedPost[], channels: PostizChannel[], linkedIds: Set<string>): ExternalPost[] {
  const byId = new Map(channels.map(c => [c.id, channelIdentity(c)]));
  const out: ExternalPost[] = [];
  for (const r of remote) {
    if (!r.publishDate || r.deletedAt || r.state === "ERROR" || linkedIds.has(r.id)) continue;
    const who = byId.get(r.integration?.id ?? r.integrationId ?? "");
    if (!who) continue;
    const text = (r.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    out.push({ id: `postiz:${r.id}`, ...who, stage: r.state === "PUBLISHED" ? "publicado" : "agendado", scheduledAt: new Date(r.publishDate).toISOString(), title: text.slice(0, 80) || "Post feito fora da Órbita", publishedUrl: r.releaseURL ?? null });
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
/** Texto comparável de uma legenda (HTML do Postiz ou texto da Órbita): sem tags, negrito, espaços e o ⠀ das linhas vazias. */
export function captionFingerprint(text: string) {
  return text.replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/[⠀*_]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}
/** Mesmo texto no começo da legenda (até 80 caracteres, mínimo 30): é o post da Órbita que saiu direto pelo Postiz. */
export function sameCaption(remote: string | null | undefined, caption: string | null | undefined) {
  const a = captionFingerprint(remote ?? ""), b = captionFingerprint(caption ?? "");
  const n = Math.min(80, b.length);
  return n >= 30 && a.slice(0, n) === b.slice(0, n);
}

/**
 * Link público comparável: sem protocolo, `www.` ou `m.`, parâmetros, âncora e barra final. No YouTube e no Facebook,
 * `v`, `story_fbid` e `fbid` ficam, porque podem ser a única parte que diz qual é o post. No Instagram, `/p/`, `/reel/` e
 * `/perfil/p/` com o mesmo código são o mesmo post. Link sem caminho (só o domínio) não identifica post nenhum e devolve null.
 */
export function linkKey(url: string | null | undefined): string | null {
  try {
    const u = new URL((url ?? "").trim());
    const host = u.hostname.replace(/^(?:www|m)\./, ""), path = u.pathname.replace(/\/+$/, "");
    if (!path) return null;
    const code = host === "instagram.com" && path.match(/^(?:\/[^/]+)?\/(?:p|reels?|tv)\/([^/]+)$/)?.[1];
    if (code) return `${host}/p/${code}`;
    // No YouTube e no Facebook, o código do post pode estar só nos parâmetros.
    const ids = /(^|\.)(youtube|facebook)\.com$/.test(host) ? ["v", "story_fbid", "fbid"].flatMap(k => u.searchParams.get(k) ? [`${k}=${u.searchParams.get(k)}`] : []) : [];
    return `${host}${path}${ids.length ? `?${ids.join("&")}` : ""}`;
  } catch { return null; }
}

type Card = { id: string; brand: string; network: string; publishedUrl: string | null; caption: string | null; scheduledAt: Date | null };
/** Sem link no cartão, a legenda só vale para post publicado a até um dia da data marcada. */
const CAPTION_MAX_GAP_MS = 86_400_000;

/**
 * Cartão "agendado" cuja data já passou e sem vínculo que valha: qual post publicado é o dele. `published` são os posts do
 * Postiz já publicados e ainda sem dono; `unlinked`, todos os cartões sem vínculo que valha (inclusive os de `overdue`),
 * que podem disputar o mesmo post; `sameChannel` diz se o post saiu na marca e na rede do cartão.
 * Com link no cartão, só vale o link igual (não cai para a legenda). Sem link, a legenda só vale com um único candidato,
 * perto da data marcada. Post que serve a mais de um cartão, ou cartão com mais de um candidato, é dúvida: fica como está.
 */
export function matchOverdue<T extends RemoteListedPost>(overdue: Card[], unlinked: Card[], published: T[], sameChannel: (post: T, card: Card) => boolean) {
  const found = new Map<string, { post: T; by: "link" | "legenda" }>();
  const byLink = (r: T, c: Card) => linkKey(c.publishedUrl) !== null && linkKey(c.publishedUrl) === linkKey(r.releaseURL) && sameChannel(r, c);
  const byCaption = (r: T, c: Card) => sameCaption(r.content, c.caption) && sameChannel(r, c);
  for (const c of overdue) {
    const by = c.publishedUrl ? "link" as const : "legenda" as const;
    const matches = by === "link" ? byLink : byCaption;
    // Legenda igual em post que já é o link de outro cartão não conta: aquele post tem dono.
    const options = published.filter(r => matches(r, c) && (by === "link" || !unlinked.some(o => byLink(r, o))));
    if (options.length !== 1) continue;
    const [post] = options;
    if (unlinked.some(o => o.id !== c.id && (by === "link" ? byLink(post, o) : !o.publishedUrl && byCaption(post, o)))) continue;
    if (by === "legenda" && !(c.scheduledAt && Math.abs(Date.parse(post.publishDate ?? "") - c.scheduledAt.getTime()) <= CAPTION_MAX_GAP_MS)) continue;
    found.set(c.id, { post, by });
  }
  return found;
}

/** Canal ativo da marca na rede pedida. Nunca devolve canal de outra marca. */
export function pickChannel(channels: PostizChannel[], brand: SocialBrand, network: SocialNetwork, extraGroups: string[] = []): PostizChannel | null {
  const rule = BRAND_GROUPS[brand];
  const groups = [...rule.groups, ...extraGroups];
  const ofBrand = channels.filter(c => !c.disabled && NETWORK_ID[network].test(c.identifier)
    && (c.customer?.id ? groups.includes(c.customer.id) || rule.name.test(c.customer.name) : rule.name.test(c.name)));
  return ofBrand.length === 1 ? ofBrand[0] : ofBrand.find(c => c.identifier === "instagram-standalone") ?? ofBrand[0] ?? null;
}

/** `now` = o Postiz publica assim que recebe (botão "Publicar agora"); `schedule` = na data. */
export function buildSchedulePayload(input: { channel: PostizChannel; caption: string; media: PostizMedia[]; date: Date; title: string; comment?: string; isVideo?: boolean; now?: boolean }) {
  const { channel } = input;
  const settings: Record<string, unknown> = { __type: channel.identifier };
  if (/^(instagram|facebook)/.test(channel.identifier)) settings.post_type = "post";
  if (/^linkedin/.test(channel.identifier) && input.media.length > 1) { settings.post_as_images_carousel = true; settings.carousel_name = input.title; }
  if (channel.identifier === "youtube") { settings.title = input.title.slice(0, 100); settings.type = "public"; }
  const value = [{ content: captionToHtml(input.caption), image: input.media }];
  if (input.comment) value.push({ content: captionToHtml(input.comment), image: [] });
  return {
    type: input.now ? "now" : "schedule", date: input.date.toISOString(), shortLink: false, tags: [],
    posts: [{ integration: { id: channel.id }, value, settings }],
  };
}

/**
 * Nome do arquivo sem extensão e sem marca de versão: "v2-capa-01.jpg", "capa-01-v2.jpg" e "capa-01.jpg"
 * são o mesmo slide. Reenvio com outro nome substitui o anterior em vez de virar mídia extra.
 */
export function versionlessName(filename: string) {
  return filename.toLowerCase().replace(/\.[a-z0-9]+$/, "")
    .replace(/^v\d{1,2}[-_ ]+/, "")
    .replace(/[-_ ]v\d{1,2}(?=$|[-_ ])/g, "")
    .replace(/[-_ ]+$/, "");
}
/** Chave lógica da mídia: nome sem versão + tipo (imagem e vídeo com o mesmo nome são peças diferentes). */
export function mediaKey(filename: string, contentType: string) {
  const kind = contentType.startsWith("video/") ? "video" : contentType.startsWith("image/") ? "image" : contentType;
  return `${kind}:${versionlessName(filename)}`;
}

/** Ordem das mídias no carrossel: número no fim do nome (…-01.jpg, …-02.jpg); sem número, a ordem de envio. O "v2" não conta como número. */
export function orderMedia<T extends { filename: string; createdAt: Date | string }>(items: T[]) {
  const n = (f: string) => Number(/(\d+)$/.exec(versionlessName(f))?.[1] ?? Number.POSITIVE_INFINITY);
  return [...items].sort((a, b) => n(a.filename) - n(b.filename) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

/** O Instagram aceita até 10 mídias por carrossel. */
export const MAX_POST_MEDIA = 10;
export const isVideoFormat = (format: string) => format === "reels" || format === "video";

type PlanRow = { id: string; filename: string; contentType: string; createdAt: Date | string };
/**
 * O que vai para a rede, na ordem: a versão mais recente de cada slide (mesmo nome ou o nome com v2), filtrada
 * pelo formato. `superseded` são as versões antigas (nunca vão); `issues` são os bloqueios objetivos de aprovação.
 * É a mesma regra do agendamento, da tela e do MCP.
 */
export function planMedia<T extends PlanRow>(format: string, rows: T[]) {
  const eligible = mediaForFormat(format, rows);
  const time = (r: T) => new Date(r.createdAt).getTime();
  const latest = new Map<string, T>();
  for (const r of eligible) {
    const k = mediaKey(r.filename, r.contentType), cur = latest.get(k);
    if (!cur || time(cur) < time(r)) latest.set(k, r);
  }
  const active = orderMedia([...latest.values()]);
  const ids = new Set(active.map(r => r.id));
  const superseded = eligible.filter(r => !ids.has(r.id));
  const issues: string[] = [];
  if (isVideoFormat(format)) {
    if (!active.length) issues.push("Envie o MP4 do reel antes de aprovar.");
    else if (active.length > 1) issues.push(`Reel precisa de um único vídeo: há ${active.length}. Remova os que não vão.`);
  } else {
    if (!active.length) issues.push("Envie a capa e as mídias do post antes de aprovar.");
    if (active.length > MAX_POST_MEDIA) issues.push(`${active.length} mídias; o Instagram aceita até ${MAX_POST_MEDIA}. Remova ${active.length - MAX_POST_MEDIA}.`);
  }
  return { active, superseded, issues };
}

/* ───────────── Mídias por formato e por rede ───────────── */

type MediaRow = { contentType: string };
const isVideoRow = (r: MediaRow) => r.contentType.startsWith("video/");
const isImageRow = (r: MediaRow) => r.contentType.startsWith("image/");

/**
 * Mídias que entram no agendamento conforme o formato.
 * Reel/vídeo: só o MP4 (a capa em JPG viraria carrossel). Carrossel: imagens e vídeos, na ordem dos nomes
 * (carrossel misto, como o F11 Astra de 07/09). Imagem, story e texto: só imagens. Nenhum outro tipo
 * (como o layout HTML do editor) entra.
 */
export function mediaForFormat<T extends MediaRow>(format: string, rows: T[]): T[] {
  if (format === "reels" || format === "video") return rows.filter(isVideoRow);
  // Outros arquivos do post (o layout HTML do editor) nunca vão para a rede.
  if (format === "carrossel") return rows.filter(r => isImageRow(r) || isVideoRow(r));
  return rows.filter(isImageRow);
}

/**
 * Carrossel com vídeo só vai para o Instagram, o único canal validado (Postiz, 07/09). Facebook e LinkedIn
 * não aceitam vídeo dentro de carrossel, e o Threads ainda não foi testado pelo Postiz. Em vez de mandar um
 * pedaço do carrossel sem contexto, essas redes ficam de fora: devolve lista vazia.
 */
export function mediaForNetwork<T extends MediaRow>(network: SocialNetwork, format: string, rows: T[]): T[] {
  if (format !== "carrossel" || network === "instagram") return rows;
  return rows.some(isVideoRow) ? [] : rows;
}

/* ───────────── Várias redes por post (AG LABS) ───────────── */

/** Redes extras que cada marca recebe ao aprovar. YouTube só com vídeo vertical (Shorts). */
const FANOUT: Partial<Record<SocialBrand, SocialNetwork[]>> = {
  aglabs: ["instagram", "facebook", "linkedin", "threads", "youtube"],
};
export function fanoutNetworks(brand: SocialBrand, primary: SocialNetwork, isVideo: boolean): SocialNetwork[] {
  const list = FANOUT[brand] ?? [primary];
  const all = list.includes(primary) ? list : [primary, ...list];
  return all.filter(n => n !== "youtube" || isVideo);
}

// Linha do CTA de palavra-chave ("Comenta ARQUIVO que…"). Só o Instagram tem a automação da DM.
const CTA_LINE = /^.*\bComent[ae]\s+["“]?[A-Z0-9ÁÉÍÓÚÂÊÔÃÕÇ]{2,}\b.*$/gm;
const HASHTAG = /#[\p{L}\p{N}_]+/gu;
const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
const THREADS_MAX = 420;
const tidy = (t: string) => t.replace(/^[ \t]+|[ \t]+$/gm, "").replace(/ {2,}/g, " ").replace(/(\r?\n){3,}/g, "\n\n").trim();

/** Legenda de cada rede, adaptada da legenda do Instagram (mesma regra do pipeline do marketing). */
export function captionFor(network: SocialNetwork, caption: string, opts: { pageUrl?: string | null; title?: string } = {}): { content: string; comment?: string } {
  const link = opts.pageUrl ?? "";
  if (network === "instagram") return { content: tidy(caption) };
  if (network === "facebook") {
    let c = caption.replace(CTA_LINE, link ? `Material e detalhes: ${link}` : "");
    const tags = [...c.matchAll(HASHTAG)].map(m => m[0]);
    if (tags.length > 3) c = c.replace(HASHTAG, t => (tags.indexOf(t) < 3 ? t : ""));
    return { content: tidy(c) };
  }
  if (network === "linkedin") {
    const c = tidy(caption.replace(CTA_LINE, "").replace(HASHTAG, "").replace(EMOJI, ""));
    return link ? { content: `${c}\n\nLink no primeiro comentário.`, comment: link } : { content: c };
  }
  if (network === "threads") {
    // Threads aceita 500, mas o Postiz conta emoji e quebras a mais: margem de 80 caracteres.
    const tail = link ? `\n\nMaterial: ${link}` : "";
    const paras = tidy(caption.replace(CTA_LINE, "").replace(HASHTAG, "")).split(/\n{2,}/);
    let out = "";
    for (const p of paras) { const next = out ? `${out}\n\n${p}` : p; if (next.length + tail.length > THREADS_MAX) break; out = next; }
    if (!out) out = paras[0].slice(0, THREADS_MAX - 3 - tail.length).trimEnd() + "…";
    return { content: out + tail };
  }
  if (network === "youtube") {
    const c = tidy(caption.replace(CTA_LINE, link ? `Material: ${link}` : ""));
    return { content: c.slice(0, 4900) };
  }
  return { content: tidy(caption) };
}
