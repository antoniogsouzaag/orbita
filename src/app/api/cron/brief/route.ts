import { briefFailures } from "@/lib/brief-failure";
import { buildBrief } from "@/server/brief";
import { tokenMatches } from "@/lib/auth";
import { runCron } from "@/server/cron-runs";
import { sendTelegram, telegramConfigured } from "@/server/telegram";

export const maxDuration = 60;

/** Bom dia das 7h (Brasília) pelo Telegram. Disparado pelo agendador interno, com Authorization: Bearer CRON_SECRET. */
export async function GET(req: Request) {
  if (!tokenMatches(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""), "CRON_SECRET")) return Response.json({ error: "unauthorized" }, { status: 401 });
  return runCron(req, "brief", async () => {
    if (!telegramConfigured()) return { status: 503, retryable: true, failure: "configuration", body: { ok: false, error: briefFailures.configuration } };
    let brief: string;
    try {
      brief = await buildBrief();
    } catch {
      return { status: 502, failure: "preparation", body: { ok: false, error: briefFailures.preparation } };
    }
    if (!brief) return { result: "nothing_actionable", body: { ok: true, skipped: true, reason: "nothing_actionable" } };
    const r = await sendTelegram(brief);
    if (!r.ok) return { status: 502, failure: r.failure, body: { ok: false, error: r.error } };
    return { result: "accepted", body: { ok: true } };
  });
}
