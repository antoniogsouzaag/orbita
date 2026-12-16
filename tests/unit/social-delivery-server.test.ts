import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/server/social-posts", () => ({ listSocialPosts: vi.fn() }));
vi.mock("@/server/ops", () => ({ n8nInstances: () => [{ url: "https://n8n.example", apiKey: "test-key" }] }));
import { listSocialPosts } from "@/server/social-posts";
import { runDeliveryAudit } from "@/server/social-delivery";

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("aponta a cópia anterior ao n8n sem abrir o WhatsApp nem alterar outra marca", async () => {
  const base = { brand: "aglabs", network: "instagram", stage: "agendado", title: "Amanhã",
    checks: { keyword: "GUIA", deliveryMessage: "Guia https://wa.me/556493259857?text=reservado" } };
  vi.mocked(listSocialPosts).mockResolvedValue([
    { ...base, id: "origem" }, { ...base, id: "outra", brand: "members" }, { ...base, id: "rascunho", stage: "rascunho" },
  ] as never);
  const api = vi.fn(async (url: string) => Response.json({ data: url.includes("QjeiVUFbUvLlYtCx") ? [{ codigo: "GUIA", mensagem: "Material" }] : [] }));
  vi.stubGlobal("fetch", api);
  const result = await runDeliveryAudit();
  expect(result).toMatchObject({ configurado: true, posts_conferidos: 1, erros: 1, links_testados: 0,
    problemas: [{ kind: "whatsapp_antigo", ref: "origem" }] });
  expect(JSON.stringify(result)).not.toMatch(/reservado|wa\.me|556493259857/);
  expect(api.mock.calls.every(([url]) => url.startsWith("https://n8n.example/"))).toBe(true);
});

it("preserva a etapa da origem e separa agendados aguardando ID de publicados sem ID", async () => {
  const base = { brand: "aglabs", network: "instagram", checks: { keyword: "GUIA" } };
  vi.mocked(listSocialPosts).mockResolvedValue([
    { ...base, id: "scheduled", title: "Amanhã", stage: "agendado" },
    { ...base, id: "published", title: "Publicado", stage: "publicado" },
    { ...base, id: "draft", title: "Rascunho", stage: "rascunho" },
    { ...base, id: "other-brand", title: "Marca", stage: "agendado", brand: "mecard" },
  ] as never);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ data: url.includes("QjeiVUFbUvLlYtCx") ? [{ codigo: "GUIA", mensagem: "Material pronto" }] : [] })));
  const result = await runDeliveryAudit();
  expect(result).toMatchObject({ configurado: true, posts_conferidos: 2, agendados_aguardando_media_id: 1, erros: 0,
    problemas: [{ kind: "post_sem_media_id", ref: "published" }] });
});

it("consulta apenas a página pública canônica, sem telefone, parâmetro ou desvio", async () => {
  vi.mocked(listSocialPosts).mockResolvedValue([]);
  const site = "https://conteudo.aglabs.ia.br";
  const pagina = site + "/conteudos/guia";
  const antigo = "https://wa.me/556493259857?text=" + encodeURIComponent(pagina + "?privado=teste");
  const perPost = [antigo, antigo, pagina + "?privado=1", pagina + "#privado",
    site + ".invalid/privado", site + ":3000/privado", "https://privado@conteudo.aglabs.ia.br/guia",
    "https://exemplo.invalid/?texto=" + pagina, "http://conteudo.aglabs.ia.br/privado",
  ].map((mensagem, i) => ({ codigo: "GUIA", media_id: String(100 + i), mensagem }));
  const api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("https://n8n.example/")) return Response.json({ data: url.includes("NmoSW3oj920vyunS") ? perPost : [] });
    expect(init).toMatchObject({ method: "HEAD", redirect: "manual" });
    return new Response(null, { status: 302, headers: { location: antigo } });
  });
  vi.stubGlobal("fetch", api);
  const result = await runDeliveryAudit();
  expect(api.mock.calls.filter(([s]) => !s.startsWith("https://n8n.example/")).map(([s]) => s)).toEqual([pagina]);
  expect(result).toMatchObject({ links_testados: 1, erros: 2, problemas: [
    { kind: "whatsapp_antigo" }, { kind: "whatsapp_antigo" }, { kind: "pagina_repetida" }, { kind: "link_redirecionado" },
  ] });
  expect(JSON.stringify(result)).not.toMatch(/privado|wa\.me|556493259857|%3A|invalid/);
});
