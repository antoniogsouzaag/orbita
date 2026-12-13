// @vitest-environment jsdom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { today, shiftDate } from "@/lib/dates";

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

it("usa uma única navegação de editorias e oferece saída para Empresa", async () => {
  const html = renderToStaticMarkup(await JournalPage({ searchParams: Promise.resolve({}) }));
  const root = document.createElement("div"); root.innerHTML = html;
  expect(root.querySelectorAll('nav[aria-label="Editorias do Jornal"]')).toHaveLength(1);
  expect(root.querySelector('nav[aria-label="Leituras da edição"]')).toBeNull();
  expect(root.querySelector('header a[href="/empresa"]')?.textContent).toContain("Empresa");
});
it("mantém contadores indisponíveis e permite repetir a consulta na mesma seleção", async () => {
  feed.mockRejectedValue(new Error("fixture indisponível"));
  const html = renderToStaticMarkup(await JournalPage({ searchParams: Promise.resolve({ data: today(), secao: "emails", pagina: "2" }) }));
  const root = document.createElement("div"); root.innerHTML = html;
  const counts = [...root.querySelectorAll('nav[aria-label="Editorias do Jornal"] a span')];
  expect(counts).toHaveLength(4);
  expect(counts.every(node => node.textContent === "—")).toBe(true);
  expect(root.textContent).not.toContain("Recebido até");
  expect(root.querySelectorAll("article")).toHaveLength(0);
  const form = root.querySelector<HTMLFormElement>('form[action="/jornal"]')!;
  expect(form.method).toBe("get");
  expect(form.querySelector<HTMLInputElement>('[name="data"]')?.value).toBe(today());
  expect(form.querySelector<HTMLInputElement>('[name="secao"]')?.value).toBe("emails");
  expect(form.querySelector<HTMLInputElement>('[name="pagina"]')?.value).toBe("2");
  expect(form.querySelector("button")?.textContent).toBe("Tentar novamente");
});
it("distingue edição vazia e arquivo de consulta indisponível", async () => {
  feed.mockResolvedValue({ data: today(), parcial: false, consultadoEm: new Date().toISOString(), articles: [] });
  const html = renderToStaticMarkup(await JournalPage({ searchParams: Promise.resolve({ data: shiftDate(today(), -1) }) }));
  expect(html).toContain("Arquivo editorial");
  expect(html).toContain("A edição está aberta.");
  expect(html).not.toContain("Carregando pauta do dia");
  expect(html).not.toContain("Consulta indisponível");
});
