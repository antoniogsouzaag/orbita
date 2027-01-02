import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/vault", () => ({ getVaultIndexSafe: vi.fn(), vaultHealth: vi.fn(async () => ({ configured: true, ok: true })) }));
vi.mock("@/server/ops-live", () => ({ liveOps: vi.fn() }));
import { getVaultIndexSafe } from "@/server/vault";
import { buildContext, contextToMarkdown } from "@/server/context";
import { documentedAutomations } from "@/server/ops";

const fixture = `# Automações Ativas

## n8n do VPS-03
### Monitoramento
| Automação | ID | Função | Execução |
|---|---|---|---|
| Monitor | monitor | Verifica links | A cada 15 minutos |
| Fluxo novo | novo | Substitui fluxo desativado | Diário |
| Lembrete desligado | reminder | Envia lembrete | **Desativado no n8n.** Janela configurada de 15 em 15 minutos |

## OpenBot
A entrada legada encaminha ao coletor atual.
| Rotina | ID | Agente | Função | Execução |
|---|---|---|---|---|
| Triagem | triagem | Ari | Confere mensagens | Diário |

## OpenClaw do VPS-02
Ambiente histórico. O gateway está desativado.
As agendas desta seção são referências legadas e não estão em execução.

| Rotina | ID | Agente | Função | Execução |
|---|---|---|---|---|
| Revisão semanal (Sys) | sys | Sys | Revisão | Domingo, 3h UTC |
| Memory Dreaming Promotion | dreaming | OpenClaw | Consolida memória | Todo dia, 3h |

### Outras agendas antigas
| Rotina | ID | Agente | Função | Execução |
|---|---|---|---|---|
| Cleanup dreaming phase files | cleanup | Tom | Limpa histórico | Dia 1, 4h |

## Codex no computador do Antonio
| Rotina | ID | Função | Execução |
|---|---|---|---|
| Revisão independente | review | Confere PRs | Todo dia, 7h |

## Rotinas arquivadas
| Rotina | ID | Função | Execução |
|---|---|---|---|
| Arquivo | archive | Conserva histórico | Sem gatilho |
`;

function mockIndex() {
  const path = "Automações Ativas.md";
  vi.mocked(getVaultIndexSafe).mockResolvedValue({
    resolve: (name: string) => name === "Automações Ativas" ? path : null,
    notes: new Map([[path, { path, body: fixture, title: "Automações Ativas", frontmatter: { type: "index", status: "ativo" } }]]),
  } as never);
}

describe("inventário documental de automações", () => {
  it("preserva status histórico nas duas tabelas sem contaminar a próxima seção", async () => {
    mockIndex();
    const rows = await documentedAutomations();
    expect(rows.map((row) => [row.id, row.documentationStatus])).toEqual([
      ["monitor", "documented"], ["novo", "documented"], ["reminder", "disabled"],
      ["triagem", "documented"], ["sys", "historical"], ["dreaming", "historical"],
      ["cleanup", "historical"], ["review", "documented"], ["archive", "historical"],
    ]);
    expect(rows.find((row) => row.id === "cleanup")).toMatchObject({ section: "OpenClaw do VPS-02 › Outras agendas antigas", schedule: "Dia 1, 4h" });
    expect(rows.find((row) => row.id === "sys")).toMatchObject({ where: "OpenClaw do VPS-02", schedule: "Domingo, 3h UTC" });
  });

  it("separa rotinas desativadas e históricas na saída do contexto sem apagar suas agendas", async () => {
    mockIndex();
    const output = contextToMarkdown(await buildContext({ live: false }));
    const [current, unavailable] = output.split("## Automações desativadas no vault (1)");
    const [disabled, historical] = unavailable.split("## Referências históricas de automações (não em execução) (4)");
    expect(current).toContain("## Automações documentadas (4)");
    expect(current).toContain("agenda não comprovam execução atual");
    expect(current).toContain("Revisão independente");
    expect(current).not.toContain("Memory Dreaming Promotion");
    expect(current).not.toContain("Lembrete desligado");
    expect(disabled).toContain("Lembrete desligado");
    expect(historical).toContain("Memory Dreaming Promotion");
    expect(historical).toContain("Agenda anterior: Domingo, 3h UTC");
    expect(historical).toContain("Cleanup dreaming phase files");
    expect(historical).toContain("OpenClaw do VPS-02 › Outras agendas antigas");
  });
});
