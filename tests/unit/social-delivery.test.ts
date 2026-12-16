import { describe, expect, it } from "vitest";
import { auditDeliveries, hasOldAgLabsWhatsApp, linksIn } from "@/lib/social-delivery";

const byCode = [{ codigo: "PROMPT", mensagem: "Biblioteca: https://aglabs.app.br/prompts" }, { codigo: "LUXO", mensagem: "https://conteudo.aglabs.ia.br/conteudos/luxo" }];
const perPost = [{ codigo: "PROMPT", media_id: "111", mensagem: "Aqui: https://conteudo.aglabs.ia.br/conteudos/bolsa." }];
const kinds = (i: { kind: string }[]) => i.map(x => x.kind);

describe("auditoria de entregas", () => {
  it.each(["https://wa.me/556493259857", "WHATSAPP (WA.ME/556493259857).", "Acesse https://wa.me/556493259857?text=teste", "https://www.wa.me/+556493259857/"])("reconhece o link antigo em %s", value => {
    expect(hasOldAgLabsWhatsApp(value)).toBe(true);
  });
  it.each([undefined, null, "wa.me/5564993259857", "wa.me/5564932598571", "wa.me/556493259857teste", "outra-wa.me/556493259857", "https://exemplo.wa.me/556493259857", "https://exemplo.invalid/wa.me/556493259857", "https://wa.me/123?text=556493259857", "texto sem número"])("não interpreta outro destino em %s", value => {
    expect(hasOldAgLabsWhatsApp(value)).toBe(false);
  });
  it("separa a origem, as linhas específicas e a tabela geral sem exibir a mensagem", () => {
    const mensagem = "Trecho reservado https://wa.me/556493259857?text=privado";
    const items = auditDeliveries({
      perPost: [{ ...perPost[0], mensagem }, { ...perPost[0], media_id: "222", mensagem }],
      byCode: [{ ...byCode[0], mensagem }],
      posts: [{ id: "post1", title: "Rascunho", keyword: "PROMPT", stage: "agendado", deliveryMessage: mensagem }],
    });
    expect(items).toHaveLength(4);
    expect(items.every(i => i.kind === "whatsapp_antigo" && i.level === "erro")).toBe(true);
    expect(new Set(items.map(i => i.message)).size).toBe(4);
    expect(items.find(i => i.ref === "post1")?.message).toContain("Órbita");
    expect(JSON.stringify(items)).not.toMatch(/reservado|wa\.me|privado|556493259857/);
  });
  it("extrai links sem pontuação final", () => expect(linksIn("veja https://a.com/x. e https://b.com")).toEqual(["https://a.com/x", "https://b.com"]));
  it("post ok não gera problema", () => expect(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Bolsa", keyword: "prompt", mediaId: "111" }] })).toEqual([]));
  it("post sem linha por post cai no genérico", () => expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Potes", keyword: "PROMPT", mediaId: "222" }] }))).toEqual(["so_fallback"]));
  it("palavra-chave errada", () => expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Bolsa", keyword: "LUXO", mediaId: "111" }] }))).toEqual(["keyword_errada"]));
  it("palavra-chave ausente", () => expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Muse", keyword: "MUSE", mediaId: "9" }] }))).toEqual(["keyword_ausente"]));
  it("post agendado com código pronto aguarda publicação sem aviso de media_id", () => {
    expect(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Amanhã", keyword: "PROMPT", stage: "agendado" }] })).toEqual([]);
  });
  it("post agendado continua exigindo a palavra-chave cadastrada", () => {
    expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Amanhã", keyword: "INEXISTENTE", stage: "agendado" }] }))).toEqual(["keyword_ausente"]);
  });
  it("post publicado sem identificador continua sinalizado", () => {
    expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Já publicado", keyword: "PROMPT", stage: "publicado" }] }))).toEqual(["post_sem_media_id"]);
  });
  it("identificador em post agendado ainda confere divergências de código", () => {
    expect(kinds(auditDeliveries({ perPost, byCode, posts: [{ id: "p", title: "Amanhã", keyword: "LUXO", mediaId: "111", stage: "agendado" }] }))).toEqual(["keyword_errada"]);
  });
  it("linha sem media_id, duplicada e página repetida", () => {
    const rows = [...perPost, { codigo: "PROMPT", media_id: "111", mensagem: "https://conteudo.aglabs.ia.br/conteudos/x" }, { codigo: "X", media_id: "333", mensagem: "https://conteudo.aglabs.ia.br/conteudos/bolsa" }, { codigo: "Y", media_id: "", mensagem: "oi" }];
    expect(kinds(auditDeliveries({ perPost: rows, byCode, posts: [] })).sort()).toEqual(["media_duplicado", "pagina_repetida", "sem_media_id"]);
  });
  it("link quebrado é erro e erros vêm antes de avisos", () => {
    const r = auditDeliveries({ perPost: [], byCode, posts: [{ id: "p", title: "A", keyword: "LUXO" }], linkStatus: { "https://x": 404 } });
    expect(kinds(r)).toEqual(["link_quebrado", "post_sem_media_id"]);
  });
});

describe("limites do destino da entrega", () => {
  const antigo = "wa.me/556493259857";
  it("aceita bandeiras regionais sem remover dígitos, letras ou parte de outro endereço", () => {
    for (let a = 0x1f1e6; a <= 0x1f1ff; a++) {
      for (let b = 0x1f1e6; b <= 0x1f1ff; b++) {
        const bandeira = String.fromCodePoint(a, b);
        expect(hasOldAgLabsWhatsApp(antigo + bandeira)).toBe(true);
        expect(hasOldAgLabsWhatsApp("_https://" + antigo + "_!" + bandeira + "👍")).toBe(true);
        expect(hasOldAgLabsWhatsApp("https://exemplo.invalid/?" + antigo + bandeira)).toBe(false);
        expect(hasOldAgLabsWhatsApp(antigo + "1" + bandeira)).toBe(false);
        expect(hasOldAgLabsWhatsApp(antigo + bandeira + "a")).toBe(false);
      }
    }
  });
  it.each([antigo + "!👍", "https://" + antigo + "!👍🏽", antigo + "❤️", antigo + "🙋‍♀️",
    "_" + antigo + "_", "__https://" + antigo + "__", "👉_" + antigo + "_!👍", "_" + antigo + "._",
  ])("reconhece destino direto mesmo com destaque em %s", text => {
    expect(hasOldAgLabsWhatsApp(text)).toBe(true);
  });
  it.each(["perfil_" + antigo + "_", "https://exemplo.invalid/#_" + antigo + "_!👍", "https://exemplo.invalid/?q=_" + antigo + "_",
    antigo + "_contato", antigo + "_", antigo + "!👍2", antigo + "👋/outra", antigo + "0️⃣", "abc__" + antigo + "__",
  ])("não confunde parte de um endereço ou palavra em %s", text => {
    expect(hasOldAgLabsWhatsApp(text)).toBe(false);
  });
  it("conserva sublinhados que fazem parte do caminho", () => {
    expect(linksIn("Confira https://conteudo.aglabs.ia.br/conteudos/teste_!👍")).toEqual(["https://conteudo.aglabs.ia.br/conteudos/teste_"]);
  });
  it.each(["**https://" + antigo + "**", "*" + antigo + "*", antigo + "…", "(www." + antigo + ")", "“" + antigo + "”", "[" + antigo + "]", "👉" + antigo + "!"])("reconhece formatação em %s", text => {
    expect(hasOldAgLabsWhatsApp(text)).toBe(true);
  });
  it.each(["https://exemplo.invalid/#" + antigo, "http://exemplo.invalid/?" + antigo,
    "https://exemplo.invalid/#https://" + antigo, "https://exemplo.invalid/?texto=https://" + antigo,
    "https://exemplo.invalid/" + antigo, "user@" + antigo, "outra." + antigo, "https://wa.me/123?text=" + antigo])("ignora endereço citado em %s", text => {
    expect(hasOldAgLabsWhatsApp(text)).toBe(false);
  });

  it("não exibe o texto no alerta de páginas duplicadas, quebradas ou desviadas", () => {
    const pagina = "https://conteudo.aglabs.ia.br/conteudos/guia";
    const privado = "marcador-de-privacidade";
    const rows = ["1", "2"].map(media_id => ({ codigo: "GUIA", media_id, mensagem: pagina + "?dest=" + privado + media_id }));
    const issues = auditDeliveries({ perPost: rows, byCode: [], posts: [], linkStatus: {
      [pagina + "#" + privado]: 404, ["https://" + antigo + "?text=" + privado]: 404,
      [pagina + "2?" + privado]: 302,
    } });
    expect(issues.map(i => i.kind)).toEqual(["link_quebrado", "link_quebrado", "pagina_repetida", "link_redirecionado"]);
    expect(JSON.stringify(issues)).not.toMatch(/marcador-de-privacidade|wa\.me|556493259857/);
  });
});
