import { beforeEach, describe, expect, it, vi } from "vitest";
import { crmCommercialSummary, crmEmailFunnel, crmPrioritySummary } from "@/server/crm-commercial";
import { crmCall, crmConfigured } from "@/server/crm";
import { crmEmailInput, crmSummaryInput } from "@/lib/crm-aggregates";

vi.mock("@/server/crm", () => ({ crmCall: vi.fn(), crmConfigured: vi.fn() }));
const call = vi.mocked(crmCall);
const summary = { produto: "barberias", hoje: "2026-10-24", funil: { Lead: 3, Pagamento: 0 }, clientes: 2, contas_no_produto: { trial: 4, trial_encerrado: 1, ativo: 3, cancelado: 0 } };
const emails = { produto: "barberias", categoria: null, dias: 30, desde: "2026-09-24T03:00:00.000Z", total: { enviados: 5, entregues: 4, abertos: 2, cliques: 1, respostas: 0, falhas: 1, descadastros: 0, taxa_entrega: 80, taxa_abertura: 50, taxa_clique: 25, taxa_resposta: 0 } };
beforeEach(() => { vi.resetAllMocks(); vi.mocked(crmConfigured).mockReturnValue(true); });

it('prioridades validam produto, projetam apenas agregados e não convertem falha em zero', async () => {
  const data = { produto: 'barberias', consultado_em: '2026-10-25T05:00:00Z', tarefas_vencidas: 2, testes_encerrados: 0, sem_proximo_passo: 3, nome: 'privado', cobertura: 'private@example.test' };
  call.mockResolvedValue(data);
  expect(await crmPrioritySummary({ produto: 'barberpro' })).toMatchObject({ status: 'ok', data: { tarefas_vencidas: 2 } });
  expect(call).toHaveBeenCalledWith('crm_prioridades', { produto: 'barberias' });
  expect(JSON.stringify(await crmPrioritySummary({ produto: 'barberias' }))).not.toMatch(/privado|private@/);
  call.mockResolvedValue({ ...data, produto: 'mecard' });
  expect(await crmPrioritySummary({ produto: 'barberias' })).toMatchObject({ status: 'unavailable', data: null });
  call.mockRejectedValue(new Error('private@example.test'));
  expect(await crmPrioritySummary()).toMatchObject({ status: 'unavailable', data: null });
});

describe("CRM comercial por produto", () => {
  it("normaliza o vínculo e mantém contas separadas de clientes", async () => {
    call.mockResolvedValue(summary);
    const result = await crmCommercialSummary({ produto: "BarberPro" });
    expect(call).toHaveBeenCalledExactlyOnceWith("crm_resumo", { produto: "barberias" });
    expect(result).toMatchObject({ status: "ok", source: "CRM MCP · crm_resumo", updatedAt: null, data: { clientes: 2, contas_no_produto: { ativo: 3, trial: 4, cancelado: 0 } } });
    expect(Date.parse(result.checkedAt)).not.toBeNaN();
    expect(result.data?.funil?.Contatado).toBeUndefined();
  });

  it("aceita o resumo global antigo sem exigir campos novos", async () => {
    call.mockResolvedValue({ hoje: summary.hoje, funil: summary.funil, clientes: 2 });
    const result = await crmCommercialSummary();
    expect(call).toHaveBeenCalledExactlyOnceWith("crm_resumo", {});
    expect(result.status).toBe("ok");
    expect(result.data?.contas_no_produto).toBeUndefined();
    expect(result.data?.por_produto).toBeUndefined();
  });

  it("preserva resumo global com produtos legados sem repassar rótulos livres", async () => {
    call.mockResolvedValue({ hoje: summary.hoje, produto: null, clientes: 2, por_produto: {
      barberias: { clientes: 0 }, "conteúdo": { clientes: 1 }, "private@example.test": { clientes: 1 },
    } });
    const result = await crmCommercialSummary();
    expect(result).toMatchObject({ status: "ok", data: { clientes: 2, por_produto: { barberias: { clientes: 0 } }, agrupamentos_sem_slug: 2 } });
    expect(JSON.stringify(result)).not.toMatch(/conteúdo|private@/);
  });

  it.each([undefined, null, "mecard"])("nunca atribui resumo global ou outro produto ao Barberias (%s)", async (produto) => {
    call.mockResolvedValue({ ...summary, produto });
    const result = await crmCommercialSummary({ produto: "barberias" });
    expect(result).toMatchObject({ status: "unavailable", data: null });
    expect(call).toHaveBeenCalledTimes(1); // no global fallback
  });

  it.each([{}, { produto: "barberias" }, { ...summary, clientes: -1 }, { ...summary, contas_no_produto: null }])("resposta vazia ou inválida não vira zero", async (data) => {
    call.mockResolvedValue(data);
    expect(await crmCommercialSummary({ produto: "barberias" })).toMatchObject({ status: "unavailable", data: null });
  });

  it("aceita campos parciais sem inventar valores ausentes", async () => {
    call.mockResolvedValue({ produto: "barberias", funil: { Lead: 0 } });
    expect(await crmCommercialSummary({ produto: "barberias" })).toMatchObject({ status: "ok", data: { funil: { Lead: 0 } } });
  });

  it("remove campos não agregados inclusive nos objetos internos", async () => {
    call.mockResolvedValue({ ...summary, email: "private@example.test", contatos: [{ nome: "Nome privado" }], cobertura: "Nome privado", contas_no_produto: { ...summary.contas_no_produto, nome: "Nome privado" }, por_produto: { mecard: { clientes: 1, nome: "Nome privado" } } });
    const result = JSON.stringify(await crmCommercialSummary({ produto: "barberias" }));
    expect(result).not.toMatch(/private@|Nome privado|contatos|cobertura/);
  });

  it("falha e configuração ausente preservam indisponibilidade, sem vazar erro da origem", async () => {
    call.mockRejectedValue(new Error("private@example.test"));
    const result = await crmCommercialSummary({ produto: "barberias" });
    expect(result).toMatchObject({ status: "unavailable", data: null });
    expect(JSON.stringify(result)).not.toContain("private@");
    call.mockClear();
    vi.mocked(crmConfigured).mockReturnValue(false);
    expect(await crmCommercialSummary({ produto: "barberias" })).toMatchObject({ status: "not_configured", data: null });
    expect(call).not.toHaveBeenCalled();
  });

  it("consulta e-mails por produto, janela e categoria, sem endereços ou conteúdo", async () => {
    call.mockResolvedValue({ ...emails, dias: 7, categoria: "campanha", por_categoria: { campanha: { enviados: 5, nome: "Nome privado" } }, por_origem: [{ origem: "private@example.test" }], assunto: "Nome privado" });
    const result = await crmEmailFunnel({ produto: "BARBERPRO", dias: 7, categoria: "campanha" });
    expect(call).toHaveBeenCalledExactlyOnceWith("crm_funil_emails", { produto: "barberias", dias: 7, categoria: "campanha" });
    expect(result).toMatchObject({ status: "ok", data: { total: { respostas: 0 }, por_categoria: { campanha: { enviados: 5 } } } });
    expect(JSON.stringify(result)).not.toMatch(/private@|Nome privado|por_origem|assunto/);
  });

  it("zero confirmado de envios não transforma taxa sem base em zero", async () => {
    call.mockResolvedValue({ ...emails, total: { enviados: 0, entregues: 0, taxa_entrega: null, taxa_abertura: null, taxa_clique: null, taxa_resposta: null } });
    const result = await crmEmailFunnel({ produto: "barberias", dias: null, categoria: null });
    expect(result).toMatchObject({ status: "ok", data: { total: { enviados: 0, taxa_entrega: null } } });
    expect(call).toHaveBeenCalledExactlyOnceWith("crm_funil_emails", { produto: "barberias", dias: 30 });
  });

  it.each([{ ...emails, produto: null }, { ...emails, dias: 7 }, { ...emails, desde: undefined }, { ...emails, total: {} }])("recusa e-mail sem cobertura confirmada", async (data) => {
    call.mockResolvedValue(data);
    expect(await crmEmailFunnel({ produto: "barberias" })).toMatchObject({ status: "unavailable", data: null });
  });

  it("recusa totais apenas de taxas e escopo estreito como se fosse geral", async () => {
    call.mockResolvedValue({ ...emails, total: { taxa_abertura: 50 } });
    expect(await crmEmailFunnel({ produto: "barberias" })).toMatchObject({ status: "unavailable", data: null });
    call.mockResolvedValue(emails);
    expect(await crmEmailFunnel()).toMatchObject({ status: "unavailable", data: null });
    call.mockResolvedValue(summary);
    expect(await crmCommercialSummary()).toMatchObject({ status: "unavailable", data: null });
  });

  it("recusa categoria diferente da solicitada", async () => {
    call.mockResolvedValue(emails);
    expect(await crmEmailFunnel({ produto: "barberias", categoria: "prospeccao" })).toMatchObject({ status: "unavailable", data: null });
  });

  it("tool de e-mail ausente não apaga o resumo disponível", async () => {
    call.mockImplementation(async (name) => { if (name === "crm_resumo") return summary; throw new Error("Unknown tool"); });
    const [commercial, email] = await Promise.all([crmCommercialSummary({ produto: "barberias" }), crmEmailFunnel({ produto: "barberias" })]);
    expect(commercial.status).toBe("ok");
    expect(email).toMatchObject({ status: "unavailable", data: null });
  });

  it("valida os limites antes de consultar o CRM", () => {
    for (const dias of [0, 366, 1.5, "30"]) expect(crmEmailInput.safeParse({ dias }).success).toBe(false);
    expect(crmEmailInput.safeParse({ categoria: "qualquer" }).success).toBe(false);
    expect(crmSummaryInput.safeParse({ produto: "private@example.test" }).success).toBe(false);
    expect(call).not.toHaveBeenCalled();
  });
});

it('prioridades e resumo repassam testes encerrados por etapa de uso quando o CRM informa', async () => {
  const groups = { cadastrada: 4, configurada: 15, primeira_reserva: 7, sem_registro: 1 };
  call.mockResolvedValue({ produto: 'barberias', consultado_em: '2026-12-02T18:00:00Z', tarefas_vencidas: 0, testes_encerrados: 27, sem_proximo_passo: 29, testes_encerrados_por_ativacao: groups });
  expect(await crmPrioritySummary({ produto: 'barberias' })).toMatchObject({ status: 'ok', data: { testes_encerrados_por_ativacao: groups } });
  // CRM anterior à etapa de uso continua compatível.
  call.mockResolvedValue({ produto: 'barberias', consultado_em: '2026-12-02T18:00:00Z', tarefas_vencidas: 0, testes_encerrados: 27, sem_proximo_passo: 29 });
  expect(await crmPrioritySummary({ produto: 'barberias' })).toMatchObject({ status: 'ok', data: { testes_encerrados: 27 } });
  call.mockResolvedValue({ ...summary, ativacao_no_produto: groups, testes_encerrados_por_ativacao: groups });
  expect(await crmCommercialSummary({ produto: 'barberias' })).toMatchObject({ status: 'ok', data: { testes_encerrados_por_ativacao: groups } });
});

describe("conciliação sem nomes livres", () => {
  it("soma só campos completos dos grupos ocultos, sem duplicar o total nem propagar rótulos", async () => {
    const { crmSummarySchema } = await import("@/lib/crm-aggregates");
    const data = crmSummarySchema.parse({ clientes: 3, pagamentos_sem_data: 1, receita_sem_data: 100.15,
      totais_sem_slug: { clientes: 999 }, por_produto: {
        barberias: { clientes: 1 }, sem_produto: { novos_30d: 14 },
        "Produto Antigo": { clientes: 1, novos_30d: 6, oportunidades_abertas: 1, base_prospeccao: 0 },
        "privado@example.invalid": { clientes: 1, novos_30d: 7, base_prospeccao: -1, pessoal: "omitir" },
      } });
    expect(data).toMatchObject({ clientes: 3, pagamentos_sem_data: 1, receita_sem_data: 100.15, agrupamentos_sem_slug: 2 });
    expect(data.totais_sem_slug).toEqual({ clientes: 2, novos_30d: 13 });
    expect(data.por_produto).toEqual({ barberias: { clientes: 1 }, sem_produto: { novos_30d: 14 } });
    expect(JSON.stringify(data)).not.toMatch(/privado|Produto Antigo|omitir|999/);
    const spoofed = crmSummarySchema.parse({ clientes: 0, totais_sem_slug: { clientes: 9 }, agrupamentos_sem_slug: 1 });
    expect(spoofed.totais_sem_slug).toBeUndefined();
    expect(spoofed.agrupamentos_sem_slug).toBeUndefined();
    expect(crmSummarySchema.parse({ por_produto: { "A B": { clientes: Number.MAX_SAFE_INTEGER }, "C D": { clientes: 1 } } }).totais_sem_slug).toBeUndefined();
  });
  it("separa recibos de entrega de aberturas conflitantes", async () => {
    const { crmEmailSchema } = await import("@/lib/crm-aggregates");
    const total = { enviados: 23, entregues: 17, entregues_com_data: 17, falhas: 6, sinais_sem_entrega: 1 };
    expect(crmEmailSchema.parse({ total: { ...total, texto: "privado" }, falhas_temporarias: 3 })).toEqual({ total, falhas_temporarias: 3 });
    expect(crmEmailSchema.safeParse({ total: { sinais_sem_entrega: -1 } }).success).toBe(false);
  });
});

describe("nomes de produtos nos relatórios", () => {
  it("oculta texto livre mesmo que pareça um código sem perder o número de fichas", async () => {
    const { crmSummarySchema } = await import("@/lib/crm-aggregates");
    const data = crmSummarySchema.parse({
      clientes: 11, receita_sem_data: 100, por_produto: {
        barberias: { clientes: 1 }, barberpro: { clientes: 1 }, sem_produto: { clientes: 2 },
        "projeto-ficticio-sigiloso": { clientes: 3 }, "_texto_livre_1": { clientes: 4 },
      },
    });
    expect(Object.keys(data.por_produto ?? {})).toEqual(["barberias", "barberpro", "sem_produto"]);
    expect(data.agrupamentos_sem_slug).toBe(2);
    expect(data.totais_sem_slug).toEqual({ clientes: 7 });
    expect(data.receita_sem_data).toBe(100);
    expect(JSON.stringify(data)).not.toMatch(/sigiloso|texto_livre/);
  });

  it("mantém as quantidades por origem e omite os produtos que não fazem parte do catálogo", async () => {
    const { crmEmailSchema } = await import("@/lib/crm-aggregates");
    const input = ["projeto-ficticio-sigiloso", "Confidencial", "BarberPro", "mecard", "sem_produto"];
    const data = crmEmailSchema.parse({
      grupos_de_origem: input.length,
      por_origem: input.map((produto, index) => ({ origem: "teste-" + index, categoria: "transacional", enviados: index + 1, produto })),
    });
    expect(data.por_origem?.map(item => item.produto)).toEqual([null, null, "barberias", "mecard", null]);
    expect(data.por_origem?.map(item => item.enviados)).toEqual([1, 2, 3, 4, 5]);
    expect(JSON.stringify(data)).not.toMatch(/sigiloso|Confidencial/);
  });

  it("continua aceitando um filtro explícito de cadastro legado e confere a resposta", async () => {
    const produto = "legado-exemplo";
    call.mockResolvedValue({ produto, clientes: 1 });
    expect(await crmCommercialSummary({ produto })).toMatchObject({ status: "ok", data: { clientes: 1 } });
    call.mockResolvedValue({ produto: "outro-exemplo", clientes: 1 });
    expect(await crmCommercialSummary({ produto })).toMatchObject({ status: "unavailable", data: null });
  });
});

it("aceita uma origem com dois-pontos só na gramática do registro de e-mails", async () => {
  const { crmEmailSchema } = await import("@/lib/crm-aggregates");
  const valid = ["site:aviso", "a." + "x".repeat(118), "origem_2.v1"];
  const invalid = ["x", "X:atendimento", "a".repeat(121), ":teste", "canal com nome", "x@exemplo.test", "https://invalido.test"];
  const data = crmEmailSchema.parse({
    grupos_de_origem: 19,
    por_origem: [...valid, ...invalid].map(origem => ({ origem, categoria: "automacao", produto: "privado:nao-exibir" })),
  });
  expect(data.por_origem?.map(r => r.origem)).toEqual(valid);
  expect(data.grupos_de_origem).toBe(19);
  expect(JSON.stringify(data)).not.toMatch(/privado|@|invalido/);
  expect(data.por_origem?.every(r => r.produto === null)).toBe(true);
});

it.each([undefined, 0])("não atribui a primeira categoria à origem antiga (contador %s)", async (grupos_de_origem) => {
  const frames: unknown[] = [];
  for (const [categoria, produto] of [["campanha", "barberias"], ["automacao", "mecard"]]) {
    call.mockResolvedValue({ ...emails, produto: null, grupos_de_origem,
      total: { enviados: 2 }, por_categoria: { campanha: { enviados: 1 }, automacao: { enviados: 1 } },
      por_origem: [{ origem: "site.comum", enviados: 2, categoria, produto }],
    });
    const result = await crmEmailFunnel({});
    expect(result.status).toBe("ok");
    const projection = JSON.parse(JSON.stringify(result.data));
    expect(projection.por_origem).toEqual([{ origem: "site.comum", enviados: 2 }]);
    expect(projection.agrupamento_legado).toBe("somente_origem");
    expect(projection.grupos_de_origem).toBeUndefined();
    expect(projection.por_categoria).toEqual({ campanha: { enviados: 1 }, automacao: { enviados: 1 } });
    frames.push(projection);
  }
  expect(frames[0]).toEqual(frames[1]);
});

it("mantém os filtros explícitos e o total quando a origem antiga cobre um só produto", async () => {
  call.mockResolvedValue({ ...emails, categoria: "campanha",
    por_origem: [{ origem: "site.comum", enviados: 5, categoria: "campanha", produto: "barberias" }],
  });
  const result = await crmEmailFunnel({ produto: "barberias", categoria: "campanha" });
  expect(result).toMatchObject({ status: "ok", data: { produto: "barberias", categoria: "campanha", total: emails.total } });
  expect(JSON.stringify(result.data?.por_origem)).not.toMatch(/campanha|barberias/);
});
