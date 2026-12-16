import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ProductAppMetrics } from "@/components/empresa/product-app-metrics";
import { productMetrics } from "@/server/product-metrics";
import { validateProductMetrics } from "@/lib/product-metrics";

vi.mock("@/server/product-metrics", () => ({ productMetrics: vi.fn() }));
const to = "2026-12-14T12:00:00.000Z", from = "2026-11-14T12:00:00.000Z";
const cohort = { version: 1, basis: "account_created_at_first_appointment_record", observationDays: 7, from, to, accounts: 5, maturedAccounts: 3, observingAccounts: 2, firstAppointmentWithin7d: 1, rate: 1 / 3 };

async function display(bookingCohort?: object, subscriptionEvidence?: object) {
  const raw = { version: 1, product: "barberias", generatedAt: to, window: { from, to }, bookingCohort, subscriptionEvidence,
    metrics: { users: 9, accounts: 6, activeAccounts: 1, trialAccounts: 0, payingAccounts: subscriptionEvidence ? 1 : null, complimentaryAccounts: null, canceledAccounts: null, activatedAccounts: null } };
  const data = validateProductMetrics(raw, raw.product, Date.parse(to));
  vi.mocked(productMetrics).mockResolvedValue({ status: "ok", checkedAt: to, data, message: "ok" });
  return renderToStaticMarkup(await ProductAppMetrics({ product: raw.product }));
}
it("exibe a base observada sem trocar ausência por conversão zero", async () => {
  const html = await display(cohort);
  expect(html).toContain("1 de 3 com 7 dias completos · 33,3%");
  expect(html).toContain("Ainda em observação · 2");
  expect(html).toContain("manual ou cancelado");
  expect(await display({ ...cohort, maturedAccounts: 0, observingAccounts: 5, firstAppointmentWithin7d: 0, rate: null })).toContain("Sem contas com 7 dias completos");
  expect(await display()).not.toContain("Primeira reserva em até 7 dias");
});

it("separa falta de registros de consulta indisponível e de receita", async () => {
  const source = { version: 1, basis: "current_active_status_and_local_history", statusActive: 1,
    withReferences: 0, withInvoiceHistory: 0, withBoth: 0, customer: "não-vazar" };
  const html = await display(undefined, source);
  expect(html).toContain("Com ambos os registros · 0 de 1");
  expect(html).toContain("O status ativo não confirma pagamento");
  expect(html).not.toContain("não-vazar");
  expect(await display()).toContain("Conferência local indisponível");
  await expect(display(undefined, { ...source, withReferences: 1, withInvoiceHistory: 1 })).rejects.toThrow();
});
