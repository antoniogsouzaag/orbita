import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { today } from "@/lib/dates";

const feed = vi.hoisted(() => vi.fn());
vi.mock("@/server/journal", () => ({ journalFeed: feed }));
vi.mock("next/image", () => ({ default: ({ alt, src }: { alt: string; src: string }) => React.createElement("img", { alt, src }) }));
vi.mock("@/components/journal/daily-context", () => ({ JournalDailyContext: () => null }));
vi.mock("@/components/journal/business-pulse", () => ({ JournalProductPulse: () => null }));
vi.mock("@/components/journal/edition-picker", () => ({ EditionPicker: () => null }));
import JournalPage from "@/app/(app)/jornal/page";

beforeEach(() => {
  vi.stubGlobal("React", React);
  const article = { data: today(), resumo: "Síntese com fontes e próximo passo.", conteudo: "Análise atribuída, sem execução automática.", destaque: false, pontos: ["Próximo passo concreto"], fontes: [], autor: "Íris", recebidoEm: new Date().toISOString(), legado: false };
  feed.mockResolvedValue({ data: today(), parcial: false, consultadoEm: new Date().toISOString(), articles: [
    { ...article, id: "news", secao: "ia", titulo: "Notícia do setor" },
    { ...article, id: "radar", secao: "radar", titulo: "Melhoria para a AG LABS" },
  ] });
});
it("separa notícias e radar, mantém a edição e filtra a matéria aplicada", async () => {
  const html = renderToStaticMarkup(await JournalPage({ searchParams: Promise.resolve({ data: today(), secao: "radar" }) }));
  expect(html).toContain("Notícias de IA");
  expect(html).toContain("Radar AG LABS");
  expect(html).toContain(`data=${today()}&amp;secao=ia`);
  expect(html).toContain("Melhoria para a AG LABS");
  expect(html).not.toContain("Notícia do setor");
  expect(html).toContain("Abrir radar e próximos passos");
});
it("não apresenta falha de consulta como edição vazia", async () => {
  feed.mockRejectedValue(new Error("fixture indisponível"));
  const html = renderToStaticMarkup(await JournalPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Não foi possível consultar as matérias");
  expect(html).not.toContain("nenhuma matéria recebida");
});
