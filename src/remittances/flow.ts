// =============================================================================
// Minders Pay — Envíos internacionales: orquestación del intento
// -----------------------------------------------------------------------------
// Lógica de negocio compartida por las pantallas (sin JSX): crear intentos,
// cotizar y recotizar, avanzar/retroceder de paso, confirmar con idempotencia
// y resolver el procesamiento simulado.
// =============================================================================

import type { Screen } from '../types';
import {
  DEFAULT_CORRIDOR_ID,
  DEFAULT_QUOTE_TTL_SECONDS,
  PAYMENT_METHODS,
  PROCESSING_FAILURES,
  getCorridorById,
  getCorridor,
  type CountryCode,
  type DeliveryMethod,
  type PaymentMethod,
} from './config';
import { computeQuote, getIncentive, isQuoteExpired, type Quote, type QuoteResult } from './pricing';
import { parseAmountInput } from './money';
import { getQaConfig } from './qa';
import * as analytics from './analytics';
import {
  STAGE_NUMBERS,
  bumpCounter,
  clearDraft,
  completedRemittances,
  createId,
  createRemittanceRecord,
  emptyCounters,
  getBeneficiary,
  getDraft,
  getLedger,
  maskAccount,
  saveDraft,
  type RemittanceDraft,
  type RemittanceRecord,
  type RemittanceStage,
} from './store';
import { COUNTRIES, institutionsFor } from './config';

export const STAGE_SCREENS: Record<RemittanceStage, Screen> = {
  calculator: 'remittance_calculator',
  beneficiary: 'remittance_beneficiary',
  delivery: 'remittance_delivery',
  payment: 'remittance_payment',
  review: 'remittance_review',
  processing: 'remittance_processing',
  result: 'remittance_processing',
};

export const REMITTANCE_FUNNEL_SCREENS: Screen[] = [
  'remittance_calculator',
  'remittance_beneficiary',
  'remittance_delivery',
  'remittance_payment',
  'remittance_review',
  'remittance_processing',
];

export function quoteTtlSeconds(): number {
  return getQaConfig().quoteTtlSeconds ?? DEFAULT_QUOTE_TTL_SECONDS;
}

export interface StartOptions {
  entryPoint: string;
  origin?: CountryCode;
  destination?: CountryCode;
  amountInput?: string;
  beneficiaryId?: string | null;
  deliveryMethod?: DeliveryMethod | null;
  paymentMethod?: PaymentMethod | null;
  repeatOf?: string;
}

/** Crea un intento nuevo (nuevo remittance_flow_id). */
export function startDraft(options: StartOptions): RemittanceDraft {
  const fallback = getCorridorById(DEFAULT_CORRIDOR_ID)!;
  const origin = options.origin ?? fallback.origin;
  const destination = options.destination ?? fallback.destination;
  const corridor = getCorridor(origin, destination) ?? fallback;
  const now = Date.now();
  const draft: RemittanceDraft = {
    flowId: createId('rmtflow'),
    createdAt: now,
    updatedAt: now,
    stage: 'calculator',
    started: false,
    entryPoint: options.entryPoint,
    origin: corridor.origin,
    destination: corridor.destination,
    amountInput: options.amountInput ?? String(corridor.suggestedAmounts[1] ?? corridor.minSend),
    quote: null,
    quoteGenerated: false,
    incentiveId: null,
    beneficiaryId: options.beneficiaryId ?? null,
    deliveryMethod: options.deliveryMethod ?? null,
    paymentMethod: options.paymentMethod ?? null,
    counters: emptyCounters(),
    stepEnteredAt: now,
    attemptRemittanceIds: [],
    repeatOf: options.repeatOf,
    isFirstRemittance: completedRemittances().length === 0,
  };
  return saveDraft(draft);
}

/** Calcula una cotización con los parámetros actuales del intento. */
export function quoteFor(draft: RemittanceDraft, overrides: Partial<{ deliveryMethod: DeliveryMethod; paymentMethod: PaymentMethod; incentiveId: string | null; amount: number }> = {}): QuoteResult {
  const corridor = getCorridor(draft.origin, draft.destination);
  const amount = overrides.amount ?? parseAmountInput(draft.amountInput, COUNTRIES[draft.origin].currency);
  let deliveryMethod = overrides.deliveryMethod ?? draft.deliveryMethod ?? undefined;
  if (deliveryMethod && corridor && !corridor.deliveryMethods[deliveryMethod]?.enabled) deliveryMethod = undefined;
  return computeQuote({
    origin: draft.origin,
    destination: draft.destination,
    sendAmount: amount,
    deliveryMethod,
    paymentMethod: overrides.paymentMethod ?? draft.paymentMethod ?? undefined,
    incentiveId: overrides.incentiveId !== undefined ? overrides.incentiveId : draft.incentiveId,
    isFirstRemittance: draft.isFirstRemittance,
    ttlSeconds: quoteTtlSeconds(),
  });
}

/**
 * Guarda una cotización válida en el intento y registra generated (la primera
 * del intento) o recalculated (las siguientes, con su motivo).
 */
export function commitQuote(draft: RemittanceDraft, quote: Quote, reason: string, stage: RemittanceStage, incentiveAvailable: boolean): RemittanceDraft {
  if (!draft.quoteGenerated) {
    const next = saveDraft({ ...draft, quote, quoteGenerated: true });
    analytics.trackQuoteGenerated(next, quote, incentiveAvailable);
    return next;
  }
  const next = saveDraft({ ...draft, quote, counters: { ...draft.counters, quoteRecalculations: draft.counters.quoteRecalculations + 1 } });
  analytics.trackQuoteRecalculated(next, quote, reason, stage);
  return next;
}

/** Si la cotización venció: registra quote_expired y recotiza con precios vigentes. */
export function refreshIfExpired(draft: RemittanceDraft, stage: RemittanceStage): { draft: RemittanceDraft; refreshed: boolean } {
  if (!draft.quote || !isQuoteExpired(draft.quote)) return { draft, refreshed: false };
  analytics.trackQuoteExpired(draft, draft.quote, quoteTtlSeconds());
  const result = quoteFor(draft);
  if (!result.ok) return { draft, refreshed: false };
  return { draft: commitQuote(draft, result.quote, 'quote_expired', stage, Boolean(result.quote.incentive)), refreshed: true };
}

/** Cambia de paso actualizando el contexto temporal del intento. */
export function enterStage(stage: RemittanceStage): RemittanceDraft | null {
  const draft = getDraft();
  if (!draft) return null;
  if (draft.stage === stage) return draft;
  return saveDraft({ ...draft, previousStage: draft.stage, stage, stepEnteredAt: Date.now() });
}

export function goBack(navigate: (s: Screen) => void, to: RemittanceStage): void {
  markInFlowNavigation();
  const draft = getDraft();
  if (draft) {
    const bumped = bumpCounter('stepBacks') ?? draft;
    analytics.trackStepBack(bumped, to);
  }
  navigate(STAGE_SCREENS[to]);
}

/** Avanza al paso siguiente o, si se venía de editar desde la confirmación, vuelve a ella. */
export function nextStage(draft: RemittanceDraft, natural: RemittanceStage): RemittanceStage {
  if (draft.returnToReview && natural !== 'review') {
    saveDraft({ ...draft, returnToReview: false });
    return 'review';
  }
  return natural;
}

export function stageNumber(stage: RemittanceStage): number {
  return STAGE_NUMBERS[stage];
}

// ─── Confirmación y procesamiento ────────────────────────────────────────────
function plannedOutcome(paymentMethod: PaymentMethod, attemptNumber: number): Pick<RemittanceRecord, 'plannedOutcome' | 'failure'> {
  const scenario = getQaConfig().processingScenario;
  if (scenario === 'fail_always' || (scenario === 'fail_once' && attemptNumber === 1)) {
    const failure = paymentMethod === 'card' ? PROCESSING_FAILURES.payment_declined : PROCESSING_FAILURES.partner_unavailable;
    return { plannedOutcome: 'failed', failure: { ...failure } };
  }
  if (scenario === 'pending' || PAYMENT_METHODS[paymentMethod].settlement === 'deferred') {
    return { plannedOutcome: 'pending' };
  }
  return { plannedOutcome: 'completed' };
}

/**
 * Confirma el intento. Idempotente: si el intento ya tiene una remesa
 * confirmada y no fallida, devuelve esa misma (doble clic, recarga, regreso).
 */
export function confirmDraft(draft: RemittanceDraft): { record: RemittanceRecord; created: boolean } | null {
  if (!draft.quote || !draft.beneficiaryId || !draft.paymentMethod || !draft.deliveryMethod) return null;
  const ledger = getLedger();
  if (draft.remittanceId) {
    const existing = ledger.find((r) => r.remittanceId === draft.remittanceId);
    if (existing && existing.status !== 'failed') return { record: existing, created: false };
  }

  const beneficiary = getBeneficiary(draft.beneficiaryId);
  const payout = beneficiary?.payout[draft.deliveryMethod];
  const institution = payout ? institutionsFor(draft.destination, draft.deliveryMethod).find((i) => i.id === payout.institutionId) : undefined;
  const attemptNumber = draft.attemptRemittanceIds.length + 1;

  const { record, created } = createRemittanceRecord({
    flowId: draft.flowId,
    idempotencyKey: `${draft.flowId}:${attemptNumber}`,
    quote: draft.quote,
    beneficiary: {
      id: draft.beneficiaryId,
      displayName: beneficiary ? `${beneficiary.firstName} ${beneficiary.lastName}` : 'Beneficiario',
      country: draft.destination,
      institutionName: institution?.name,
      accountMasked: maskAccount(payout?.accountNumber),
      isSaved: draft.beneficiaryType !== 'new_beneficiary',
    },
    deliveryMethod: draft.deliveryMethod,
    paymentMethod: draft.paymentMethod,
    entryPoint: draft.entryPoint,
    attemptNumber,
    repeatOf: draft.repeatOf,
    timeToConfirmMs: Math.max(0, Date.now() - draft.createdAt),
    pricingVariant: draft.pricingVariant,
    pricingVariantSource: draft.pricingVariantSource,
    ...plannedOutcome(draft.paymentMethod, attemptNumber),
  });

  const next = saveDraft({
    ...draft,
    remittanceId: record.remittanceId,
    attemptRemittanceIds: created ? [...draft.attemptRemittanceIds, record.remittanceId] : draft.attemptRemittanceIds,
    stage: 'processing',
    previousStage: draft.stage,
    stepEnteredAt: Date.now(),
  });
  if (created) analytics.trackConfirmed(next, record);
  return { record, created };
}

/** Prepara un reintento tras un fallo: mismo intento, nueva remesa al confirmar. */
export function prepareRetry(draft: RemittanceDraft, failed: RemittanceRecord): RemittanceDraft {
  const next = saveDraft({
    ...draft,
    remittanceId: undefined,
    counters: { ...draft.counters, retries: draft.counters.retries + 1 },
  });
  analytics.trackStepRetried(next, failed.failure?.error_code ?? 'unknown', { remittanceId: failed.remittanceId, paymentMethod: failed.paymentMethod });
  return next;
}

/** Cierra el intento al llegar a un resultado final (completada o pendiente). */
export function closeDraft(flowId: string): void {
  const draft = getDraft();
  if (draft && draft.flowId === flowId) clearDraft();
}

export function incentiveAvailable(draft: RemittanceDraft, quote: Quote | null): boolean {
  return Boolean(quote?.incentive) || Boolean(getIncentive(draft.incentiveId));
}

// ─── Navegación interna del journey ──────────────────────────────────────────
const INFLOW_KEY = 'minders_rmt_inflow';

/** Marca que la próxima pantalla se abre desde dentro del journey (no es un reingreso). */
export function markInFlowNavigation(): void {
  try {
    sessionStorage.setItem(INFLOW_KEY, '1');
  } catch {
    // Sin acción.
  }
}

export function consumeInFlowNavigation(): boolean {
  try {
    const value = sessionStorage.getItem(INFLOW_KEY) === '1';
    sessionStorage.removeItem(INFLOW_KEY);
    return value;
  } catch {
    return false;
  }
}

/** Repetir un envío: intento NUEVO y cotización nueva con los precios vigentes. */
export function startRepeat(source: RemittanceRecord, entryPoint: string): RemittanceDraft {
  const draft = startDraft({
    entryPoint,
    origin: source.quote.origin,
    destination: source.quote.destination,
    amountInput: String(source.quote.sendAmount),
    beneficiaryId: source.beneficiary.id,
    deliveryMethod: source.deliveryMethod,
    paymentMethod: source.paymentMethod,
    repeatOf: source.remittanceId,
  });
  const withType = saveDraft({ ...draft, beneficiaryType: 'saved_beneficiary' });
  analytics.trackRepeatSelected(withType, source);
  return withType;
}
