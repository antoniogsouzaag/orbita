/** Auditoria das entregas por palavra-chave (pura, sem rede). Detecta os erros que já aconteceram:
 *  post sem media_id na tabela, palavra-chave errada, página misturada e link quebrado. */

export type PerPostRow = { codigo: string; media_id: string; mensagem: string; nota?: string | null };
export type ByCodeRow = { codigo: string; mensagem: string };
export type AuditPost = { id: string; title: string; keyword: string; mediaId?: string | null; stage?: string; deliveryMessage?: string | null };
export type DeliveryIssue = { level: "erro" | "aviso"; kind: string; message: string; ref?: string };

const norm = (s: string) => s.trim().toUpperCase();
// O link de uma entrega antiga pode voltar por uma cópia, mesmo quando a resposta geral já foi corrigida.
// Só identifica a forma conhecida sem o nono dígito. Não adivinha o destino de outros números.
// Cada destino é lido por inteiro. Um link citado em outra URL não é um segundo destino.
// Retira só a pontuação e os adornos finais. Percorre caracteres inteiros, inclusive emojis.
function semAdorno(link: string): string {
  const chars = Array.from(link);
  while (chars.length && /[.,;:!?…*~\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D]/u.test(chars[chars.length - 1])) {
    chars.pop();
  }
  return chars.join("");
}

export const linksIn = (text: string) => [
  ...text.matchAll(/(?<![\p{L}\p{N}_.@/#?=&%+-])(_{0,2})((?:https?:\/\/|(?:www\.)?wa\.me\/)[^\s<>"'“”‘’)\]}]+)/giu),
].map(([, destaque, url]) => {
  const link = semAdorno(url);
  // Um sublinhado solto pode fazer parte do caminho. Só retirar marcas pareadas.
  if (!destaque) return link;
  return link.endsWith(destaque) ? semAdorno(link.slice(0, -destaque.length)) : destaque + link;
});

export function hasOldAgLabsWhatsApp(text?: string | null): boolean {
  return linksIn(text ?? "").some(link => /^(?:https?:\/\/)?(?:www\.)?wa\.me\/\+?556493259857\/?(?:[?#]|$)/i.test(link));
}

export const reviewWhatsApp = "Troque o link antigo do WhatsApp pelo oficial das Políticas Comerciais";

// Somente páginas públicas da marca. A medição agrupa o caminho sem parâmetros ou fragmentos.
// Não testar URLs de terceiros, textos encaminhados, credenciais ou portas alternativas.
export function contentPage(link: string): string | null {
  try {
    const url = new URL(link);
    if (url.origin !== "https://conteudo.aglabs.ia.br" || url.username || url.password) return null;
    if (!/^\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]*$/i.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

export function contentPages(text: string): string[] {
  return linksIn(text).map(contentPage).filter((page): page is string => page !== null);
}

const codeLabel = (code: string) => /^[A-Z0-9_-]{1,40}$/.test(norm(code)) ? norm(code) : "código a revisar";

export function auditDeliveries(input: { perPost: PerPostRow[]; byCode: ByCodeRow[]; posts: AuditPost[]; linkStatus?: Record<string, number> }): DeliveryIssue[] {
  const issues: DeliveryIssue[] = [];
  for (const [table, rows] of [["por post", input.perPost], ["por código", input.byCode]] as const) {
    for (const [index, row] of rows.entries()) {
      if (hasOldAgLabsWhatsApp(row.mensagem)) {
        issues.push({ level: "erro", kind: "whatsapp_antigo", message: `Resposta ${table} de ${codeLabel(row.codigo)} na posição ${index + 1} da leitura. ${reviewWhatsApp}.` });
      }
    }
  }
  const byMedia = new Map<string, PerPostRow[]>();
  for (const r of input.perPost) {
    const id = r.media_id?.trim();
    if (!id) { issues.push({ level: "erro", kind: "sem_media_id", message: `Linha ${codeLabel(r.codigo)} sem media_id na tabela por post: nunca será usada.` }); continue; }
    byMedia.set(id, [...(byMedia.get(id) ?? []), r]);
    if (!linksIn(r.mensagem).length) issues.push({ level: "aviso", kind: "sem_link", message: `media_id ${id} (${codeLabel(r.codigo)}) entrega mensagem sem link.` });
  }
  for (const [id, rows] of byMedia) if (rows.length > 1) issues.push({ level: "erro", kind: "media_duplicado", message: `media_id ${id} aparece ${rows.length} vezes (${rows.map(r => codeLabel(r.codigo)).join(", ")}): a entrega fica ambígua.` });

  // Página misturada: o mesmo link de conteúdo entregue por posts diferentes.
  const linkOwners = new Map<string, Set<string>>();
  for (const r of input.perPost) for (const l of contentPages(r.mensagem)) linkOwners.set(l, new Set([...(linkOwners.get(l) ?? []), r.media_id]));
  for (const [link, owners] of linkOwners) if (owners.size > 1) issues.push({ level: "aviso", kind: "pagina_repetida", message: `${link} é entregue por ${owners.size} posts diferentes. Confira se não houve página misturada.` });

  const codes = new Set(input.byCode.map(r => norm(r.codigo)));
  for (const p of input.posts) {
    const kw = norm(p.keyword);
    if (hasOldAgLabsWhatsApp(p.deliveryMessage)) {
      issues.push({ level: "erro", kind: "whatsapp_antigo", message: `Mensagem na Órbita para ${codeLabel(kw)}. ${reviewWhatsApp}.`, ref: p.id });
    }
    const row = p.mediaId ? byMedia.get(p.mediaId.trim())?.[0] : undefined;
    if (row && norm(row.codigo) !== kw) issues.push({ level: "erro", kind: "keyword_errada", message: `"${p.title}": a legenda pede ${codeLabel(kw)}, mas a tabela por post espera ${codeLabel(row.codigo)}.`, ref: p.id });
    else if (!row && p.mediaId && codes.has(kw)) issues.push({ level: "aviso", kind: "so_fallback", message: `"${p.title}": sem linha por post (media_id ${p.mediaId}); quem comentar ${codeLabel(kw)} recebe a mensagem genérica do código.`, ref: p.id });
    else if (!row && !codes.has(kw)) issues.push({ level: "erro", kind: "keyword_ausente", message: `"${p.title}": ${codeLabel(kw)} não está em nenhuma tabela. Quem comentar não recebe nada.`, ref: p.id });
    else if (!p.mediaId && p.stage !== "agendado") issues.push({ level: "aviso", kind: "post_sem_media_id", message: `"${p.title}": sem media_id registrado no Órbita; não dá para conferir a entrega específica. Isso não confirma a publicação.`, ref: p.id });
  }

  for (const [link, status] of Object.entries(input.linkStatus ?? {})) {
    const label = contentPage(link) ?? "Página de entrega";
    if (status < 200 || status >= 400) issues.push({ level: "erro", kind: "link_quebrado", message: `${label} respondeu ${status || "sem resposta"}.` });
    else if (status >= 300) issues.push({ level: "aviso", kind: "link_redirecionado", message: `${label} respondeu ${status}. Confira o destino do redirecionamento.` });
  }
  return issues.sort((a, b) => Number(a.level === "aviso") - Number(b.level === "aviso"));
}
