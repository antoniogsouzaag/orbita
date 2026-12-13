// @vitest-environment jsdom
import { act, createElement, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Field, Input, Select, Textarea } from "@/components/ui/input";

const field = (label: string, control: ReactNode) => createElement(Field, { label } as ComponentProps<typeof Field>, control);

it("associa os rótulos visíveis aos campos e mantém ids explícitos", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement("form", null,
      field("Título", createElement(Input)),
      field("Descrição", createElement(Textarea, { id: "descricao-explicita" })),
      field("Medida", createElement(Select, null, createElement("option", null, "Percentual"))),
      field("Outro título", createElement(Input)),
      field("Cor", createElement("button", { type: "button" }, "Azul")),
    )));
    const controls = [...container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, textarea, select")];
    expect(controls.map(control => control.labels?.[0]?.textContent)).toEqual(["Título", "Descrição", "Medida", "Outro título"]);
    expect(new Set(controls.map(control => control.id)).size).toBe(4);
    expect(controls[1].id).toBe("descricao-explicita");
    expect([...container.querySelectorAll("label")].slice(0, 4).map(label => label.control)).toEqual(controls);
    expect(container.querySelector("button")?.textContent).toBe("Azul");
    expect(container.querySelectorAll("label")[4].htmlFor).toBe("");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
