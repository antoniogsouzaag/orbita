import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { socialPosts } from "@/db/schema";
import { captionToHtml } from "@/lib/social-postiz";
import { createSocialPost, moveSocialPost } from "@/server/social-posts";
import { saveSocialMedia } from "@/server/social-media";
import { PostizLimitError, resetPostizBudget, retryPendingSchedules, scheduleSocialPost, syncScheduledPosts } from "@/server/social-publish";

const BASE = "https://postiz.test/public/v1";
const GROUP = "8b2560ec-d5c9-4290-9bf7-4b71555ed766";
const channels = ["instagram-standalone", "facebook", "linkedin-page", "threads", "youtube"].map((identifier, i) => ({ id: `ch-${identifier}`, name: `AG LABS ${i}`, identifier, customer: { id: GROUP, name: "AG LABS" } }));
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 1, 2]);
const origin = "https://orb.example";

type Fake = { created: { body: { type: string; date: string; posts: { integration: { id: string } }[] } }[]; uploads: number; createStatus: () => { status: number; headers?: Record<string, string> } | null; remote: { publishDate: string; [k: string]: unknown }[] };
let fake: Fake;
beforeEach(async () => {
  vi.stubEnv("POSTIZ_API_URL", BASE);
  vi.stubEnv("POSTIZ_API_KEY", "chave-teste");
  await resetPostizBudget();
  fake = { created: [], uploads: 0, createStatus: () => null, remote: [] };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
    if (url === `${BASE}/integrations`) return json(channels);
    // Como o Postiz de verdade: só devolve o que está dentro da janela pedida.
    if (url.startsWith(`${BASE}/posts?`)) {
      const q = new URL(url).searchParams, from = Date.parse(q.get("startDate")!), to = Date.parse(q.get("endDate")!);
      return json({ posts: fake.remote.filter(r => Date.parse(r.publishDate) >= from && Date.parse(r.publishDate) <= to) });
    }
    if (url === `${BASE}/upload`) { fake.uploads++; return json({ id: `up-${fake.uploads}`, path: `https://postiz.test/u/${fake.uploads}.jpg` }); }
    if (url === `${BASE}/posts` && init?.method === "POST") {
      const forced = fake.createStatus();
      if (forced) return new Response("ThrottlerException: Too Many Requests", { status: forced.status, headers: forced.headers });
      fake.created.push({ body: JSON.parse(String(init.body)) });
      return json([{ postId: `pz-${fake.created.length}` }]);
    }
    if (url.startsWith(origin) || url.includes("/redes/aglabs-tela-final.jpg")) return new Response(bytes, { status: 200 });
    throw new Error(`fetch inesperado: ${url}`);
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const ready = { brand: "aglabs", network: "instagram", hook: "Seu app pronto em sete dias", caption: "Legenda do post de teste com texto suficiente para comparar.", cta: "Salve o post" };
async function post(format: string, files: [string, string][], extra: Record<string, unknown> = {}) {
  const p = await createSocialPost({ ...ready, format, title: `Agendar ${format} ${Math.random()}`, scheduledAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), ...extra });
  for (const [name, type] of files) await saveSocialMedia({ bytes, filename: name, contentType: type, postId: p.id, origin });
  await (await getDb()).update(socialPosts).set({ stage: "aprovado" }).where(eq(socialPosts.id, p.id));
  return p;
}

describe("agendamento no Postiz", () => {
  it("reel com v1 e v2 sai com um vídeo só, em todas as redes da marca", async () => {
    const p = await post("reels", [["AGLABS-mundos.mp4", "video/mp4"], ["AGLABS-mundos-v2.mp4", "video/mp4"]]);
    const r = await scheduleSocialPost(p.id);
    expect(r.post.stage).toBe("agendado");
    expect(fake.uploads).toBe(1);
    expect(fake.created).toHaveLength(5); // Instagram, Facebook, LinkedIn, Threads, YouTube
    expect(fake.created.every(c => c.body.type === "schedule")).toBe(true);
  });

  it("publicar agora manda type now e grava a hora de agora", async () => {
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    const r = await scheduleSocialPost(p.id, { modo: "agora" });
    expect(fake.created[0].body.type).toBe("now");
    expect(Math.abs(r.post.scheduledAt!.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("horário escolhido para hoje é respeitado (sem empurrar para as 20h de outro dia)", async () => {
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    const when = new Date(Date.now() + 30 * 60_000);
    const r = await scheduleSocialPost(p.id, { modo: "data", quando: when.toISOString() });
    expect(r.post.scheduledAt!.toISOString()).toBe(when.toISOString());
    expect(fake.created[0].body.date).toBe(when.toISOString());
    await expect(scheduleSocialPost((await post("imagem", [["c.jpg", "image/jpeg"]])).id, { modo: "data", quando: new Date(Date.now() + 60_000).toISOString() })).rejects.toThrow(/5 minutos/);
  });

  it("mais de 10 mídias ou dois vídeos param antes de qualquer pedido ao Postiz", async () => {
    const many = await post("carrossel", Array.from({ length: 11 }, (_, i) => [`s-${String(i + 1).padStart(2, "0")}.jpg`, "image/jpeg"] as [string, string]));
    await expect(scheduleSocialPost(many.id)).rejects.toThrow(/11 mídias; o Instagram aceita até 10/);
    const two = await post("reels", [["a.mp4", "video/mp4"], ["b.mp4", "video/mp4"]]);
    await expect(scheduleSocialPost(two.id)).rejects.toThrow(/único vídeo/);
    expect(fake.uploads).toBe(0);
    expect(fake.created).toHaveLength(0);
  });

  it("limite no meio: o Instagram sai, as outras redes ficam anotadas e são retomadas depois", async () => {
    vi.stubEnv("POSTIZ_API_LIMIT", "30");
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    let calls = 0;
    fake.createStatus = () => (++calls > 2 ? { status: 429, headers: { "retry-after": "1800" } } : null);
    const r = await scheduleSocialPost(p.id);
    expect(r.post.stage).toBe("agendado");
    expect(Object.keys(r.postiz.canais ?? {})).toEqual(["instagram", "facebook"]);
    expect(Object.values(r.postiz.erros ?? {}).every(m => m.startsWith("limite do Postiz"))).toBe(true);
    expect(r.falhas).toHaveLength(2); // LinkedIn e Threads (YouTube não recebe imagem)
    // Durante a pausa, nem tenta: nada novo é criado.
    await expect(scheduleSocialPost(p.id)).rejects.toBeInstanceOf(PostizLimitError);
    await resetPostizBudget();
    fake.createStatus = () => null;
    const again = await scheduleSocialPost(p.id);
    expect(Object.keys(again.postiz.canais ?? {}).sort()).toEqual(["facebook", "instagram", "linkedin", "threads"]);
    expect(fake.uploads).toBe(1); // o upload foi reaproveitado
  });

  it("sem espaço para o canal principal: fica Aprovado com o agendamento pendente", async () => {
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    fake.createStatus = () => ({ status: 429 });
    await expect(scheduleSocialPost(p.id)).rejects.toThrow(/Limite de criação de posts do Postiz/);
    const [row] = await (await getDb()).select().from(socialPosts).where(eq(socialPosts.id, p.id));
    expect(row.stage).toBe("aprovado");
    expect(row.checks.agendamento).toMatchObject({ pendente: true });
  });
});

describe("fechamento", () => {
  it("vincula post que saiu direto pelo Postiz com a mesma legenda e marca publicado", async () => {
    const p = await post("reels", [["AGLABS-mundos-v2.mp4", "video/mp4"]], { caption: "MUNDOS: três mundos, um só agente que trabalha por você enquanto dorme." });
    fake.remote = [
      { id: "outro", state: "PUBLISHED", publishDate: new Date().toISOString(), content: captionToHtml("Post diferente que não tem nada a ver com este aqui."), integration: { id: "ch-instagram-standalone" } },
      { id: "mundos-ig", state: "PUBLISHED", publishDate: new Date().toISOString(), releaseURL: "https://instagram.com/p/xyz", releaseId: "1789", content: captionToHtml("MUNDOS: três mundos, um só agente que trabalha por você enquanto dorme."), integration: { id: "ch-instagram-standalone" } },
      { id: "mundos-fb", state: "PUBLISHED", publishDate: new Date().toISOString(), content: captionToHtml("MUNDOS: três mundos, um só agente que trabalha por você enquanto dorme."), integration: { id: "ch-facebook" } },
    ];
    const r = await syncScheduledPosts();
    expect(r.linked).toBeGreaterThanOrEqual(1);
    const [row] = await (await getDb()).select().from(socialPosts).where(eq(socialPosts.id, p.id));
    expect(row).toMatchObject({ stage: "publicado", publishedUrl: "https://instagram.com/p/xyz" });
    expect(row.checks).toMatchObject({ mediaId: "1789", vinculadoPeloFechamento: true, postiz: { postId: "mundos-ig" } });
  });
});

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
/** Post já publicado no Postiz, no Instagram da AG LABS. */
const out = (id: string, when: Date, caption: string, extra: Record<string, unknown> = {}) => ({ id, state: "PUBLISHED", publishDate: when.toISOString(), releaseURL: `https://www.instagram.com/p/${id}/`, releaseId: "18137", content: captionToHtml(caption), integration: { id: "ch-instagram-standalone" }, ...extra });
const read = async (id: string) => (await (await getDb()).select().from(socialPosts).where(eq(socialPosts.id, id)))[0];
/** Cartão em Agendado sem vínculo com o Postiz, como fica quando o post é feito direto por lá. */
async function loose(caption: string, scheduledAt: Date, publishedUrl: string | null = null, stage = "agendado") {
  const p = await post("carrossel", [["capa-01.jpg", "image/jpeg"], ["capa-02.jpg", "image/jpeg"]], { caption });
  await (await getDb()).update(socialPosts).set({ stage, scheduledAt, publishedUrl, updatedAt: scheduledAt }).where(eq(socialPosts.id, p.id));
  return p;
}

/** Tabela limpa: cartões dos outros testes não disputam os posts nem entram na conta. */
const clean = async () => { await (await getDb()).delete(socialPosts); };

describe("fechamento de cartão agendado sem vínculo", () => {
  beforeEach(clean);
  it("link igual vincula, sem ligar para barra final e parâmetros, mesmo com a legenda diferente", async () => {
    const p = await loose("LINK IGUAL: a legenda do cartão mudou depois que o post saiu.", ago(3), "https://instagram.com/p/igual?utm_source=ig");
    fake.remote = [out("igual", ago(3), "Outra legenda qualquer que foi escrita direto no painel do Postiz."), out("vizinho", ago(3), "LINK IGUAL: a legenda do cartão mudou depois que o post saiu.")];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 1 });
    const row = await read(p.id);
    expect(row).toMatchObject({ stage: "publicado", publishedUrl: "https://www.instagram.com/p/igual/" });
    expect(row.checks).toMatchObject({ mediaId: "18137", vinculadoPeloFechamento: true, postiz: { postId: "igual", integrationId: "ch-instagram-standalone" } });
    expect(row.notes).toMatch(/vinculado pelo link/);
    expect(fake.created).toHaveLength(0);
  });

  it("link diferente não vincula, nem pela legenda igual", async () => {
    const caption = "LINK DIFERENTE: a mesma legenda foi usada em outra publicação do canal.";
    const p = await loose(caption, ago(3), "https://www.instagram.com/p/certo/");
    fake.remote = [out("errado", ago(3), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect(await read(p.id)).toMatchObject({ stage: "agendado", publishedUrl: "https://www.instagram.com/p/certo/" });
  });

  it("link igual em outra rede, apagado ou ainda na fila não vincula", async () => {
    const caption = "OUTRA REDE: o link bate, mas o post não é o do canal do cartão.";
    const p = await loose(caption, ago(3), "https://www.instagram.com/p/rede/");
    fake.remote = [out("rede", ago(3), caption, { integration: { id: "ch-facebook" } }), out("rede", ago(3), caption, { deletedAt: ago(2).toISOString() }), out("rede", ago(3), caption, { state: "QUEUE" })];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect((await read(p.id)).stage).toBe("agendado");
  });

  it("sem link: um único post com a legenda, perto da data, vincula", async () => {
    const caption = "SEM LINK: só existe uma publicação com esta legenda no canal.";
    const p = await loose(caption, ago(3));
    fake.remote = [out("unico", ago(3), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 1 });
    const row = await read(p.id);
    expect(row).toMatchObject({ stage: "publicado", publishedUrl: "https://www.instagram.com/p/unico/" });
    expect(row.notes).toMatch(/vinculado pela legenda/);
  });

  it("sem link e com duas legendas parecidas não vincula", async () => {
    const start = "PARECIDAS: estas duas publicações começam com o mesmo texto, letra por letra, até bem depois";
    const p = await loose(`${start} da parte um.`, ago(3));
    fake.remote = [out("parte-1", ago(3), `${start} da parte um.`), out("parte-2", ago(1), `${start} da parte dois.`)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect((await read(p.id)).stage).toBe("agendado");
  });

  it("sem link: publicado longe da data marcada não vincula", async () => {
    const caption = "LONGE DA DATA: a legenda bate, mas o post saiu dias depois do marcado.";
    const p = await loose(caption, ago(9));
    fake.remote = [out("longe", ago(4), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect((await read(p.id)).stage).toBe("agendado");
  });

  it("um post que serve a dois cartões não vincula nenhum dos dois", async () => {
    const caption = "DISPUTA: dois cartões com a mesma legenda e uma publicação só.";
    const a = await loose(caption, ago(3)), b = await loose(caption, ago(3));
    fake.remote = [out("disputado", ago(3), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect([(await read(a.id)).stage, (await read(b.id)).stage]).toEqual(["agendado", "agendado"]);
  });

  it("post de 28 dias atrás é encontrado, e o de 40 dias também", async () => {
    const a = await loose("VINTE E OITO DIAS: saiu bem antes da janela normal de duas semanas.", ago(28), "https://www.instagram.com/p/d28/");
    const b = await loose("QUARENTA DIAS: o cartão não é mexido há mais de um mês.", ago(40), "https://www.instagram.com/p/d40/");
    fake.remote = [out("d28", ago(28), "x"), out("d40", ago(40), "x")];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 2 });
    expect([(await read(a.id)).stage, (await read(b.id)).stage]).toEqual(["publicado", "publicado"]);
  });

  it("a busca maior não estende a procura pela legenda dos cartões em Aprovado", async () => {
    const caption = "APROVADO ANTIGO: publicação parecida de quase um mês atrás.";
    const approved = await loose(caption, ago(1), null, "aprovado");
    const late = await loose("ATRASADO: puxa o começo da busca para trás.", ago(28), "https://www.instagram.com/p/puxa/");
    fake.remote = [out("antigo", ago(27), caption), out("puxa", ago(28), "x")];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 1 });
    expect([(await read(approved.id)).stage, (await read(late.id)).stage]).toEqual(["aprovado", "publicado"]);
  });

  it("vínculo com post apagado e refeito no Postiz: troca para o post do link, sem criar nada", async () => {
    const p = await loose("REFEITO: a Órbita agendou, e o post foi refeito no painel do Postiz.", ago(28), "https://www.instagram.com/p/refeito/");
    const canal = (postId: string, ch: string) => ({ postId, integrationId: `ch-${ch}` });
    const postiz = { ...canal("velho-ig", "instagram-standalone"), scheduledFor: ago(28).toISOString(), at: ago(38).toISOString(), canais: { instagram: canal("velho-ig", "instagram-standalone"), facebook: canal("velho-fb", "facebook") } };
    await (await getDb()).update(socialPosts).set({ checks: { postiz } }).where(eq(socialPosts.id, p.id));
    fake.remote = [out("refeito", ago(28), "x")];
    expect(await syncScheduledPosts()).toMatchObject({ checked: 1, linked: 1 });
    const row = await read(p.id);
    expect(row).toMatchObject({ stage: "publicado", publishedUrl: "https://www.instagram.com/p/refeito/" });
    expect(row.checks.postiz).toEqual({ ...canal("refeito", "instagram-standalone"), scheduledFor: fake.remote[0].publishDate, at: expect.any(String) });
    await expect(scheduleSocialPost(p.id)).rejects.toThrow(/já foi publicado/);
    expect(fake.created).toHaveLength(0);
  });

  it("vínculo com post que ainda existe no Postiz não é trocado", async () => {
    const caption = "AINDA NA FILA: o post do cartão existe e está atrasado no Postiz.";
    const p = await loose(caption, ago(1), "https://www.instagram.com/p/outro/");
    await (await getDb()).update(socialPosts).set({ checks: { postiz: { postId: "na-fila", integrationId: "ch-instagram-standalone", scheduledFor: ago(1).toISOString(), at: ago(5).toISOString() } } }).where(eq(socialPosts.id, p.id));
    fake.remote = [out("na-fila", ago(1), caption, { state: "QUEUE", releaseURL: null }), out("outro", ago(1), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ published: 0, linked: 0 });
    expect(await read(p.id)).toMatchObject({ stage: "agendado", checks: { postiz: { postId: "na-fila" } } });
  });

  it("cartão com data futura não muda", async () => {
    const caption = "DATA FUTURA: ainda não chegou a hora deste cartão sair.";
    const p = await loose(caption, new Date(Date.now() + 2 * DAY), "https://www.instagram.com/p/futuro/");
    fake.remote = [out("futuro", ago(1), caption)];
    expect(await syncScheduledPosts()).toMatchObject({ linked: 0 });
    expect((await read(p.id)).stage).toBe("agendado");
  });
});

describe("post que já saiu não é criado de novo", () => {
  beforeEach(clean);
  const nada = () => { expect(fake.created).toHaveLength(0); expect(fake.uploads).toBe(0); };

  it("com link publicado e sem vínculo: agendar e aprovar são recusados, e a etapa não muda", async () => {
    const p = await loose("TRAVA: já está no ar, com o link gravado no cartão.", ago(3), "https://www.instagram.com/p/trava/");
    for (const modo of ["auto", "agora"] as const) await expect(scheduleSocialPost(p.id, { modo })).rejects.toThrow(/já foi publicado \(https:\/\/www\.instagram\.com\/p\/trava\/\)/);
    await expect(moveSocialPost(p.id, "aprovado")).rejects.toThrow(/já foi publicado/);
    expect((await read(p.id)).stage).toBe("agendado");
    nada();
  });

  it("a nova tentativa automática pula o post que já saiu", async () => {
    const p = await loose("NOVA TENTATIVA: ficou pendente, mas saiu direto pelo Postiz.", ago(3), "https://www.instagram.com/p/pendente/", "aprovado");
    await (await getDb()).update(socialPosts).set({ checks: { agendamento: { pendente: true, motivo: "limite", at: ago(3).toISOString() } } }).where(eq(socialPosts.id, p.id));
    expect(await retryPendingSchedules()).toMatchObject({ tentados: 0 });
    expect((await read(p.id)).stage).toBe("aprovado");
    nada();
  });

  it("depois de vinculado pelo fechamento, não repete nas outras redes", async () => {
    const p = await loose("VINCULADO: Facebook, LinkedIn e Threads também saíram direto.", ago(3), "https://www.instagram.com/p/vinculado/");
    fake.remote = [out("vinculado", ago(3), "x")];
    await syncScheduledPosts();
    expect((await read(p.id)).stage).toBe("publicado");
    await expect(scheduleSocialPost(p.id)).rejects.toThrow(/já foi publicado/);
    await expect(moveSocialPost(p.id, "aprovado")).rejects.toThrow(/já foi publicado/);
    await retryPendingSchedules();
    nada();
  });

  it("post agendado pela Órbita segue o caminho normal: publicado, com link, e sem criação repetida", async () => {
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]], { caption: "NORMAL: agendado pela Órbita e publicado na data marcada." });
    const when = (await scheduleSocialPost(p.id)).post.scheduledAt!;
    expect(fake.created).toHaveLength(4);
    fake.remote = [{ id: "pz-1", state: "PUBLISHED", publishDate: when.toISOString(), releaseURL: "https://www.instagram.com/p/normal/", releaseId: "99" }];
    expect(await syncScheduledPosts(new Date(when.getTime() + 3_600_000))).toMatchObject({ published: 1, linked: 0 });
    expect(await read(p.id)).toMatchObject({ stage: "publicado", publishedUrl: "https://www.instagram.com/p/normal/" });
    expect(await scheduleSocialPost(p.id)).toMatchObject({ already: true });
    expect(fake.created).toHaveLength(4);
  });
});

describe("conta de criações e data no Postiz", () => {
  it("a conta sobrevive a reinício do servidor (fica no banco)", async () => {
    const { createBudget, loadPostizBudget } = await import("@/server/postiz-budget");
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    await scheduleSocialPost(p.id); // Instagram, Facebook, LinkedIn e Threads
    createBudget.reset(); // reinício: a memória volta vazia
    await loadPostizBudget();
    expect(createBudget.state().used).toBe(4);
  });
  it("data de post já agendado no Postiz não muda só pela Órbita", async () => {
    const { updateSocialPost } = await import("@/server/social-posts");
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    const r = await scheduleSocialPost(p.id);
    await expect(updateSocialPost(p.id, { ...ready, format: "imagem", title: r.post.title, mediaUrl: r.post.mediaUrl, scheduledAt: new Date(Date.now() + 9 * 86_400_000).toISOString() })).rejects.toThrow(/só muda lá/);
    // Mesma data (como a tela manda ao salvar a legenda) continua valendo.
    await expect(updateSocialPost(p.id, { ...ready, format: "imagem", title: "Novo título", mediaUrl: r.post.mediaUrl, scheduledAt: r.post.scheduledAt!.toISOString() })).resolves.toMatchObject({ title: "Novo título" });
  });
});

describe("retomada depois do horário", () => {
  it("rede extra retomada depois que o post já saiu vai como publicar agora, não com data passada", async () => {
    const p = await post("imagem", [["capa.jpg", "image/jpeg"]]);
    let calls = 0;
    fake.createStatus = () => (++calls > 1 ? { status: 429, headers: { "retry-after": "1800" } } : null);
    const first = await scheduleSocialPost(p.id);
    const db = await getDb();
    const past = new Date(Date.now() - 3_600_000).toISOString();
    await db.update(socialPosts).set({ checks: { ...first.post.checks, postiz: { ...first.postiz, scheduledFor: past } } }).where(eq(socialPosts.id, p.id));
    await resetPostizBudget();
    fake.createStatus = () => null;
    fake.created = [];
    await scheduleSocialPost(p.id);
    expect(fake.created.length).toBe(3); // Facebook, LinkedIn e Threads
    expect(fake.created.every(c => c.body.type === "now")).toBe(true);
  });
});
