import { describe, expect, it } from "vitest";
import { validateProductMetrics } from "@/lib/product-metrics";

const raw = { version: 1, product: "barberias", generatedAt: "2026-10-24T12:00:00Z", window: {from:"2026-10-01T00:00:00Z",to:"2026-10-24T12:00:00Z"},metrics:{users:10,accounts:5,activeAccounts:3,trialAccounts:2,payingAccounts:null,complimentaryAccounts:1,canceledAccounts:0,activatedAccounts:2}, secret:"private" };
describe("contrato administrativo dos produtos", () => {
  it("preserva apenas o funil cumulativo válido e continua aceitando a origem antiga", () => {
    const activationFunnel = { professional: 4, catalog: 4, readyForBooking: 3, firstAppointment: 2, email: "private@example.invalid" };
    const data = validateProductMetrics({ ...raw, activationFunnel }, "barberias");
    expect(data.activationFunnel).toEqual({ professional: 4, catalog: 4, readyForBooking: 3, firstAppointment: 2 });
    expect(validateProductMetrics(raw, "barberias").activationFunnel).toBeUndefined();
    for (const invalid of [{ professional: 6 }, { catalog: 5 }, { readyForBooking: -1 }, { firstAppointment: 1 }]) {
      expect(() => validateProductMetrics({ ...raw, activationFunnel: { ...activationFunnel, ...invalid } }, "barberias")).toThrow();
    }
  });
  it("mantém indisponível separado de zero e descarta dados fora do contrato", () => {
    const data = validateProductMetrics(raw,"barberias",Date.parse(raw.generatedAt));
    expect(data.metrics.payingAccounts).toBeNull();
    expect(data.metrics.canceledAccounts).toBe(0);
    expect(data).not.toHaveProperty("secret");
  });
  it("recusa produto divergente e janela invertida", () => {
    expect(() => validateProductMetrics(raw,"mecard")).toThrow();
    expect(() => validateProductMetrics({...raw,window:{from:raw.window.to,to:raw.window.from}},"barberias")).toThrow();
  });
});

const nulls = { accounts: null, activeAccounts: null, trialAccounts: null, payingAccounts: null, complimentaryAccounts: null, canceledAccounts: null, activatedAccounts: null };
const marketplace = {
  version: 1, currency: "BRL", basis: "platform_financial_report_and_producer_status",
  currentMonth: { from: "2026-10-01T03:00:00.000Z", grossCents: 125000, platformFeeCents: 9800, paidItems: 14 },
  previousMonth: { from: "2026-09-01T03:00:00.000Z", to: "2026-10-01T03:00:00.000Z", grossCents: 90000, platformFeeCents: 7200, paidItems: 9 },
  producers: { onboarding: 40, approved: 12 },
  users: { total: 230, new30d: 31 },
};
const members = { version: 1, product: "members", generatedAt: "2026-10-26T12:00:00Z", window: { from: "2026-10-01T03:00:00.000Z", to: "2026-10-26T12:00:00Z" }, metrics: { users: 230, ...nulls }, marketplace };

describe("modelos de negócio no contrato", () => {
  it("preserva o bloco de marketplace do Members e descarta campos extras", () => {
    const data = validateProductMetrics({ ...members, marketplace: { ...marketplace, buyers: ["private@example.invalid"] } }, "members", Date.parse(members.generatedAt));
    expect(data.marketplace?.currentMonth).toEqual({ from: "2026-10-01T03:00:00.000Z", grossCents: 125000, platformFeeCents: 9800, paidItems: 14 });
    expect(data.marketplace?.producers).toEqual({ onboarding: 40, approved: 12 });
    expect(JSON.stringify(data)).not.toContain("private");
  });
  it("recusa marketplace incoerente ou em outro produto", () => {
    const at = Date.parse(members.generatedAt);
    expect(() => validateProductMetrics({ ...members, marketplace: { ...marketplace, producers: { onboarding: 1, approved: 2 } } }, "members", at)).toThrow();
    expect(() => validateProductMetrics({ ...members, metrics: { users: 229, ...nulls } }, "members", at)).toThrow();
    expect(() => validateProductMetrics({ ...members, marketplace: { ...marketplace, currentMonth: { ...marketplace.currentMonth, platformFeeCents: 200000 } } }, "members", at)).toThrow();
    expect(() => validateProductMetrics({ ...members, product: "mecard", marketplace }, "mecard", at)).toThrow();
  });
  it("preserva o funil de compra única do VibeKit", () => {
    const events = { pageViews: 10, pricingViews: 6, ctaClicks: 4, checkoutClicks: 3, checkoutCreated: 2, checkoutFailures: 0, successViews: 1 };
    const raw = { ...members, product: "vibekit", metrics: { users: null, ...nulls }, marketplace: undefined, commerceFunnel: { version: 1, events, observedFrom: "2026-10-20T00:00:00Z", registeredPurchases: 1, provisionedPurchases: 1, registeredCheckoutAmountCents: 4990, currency: "BRL", basis: "anonymous_event_counts_and_registered_live_checkout_records" } };
    const data = validateProductMetrics(raw, "vibekit", Date.parse(members.generatedAt));
    expect(data.commerceFunnel?.events.checkoutClicks).toBe(3);
    expect(() => validateProductMetrics({ ...raw, commerceFunnel: { ...raw.commerceFunnel, provisionedPurchases: 2 } }, "vibekit", Date.parse(members.generatedAt))).toThrow();
  });
});

it("valida e projeta contadores diários explícitos sem campos privados", () => {
  const daily = { date: "2026-10-24", timeZone: "America/Sao_Paulo", from: "2026-10-24T03:00:00.000Z", to: raw.generatedAt, newUsers: 2, sales: 0, email: "private@example.test" };
  const data = validateProductMetrics({ ...raw, daily }, "barberias");
  expect(data.daily).toMatchObject({ newUsers: 2, sales: 0 });
  expect(JSON.stringify(data.daily)).not.toContain("private");
  for (const patch of [{ date: "2026-10-23" }, { from: "2026-10-01T03:00:00.000Z" }, { newUsers: 11 }, { sales: -1 }, { to: "2026-10-24T13:00:00Z" }]) expect(() => validateProductMetrics({ ...raw, daily: { ...daily, ...patch } }, "barberias")).toThrow();
});

it("mantém somente os agregados de primeira reserva em sete dias, inclusive sem denominador", () => {
  const bookingCohort = { version: 1, basis: "account_created_at_first_appointment_record", observationDays: 7, from: "2026-09-24T12:00:00.000Z", to: raw.generatedAt, accounts: 5, maturedAccounts: 3, observingAccounts: 2, firstAppointmentWithin7d: 1, rate: 1 / 3 };
  const check = (delta: object) => validateProductMetrics({ ...raw, bookingCohort: { ...bookingCohort, ...delta } }, "barberias");
  expect(check({ interno: "omitir" }).bookingCohort).toEqual(bookingCohort);
  expect(check({ maturedAccounts: 0, observingAccounts: 5, firstAppointmentWithin7d: 0, rate: null }).bookingCohort?.rate).toBeNull();
  expect(validateProductMetrics(raw, "barberias").bookingCohort).toBeUndefined();
  for (const delta of [{ accounts: 6 }, { maturedAccounts: 4 }, { firstAppointmentWithin7d: 4 }, { observationDays: 3 }, { rate: 0.33 }, { rate: "0" }, { from: "2026-09-23T12:00:00Z" }, { to: "2026-10-25T12:00:00Z" }, { basis: "visit" }]) expect(() => check(delta)).toThrow();
  expect(() => validateProductMetrics({ ...raw, product: "mecard", bookingCohort }, "mecard")).toThrow();
});
