// =============================================================================
// Minders Pay — Envíos internacionales: motor de cotización (simulado)
// -----------------------------------------------------------------------------
// Modelo de precios: el cliente envía `send_amount` en moneda de origen; la
// comisión se suma por encima; el beneficiario recibe send_amount × tipo de
// cambio del cliente. Fórmulas (todas documentadas en REMITTANCES_MODULE.md):
//
//   reference_exchange_rate = unitsPerUsd(destino) / unitsPerUsd(origen)
//   exchange_rate           = reference_exchange_rate × (1 − fx_markup_percentage/100)
//   fee_amount              = fee_fijo + fee_fijo_metodo_entrega
//                             + send × (fee_pct + recargo_metodo_pago_pct)/100
//   discount_amount         = min(fee × descuento%, tope_usd × unitsPerUsd(origen))
//   total_payable           = send + fee − discount
//   receive_amount          = redondeo_abajo(send × exchange_rate)
//
//   send_amount_usd    = send / unitsPerUsd(origen)
//   fee_amount_usd     = fee / unitsPerUsd(origen)            (comisión antes de descuento)
//   fx_margin_usd      = send_amount_usd × fx_markup_percentage/100
//   gross_revenue_usd  = fee_amount_usd + fx_margin_usd
//   incentive_cost_usd = discount / unitsPerUsd(origen)
//   processing_cost_usd= total_payable_usd × costo_procesamiento_pct/100
//   net_revenue_usd    = gross − incentive_cost − processing_cost
//
// El principal enviado NUNCA se considera revenue.
// Módulo puro (sin DOM): lo reutiliza el generador de datos sintéticos.
// =============================================================================

import { amountBand } from '../utils/amountBand';
import {
  BALANCE_CONVERSION_SPREAD_PCT,
  COUNTRIES,
  CURRENCIES,
  DEFAULT_QUOTE_TTL_SECONDS,
  INCENTIVES,
  PAYMENT_METHODS,
  PRICING_VERSION,
  getCorridor,
  type CorridorConfig,
  type CountryCode,
  type CurrencyCode,
  type DeliveryMethod,
  type IncentiveConfig,
  type IncentiveType,
  type PaymentMethod,
} from './config';
import { round, roundDown, roundHalfUp, roundUp, toUsd } from './money';

export interface QuoteInput {
  origin: CountryCode;
  destination: CountryCode;
  sendAmount: number;
  deliveryMethod?: DeliveryMethod;
  paymentMethod?: PaymentMethod;
  /** Incentivo que el usuario solicitó aplicar (id). */
  incentiveId?: string | null;
  isFirstRemittance: boolean;
  /** Vigencia en segundos (QA puede reducirla). */
  ttlSeconds?: number;
  /** Reloj inyectable (generador sintético). */
  now?: number;
  /** Generador de ids inyectable (generador sintético, reproducible). */
  idFactory?: (prefix: string) => string;
}

export type IncentiveEligibility =
  | 'eligible'
  | 'not_first_remittance'
  | 'below_minimum'
  | 'corridor_not_eligible'
  | 'invalid_code'
  | 'disabled';

export interface AppliedIncentive {
  id: string;
  type: IncentiveType;
  label: string;
  discountAmount: number;
}

export interface Quote {
  quoteId: string;
  createdAt: number;
  expiresAt: number;
  pricingVersion: string;
  corridor: string;
  market: string;
  origin: CountryCode;
  destination: CountryCode;
  sourceCurrency: CurrencyCode;
  destinationCurrency: CurrencyCode;
  deliveryMethod: DeliveryMethod;
  paymentMethod: PaymentMethod;
  sendAmount: number;
  referenceExchangeRate: number;
  exchangeRate: number;
  fxMarkupPct: number;
  feeAmount: number;
  /** Comisión efectiva como % del monto enviado. */
  feePct: number;
  discountAmount: number;
  totalPayable: number;
  receiveAmount: number;
  etaMinutes: number;
  incentive: AppliedIncentive | null;
  // Normalización a USD (tipo de referencia, half-up 2 decimales)
  sendAmountUsd: number;
  feeAmountUsd: number;
  fxMarginUsd: number;
  incentiveCostUsd: number;
  processingCostUsd: number;
  grossRevenueUsd: number;
  netRevenueUsd: number;
  totalPayableUsd: number;
  /** Débito exacto del saldo en USD si se paga con Saldo Minders Pay. */
  balanceDebitUsd: number;
  amountBand: string;
}

export type QuoteErrorCode = 'invalid_amount' | 'below_minimum' | 'above_maximum' | 'corridor_disabled' | 'delivery_method_unavailable';

export interface QuoteError {
  code: QuoteErrorCode;
  min?: number;
  max?: number;
  currency: CurrencyCode;
}

export type QuoteResult = { ok: true; quote: Quote; error?: undefined } | { ok: false; error: QuoteError; quote?: undefined };

export function defaultIdFactory(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${uuid}`;
}

export function firstEnabledDeliveryMethod(corridor: CorridorConfig): DeliveryMethod {
  const methods = (Object.keys(corridor.deliveryMethods) as DeliveryMethod[]).filter((m) => corridor.deliveryMethods[m]?.enabled);
  return methods[0] ?? 'bank_deposit';
}

/** Límite máximo efectivo: el menor entre el del corredor y el del método de entrega. */
export function effectiveMaxSend(corridor: CorridorConfig, method: DeliveryMethod): number {
  const methodMax = corridor.deliveryMethods[method]?.maxSend;
  return methodMax ? Math.min(methodMax, corridor.maxSend) : corridor.maxSend;
}

export function evaluateIncentive(
  incentive: IncentiveConfig | undefined,
  ctx: { corridorId: string; sendAmountUsd: number; isFirstRemittance: boolean }
): IncentiveEligibility {
  if (!incentive) return 'invalid_code';
  if (!incentive.enabled) return 'disabled';
  if (incentive.firstRemittanceOnly && !ctx.isFirstRemittance) return 'not_first_remittance';
  if (incentive.corridors.length > 0 && !incentive.corridors.includes(ctx.corridorId)) return 'corridor_not_eligible';
  if (ctx.sendAmountUsd < incentive.minSendUsd) return 'below_minimum';
  return 'eligible';
}

export function findIncentiveByCode(code: string): IncentiveConfig | undefined {
  const normalized = code.trim().toUpperCase();
  return INCENTIVES.find((i) => i.type === 'promo_code_fee_discount' && i.code === normalized);
}

export function getIncentive(id: string | null | undefined): IncentiveConfig | undefined {
  return id ? INCENTIVES.find((i) => i.id === id) : undefined;
}

/** Incentivo automático visible (sin código) para este usuario, si existe. */
export function autoIncentiveFor(isFirstRemittance: boolean): IncentiveConfig | undefined {
  return INCENTIVES.find((i) => i.enabled && i.type === 'first_remittance_fee_waiver' && (!i.firstRemittanceOnly || isFirstRemittance));
}

export function computeQuote(input: QuoteInput): QuoteResult {
  const corridor = getCorridor(input.origin, input.destination);
  const sourceCurrency = COUNTRIES[input.origin].currency;
  const destinationCurrency = COUNTRIES[input.destination].currency;

  if (!corridor || !corridor.enabled) {
    return { ok: false, error: { code: 'corridor_disabled', currency: sourceCurrency } };
  }

  const deliveryMethod = input.deliveryMethod ?? firstEnabledDeliveryMethod(corridor);
  const deliveryPricing = corridor.deliveryMethods[deliveryMethod];
  if (!deliveryPricing?.enabled) {
    return { ok: false, error: { code: 'delivery_method_unavailable', currency: sourceCurrency } };
  }

  const sendAmount = roundHalfUp(input.sendAmount, sourceCurrency);
  if (!Number.isFinite(sendAmount) || sendAmount <= 0) {
    return { ok: false, error: { code: 'invalid_amount', currency: sourceCurrency } };
  }

  const maxSend = effectiveMaxSend(corridor, deliveryMethod);
  if (sendAmount < corridor.minSend) {
    return { ok: false, error: { code: 'below_minimum', min: corridor.minSend, max: maxSend, currency: sourceCurrency } };
  }
  if (sendAmount > maxSend) {
    return { ok: false, error: { code: 'above_maximum', min: corridor.minSend, max: maxSend, currency: sourceCurrency } };
  }

  const paymentMethod = input.paymentMethod ?? 'minders_balance';
  const payment = PAYMENT_METHODS[paymentMethod];
  const srcUnitsPerUsd = CURRENCIES[sourceCurrency].unitsPerUsd;

  const referenceExchangeRate = CURRENCIES[destinationCurrency].unitsPerUsd / srcUnitsPerUsd;
  const exchangeRate = referenceExchangeRate * (1 - corridor.fxMarkupPct / 100);

  const feeAmount = roundHalfUp(
    corridor.feeFixed + deliveryPricing.extraFeeFixed + sendAmount * ((corridor.feePct + payment.surchargePct) / 100),
    sourceCurrency
  );

  // Incentivo
  const sendAmountUsdRaw = toUsd(sendAmount, sourceCurrency);
  let incentive: AppliedIncentive | null = null;
  let discountAmount = 0;
  const requested = getIncentive(input.incentiveId ?? null);
  if (requested && evaluateIncentive(requested, { corridorId: corridor.id, sendAmountUsd: sendAmountUsdRaw, isFirstRemittance: input.isFirstRemittance }) === 'eligible') {
    const cap = requested.maxDiscountUsd * srcUnitsPerUsd;
    discountAmount = roundHalfUp(Math.min(feeAmount * (requested.feeDiscountPct / 100), cap), sourceCurrency);
    incentive = { id: requested.id, type: requested.type, label: requested.label, discountAmount };
  }

  const totalPayable = roundHalfUp(sendAmount + feeAmount - discountAmount, sourceCurrency);
  const receiveAmount = roundDown(sendAmount * exchangeRate, destinationCurrency);

  const sendAmountUsd = round(sendAmountUsdRaw);
  const feeAmountUsd = round(toUsd(feeAmount, sourceCurrency));
  const fxMarginUsd = round(sendAmountUsdRaw * (corridor.fxMarkupPct / 100));
  const incentiveCostUsd = round(toUsd(discountAmount, sourceCurrency));
  const totalPayableUsdRaw = toUsd(totalPayable, sourceCurrency);
  const processingCostUsd = round(totalPayableUsdRaw * (payment.processingCostPct / 100));
  const grossRevenueUsd = round(feeAmountUsd + fxMarginUsd);
  const netRevenueUsd = round(grossRevenueUsd - incentiveCostUsd - processingCostUsd);
  const balanceDebitUsd = roundUp(totalPayableUsdRaw * (1 + BALANCE_CONVERSION_SPREAD_PCT / 100), 'USD');

  const now = input.now ?? Date.now();
  const ttl = (input.ttlSeconds ?? DEFAULT_QUOTE_TTL_SECONDS) * 1000;
  const idFactory = input.idFactory ?? defaultIdFactory;

  return {
    ok: true,
    quote: {
      quoteId: idFactory('quote'),
      createdAt: now,
      expiresAt: now + ttl,
      pricingVersion: PRICING_VERSION,
      corridor: corridor.id,
      market: corridor.market,
      origin: input.origin,
      destination: input.destination,
      sourceCurrency,
      destinationCurrency,
      deliveryMethod,
      paymentMethod,
      sendAmount,
      referenceExchangeRate: round(referenceExchangeRate, 6),
      exchangeRate: round(exchangeRate, 6),
      fxMarkupPct: corridor.fxMarkupPct,
      feeAmount,
      feePct: round((feeAmount / sendAmount) * 100, 2),
      discountAmount,
      totalPayable,
      receiveAmount,
      etaMinutes: deliveryPricing.etaMinutes,
      incentive,
      sendAmountUsd,
      feeAmountUsd,
      fxMarginUsd,
      incentiveCostUsd,
      processingCostUsd,
      grossRevenueUsd,
      netRevenueUsd,
      totalPayableUsd: round(totalPayableUsdRaw),
      balanceDebitUsd,
      amountBand: amountBand(sendAmountUsd),
    },
  };
}

export function isQuoteExpired(quote: Quote, now = Date.now()): boolean {
  return now >= quote.expiresAt;
}
