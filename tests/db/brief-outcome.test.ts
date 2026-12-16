import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings } from "@/db/schema";
import { GET } from "@/app/api/cron/brief/route";
import { readBriefFailure } from "@/lib/brief-failure";
import { lateCrons } from "@/lib/internal-cron";
import { buildBrief } from "@/server/brief";
import { cronRuns } from "@/server/cron-runs";

vi.mock("@/server/brief", () => ({ buildBrief: vi.fn() }));
const secret = "fixture-only-bom-dia-0123456789";
const stub = vi.fn<typeof fetch>();
const call = (day = false) => GET(new Request("http://orbita.test/api/cron/brief" + (day ? "?agendado=1" : ""), {
  headers: { authorization: "Bearer " + secret },
}));
const privateText = "marcador-privado";
const success = () => Response.json({ ok: true, result: { message_id: 123, text: privateText } });

beforeEach(() => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "fixture-only-telegram");
  vi.stubEnv("TELEGRAM_CHAT_ID", "fixture-only-chat");
  vi.stubEnv("CRON_SECRET", secret);
  stub.mockReset().mockResolvedValue(success());
  vi.stubGlobal("fetch", stub);
  vi.mocked(buildBrief).mockReset().mockResolvedValue(privateText);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("desfecho do Bom dia", () => {
  it("separa preparo, conexão e confirmação sem repetir um pedido incerto", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T10:00:10.000Z"));
    expect((await call(true)).status).toBe(200);
    const prev = (await cronRuns()).brief!;
    expect(prev.result).toBe("accepted");
    vi.setSystemTime(new Date("2026-12-15T10:00:20.000Z"));
    stub.mockRejectedValueOnce(new Error(privateText, { cause: { code: "EAI_AGAIN" } }));
    const failed = await call(true);
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain(privateText);
    const runs = await cronRuns();
    expect(runs.brief).not.toHaveProperty("result");
    expect(runs.brief).toMatchObject({ ok: false, failure: "dns", lastOkAt: prev.at });
    expect(lateCrons(runs, new Date()).join(" ")).toContain("endereço do Telegram não resolvido");
    const again = await call(true);
    expect(await again.json()).toMatchObject({ skipped: true, reason: "already_claimed" });
    expect(stub).toHaveBeenCalledTimes(2);
    const db = await getDb();
    const saved = await db.select().from(settings).where(eq(settings.key, "cron-run:brief"));
    expect(JSON.stringify(saved)).not.toMatch(/marcador-privado|fixture-only|EAI_AGAIN/);
    vi.setSystemTime(new Date("2026-12-16T10:00:20.000Z"));
    stub.mockResolvedValueOnce(success());
    expect((await call(true)).status).toBe(200);
    expect((await cronRuns()).brief).not.toHaveProperty("failure");
  });

  it("separa execução sem conteúdo de confirmação do provedor", async () => {
    vi.mocked(buildBrief).mockResolvedValueOnce("");
    expect(await (await call()).json()).toMatchObject({ skipped: true, reason: "nothing_actionable" });
    expect((await cronRuns()).brief).toMatchObject({ ok: true, result: "nothing_actionable" });
    expect(stub).not.toHaveBeenCalled();
  });

  it("mantém a reserva quando o provedor retorna zero, mesmo sob concorrência", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-15T10:00:03.000Z"));
    stub.mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: 0, text: privateText } }));
    const calls = await Promise.all([call(true), call(true)]);
    expect(calls.map((r) => r.status).sort()).toEqual([200, 502]);
    expect((await cronRuns()).brief).toMatchObject({ ok: false, failure: "unconfirmed" });
    expect(await (await call(true)).json()).toMatchObject({ skipped: true, reason: "already_claimed" });
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])("não registra aceite para identificador inválido %d", async id => {
    stub.mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: id } }));
    expect((await call()).status).toBe(502);
    expect((await cronRuns()).brief?.failure).toBe("unconfirmed");
  });

  it("recusa sucesso parcial sem guardar o texto nem repetir a primeira parte", async () => {
    vi.mocked(buildBrief).mockResolvedValueOnce("a".repeat(3900) + "\n" + "b".repeat(200));
    stub.mockResolvedValueOnce(success()).mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: 0 } }));
    expect((await call()).status).toBe(502);
    expect(stub).toHaveBeenCalledTimes(2);
    expect((await cronRuns()).brief).toMatchObject({ ok: false, failure: "unconfirmed" });
  });

  it("uma falha ao preparar o resumo não dispara envio nem expõe a exceção", async () => {
    vi.mocked(buildBrief).mockRejectedValueOnce(new Error(privateText));
    const result = await call();
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain(privateText);
    expect((await cronRuns()).brief?.failure).toBe("preparation");
    expect(stub).not.toHaveBeenCalled();
  });

  it("não tenta o envio sem configuração", async () => {
    vi.stubEnv("TELEGRAM_CHAT_ID", "");
    expect((await call()).status).toBe(503);
    expect((await cronRuns()).brief?.failure).toBe("configuration");
    expect(stub).not.toHaveBeenCalled();
  });

  it.each([
    [400, "rejected"], [429, "limit"], [503, "upstream"], [200, "rejected"],
  ] as const)("classifica HTTP %d com resposta negativa e descarta o texto", async (status, reason) => {
    stub.mockResolvedValueOnce(Response.json({ ok: false, description: privateText }, { status }));
    const response = await call();
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain(privateText);
    expect((await cronRuns()).brief?.failure).toBe(reason);
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it.each(["<html>OK</html>", "null", '{"ok":true}', '{"ok":true,"result":{}}', '{"ok":true,"result":{"message_id":"1"}}'])("não aceita HTTP 200 sem recibo válido (%s)", async body => {
    stub.mockResolvedValueOnce(new Response(body));
    expect((await call()).status).toBe(502);
    expect((await cronRuns()).brief?.failure).toBe("unconfirmed");
  });

  it.each(["TimeoutError", "AbortError", "TypeError"])("classifica %s sem guardar a mensagem", async name => {
    const error = new Error(privateText);
    error.name = name;
    stub.mockRejectedValueOnce(error);
    const result = await call();
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain(privateText);
    expect((await cronRuns()).brief?.failure).toBe(name === "TypeError" ? "transport" : "timeout");
  });

  it("aceita recibos antigos e descarta categoria desconhecida, inclusive chaves herdadas", async () => {
    for (const value of [privateText, "constructor", "toString", "__proto__", null, ["dns"]]) {
      expect(readBriefFailure(value)).toBeUndefined();
    }
    const db = await getDb();
    for (const extra of [{}, { failure: privateText, result: privateText }, { result: "accepted" }]) {
      const value = { at: "2026-12-15T10:00:20.000Z", ok: false, status: 502, ms: 2, lastOkAt: null, ...extra };
      await db.insert(settings).values({ key: "cron-run:brief", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
      expect((await cronRuns()).brief).not.toHaveProperty("failure");
      expect((await cronRuns()).brief).not.toHaveProperty("result");
    }
  });
});
