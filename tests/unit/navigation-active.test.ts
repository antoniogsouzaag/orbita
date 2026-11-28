import { expect, it } from "vitest";
import { isActive, navigationHref, navigationSections, spaceOf, switchSpaceHref } from "@/components/shell/nav";
import { HOME_PATHS, loginDestination } from "@/lib/workspace-routes";
it("negócios seleciona somente sua seção sem ativar o início da empresa", () => {
  expect(isActive("/empresa/negocios/barberias", "/empresa")).toBe(false);
  expect(isActive("/empresa/negocios/barberias", "/empresa/negocios")).toBe(true);
  expect(isActive("/empresa", "/empresa")).toBe(true);
  expect(isActive("/integracoes/mcp", "/integracoes")).toBe(true);
});

it("ORBE fica selecionada nos dois espaços", () => {
  expect(isActive("/ia", navigationHref("/ia", "pessoal"), null)).toBe(true);
  expect(isActive("/ia", navigationHref("/ia", "empresa"), "empresa")).toBe(true);
  expect(isActive("/ia", navigationHref("/ia", "pessoal"), "empresa")).toBe(false);
});

it("mantém o início e a navegação direta separados por espaço", () => {
  expect(spaceOf("/")).toBe("empresa");
  expect(spaceOf(HOME_PATHS.empresa)).toBe("empresa");
  expect(spaceOf(HOME_PATHS.pessoal)).toBe("pessoal");
  expect(isActive(HOME_PATHS.pessoal, HOME_PATHS.pessoal)).toBe(true);
  expect(isActive(HOME_PATHS.empresa, HOME_PATHS.pessoal)).toBe(false);
  expect(switchSpaceHref("/notas", "empresa")).toBe("/notas?escopo=empresa");
  expect(switchSpaceHref("/notas", "pessoal")).toBe("/notas");
  expect(switchSpaceHref("/projetos/detalhe", "pessoal")).toBe(HOME_PATHS.pessoal);
});

it("resolve a entrada padrão no login e preserva destinos internos explícitos", () => {
  expect(loginDestination()).toBe(HOME_PATHS.empresa);
  expect(loginDestination("/")).toBe(HOME_PATHS.empresa);
  expect(loginDestination("/?origem=atalho")).toBe("/empresa?origem=atalho");
  expect(loginDestination(HOME_PATHS.pessoal)).toBe(HOME_PATHS.pessoal);
  expect(loginDestination("/notas?escopo=empresa&id=nota")).toBe("/notas?escopo=empresa&id=nota");
});

it("classifica Agenda como Pessoal e Agendamentos Maia como Empresa", () => {
  expect(spaceOf("/agenda")).toBe("pessoal");
  expect(spaceOf("/agenda/agendamentos")).toBe("empresa");
  expect(isActive("/agenda/agendamentos", "/agenda")).toBe(false);
  expect(isActive("/agenda/agendamentos", "/agenda/agendamentos")).toBe(true);
});

it("prioriza o espaço ativo no catálogo e oferece acesso a Metas e Agendamentos da empresa", () => {
  const companySections = navigationSections("empresa");
  expect(companySections[0]?.items[0]?.href).toBe(HOME_PATHS.empresa);
  expect(navigationSections("pessoal")[0]?.items[0]?.href).toBe(HOME_PATHS.pessoal);
  expect(companySections.flatMap(({ items }) => items.map(({ href }) => href))).toEqual(expect.arrayContaining([
    "/metas?escopo=empresa",
    "/agenda/agendamentos",
  ]));
});
