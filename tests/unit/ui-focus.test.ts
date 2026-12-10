// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GoalsPage } from "@/components/goals/goals-page";
import { SidebarPanel } from "@/components/shell/sidebar-panel";
import { deleteGoal, saveGoal } from "@/app/actions/core";
import type { Goal } from "@/db/schema";

vi.mock("@/app/actions/core", () => ({ deleteGoal: vi.fn(), saveGoal: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let mobile: boolean;
const viewportListeners = new Set<() => void>();
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mobile = true;
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return mobile; },
    addEventListener: (_: string, listener: () => void) => viewportListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => viewportListeners.delete(listener),
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(async () => {
  await act(async () => root.unmount());
  await settle();
  host.remove();
  viewportListeners.clear();
  vi.unstubAllGlobals();
});

function SidebarExample() {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  return React.createElement(React.Fragment, null,
    React.createElement("button", { ref: triggerRef, onClick: () => setOpen(true) }, "Abrir navegação"),
    React.createElement("button", { id: "outside" }, "Página"),
    React.createElement(SidebarPanel, { open, onOpenChange: setOpen, triggerRef } as React.ComponentProps<typeof SidebarPanel>,
      React.createElement("aside", { id: "workspace-sidebar", inert: !open },
        React.createElement("button", { onClick: () => setOpen(false) }, "Recolher navegação"),
        React.createElement("a", { href: "/metas" }, "Metas"),
      )),
  );
}

it("leva e contém o foco na navegação móvel e o devolve ao acionador ao fechar", async () => {
  await act(async () => root.render(React.createElement(SidebarExample)));
  const trigger = host.querySelector("button")!;
  await act(async () => { trigger.focus(); trigger.click(); });
  await settle();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(host.getAttribute("aria-hidden")).toBe("true");
  await act(async () => host.querySelector<HTMLButtonElement>("#outside")!.focus());
  expect(dialog.contains(document.activeElement)).toBe(true);
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await settle();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(host.hasAttribute("aria-hidden")).toBe(false);
});

it("mantém o desktop sem modal e acompanha a mudança para a largura móvel", async () => {
  mobile = false;
  await act(async () => root.render(React.createElement(SidebarExample)));
  await act(async () => host.querySelector("button")!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  const outside = host.querySelector<HTMLButtonElement>("#outside")!;
  await act(async () => outside.focus());
  expect(document.activeElement).toBe(outside);
  await act(async () => { mobile = true; viewportListeners.forEach(listener => listener()); });
  await settle();
  expect(document.querySelector('[role="dialog"] #workspace-sidebar')).not.toBeNull();
  expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
  await act(async () => { mobile = false; viewportListeners.forEach(listener => listener()); });
  await settle();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => outside.focus());
  expect(document.activeElement).toBe(outside);
});

it("devolve o foco de Nova meta e de Editar ao botão correto sem gravar dados", async () => {
  const goal: Goal = { id: "goal-focus", title: "Meta fictícia", description: "", area: "pessoal", metric: "percent", current: 0, target: 100, status: "ativa", color: "#22d3ee", dueDate: null, emoji: "", unit: "", sort: 0, createdAt: new Date("2026-12-10T12:00:00Z") };
  await act(async () => root.render(React.createElement(GoalsPage, { goals: [goal], scope: "pessoal" })));
  const trigger = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Nova meta"))!;
  await act(async () => { trigger.focus(); trigger.click(); });
  await settle();
  expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await settle();
  expect(document.activeElement).toBe(trigger);
  const edit = host.querySelector<HTMLButtonElement>('[aria-label="Editar"]')!;
  await act(async () => { edit.focus(); edit.click(); });
  await settle();
  expect(document.querySelector<HTMLInputElement>("input[required]")!.value).toBe("Meta fictícia");
  await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] [aria-label="Fechar"]')!.click());
  await settle();
  expect(document.activeElement).toBe(edit);
  await act(async () => trigger.click());
  await settle();
  expect(document.querySelector<HTMLInputElement>("input[required]")!.value).toBe("");
  expect(saveGoal).not.toHaveBeenCalled();
  expect(deleteGoal).not.toHaveBeenCalled();
});
