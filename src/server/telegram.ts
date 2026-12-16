import "server-only";
import { briefFailures, type BriefFailure } from "@/lib/brief-failure";

/**
 * Envio direto pelo Telegram (Bot API), sem passar pelo n8n.
 * Os monitores do n8n continuam com o próprio envio: se a Órbita cair, os alertas não param.
 */
export function telegramConfigured() {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

export const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Failure = Exclude<BriefFailure, "preparation">;
function failed(failure: Failure) {
  return { ok: false as const, failure, error: briefFailures[failure] };
}

function transportFailure(error: unknown): Failure {
  if (!(error instanceof Error)) return "transport";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
  const cause = error.cause;
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  if (code === "EAI_AGAIN" || code === "ENOTFOUND") return "dns";
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") return "timeout";
  return "transport";
}

export async function sendTelegram(html: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return failed("configuration");
  // limite do Telegram: 4096 caracteres por mensagem
  const chunks = html.length <= 4000 ? [html] : html.match(/[\s\S]{1,4000}(?=\n|$)/g) ?? [html.slice(0, 4000)];
  for (const text of chunks) {
    let res: Response;
    try {
      res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
        redirect: "error",
      });
    } catch (error) {
      return failed(transportFailure(error));
    }
    if (res.status === 429) return failed("limit");
    if (res.status >= 500) return failed("upstream");
    if (!res.ok) return failed("rejected");
    // Uma página HTML com status 200 não comprova o aceite. Não guardar o recibo bruto.
    const data: unknown = await res.json().catch(() => null);
    if (!data || typeof data !== "object" || !("ok" in data)) return failed("unconfirmed");
    if (data.ok === false) return failed("rejected");
    if (data.ok !== true || !("result" in data) || !data.result || typeof data.result !== "object" ||
      !("message_id" in data.result)) return failed("unconfirmed");
    // O provedor também responde 0 para mensagens que ainda aguardam envio.
    const id = data.result.message_id;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) return failed("unconfirmed");
  }
  return { ok: true as const };
}
