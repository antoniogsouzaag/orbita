import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { GithubWidget, WaitingWidget } from "@/components/empresa/widgets";
import { AgendaWidget } from "@/components/home/widgets";
import type { CrmOverview } from "@/server/crm";
import type { GithubInbox } from "@/server/github-inbox";

const props = { asks: [], due: [], crmTasksUrl: null, today: "2026-10-24", proposalReplies: [] };
const githubEmpty: GithubInbox = {
  configured: true, error: null, org: "fixture", extraRepo: null, credential: "GITHUB_TOKEN",
  checkedAt: "2026-10-24T12:00:00Z", total: 0, truncated: false, warning: "", items: [],
};
const crmEmpty: CrmOverview = {
  configured: true,
  ok: true,
  summary: {
    hoje: "2026-10-24", funil: { Lead: 0, Contatado: 0, Atendimento: 0, Proposta: 0, Pagamento: 0 },
    oportunidades_abertas: 0, clientes: 0, clientes_inativos: 0, contatos_a_qualificar: 0, base_prospeccao: 0,
    novos_7d: 0, novos_30d: 0, receita_mes: 0, receita_mes_anterior: 0,
    tarefas: { pendentes: 0, vencidas: 0, para_hoje: 0, por_responsavel: {} },
  },
  mine: [], team: [], url: null,
};

it("decisões classificadas aparecem no início sem converter execução em decisão", () => {
  const github: GithubInbox = { configured: true, error: null, org: "fixture", extraRepo: null, credential: "GITHUB_TOKEN", checkedAt: "2026-10-24T12:00:00Z", total: 30, truncated: false, warning: "", items: [
    ...Array.from({ length: 29 }, (_, i) => ({ kind: "proposta" as const, stage: "decision" as const, title: `Decisão ${i}`, repo: "app", url: `https://github.com/org/app/issues/${i}`, number: i, updatedAt: "2026-10-24T12:00:00Z", author: "agente" })),
    { kind: "proposta", stage: "execution", title: "Correção técnica em execução", repo: "app", url: "https://github.com/org/app/issues/99", number: 99, updatedAt: "2026-10-24T12:00:00Z", author: "agente" },
  ] };
  const html = renderToStaticMarkup(createElement(WaitingWidget, { ...props, github }));
  expect(html).toContain("29 itens");
  expect(html).toContain("Responder 29 decisões");
  expect(html).toContain("/propostas");
  expect(html).not.toContain("Correção técnica em execução");
});
it("uma decisão respondida deixa de esperar Antonio até a origem pedir nova leitura", () => {
  const github: GithubInbox = { configured: true, error: null, org: "fixture", extraRepo: null, credential: "GITHUB_TOKEN", checkedAt: "2026-10-25T12:00:00Z", total: 1, truncated: false, warning: "", items: [{ kind: "proposta", stage: "decision", title: "Decisão respondida", repo: "app", url: "https://github.com/org/app/issues/1", number: 1, updatedAt: "2026-10-24T12:00:00Z", author: "agente" }] };
  const proposalReplies = [{ id: "fixture", status: "todo" as const, tags: ["resposta:antonio", "proposta:github:org/app#1"], notes: "<!-- orbita-reply:f307e8ee-993c-4efa-9b20-7d0a9a6c814b at:2026-10-25T12:00:00.000Z -->" }];
  expect(renderToStaticMarkup(createElement(WaitingWidget, { ...props, github, proposalReplies }))).not.toContain("Decisão respondida");
  github.items[0].updatedAt = "2026-10-26T12:00:00Z";
  expect(renderToStaticMarkup(createElement(WaitingWidget, { ...props, github, proposalReplies }))).toContain("Decisão respondida");
});
it("carregamento não anuncia ausência de decisões antes de consultar a fonte", () => {
  const html = renderToStaticMarkup(createElement(WaitingWidget, props));
  expect(html).toContain("Consultando GitHub e CRM");
  expect(html).not.toContain("Nenhuma pendência nas fontes consultadas");
});

it("distingue a fila vazia de uma fonte ausente, indisponível ou parcial", () => {
  const render = (github: GithubInbox, crm: CrmOverview) => renderToStaticMarkup(createElement(WaitingWidget, { ...props, github, crm }));
  expect(render(githubEmpty, crmEmpty)).toContain("Nenhuma pendência nas fontes consultadas");
  const partial = render({ ...githubEmpty, truncated: true }, { configured: true, ok: false, error: "falhou" });
  expect(partial).toContain("GitHub: Consulta parcial.");
  expect(partial).toContain("CRM: Tarefas comerciais indisponíveis.");
  expect(partial).toContain("Nenhuma pendência confirmada");
  expect(partial).not.toContain("Nenhuma pendência nas fontes consultadas");
  const missing = render({ ...githubEmpty, configured: false }, { configured: false });
  expect(missing).toContain("GitHub: Consulta não configurada.");
  expect(missing).toContain("CRM: Consulta não configurada.");
  expect(missing).not.toContain("Nenhuma pendência nas fontes consultadas");
});

it("mantém itens recebidos do GitHub com aviso visível quando a atualização falha", () => {
  const github: GithubInbox = {
    ...githubEmpty, stale: true, error: "falhou", total: 1,
    items: [{
      kind: "proposta", stage: "decision", title: "Decisão da consulta anterior", repo: "app",
      url: "https://github.com/fixture/app/issues/1", number: 1, updatedAt: "2026-10-24T12:00:00Z", author: "agente",
    }],
  };
  for (const html of [
    renderToStaticMarkup(createElement(GithubWidget, { gh: github })),
    renderToStaticMarkup(createElement(WaitingWidget, { ...props, crm: crmEmpty, github })),
  ]) {
    expect(html).toContain("Decisão da consulta anterior");
    expect(html).toContain("Exibindo a última consulta disponível");
  }
});

it("abre o agendamento exato na Empresa e o calendário geral em Pessoal", () => {
  const agenda = [{
    date: "2026-10-24", label: "HOJE",
    items: [{ id: "evento", appointmentId: "agendamento", title: "Reunião", time: "09:00", until: "até 09:45", color: "#22c55e", allDay: false }],
  }];
  const empresa = renderToStaticMarkup(createElement(AgendaWidget, { agenda, appointments: true }));
  expect(empresa).toContain("Agendamentos Maia");
  expect(empresa).toContain('href="/agenda/agendamentos?id=agendamento"');
  const pessoal = renderToStaticMarkup(createElement(AgendaWidget, { agenda }));
  expect(pessoal).toContain('href="/agenda"');
  expect(pessoal).not.toContain("/agenda/agendamentos");
});
