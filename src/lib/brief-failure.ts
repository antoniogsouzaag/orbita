/** Vocabulário fechado. Nunca guardar texto do resumo, da exceção ou do provedor. */
export const briefFailures = {
  preparation: "falha ao preparar o resumo",
  configuration: "Telegram sem configuração",
  dns: "endereço do Telegram não resolvido",
  timeout: "tempo de resposta do Telegram esgotado",
  transport: "falha de conexão com o Telegram",
  rejected: "pedido recusado pelo Telegram",
  limit: "limite de requisições do Telegram",
  upstream: "serviço do Telegram indisponível",
  unconfirmed: "resposta do Telegram sem confirmação",
} as const;

export type BriefFailure = keyof typeof briefFailures;

export function readBriefFailure(value: unknown): BriefFailure | undefined {
  return typeof value === "string" && Object.hasOwn(briefFailures, value)
    ? value as BriefFailure : undefined;
}
