/**
 * Pruebas unitarias del módulo de envíos internacionales (lógica pura).
 * Ejecutar: npm test
 */
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

// ─── Entorno mínimo de navegador para store/kyc (localStorage + window) ────
class MemoryStorage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  key(i: number) { return Array.from(this.data.keys())[i] ?? null; }
  getItem(k: string) { return this.data.has(k) ? this.data.get(k)! : null; }
  setItem(k: string, v: string) { this.data.set(k, String(v)); }
  removeItem(k: string) { this.data.delete(k); }
  clear() { this.data.clear(); }
}
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = new MemoryStorage();
g.sessionStorage = new MemoryStorage();
g.window = { dispatchEvent: () => true, addEventListener: () => undefined, removeEventListener: () => undefined };
g.CustomEvent = class { constructor(public type: string, public init?: unknown) {} };

import { computeQuote, evaluateIncentive, findIncentiveByCode, getIncentive } from '../src/remittances/pricing';
import { formatMoney, parseAmountInput, roundDown, roundHalfUp, roundUp } from '../src/remittances/money';
import { CORRIDORS, COUNTRIES, CURRENCIES, INCENTIVES, enabledDestinations } from '../src/remittances/config';
import { PROPERTIES, REMITTANCE_EVENT_SCHEMA } from '../src/remittances/trackingPlan';
import { readFileSync } from 'node:fs';

/** Allowlist de Braze leída del código fuente (el SDK de Braze no corre en Node). */
function brazeAllowlist(): Record<string, string[]> {
  const src = readFileSync(new URL('../src/utils/braze.ts', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('BRAZE_EVENT_ALLOWLIST'), src.indexOf('};', src.indexOf('BRAZE_EVENT_ALLOWLIST')));
  const out: Record<string, string[]> = {};
  for (const m of block.matchAll(/^\s+([a-z_]+): \[([^\]]*)\]/gm)) {
    out[m[1]] = Array.from(m[2].matchAll(/'([a-z_]+)'/g)).map((x) => x[1]);
  }
  return out;
}

describe('money', () => {
  test('redondeos por moneda', () => {
    assert.equal(roundHalfUp(1234.5, 'CLP'), 1235);
    assert.equal(roundDown(429003.99, 'COP'), 429003);
    assert.equal(roundUp(105.821, 'USD'), 105.83);
    assert.equal(roundHalfUp(1.005, 'USD'), 1.01);
  });
  test('parseAmountInput entiende separadores locales', () => {
    assert.equal(parseAmountInput('100.000', 'CLP'), 100000);
    assert.equal(parseAmountInput('1.500,50', 'PEN'), 1500.5);
    assert.equal(parseAmountInput('1,500.50', 'MXN'), 1500.5);
    assert.equal(parseAmountInput('2.500', 'MXN'), 2500);
    assert.ok(Number.isNaN(parseAmountInput('', 'CLP')));
  });
  test('formatMoney usa código ISO y decimales operativos', () => {
    assert.equal(formatMoney(100000, 'CLP'), '100.000 CLP');
    assert.match(formatMoney(10.5, 'PEN'), /10[.,]50 PEN/);
  });
});

describe('pricing', () => {
  const base = { origin: 'CL' as const, destination: 'CO' as const, sendAmount: 100000, isFirstRemittance: false, now: 0, idFactory: (p: string) => `${p}_t` };

  test('fórmulas de la cotización', () => {
    const r = computeQuote(base);
    assert.ok(r.ok);
    const q = r.quote!;
    const corridor = CORRIDORS.find((c) => c.id === 'CL_CO')!;
    const ref = CURRENCIES.COP.unitsPerUsd / CURRENCIES.CLP.unitsPerUsd;
    assert.equal(q.feeAmount, Math.round(corridor.feeFixed + 100000 * corridor.feePct / 100));
    assert.equal(q.totalPayable, q.sendAmount + q.feeAmount - q.discountAmount);
    assert.equal(q.receiveAmount, Math.floor(100000 * ref * (1 - corridor.fxMarkupPct / 100)));
    assert.equal(q.expiresAt - q.createdAt, 600_000);
  });

  test('el principal no es revenue y net = gross − incentivo − procesamiento', () => {
    const q = computeQuote({ ...base, paymentMethod: 'card' }).quote!;
    assert.ok(q.grossRevenueUsd < q.sendAmountUsd * 0.1);
    const fxMargin = Math.round(q.sendAmountUsd * q.fxMarkupPct) / 100;
    assert.ok(Math.abs(q.grossRevenueUsd - (q.feeAmountUsd + fxMargin)) <= 0.011);
    assert.ok(q.netRevenueUsd < q.grossRevenueUsd);
  });

  test('débito del saldo en USD (nunca en moneda local)', () => {
    const q = computeQuote(base).quote!;
    assert.equal(q.balanceDebitUsd, Math.ceil((q.totalPayable / CURRENCIES.CLP.unitsPerUsd) * 100) / 100);
    assert.ok(q.balanceDebitUsd < 200);
  });

  test('límites del corredor y del método de entrega', () => {
    assert.equal(computeQuote({ ...base, sendAmount: 5000 }).error?.code, 'below_minimum');
    assert.equal(computeQuote({ ...base, sendAmount: 5_000_000 }).error?.code, 'above_maximum');
    // Retiro en efectivo tiene un tope menor que el corredor.
    assert.equal(computeQuote({ ...base, sendAmount: 1_000_000, deliveryMethod: 'cash_pickup' }).error?.code, 'above_maximum');
    assert.ok(computeQuote({ ...base, sendAmount: 1_000_000, deliveryMethod: 'bank_deposit' }).ok);
  });

  test('corredores deshabilitados no cotizan ni se muestran', () => {
    assert.equal(computeQuote({ ...base, origin: 'AR', destination: 'CL' }).error?.code, 'corridor_disabled');
    assert.ok(!enabledDestinations('MX').some((c) => c.code === 'VE'));
  });

  test('incentivo de primer envío: elegibilidad y tope en USD', () => {
    const first = getIncentive('first_send_free')!;
    assert.equal(evaluateIncentive(first, { corridorId: 'CL_CO', sendAmountUsd: 100, isFirstRemittance: false }), 'not_first_remittance');
    assert.equal(evaluateIncentive(first, { corridorId: 'CL_CO', sendAmountUsd: 5, isFirstRemittance: true }), 'below_minimum');
    const big = computeQuote({ ...base, sendAmount: 2_500_000, isFirstRemittance: true, incentiveId: 'first_send_free' }).quote!;
    assert.equal(big.discountAmount, Math.round(first.maxDiscountUsd * CURRENCIES.CLP.unitsPerUsd));
    const notFirst = computeQuote({ ...base, isFirstRemittance: false, incentiveId: 'first_send_free' }).quote!;
    assert.equal(notFirst.discountAmount, 0);
    assert.equal(notFirst.incentive, null);
  });

  test('código promocional por corredor', () => {
    const promo = findIncentiveByCode(' minders50 ')!;
    assert.equal(promo.id, 'promo_minders50');
    assert.equal(evaluateIncentive(promo, { corridorId: 'CO_MX', sendAmountUsd: 100, isFirstRemittance: false }), 'corridor_not_eligible');
    assert.equal(findIncentiveByCode('NOEXISTE'), undefined);
  });

  test('cada cotización tiene un id único', () => {
    const a = computeQuote({ ...base, idFactory: undefined }).quote!;
    const b = computeQuote({ ...base, idFactory: undefined }).quote!;
    assert.notEqual(a.quoteId, b.quoteId);
  });
});

describe('configuración', () => {
  test('todo corredor habilitado tiene al menos un método de entrega con instituciones', () => {
    for (const c of CORRIDORS.filter((x) => x.enabled)) {
      const methods = Object.entries(c.deliveryMethods).filter(([, v]) => v?.enabled);
      assert.ok(methods.length > 0, c.id);
      for (const [m] of methods) {
        const dest = COUNTRIES[c.destination];
        const list = m === 'bank_deposit' ? dest.banks : m === 'wallet' ? dest.wallets : dest.cashNetworks;
        assert.ok(list.length > 0, `${c.id}:${m}`);
      }
    }
  });
  test('incentivos con ids únicos', () => {
    assert.equal(new Set(INCENTIVES.map((i) => i.id)).size, INCENTIVES.length);
  });
});

describe('tracking plan', () => {
  test('toda propiedad de la matriz está definida en el catálogo', () => {
    for (const [event, schema] of Object.entries(REMITTANCE_EVENT_SCHEMA)) {
      for (const key of [...schema.required, ...schema.optional]) {
        assert.ok(PROPERTIES[key], `${event}.${key} no está en PROPERTIES`);
      }
    }
  });
  test('nombres en snake_case', () => {
    for (const event of Object.keys(REMITTANCE_EVENT_SCHEMA)) assert.match(event, /^[a-z]+(_[a-z]+)*$/);
    for (const prop of Object.keys(PROPERTIES)) assert.match(prop, /^[a-z]+(_[a-z0-9]+)*$/);
  });
  test('ninguna propiedad es PII', () => {
    const forbidden = /(first_name|last_name|full_name|beneficiary_name|recipient_name|phone|email|dni|document_number|account_number|wallet_number|address|promo_code$)/;
    for (const prop of Object.keys(PROPERTIES)) assert.ok(!forbidden.test(prop), prop);
  });
  test('Braze solo recibe propiedades que existen en el evento de Amplitude', () => {
    const allowlist = brazeAllowlist();
    assert.ok(Object.keys(allowlist).length >= 10);
    for (const [event, props] of Object.entries(allowlist)) {
      if (!event.startsWith('remittance_')) continue;
      const schema = REMITTANCE_EVENT_SCHEMA[event as keyof typeof REMITTANCE_EVENT_SCHEMA];
      assert.ok(schema, event);
      const allowed = new Set<string>([...schema.required, ...schema.optional]);
      for (const p of props) assert.ok(allowed.has(p), `${event}.${p}`);
    }
  });
});

describe('store (idempotencia y saldo derivado)', () => {
  let store: typeof import('../src/remittances/store');
  before(async () => {
    store = await import('../src/remittances/store');
    localStorage.setItem('minders_user_id', 'user_test_1');
  });

  const quote = () => computeQuote({ origin: 'CL', destination: 'CO', sendAmount: 100000, isFirstRemittance: true }).quote!;
  const input = (key: string, outcome: 'completed' | 'failed' | 'pending' = 'completed') => ({
    flowId: 'flow_1', idempotencyKey: key, quote: quote(),
    beneficiary: { id: 'b1', displayName: 'Test', country: 'CO' as const, isSaved: true },
    deliveryMethod: 'bank_deposit' as const, paymentMethod: 'minders_balance' as const, entryPoint: 'direct',
    attemptNumber: 1, timeToConfirmMs: 1000, plannedOutcome: outcome,
  });

  test('confirmar dos veces con la misma clave no crea otra remesa', () => {
    const a = store.createRemittanceRecord(input('flow_1:1'));
    const b = store.createRemittanceRecord(input('flow_1:1'));
    assert.equal(a.created, true);
    assert.equal(b.created, false);
    assert.equal(a.record.remittanceId, b.record.remittanceId);
    assert.equal(store.getLedger().length, 1);
  });

  test('finalizar es idempotente y asigna la secuencia', () => {
    const id = store.getLedger()[0].remittanceId;
    const first = store.finalizeRemittance(id, 'completed');
    const second = store.finalizeRemittance(id, 'completed');
    assert.equal(first.transitioned, true);
    assert.equal(second.transitioned, false);
    assert.equal(first.record!.sequence, 1);
    assert.equal(first.record!.isFirstRemittance, true);
  });

  test('una remesa fallida no descuenta saldo', () => {
    const before = store.balanceDebitTotal();
    const failed = store.createRemittanceRecord(input('flow_2:1', 'failed'));
    store.finalizeRemittance(failed.record.remittanceId, 'failed');
    assert.equal(store.balanceDebitTotal(), before);
    const ok = store.createRemittanceRecord(input('flow_2:2'));
    store.finalizeRemittance(ok.record.remittanceId, 'completed');
    assert.ok(store.balanceDebitTotal() > before);
    assert.equal(store.completedRemittances().find((r) => r.remittanceId === ok.record.remittanceId)!.sequence, 2);
  });

  test('markTracked solo devuelve true la primera vez', () => {
    assert.equal(store.markTracked('completed:x'), true);
    assert.equal(store.markTracked('completed:x'), false);
  });
});
