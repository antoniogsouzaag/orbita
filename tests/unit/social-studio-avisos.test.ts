// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SocialPost } from "@/db/schema";
import type { SocialChecks } from "@/lib/social-pipeline";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const actions = vi.hoisted(() => ({
  createSocialPostAction: vi.fn(), deleteSocialPostAction: vi.fn(), externalSocialPostsAction: vi.fn(), removeSocialMediaAction: vi.fn(),
  requestSocialAdjustmentAction: vi.fn(), scheduleSocialPostAction: vi.fn(), moveSocialPostAction: vi.fn(), updateSocialPostAction: vi.fn(),
  syncSocialPostsAction: vi.fn(async () => ({ ok: true, data: { checked: 1, published: 0, failed: 0, linked: 1 } })),
}));
vi.mock("@/app/actions/social", () => actions);
import { SocialStudio } from "@/components/social/social-studio";

const LINK = "https://www.instagram.com/p/AbC123/";
const FORA = "já está no ar e não pode ser enviado de novo";
const dias = (n: number) => new Date(Date.now() + n * 86_400_000);
const postiz = { postId: "r1", integrationId: "ig", scheduledFor: dias(1).toISOString(), at: dias(-1).toISOString(), erros: { facebook: "LIMITE: tente depois" } } as SocialChecks["postiz"];
const post = (extra: Partial<SocialPost>): SocialPost => ({
  id: "11111111-1111-4111-8111-111111111111", brand: "aglabs", network: "instagram", format: "imagem", stage: "agendado", title: "Post de teste", hook: "Gancho de teste", caption: "Legenda de teste #ia",
  cta: "Siga o perfil", mediaUrl: "https://cdn.example.com/a.png", referenceUrl: null, publishedUrl: null, scheduledAt: dias(-2), notes: null, checks: {}, createdAt: dias(-9), updatedAt: dias(-3), ...extra,
} as SocialPost);

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ media: [], items: [], avisos: [], substituidas: 0 }), { status: 200, headers: { "content-type": "application/json" } })));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const render = (p: SocialPost, initialTab: "hoje" | "producao" = "hoje") => act(async () => root.render(React.createElement(SocialStudio, { posts: [p], metrics: null, initialTab })));
const button = (scope: ParentNode, text: string) => [...scope.querySelectorAll("button")].find(b => b.textContent?.includes(text));
/** Abre o cartão e devolve a janela de edição. */
async function open(p: SocialPost) {
  await render(p);
  await act(async () => button(host, "Post de teste")!.click());
  return document.querySelector<HTMLElement>('[role="dialog"]')!;
}

it("agendado vencido e sem vínculo: a lista não diz que vai sair e a janela oferece Conferir no Postiz", async () => {
  const dialog = await open(post({}));
  expect(host.textContent).toContain("passou da data, falta conferir");
  expect(dialog.textContent).toContain("A data passou e este post não tem vínculo com o Postiz");
  expect(button(dialog, "Agendar no Postiz")).toBeUndefined();
  await act(async () => button(dialog, "Conferir no Postiz")!.click());
  expect(actions.syncSocialPostsAction).toHaveBeenCalledTimes(1);
  expect(actions.scheduleSocialPostAction).not.toHaveBeenCalled();
});

it("agendado vencido com o link publicado: mostra o link para corrigir e não oferece novo envio", async () => {
  const dialog = await open(post({ publishedUrl: LINK }));
  expect(host.textContent).toContain("já publicado, falta conferir");
  expect(dialog.textContent).toContain(`${FORA}. Use Conferir no Postiz`);
  expect([...dialog.querySelectorAll("input")].some(i => i.value === LINK)).toBe(true);
  expect(button(dialog, "Agendar no Postiz")).toBeUndefined();
  expect(button(dialog, "Conferir no Postiz")).toBeDefined();
});

it("aprovado que já saiu não mostra Agendar no Postiz; aprovado comum continua mostrando", async () => {
  const saiu = await open(post({ stage: "aprovado", publishedUrl: LINK }));
  expect(saiu.textContent).toContain(FORA);
  expect(button(saiu, "Agendar no Postiz")).toBeUndefined();
  await act(async () => root.unmount()); root = createRoot(host);
  const comum = await open(post({ stage: "aprovado", scheduledAt: dias(1) }));
  expect(comum.textContent).not.toContain(FORA);
  expect(button(comum, "Agendar no Postiz")).toBeDefined();
});

it("em revisão, post que já saiu trava Aprovar na lista e na janela, com o motivo", async () => {
  const dialog = await open(post({ stage: "revisao", publishedUrl: LINK }));
  for (const scope of [host, dialog]) {
    expect(scope.textContent).toContain(FORA);
    expect([...scope.querySelectorAll("button")].find(b => b.textContent === "Aprovar")!.disabled).toBe(true);
  }
  expect(button(dialog, "Conferir no Postiz")).toBeUndefined();
  await act(async () => root.unmount()); root = createRoot(host);
  await render(post({ stage: "revisao", scheduledAt: dias(2) }));
  expect([...host.querySelectorAll("button")].find(b => b.textContent === "Aprovar")!.disabled).toBe(false);
});

it("vinculado pelo fechamento não oferece as outras redes; agendado normal oferece e segue com a data", async () => {
  const fechado = await open(post({ stage: "revisao", publishedUrl: LINK, checks: { postiz, vinculadoPeloFechamento: true } }));
  expect(fechado.textContent).toContain(FORA);
  expect(button(fechado, "Agendar nas outras redes")).toBeUndefined();
  await act(async () => root.unmount()); root = createRoot(host);
  const normal = await open(post({ scheduledAt: dias(1), checks: { postiz } }));
  expect(normal.textContent).not.toContain(FORA);
  expect(button(normal, "Agendar nas outras redes")).toBeDefined();
  expect(button(normal, "Conferir no Postiz")).toBeUndefined();
});

it("no quadro, só o agendado com data à frente diz quando sai", async () => {
  await render(post({}), "producao");
  expect(host.textContent).toContain("passou da data, falta conferir");
  expect(host.textContent).not.toMatch(/Sai \d/);
  await render(post({ scheduledAt: dias(1), checks: { postiz } }), "producao");
  expect(host.textContent).toMatch(/Sai \d/);
});
