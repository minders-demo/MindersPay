// =============================================================================
// Minders Pay — Envíos internacionales: instrumentación de Amplitude
// -----------------------------------------------------------------------------
// - Reutiliza la Tracking Layer existente (trackGovernedEvent → safeTrack):
//   allowlist, propiedades comunes, distribución a Braze e Integration Console.
// - Cada payload se filtra contra la matriz evento × propiedad
//   (trackingPlan.ts). Lo que no está declarado no sale.
// - Sin PII: nunca nombres, teléfonos, documentos ni números de cuenta.
// - Anti-duplicados: guardas de ventana corta (re-render / StrictMode) y
//   claves persistentes para eventos de resultado (recargas / regresos).
// =============================================================================

import { trackGovernedEvent, updateUserProperties } from '../utils/amplitude';
import { brazeSyncRemittanceAttributes } from '../utils/braze';
import { logIntegration } from '../utils/integrationLog';
import { getPersistedIdentity } from '../utils/userId';
import { COUNTRIES, EXPERIENCE_VERSION, getCorridor, type CountryCode } from './config';
import type { Quote } from './pricing';
import { getAccountCreatedAt, getKycStatus, isExistingCustomer } from './kycStatus';
import {
  STAGE_NUMBERS,
  getDraft,
  lifetimeStats,
  markTracked,
  type RemittanceDraft,
  type RemittanceRecord,
  type RemittanceStage,
} from './store';
import { REMITTANCE_EVENT_SCHEMA, type RemittanceEventName } from './trackingPlan';

type Props = Record<string, string | number | boolean | undefined | null>;

const STEP_NAME: Record<RemittanceStage, string> = {
  calculator: 'calculator',
  beneficiary: 'beneficiary',
  delivery: 'delivery_method',
  payment: 'payment_method',
  review: 'review',
  processing: 'processing',
  result: 'result',
};

export function stepName(stage: RemittanceStage): string {
  return STEP_NAME[stage];
}

// ─── Contexto ────────────────────────────────────────────────────────────────
export function deviceType(): 'mobile' | 'desktop' {
  try {
    return window.matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop';
  } catch {
    return 'desktop';
  }
}

function customerType(): 'new_account' | 'existing_account' | 'anonymous' {
  if (!getPersistedIdentity().userId) return 'anonymous';
  return isExistingCustomer() ? 'existing_account' : getAccountCreatedAt() ? 'new_account' : 'existing_account';
}

function geoProps(origin: CountryCode, destination: CountryCode): Props {
  const corridor = getCorridor(origin, destination);
  return {
    origin_country: origin,
    destination_country: destination,
    corridor: `${origin}_${destination}`,
    source_currency: COUNTRIES[origin].currency,
    destination_currency: COUNTRIES[destination].currency,
    market: corridor?.market,
  };
}

function flowProps(draft: RemittanceDraft, stage: RemittanceStage = draft.stage): Props {
  return {
    remittance_flow_id: draft.flowId,
    product_type: 'international_remittance',
    step_name: STEP_NAME[stage],
    step_number: STAGE_NUMBERS[stage],
    entry_point: draft.entryPoint,
    is_first_remittance: draft.isFirstRemittance,
    is_simulated: true,
    data_source: 'web_app',
    experience_version: EXPERIENCE_VERSION,
    device_type: deviceType(),
    kyc_status: getKycStatus(),
    customer_type: customerType(),
    is_repeat: Boolean(draft.repeatOf),
    pricing_experiment_variant: draft.pricingVariant,
    pricing_variant_source: draft.pricingVariantSource,
    ...geoProps(draft.origin, draft.destination),
  };
}

export function quoteProps(quote: Quote, valueStage: 'quoted' | 'confirmed' | 'realized'): Props {
  return {
    quote_id: quote.quoteId,
    pricing_version: quote.pricingVersion,
    send_amount: quote.sendAmount,
    receive_amount: quote.receiveAmount,
    exchange_rate: quote.exchangeRate,
    reference_exchange_rate: quote.referenceExchangeRate,
    fx_markup_percentage: quote.fxMarkupPct,
    fee_amount: quote.feeAmount,
    fee_percentage: quote.feePct,
    discount_amount: quote.discountAmount,
    total_payable: quote.totalPayable,
    send_amount_usd: quote.sendAmountUsd,
    fee_amount_usd: quote.feeAmountUsd,
    incentive_cost_usd: quote.incentiveCostUsd,
    gross_revenue_usd: quote.grossRevenueUsd,
    net_revenue_usd: quote.netRevenueUsd,
    amount_band: quote.amountBand,
    value_stage: valueStage,
    delivery_method: quote.deliveryMethod,
    payment_method: quote.paymentMethod,
    estimated_delivery_minutes: quote.etaMinutes,
    incentive_applied: Boolean(quote.incentive),
    incentive_id: quote.incentive?.id,
    incentive_type: quote.incentive?.type,
  };
}

function counterProps(draft: RemittanceDraft): Props {
  return {
    quote_recalculation_count: draft.counters.quoteRecalculations,
    corridor_change_count: draft.counters.corridorChanges,
    amount_change_count: draft.counters.amountChanges,
    retry_count: draft.counters.retries,
  };
}

export function timeInStep(draft: RemittanceDraft): number {
  return Math.max(0, Date.now() - draft.stepEnteredAt);
}

// ─── Emisión ─────────────────────────────────────────────────────────────────
const recent = new Map<string, number>();
const SHORT_WINDOW_MS = 1000;

function emit(eventName: RemittanceEventName, props: Props, dedupeKey?: string): void {
  // Guarda de ventana corta: evita duplicados por doble montaje (StrictMode),
  // re-render o doble clic. No reemplaza a las claves persistentes.
  const key = dedupeKey ?? `${eventName}:${props.remittance_flow_id ?? ''}:${props.step_name ?? ''}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last && now - last < SHORT_WINDOW_MS) return;
  recent.set(key, now);

  const schema = REMITTANCE_EVENT_SCHEMA[eventName];
  const allowed = new Set<string>([...schema.required, ...schema.optional]);
  const payload: Record<string, string | number | boolean> = {};
  Object.entries(props).forEach(([k, v]) => {
    if (allowed.has(k) && v !== undefined && v !== null && v !== '') payload[k] = v;
  });

  const missing = schema.required.filter((k) => !(k in payload));
  if (missing.length > 0) {
    console.warn(`[MindersAmp] ${eventName}: faltan propiedades requeridas`, missing);
    logIntegration({
      system: 'amplitude',
      kind: 'event',
      name: eventName,
      props: { missing_required: missing.join(',') },
      status: 'local',
      detail: 'Validación del tracking plan: faltan propiedades requeridas (el evento se envía igual).',
    });
  }

  trackGovernedEvent(eventName, payload);
}

function current(): RemittanceDraft | null {
  return getDraft();
}

// ─── Funnel principal ────────────────────────────────────────────────────────
export function trackCalculatorViewed(draft: RemittanceDraft, extra: { incentiveAvailable: boolean; previousStage?: RemittanceStage }): void {
  emit('remittance_calculator_viewed', {
    ...flowProps(draft, 'calculator'),
    incentive_available: extra.incentiveAvailable,
    previous_step: extra.previousStage ? STEP_NAME[extra.previousStage] : undefined,
  });
}

export function trackQuoteGenerated(draft: RemittanceDraft, quote: Quote, incentiveAvailable: boolean): void {
  emit('remittance_quote_generated', { ...flowProps(draft, 'calculator'), ...quoteProps(quote, 'quoted'), incentive_available: incentiveAvailable }, `quote_generated:${quote.quoteId}`);
}

export function trackQuoteRecalculated(draft: RemittanceDraft, quote: Quote, reason: string, stage: RemittanceStage): void {
  emit(
    'remittance_quote_recalculated',
    {
      ...flowProps(draft, stage),
      ...quoteProps(quote, 'quoted'),
      recalculation_reason: reason,
      quote_recalculation_count: draft.counters.quoteRecalculations,
    },
    `quote_recalculated:${quote.quoteId}`
  );
}

export function trackStarted(draft: RemittanceDraft, quote: Quote, incentiveAvailable: boolean): void {
  emit('remittance_started', {
    ...flowProps(draft, 'calculator'),
    ...quoteProps(quote, 'quoted'),
    ...counterProps(draft),
    incentive_available: incentiveAvailable,
    time_in_step_ms: timeInStep(draft),
  });
}

export function trackBeneficiaryCompleted(draft: RemittanceDraft, beneficiaryType: 'saved_beneficiary' | 'new_beneficiary', deliveryMethod?: string): void {
  emit('remittance_beneficiary_completed', {
    ...flowProps(draft, 'beneficiary'),
    quote_id: draft.quote?.quoteId,
    beneficiary_type: beneficiaryType,
    delivery_method: deliveryMethod,
    time_in_step_ms: timeInStep(draft),
  });
}

export function trackDeliveryMethodSelected(draft: RemittanceDraft, quote: Quote, optionsCount: number): void {
  emit('remittance_delivery_method_selected', {
    ...flowProps(draft, 'delivery'),
    quote_id: quote.quoteId,
    delivery_method: quote.deliveryMethod,
    estimated_delivery_minutes: quote.etaMinutes,
    fee_amount: quote.feeAmount,
    delivery_options_count: optionsCount,
    time_in_step_ms: timeInStep(draft),
  });
}

export function trackPaymentMethodSelected(draft: RemittanceDraft, quote: Quote): void {
  emit('remittance_payment_method_selected', {
    ...flowProps(draft, 'payment'),
    quote_id: quote.quoteId,
    payment_method: quote.paymentMethod,
    total_payable: quote.totalPayable,
    fee_amount: quote.feeAmount,
    time_in_step_ms: timeInStep(draft),
  });
}

export function trackReviewViewed(draft: RemittanceDraft, quote: Quote, beneficiaryType: string): void {
  emit('remittance_review_viewed', {
    ...flowProps(draft, 'review'),
    ...quoteProps(quote, 'quoted'),
    beneficiary_type: beneficiaryType,
    incentive_available: Boolean(quote.incentive),
  });
}

export function trackConfirmed(draft: RemittanceDraft, record: RemittanceRecord): void {
  if (!markTracked(`confirmed:${record.remittanceId}`)) return;
  emit('remittance_confirmed', {
    ...flowProps(draft, 'review'),
    ...quoteProps(record.quote, 'confirmed'),
    ...counterProps(draft),
    remittance_id: record.remittanceId,
    beneficiary_type: record.beneficiary.isSaved ? 'saved_beneficiary' : 'new_beneficiary',
    transaction_status: 'confirmed',
    time_to_confirm_ms: record.timeToConfirmMs,
  });
}

/** Contexto de flujo reconstruido desde el registro (si el draft ya no existe). */
function recordFlowProps(record: RemittanceRecord, stage: RemittanceStage): Props {
  const draft = current();
  if (draft && draft.flowId === record.flowId) return flowProps(draft, stage);
  return {
    remittance_flow_id: record.flowId,
    product_type: 'international_remittance',
    step_name: STEP_NAME[stage],
    step_number: STAGE_NUMBERS[stage],
    entry_point: record.entryPoint,
    is_first_remittance: record.isFirstRemittance ?? (record.sequence ? record.sequence === 1 : false),
    is_simulated: true,
    data_source: 'web_app',
    experience_version: EXPERIENCE_VERSION,
    device_type: deviceType(),
    kyc_status: getKycStatus(),
    customer_type: customerType(),
    is_repeat: Boolean(record.repeatOf),
    pricing_experiment_variant: record.pricingVariant,
    pricing_variant_source: record.pricingVariantSource,
    ...geoProps(record.quote.origin, record.quote.destination),
  };
}

export function trackProcessingStarted(record: RemittanceRecord): void {
  if (!markTracked(`processing:${record.remittanceId}:${record.processingEndsAt}`)) return;
  emit('remittance_processing_started', {
    ...recordFlowProps(record, 'processing'),
    quote_id: record.quote.quoteId,
    remittance_id: record.remittanceId,
    payment_method: record.paymentMethod,
    delivery_method: record.deliveryMethod,
    transaction_status: 'processing',
  });
}

export function trackCompleted(record: RemittanceRecord, counters?: RemittanceDraft['counters']): void {
  // Solo una vez por remittance_id, aunque se recargue o se regrese.
  if (!markTracked(`completed:${record.remittanceId}`)) return;
  const flow = recordFlowProps(record, 'result');
  emit('remittance_completed', {
    ...flow,
    // El primer envío se determina por el ledger al completar, no al iniciar.
    is_first_remittance: record.isFirstRemittance ?? false,
    ...quoteProps(record.quote, 'realized'),
    quote_recalculation_count: counters?.quoteRecalculations ?? 0,
    corridor_change_count: counters?.corridorChanges ?? 0,
    amount_change_count: counters?.amountChanges ?? 0,
    retry_count: counters?.retries ?? 0,
    remittance_id: record.remittanceId,
    remittance_sequence: record.sequence,
    beneficiary_type: record.beneficiary.isSaved ? 'saved_beneficiary' : 'new_beneficiary',
    transaction_status: 'completed',
    time_to_confirm_ms: record.timeToConfirmMs,
  });

  // User properties de lifecycle: SOLO tras una operación completada.
  const stats = lifetimeStats();
  const finishedAt = record.finishedAt ?? new Date().toISOString();
  updateUserProperties({
    setOnce: { first_remittance_at: finishedAt },
    set: {
      last_remittance_at: finishedAt,
      preferred_corridor: stats.preferredCorridor,
      preferred_delivery_method: stats.preferredDeliveryMethod,
      preferred_payment_method: stats.preferredPaymentMethod,
    },
    add: {
      lifetime_remittance_count: 1,
      lifetime_remittance_volume_usd: record.quote.sendAmountUsd,
      lifetime_remittance_revenue_usd: record.quote.grossRevenueUsd,
      lifetime_incentive_cost_usd: record.quote.incentiveCostUsd,
    },
  });
  brazeSyncRemittanceAttributes({
    lifetime_remittance_count: stats.count,
    last_remittance_at: finishedAt,
    preferred_corridor: stats.preferredCorridor,
  });
}

export function trackPending(record: RemittanceRecord): void {
  if (!markTracked(`pending:${record.remittanceId}`)) return;
  emit('remittance_pending', {
    ...recordFlowProps(record, 'result'),
    ...quoteProps(record.quote, 'confirmed'),
    remittance_id: record.remittanceId,
    transaction_status: 'pending',
  });
}

export function trackFailed(record: RemittanceRecord, retryCount: number): void {
  if (!markTracked(`failed:${record.remittanceId}`)) return;
  emit('remittance_failed', {
    ...recordFlowProps(record, 'processing'),
    quote_id: record.quote.quoteId,
    remittance_id: record.remittanceId,
    transaction_status: 'failed',
    failure_reason: record.failure?.failure_reason,
    error_code: record.failure?.error_code,
    error_category: record.failure?.error_code === 'payment_declined' ? 'payment' : 'processing',
    retry_count: retryCount,
    payment_method: record.paymentMethod,
    delivery_method: record.deliveryMethod,
    send_amount_usd: record.quote.sendAmountUsd,
    amount_band: record.quote.amountBand,
  });
}

export function trackCancelled(draft: RemittanceDraft, reason: 'user_cancelled' | 'draft_discarded'): void {
  emit('remittance_cancelled', {
    ...flowProps(draft),
    ...counterProps(draft),
    abandonment_step: STEP_NAME[draft.stage],
    cancel_reason: reason,
    transaction_status: 'cancelled',
    time_in_step_ms: timeInStep(draft),
    quote_id: draft.quote?.quoteId,
    send_amount_usd: draft.quote?.sendAmountUsd,
    amount_band: draft.quote?.amountBand,
  });
}

export function trackResumed(draft: RemittanceDraft): void {
  emit('remittance_resumed', {
    ...flowProps(draft),
    previous_step: STEP_NAME[draft.stage],
    quote_id: draft.quote?.quoteId,
  });
}

export function trackRepeatSelected(draft: RemittanceDraft, source: RemittanceRecord): void {
  emit('remittance_repeat_selected', {
    ...flowProps(draft, 'calculator'),
    source_remittance_id: source.remittanceId,
    beneficiary_type: 'saved_beneficiary',
    delivery_method: source.deliveryMethod,
    payment_method: source.paymentMethod,
  });
}

// ─── Calculadora y pricing ───────────────────────────────────────────────────
export function trackCorridorChanged(draft: RemittanceDraft, previousCorridor: string, field: 'origin' | 'destination'): void {
  emit('remittance_corridor_changed', {
    ...flowProps(draft, 'calculator'),
    previous_corridor: previousCorridor,
    corridor_change_field: field,
    corridor_change_count: draft.counters.corridorChanges,
  }, `corridor_changed:${draft.flowId}:${draft.counters.corridorChanges}`);
}

export function trackAmountChanged(draft: RemittanceDraft, sendAmount: number, sendAmountUsd: number, band: string, direction: 'increase' | 'decrease'): void {
  emit('remittance_amount_changed', {
    ...flowProps(draft, 'calculator'),
    send_amount: sendAmount,
    send_amount_usd: sendAmountUsd,
    amount_band: band,
    amount_change_direction: direction,
    amount_change_count: draft.counters.amountChanges,
  }, `amount_changed:${draft.flowId}:${draft.counters.amountChanges}`);
}

export function trackFeeDetailsViewed(draft: RemittanceDraft, quote: Quote): void {
  emit('remittance_fee_details_viewed', {
    ...flowProps(draft),
    quote_id: quote.quoteId,
    fee_amount: quote.feeAmount,
    fee_percentage: quote.feePct,
    discount_amount: quote.discountAmount,
  });
}

export function trackExchangeRateDetailsViewed(draft: RemittanceDraft, quote: Quote): void {
  emit('remittance_exchange_rate_details_viewed', {
    ...flowProps(draft),
    quote_id: quote.quoteId,
    exchange_rate: quote.exchangeRate,
    reference_exchange_rate: quote.referenceExchangeRate,
    fx_markup_percentage: quote.fxMarkupPct,
  });
}

export function trackDeliveryOptionsViewed(draft: RemittanceDraft, optionsCount: number): void {
  emit('remittance_delivery_options_viewed', {
    ...flowProps(draft, 'calculator'),
    delivery_options_count: optionsCount,
    quote_id: draft.quote?.quoteId,
  });
}

export function trackLimitErrorShown(draft: RemittanceDraft, errorCode: string, sendAmount: number, sendAmountUsd: number, band: string, deliveryMethod?: string): void {
  emit('remittance_limit_error_shown', {
    ...flowProps(draft),
    error_code: errorCode,
    error_category: 'limit',
    send_amount: sendAmount,
    send_amount_usd: sendAmountUsd,
    amount_band: band,
    delivery_method: deliveryMethod,
  }, `limit:${draft.flowId}:${errorCode}:${sendAmount}`);
}

export function trackQuoteExpired(draft: RemittanceDraft, quote: Quote, ttlSeconds: number): void {
  if (!markTracked(`quote_expired:${quote.quoteId}`)) return;
  emit('remittance_quote_expired', {
    ...flowProps(draft),
    quote_id: quote.quoteId,
    quote_ttl_seconds: ttlSeconds,
  }, `quote_expired:${quote.quoteId}`);
}

export function trackIncentiveViewed(draft: RemittanceDraft, incentive: { id: string; type: string }, eligibility: string): void {
  emit('remittance_incentive_viewed', {
    ...flowProps(draft, 'calculator'),
    incentive_id: incentive.id,
    incentive_type: incentive.type,
    incentive_eligibility: eligibility,
    incentive_available: eligibility === 'eligible',
    quote_id: draft.quote?.quoteId,
  }, `incentive_viewed:${draft.flowId}:${incentive.id}:${eligibility}`);
}

export function trackIncentiveApplied(draft: RemittanceDraft, quote: Quote): void {
  if (!quote.incentive) return;
  emit('remittance_incentive_applied', {
    ...flowProps(draft, 'calculator'),
    quote_id: quote.quoteId,
    incentive_id: quote.incentive.id,
    incentive_type: quote.incentive.type,
    discount_amount: quote.discountAmount,
    incentive_cost_usd: quote.incentiveCostUsd,
    incentive_applied: true,
  });
}

export function trackIncentiveRejected(draft: RemittanceDraft, eligibility: string, incentive?: { id: string; type: string }, viaCode = false): void {
  emit('remittance_incentive_rejected', {
    ...flowProps(draft, 'calculator'),
    incentive_eligibility: eligibility,
    error_code: `incentive_${eligibility}`,
    error_category: 'incentive',
    error_field: viaCode ? 'promo_code' : undefined,
    incentive_id: incentive?.id,
    incentive_type: incentive?.type,
  }, `incentive_rejected:${draft.flowId}:${eligibility}:${Date.now()}`);
}

// ─── Beneficiarios ───────────────────────────────────────────────────────────
export function trackSavedBeneficiarySelected(draft: RemittanceDraft, deliveryMethod?: string): void {
  emit('remittance_saved_beneficiary_selected', {
    ...flowProps(draft, 'beneficiary'),
    beneficiary_type: 'saved_beneficiary',
    delivery_method: deliveryMethod,
  }, `saved_beneficiary_selected:${draft.flowId}:${Date.now()}`);
}

export function trackNewBeneficiaryStarted(draft: RemittanceDraft): void {
  emit('remittance_new_beneficiary_started', { ...flowProps(draft, 'beneficiary') });
}

export function trackBeneficiaryValidationFailed(draft: RemittanceDraft, field: string, code: string, deliveryMethod?: string): void {
  emit('remittance_beneficiary_validation_failed', {
    ...flowProps(draft),
    error_field: field,
    error_code: code,
    error_category: 'validation',
    delivery_method: deliveryMethod,
  }, `beneficiary_validation:${draft.flowId}:${field}:${code}`);
}

export function trackBeneficiarySaved(draft: RemittanceDraft, deliveryMethod: string, institutionId: string): void {
  emit('remittance_beneficiary_saved', {
    ...flowProps(draft),
    delivery_method: deliveryMethod,
    institution_id: institutionId,
  });
}

export function trackBankChanged(draft: RemittanceDraft, institutionId: string, previousInstitutionId: string | undefined, deliveryMethod: string): void {
  emit('remittance_bank_changed', {
    ...flowProps(draft),
    institution_id: institutionId,
    previous_institution_id: previousInstitutionId,
    delivery_method: deliveryMethod,
  }, `bank_changed:${draft.flowId}:${institutionId}`);
}

// ─── Fricción y recuperación ─────────────────────────────────────────────────
export function trackHelpOpened(draft: RemittanceDraft, topic: string): void {
  emit('remittance_help_opened', { ...flowProps(draft), help_topic: topic }, `help:${draft.flowId}:${topic}`);
}

export function trackStepBack(draft: RemittanceDraft, to: RemittanceStage): void {
  emit('remittance_step_back_clicked', {
    ...flowProps(draft),
    previous_step: STEP_NAME[to],
    time_in_step_ms: timeInStep(draft),
  });
}

export function trackStepRetried(draft: RemittanceDraft, errorCode: string, extra: { remittanceId?: string; paymentMethod?: string } = {}): void {
  emit('remittance_step_retried', {
    ...flowProps(draft),
    retry_count: draft.counters.retries,
    error_code: errorCode,
    remittance_id: extra.remittanceId,
    payment_method: extra.paymentMethod,
  }, `step_retried:${draft.flowId}:${draft.counters.retries}`);
}

export function trackPaymentMethodChanged(draft: RemittanceDraft, method: string, previous: string): void {
  emit('remittance_payment_method_changed', {
    ...flowProps(draft, 'payment'),
    payment_method: method,
    previous_payment_method: previous,
  }, `payment_changed:${draft.flowId}:${draft.counters.paymentChanges}`);
}

export function trackPaymentValidationFailed(draft: RemittanceDraft, method: string, code: string, band?: string): void {
  emit('remittance_payment_validation_failed', {
    ...flowProps(draft, 'payment'),
    payment_method: method,
    error_code: code,
    error_category: 'payment',
    amount_band: band,
  }, `payment_validation:${draft.flowId}:${method}:${code}:${Date.now()}`);
}

export function trackInsufficientBalanceShown(draft: RemittanceDraft, quote: Quote): void {
  emit('remittance_insufficient_balance_shown', {
    ...flowProps(draft, 'payment'),
    payment_method: 'minders_balance',
    error_code: 'insufficient_balance',
    error_category: 'balance',
    amount_band: quote.amountBand,
    quote_id: quote.quoteId,
  }, `insufficient_balance:${quote.quoteId}`);
}

export function trackReviewEdited(draft: RemittanceDraft, section: 'amount' | 'beneficiary' | 'delivery_method' | 'payment_method'): void {
  emit('remittance_review_edited', {
    ...flowProps(draft, 'review'),
    edited_section: section,
    quote_id: draft.quote?.quoteId,
  });
}

export function trackContinueLater(draft: RemittanceDraft): void {
  emit('remittance_continue_later_clicked', {
    ...flowProps(draft),
    abandonment_step: STEP_NAME[draft.stage],
    time_in_step_ms: timeInStep(draft),
    quote_id: draft.quote?.quoteId,
    send_amount_usd: draft.quote?.sendAmountUsd,
    amount_band: draft.quote?.amountBand,
  });
}
