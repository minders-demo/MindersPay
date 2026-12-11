/**
 * Minders Pay · Generador de comportamiento sintético de envíos internacionales
 * =============================================================================
 *
 * Aislado de la aplicación: no se importa desde src/ ni se incluye en el build.
 * Reutiliza la configuración, el motor de pricing y la matriz evento × propiedad
 * del módulo (src/remittances) para que los datos sintéticos respeten el mismo
 * tracking plan que la app.
 *
 * Modos:
 *   DRY-RUN (por defecto): escribe los eventos en disco para revisión.
 *     npx tsx scripts/remittance-synthetic/generate.ts --config scripts/remittance-synthetic/config.example.json
 *
 *   ENVÍO A SANDBOX (requiere autorización expresa):
 *     AMPLITUDE_SANDBOX_API_KEY=xxxx npx tsx scripts/remittance-synthetic/generate.ts \
 *       --send --confirm-sandbox [--endpoint us|eu] [--max-events 50000]
 *     - Nunca envía al proyecto productivo de Minders Pay (la key se rechaza).
 *     - Deduplicación por insert_id determinístico (Amplitude: ventana de 7 días).
 *     - Límite de volumen (--max-events) y lotes de ≤ 2.000 eventos.
 *
 * Reproducibilidad: misma semilla + misma configuración + misma endDate
 * ⇒ exactamente los mismos eventos (ids, tiempos y payloads).
 *
 * Los datos sintéticos NO generan Session Replays (no se fabrican sesiones de
 * replay a partir de eventos) y se distinguen con data_source=synthetic_generator,
 * synthetic_data=true e ids con prefijo "syn_".
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  COUNTRIES,
  CURRENCIES,
  EXPERIENCE_VERSION,
  INCENTIVES,
  getCorridorById,
  enabledDeliveryMethods,
  institutionsFor,
  type CorridorConfig,
  type DeliveryMethod,
  type PaymentMethod,
} from '../../src/remittances/config';
import { computeQuote, type Quote } from '../../src/remittances/pricing';
import { round } from '../../src/remittances/money';
import { amountBand } from '../../src/utils/amountBand';
import { REMITTANCE_EVENT_SCHEMA, type RemittanceEventName } from '../../src/remittances/trackingPlan';

// ─── CLI ─────────────────────────────────────────────────────────────────────
const PRODUCTION_API_KEY = '84ace0d2f36082f53ba6988af698a0b6';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : 'true';
}

const configPath = resolve(arg('config') ?? 'scripts/remittance-synthetic/config.example.json');
const rawConfig = JSON.parse(readFileSync(configPath, 'utf8'));
const cfg = {
  ...rawConfig,
  seed: Number(arg('seed') ?? rawConfig.seed),
  users: Number(arg('users') ?? rawConfig.users),
  days: Number(arg('days') ?? rawConfig.days),
  endDate: arg('end') ?? rawConfig.endDate,
};
const SEND = arg('send') === 'true';
const CONFIRM = arg('confirm-sandbox') === 'true';
const OUT_DIR = resolve(arg('out') ?? 'synthetic-output');
const MAX_EVENTS = Number(arg('max-events') ?? cfg.volume.maxEvents);
const BATCH_SIZE = Math.min(2000, Number(cfg.volume.batchSize ?? 1000));
const ENDPOINT = (arg('endpoint') ?? 'us') === 'eu' ? 'https://api.eu.amplitude.com/batch' : 'https://api2.amplitude.com/batch';

if (cfg.days < 1 || cfg.users < 1) throw new Error('users y days deben ser > 0');

// ─── PRNG reproducible ───────────────────────────────────────────────────────
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(cfg.seed);
const chance = (p: number) => rnd() < Math.max(0, Math.min(1, p));
const between = (a: number, b: number) => a + rnd() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
function weighted<T extends string>(weights: Record<string, number>): T {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rnd() * total;
  for (const [k, w] of entries) {
    if ((r -= w) <= 0) return k as T;
  }
  return entries[entries.length - 1][0] as T;
}
let idCounter = 0;
const synId = (prefix: string) => `${prefix}_syn_${cfg.seed}_${(++idCounter).toString(36)}`;

// ─── Tiempo ──────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
const END = new Date(`${cfg.endDate}T23:59:59Z`).getTime();
const START = END - cfg.days * DAY;
const daysAgo = (t: number) => (END - t) / DAY;

// ─── Tipos ───────────────────────────────────────────────────────────────────
type Persona =
  | 'successful' | 'price_sensitive' | 'explorer' | 'kyc_friction' | 'kyc_abandoned' | 'frequent_beneficiary'
  | 'payment_error' | 'incentivized' | 'recurrent' | 'inactive' | 'reactivated' | 'multiproduct';

interface SynUser {
  index: number;
  userId: string;
  deviceId: string;
  persona: Persona;
  isNew: boolean;
  signupAt: number;
  corridorId: string;
  variant: 'control' | 'treatment';
  mobile: boolean;
  completed: number;
  lifetime: { volume: number; revenue: number; incentive: number };
  firstRemittanceAt?: number;
  savedBeneficiaries: number;
  identified: boolean;
  kycApproved: boolean;
}

interface AmpEvent {
  user_id?: string;
  device_id: string;
  event_type: string;
  time: number;
  session_id: number;
  insert_id: string;
  app_version: string;
  platform: string;
  os_name: string;
  country: string;
  language: string;
  event_properties?: Record<string, unknown>;
  user_properties?: Record<string, unknown>;
}

const events: AmpEvent[] = [];
const stats = {
  personas: {} as Record<string, number>,
  byEvent: {} as Record<string, number>,
  attempts: 0,
  completed: 0,
  failed: 0,
  cancelled: 0,
  revenueUsd: 0,
  incentiveCostUsd: 0,
  byVariant: { control: { exposed: 0, completed: 0 }, treatment: { exposed: 0, completed: 0 } } as Record<string, { exposed: number; completed: number }>,
  byVersion: {} as Record<string, { attempts: number; completed: number; errors: number }>,
};

// ─── Emisión ─────────────────────────────────────────────────────────────────
class Session {
  t: number;
  readonly sessionId: number;
  constructor(public user: SynUser, start: number, public version: string) {
    this.t = start;
    this.sessionId = start;
  }
  wait(minS: number, maxS: number) {
    this.t += Math.round(between(minS, maxS) * 1000);
  }
  emit(eventType: string, props: Record<string, unknown> = {}, userProps?: Record<string, unknown>) {
    const u = this.user;
    const ev: AmpEvent = {
      ...(u.identified ? { user_id: u.userId } : {}),
      device_id: u.deviceId,
      event_type: eventType,
      time: this.t,
      session_id: this.sessionId,
      insert_id: `syn-${cfg.seed}-${u.index}-${events.length}`,
      app_version: this.version,
      platform: 'Web',
      os_name: u.mobile ? 'Mobile Safari' : 'Chrome',
      country: COUNTRIES[getCorridorById(u.corridorId)!.origin].name,
      language: 'es',
    };
    if (eventType !== '$identify') {
      ev.event_properties = {
        event_schema_version: '1.0.0',
        channel: 'web',
        platform: 'web',
        app_version: this.version,
        synthetic_data: true,
        session_id: this.sessionId,
        ...props,
      };
    }
    if (userProps) ev.user_properties = userProps;
    events.push(ev);
    stats.byEvent[eventType] = (stats.byEvent[eventType] ?? 0) + 1;
    this.wait(1.5, 9);
  }
  identify(ops: Record<string, Record<string, unknown>>) {
    this.emit('$identify', {}, ops);
  }
}

// ─── Contexto del intento ────────────────────────────────────────────────────
interface Attempt {
  flowId: string;
  corridor: CorridorConfig;
  entryPoint: string;
  isFirst: boolean;
  isRepeat: boolean;
  quote: Quote | null;
  counters: { quote_recalculation_count: number; corridor_change_count: number; amount_change_count: number; retry_count: number };
  beneficiaryType: 'saved_beneficiary' | 'new_beneficiary';
  startedAt: number;
  stepAt: number;
  customerType: string;
  kycStatus: string;
}

function pricingFor(t: number): { version: string; delta: number } {
  const versions = [...cfg.pricing.pricingVersions].sort((a, b) => b.fromDaysAgo - a.fromDaysAgo);
  let current = versions[0];
  for (const v of versions) if (daysAgo(t) <= v.fromDaysAgo) current = v;
  return { version: current.version, delta: current.fxMarkupDeltaPct };
}

function quote(s: Session, a: Attempt, amount: number, delivery?: DeliveryMethod, payment?: PaymentMethod, incentiveId?: string | null): Quote | null {
  const r = computeQuote({
    origin: a.corridor.origin,
    destination: a.corridor.destination,
    sendAmount: amount,
    deliveryMethod: delivery,
    paymentMethod: payment,
    incentiveId: incentiveId ?? null,
    isFirstRemittance: a.isFirst,
    now: s.t,
    idFactory: synId,
  });
  if (!r.ok) return null;
  const q = { ...r.quote };
  const p = pricingFor(s.t);
  q.pricingVersion = p.version;
  if (p.delta) {
    // Versión de precios anterior: margen FX mayor.
    q.fxMarkupPct = round(q.fxMarkupPct + p.delta, 2);
    q.exchangeRate = round(q.referenceExchangeRate * (1 - q.fxMarkupPct / 100), 6);
    const dest = CURRENCIES[q.destinationCurrency];
    q.receiveAmount = Math.floor(q.sendAmount * q.exchangeRate * 10 ** dest.decimals) / 10 ** dest.decimals;
    const fxMargin = round(q.sendAmountUsd * (q.fxMarkupPct / 100));
    const processing = round(q.grossRevenueUsd - q.incentiveCostUsd - q.netRevenueUsd);
    q.grossRevenueUsd = round(q.feeAmountUsd + fxMargin);
    q.netRevenueUsd = round(q.grossRevenueUsd - q.incentiveCostUsd - processing);
  }
  return q;
}

const STEP_NUMBERS: Record<string, number> = { calculator: 1, beneficiary: 2, delivery_method: 3, payment_method: 4, review: 5, processing: 6, result: 7 };

function base(s: Session, a: Attempt, step: string): Record<string, unknown> {
  return {
    remittance_flow_id: a.flowId,
    product_type: 'international_remittance',
    step_name: step,
    step_number: STEP_NUMBERS[step],
    entry_point: a.entryPoint,
    is_first_remittance: a.isFirst,
    is_repeat: a.isRepeat,
    is_simulated: true,
    data_source: 'synthetic_generator',
    experience_version: EXPERIENCE_VERSION,
    device_type: s.user.mobile ? 'mobile' : 'desktop',
    kyc_status: a.kycStatus,
    customer_type: a.customerType,
    pricing_experiment_variant: s.user.variant,
    pricing_variant_source: 'experiment',
    origin_country: a.corridor.origin,
    destination_country: a.corridor.destination,
    corridor: a.corridor.id,
    source_currency: COUNTRIES[a.corridor.origin].currency,
    destination_currency: COUNTRIES[a.corridor.destination].currency,
    market: a.corridor.market,
    ...a.counters,
  };
}

function qprops(q: Quote, stage: 'quoted' | 'confirmed' | 'realized') {
  return {
    quote_id: q.quoteId, pricing_version: q.pricingVersion, send_amount: q.sendAmount, receive_amount: q.receiveAmount,
    exchange_rate: q.exchangeRate, reference_exchange_rate: q.referenceExchangeRate, fx_markup_percentage: q.fxMarkupPct,
    fee_amount: q.feeAmount, fee_percentage: q.feePct, discount_amount: q.discountAmount, total_payable: q.totalPayable,
    send_amount_usd: q.sendAmountUsd, fee_amount_usd: q.feeAmountUsd, incentive_cost_usd: q.incentiveCostUsd,
    gross_revenue_usd: q.grossRevenueUsd, net_revenue_usd: q.netRevenueUsd, amount_band: q.amountBand, value_stage: stage,
    delivery_method: q.deliveryMethod, payment_method: q.paymentMethod, estimated_delivery_minutes: q.etaMinutes,
    incentive_applied: Boolean(q.incentive), incentive_id: q.incentive?.id, incentive_type: q.incentive?.type,
  };
}

/** Emite un evento de remesas filtrado por la matriz del tracking plan. */
function rmt(s: Session, a: Attempt, name: RemittanceEventName, step: string, extra: Record<string, unknown> = {}) {
  const schema = REMITTANCE_EVENT_SCHEMA[name];
  const allowed = new Set<string>([...schema.required, ...schema.optional]);
  const all = { ...base(s, a, step), ...extra };
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(all)) if (allowed.has(k) && v !== undefined && v !== null) props[k] = v;
  s.emit(name, { ...props, screen_name: `remittance_${step === 'delivery_method' ? 'delivery' : step === 'payment_method' ? 'payment' : step}` });
}

const timeInStep = (s: Session, a: Attempt) => {
  const v = s.t - a.stepAt;
  a.stepAt = s.t;
  return v;
};

// ─── Personas: multiplicadores de comportamiento ─────────────────────────────
const P = {
  successful: { conv: 1.25, explore: 0.2, fee: 0.3, help: 0.05, amountChanges: 0.4 },
  price_sensitive: { conv: 0.7, explore: 0.3, fee: 0.85, help: 0.25, amountChanges: 2.2 },
  explorer: { conv: 0.75, explore: 0.95, fee: 0.5, help: 0.15, amountChanges: 1.2 },
  kyc_friction: { conv: 0.95, explore: 0.2, fee: 0.3, help: 0.35, amountChanges: 0.6 },
  kyc_abandoned: { conv: 0.9, explore: 0.2, fee: 0.3, help: 0.2, amountChanges: 0.6 },
  frequent_beneficiary: { conv: 1.3, explore: 0.05, fee: 0.1, help: 0.02, amountChanges: 0.3 },
  payment_error: { conv: 0.9, explore: 0.2, fee: 0.3, help: 0.2, amountChanges: 0.6 },
  incentivized: { conv: 1.15, explore: 0.2, fee: 0.4, help: 0.05, amountChanges: 0.6 },
  recurrent: { conv: 1.2, explore: 0.1, fee: 0.2, help: 0.03, amountChanges: 0.4 },
  inactive: { conv: 1.0, explore: 0.2, fee: 0.3, help: 0.05, amountChanges: 0.5 },
  reactivated: { conv: 1.1, explore: 0.2, fee: 0.3, help: 0.05, amountChanges: 0.5 },
  multiproduct: { conv: 1.1, explore: 0.2, fee: 0.3, help: 0.05, amountChanges: 0.5 },
} as const;

function versionFor(t: number, u: SynUser): string {
  const rp = cfg.releaseProblem;
  const d = daysAgo(t);
  if (d <= rp.startDaysAgo && d > rp.endDaysAgo) return (u.index % 100) / 100 < rp.adoptionShare ? rp.version : rp.baselineVersion;
  if (d <= rp.endDaysAgo) return rp.fixedVersion;
  return rp.baselineVersion;
}

// ─── Onboarding + KYC (taxonomía existente) ─────────────────────────────────
function onboarding(s: Session): boolean {
  const u = s.user;
  const flow = synId('onboarding');
  const ob = (name: string, step: string, order: number, extra: Record<string, unknown> = {}) =>
    s.emit(name, { flow_id: flow, flow_name: 'onboarding', step_name: step, step_order: order, product_area: name.startsWith('kyc') ? 'kyc' : 'onboarding', ...extra });
  ob('onboarding_started', 'start', 0, { source: 'login_page', entry_point: 'register_cta', account_type: 'personal' });
  u.identified = true;
  ob('phone_submitted', 'phone', 1, { validation_status: 'success', phone_country_code: '+56', retry_count: 0 });
  s.identify({ $setOnce: { account_created_at: new Date(s.t).toISOString() } });
  ob('personal_data_submitted', 'personal_data', 2, { validation_status: 'success', fields_error_count: 0, retry_count: 0 });
  ob('kyc_document_viewed', 'kyc_document', 3, { kyc_stage: 'document', provider: 'demo_kyc', status: 'viewed', retry_count: 0 });
  s.identify({ $set: { kyc_status: 'pending' } });

  const errRate = cfg.errors.kycErrorRate * (u.persona === 'kyc_friction' ? 2.5 : 1) * (s.version === cfg.releaseProblem.version ? cfg.releaseProblem.errorMultiplier : 1);
  let retries = 0;
  if (chance(errRate)) {
    const code = chance(0.5) ? 'document_unreadable' : 'document_invalid';
    ob('kyc_error_shown', 'kyc_document', 3, { kyc_stage: 'document', provider: 'demo_kyc', error_code: code, reason: 'document_image_quality', retry_count: 0, result: 'error', status: 'failed' });
    if (chance(0.5)) ob('kyc_help_opened', 'kyc_document', 3, { kyc_stage: 'document', provider: 'demo_kyc', error_code: code, retry_count: 1 });
    if (u.persona === 'kyc_abandoned' || chance(0.15)) return false;
    retries = 1;
  }
  if (u.persona === 'kyc_abandoned' && chance(0.6)) return false;
  ob('kyc_document_uploaded', 'kyc_document', 3, { kyc_stage: 'document_front', provider: 'demo_kyc', status: 'uploaded', retry_count: retries });
  ob('kyc_selfie_viewed', 'kyc_selfie', 4, { kyc_stage: 'selfie', provider: 'demo_kyc', status: 'viewed', retry_count: 0 });
  let selfieRetries = 0;
  if (chance(errRate * 0.8)) {
    ob('kyc_error_shown', 'kyc_selfie', 4, { kyc_stage: 'selfie', provider: 'demo_kyc', error_code: 'selfie_blurry', reason: 'selfie_image_quality', retry_count: 0, result: 'error', status: 'failed' });
    if (u.persona === 'kyc_abandoned' || chance(0.2)) return false;
    selfieRetries = 1;
  }
  ob('kyc_selfie_uploaded', 'kyc_selfie', 4, { kyc_stage: 'selfie', provider: 'demo_kyc', status: 'uploaded', retry_count: selfieRetries });
  ob('kyc_validation_started', 'kyc_validation', 5, { kyc_stage: 'validation', provider: 'demo_kyc', status: 'started', retry_count: 0 });
  if (!chance(cfg.conversion.kycCompletion * (u.persona === 'kyc_abandoned' ? 0.5 : 1.1))) {
    const manual = chance(0.5);
    ob('kyc_validation_result', 'kyc_validation', 5, { kyc_stage: 'validation', provider: 'demo_kyc', result: manual ? 'manual_review' : 'failed', status: manual ? 'manual_review' : 'rejected', reason: 'validation_not_passed', retry_count: 0 });
    s.identify({ $set: { kyc_status: manual ? 'manual_review' : 'rejected' } });
    return false;
  }
  ob('kyc_validation_result', 'kyc_validation', 5, { kyc_stage: 'validation', provider: 'demo_kyc', result: 'success', status: 'approved', reason: 'validation_passed', retry_count: 0 });
  s.identify({ $set: { kyc_status: 'approved', registration_step: 'kyc_completed' }, $setOnce: { kyc_approved_at: new Date(s.t).toISOString() } });
  ob('pin_created', 'pin_creation', 6, { validation_status: 'success', retry_count: 0 });
  ob('onboarding_completed', 'welcome', 7, { completion_status: 'success', account_type: 'personal' });
  u.kycApproved = true;
  return true;
}

// ─── Un intento de remesa ────────────────────────────────────────────────────
function attempt(s: Session, opts: { repeat?: boolean; entryPoint: string; preKycAnonymous?: boolean }): 'completed' | 'abandoned' | 'kyc_failed' {
  const u = s.user;
  const persona = P[u.persona];
  const corridor = u.persona === 'explorer' || chance(0.1)
    ? getCorridorById(weighted<string>(cfg.geography))!
    : getCorridorById(u.corridorId)!;
  const a: Attempt = {
    flowId: synId('rmtflow'),
    corridor,
    entryPoint: opts.entryPoint,
    isFirst: u.completed === 0,
    isRepeat: Boolean(opts.repeat),
    quote: null,
    counters: { quote_recalculation_count: 0, corridor_change_count: 0, amount_change_count: 0, retry_count: 0 },
    beneficiaryType: u.savedBeneficiaries > 0 && (opts.repeat || u.persona === 'frequent_beneficiary' || chance(0.7)) ? 'saved_beneficiary' : 'new_beneficiary',
    startedAt: s.t,
    stepAt: s.t,
    customerType: u.identified ? (u.isNew ? 'new_account' : 'existing_account') : 'anonymous',
    kycStatus: u.identified ? (u.kycApproved ? 'approved' : 'not_started') : 'not_started',
  };
  stats.attempts++;
  const vstats = (stats.byVersion[s.version] ??= { attempts: 0, completed: 0, errors: 0 });
  vstats.attempts++;
  const rp = cfg.releaseProblem;
  const releaseConv = s.version === rp.version ? rp.conversionMultiplier : 1;
  const releaseErr = s.version === rp.version ? rp.errorMultiplier : 1;
  const expUplift = u.variant === 'treatment' && daysAgo(s.t) <= cfg.experiment.startDaysAgo ? 1 + cfg.experiment.treatmentConversionUplift : 1;
  const corridorConv = corridor.destination === 'VE' ? 0.88 : 1;
  // El efecto de versión y de variante se aplica en la decisión de iniciar
  // (calculadora) y en la de confirmar, no en cada paso (evita efectos compuestos).
  let conv = persona.conv * corridorConv;

  // Exposición (solo dentro de la ventana del experimento)
  const inExperiment = daysAgo(s.t) <= cfg.experiment.startDaysAgo;
  rmt(s, a, 'remittance_calculator_viewed', 'calculator', { incentive_available: a.isFirst });
  if (inExperiment) {
    s.emit('$exposure', { flag_key: cfg.experiment.flagKey, variant: u.variant });
    stats.byVariant[u.variant].exposed++;
  }

  // Monto según banda USD típica del corredor
  const usd = Math.exp(between(Math.log(40), Math.log(u.persona === 'recurrent' ? 400 : 650)));
  let amount = Math.round(usd * CURRENCIES[COUNTRIES[corridor.origin].currency].unitsPerUsd);
  a.quote = quote(s, a, amount);
  if (!a.quote) return 'abandoned';
  if (opts.repeat) {
    const source = synId('rmt');
    rmt(s, a, 'remittance_repeat_selected', 'calculator', { source_remittance_id: source, beneficiary_type: 'saved_beneficiary', delivery_method: a.quote.deliveryMethod, payment_method: a.quote.paymentMethod });
  }
  rmt(s, a, 'remittance_quote_generated', 'calculator', { ...qprops(a.quote, 'quoted'), incentive_available: a.isFirst });

  // Conducta en la calculadora
  const recalc = (reason: string) => {
    a.counters.quote_recalculation_count++;
    rmt(s, a, 'remittance_quote_recalculated', 'calculator', { ...qprops(a.quote!, 'quoted'), recalculation_reason: reason });
  };
  /** Recotiza; si la combinación no es válida, conserva la cotización vigente. */
  const requote = (reason: string, delivery?: DeliveryMethod, pay?: PaymentMethod, incentive?: string | null): boolean => {
    const q = quote(s, a, amount, delivery, pay, incentive);
    if (!q) return false;
    a.quote = q;
    recalc(reason);
    return true;
  };
  if (chance(persona.explore)) {
    const changes = int(1, u.persona === 'explorer' ? 4 : 2);
    for (let i = 0; i < changes; i++) {
      const prev = a.corridor.id;
      const options = Object.keys(cfg.geography).filter((id) => id.startsWith(a.corridor.origin) && id !== prev);
      if (options.length === 0) break;
      a.corridor = getCorridorById(options[int(0, options.length - 1)])!;
      a.counters.corridor_change_count++;
      rmt(s, a, 'remittance_corridor_changed', 'calculator', { previous_corridor: prev, corridor_change_field: 'destination' });
      if (!requote('corridor_changed')) return 'abandoned';
    }
    if (chance(0.6)) {
      a.corridor = getCorridorById(u.corridorId)!;
      a.counters.corridor_change_count++;
      rmt(s, a, 'remittance_corridor_changed', 'calculator', { previous_corridor: corridor.id, corridor_change_field: 'destination' });
      requote('corridor_changed');
    }
    conv *= 0.93;
  }
  const amountChanges = Math.floor(persona.amountChanges * between(0, 2));
  for (let i = 0; i < amountChanges; i++) {
    const before = amount;
    amount = Math.round(amount * between(0.6, 1.4));
    a.counters.amount_change_count++;
    const usdNow = round(amount / CURRENCIES[COUNTRIES[a.corridor.origin].currency].unitsPerUsd);
    rmt(s, a, 'remittance_amount_changed', 'calculator', { send_amount: amount, send_amount_usd: usdNow, amount_band: amountBand(usdNow), amount_change_direction: amount > before ? 'increase' : 'decrease' });
    const q = quote(s, a, amount);
    if (!q) {
      rmt(s, a, 'remittance_limit_error_shown', 'calculator', { error_code: amount < a.corridor.minSend ? 'below_minimum' : 'above_maximum', error_category: 'limit', send_amount: amount, send_amount_usd: usdNow, amount_band: amountBand(usdNow) });
      amount = before;
      conv *= 0.9;
      continue;
    }
    a.quote = q;
    recalc('amount_changed');
  }
  if (chance(cfg.errors.limitErrorRate * releaseErr)) {
    const usdNow = round(a.corridor.maxSend * 1.2 / CURRENCIES[COUNTRIES[a.corridor.origin].currency].unitsPerUsd);
    rmt(s, a, 'remittance_limit_error_shown', 'calculator', { error_code: 'above_maximum', error_category: 'limit', send_amount: a.corridor.maxSend * 1.2, send_amount_usd: usdNow, amount_band: amountBand(usdNow) });
    conv *= 0.85;
  }
  // Transparencia: ver comisiones o el tipo de cambio se asocia a mayor conversión
  // (salvo en los sensibles al precio, que abandonan más tras ver el costo).
  if (chance(persona.fee * (u.variant === 'treatment' ? 0.6 : 1))) {
    rmt(s, a, 'remittance_fee_details_viewed', 'calculator', { quote_id: a.quote.quoteId, fee_amount: a.quote.feeAmount, fee_percentage: a.quote.feePct, discount_amount: a.quote.discountAmount });
    conv *= u.persona === 'price_sensitive' ? 0.8 : 1.08;
  }
  if (chance(persona.fee * 0.5)) {
    rmt(s, a, 'remittance_exchange_rate_details_viewed', 'calculator', { quote_id: a.quote.quoteId, exchange_rate: a.quote.exchangeRate, reference_exchange_rate: a.quote.referenceExchangeRate, fx_markup_percentage: a.quote.fxMarkupPct });
    conv *= 1.05;
  }
  if (chance(0.25 + persona.explore * 0.3)) {
    rmt(s, a, 'remittance_delivery_options_viewed', 'calculator', { delivery_options_count: enabledDeliveryMethods(a.corridor).length, quote_id: a.quote.quoteId });
  }
  if (chance(persona.help)) {
    rmt(s, a, 'remittance_help_opened', 'calculator', { help_topic: chance(0.5) ? 'fees' : 'exchange_rate' });
    conv *= 0.92;
  }
  // Incentivos
  let incentiveId: string | null = null;
  const firstSend = INCENTIVES.find((i) => i.id === 'first_send_free')!;
  if (a.isFirst && chance(cfg.incentives.firstSendOfferShare)) {
    const eligible = a.quote.sendAmountUsd >= firstSend.minSendUsd;
    rmt(s, a, 'remittance_incentive_viewed', 'calculator', { incentive_id: firstSend.id, incentive_type: firstSend.type, incentive_eligibility: eligible ? 'eligible' : 'below_minimum', incentive_available: eligible });
    if (chance(u.persona === 'incentivized' ? 0.95 : cfg.incentives.applyRateWhenOffered)) {
      if (eligible) {
        incentiveId = firstSend.id;
        requote('incentive_changed', undefined, undefined, incentiveId);
        rmt(s, a, 'remittance_incentive_applied', 'calculator', { quote_id: a.quote.quoteId, incentive_id: firstSend.id, incentive_type: firstSend.type, discount_amount: a.quote.discountAmount, incentive_cost_usd: a.quote.incentiveCostUsd, incentive_applied: true });
        conv *= 1.2;
      } else {
        rmt(s, a, 'remittance_incentive_rejected', 'calculator', { incentive_eligibility: 'below_minimum', error_code: 'incentive_below_minimum', error_category: 'incentive', incentive_id: firstSend.id, incentive_type: firstSend.type });
      }
    }
  } else if (chance(cfg.incentives.promoCodeAttemptRate)) {
    rmt(s, a, 'remittance_incentive_rejected', 'calculator', { incentive_eligibility: 'invalid_code', error_code: 'incentive_invalid_code', error_category: 'incentive', error_field: 'promo_code' });
  }

  // Cotización expirada
  if (chance(cfg.errors.quoteExpiryRate)) {
    s.t += 11 * 60_000;
    rmt(s, a, 'remittance_quote_expired', 'calculator', { quote_id: a.quote.quoteId, quote_ttl_seconds: 600 });
    requote('quote_expired', undefined, undefined, incentiveId);
    conv *= 0.9;
  }

  // Inicio
  if (!chance(cfg.conversion.calculatorToStart * conv * releaseConv * expUplift)) {
    if (chance(0.15)) rmt(s, a, 'remittance_continue_later_clicked', 'calculator', { abandonment_step: 'calculator', time_in_step_ms: timeInStep(s, a) });
    return 'abandoned';
  }
  rmt(s, a, 'remittance_started', 'calculator', { ...qprops(a.quote, 'quoted'), time_in_step_ms: timeInStep(s, a), incentive_available: a.isFirst });

  // Registro + KYC si llegó como visitante
  if (!u.identified) {
    s.wait(20, 60);
    const ok = onboarding(s);
    a.customerType = 'new_account';
    a.kycStatus = ok ? 'approved' : 'pending';
    if (!ok) return 'kyc_failed';
  }

  const abandon = (step: string, explicit: boolean) => {
    if (explicit) {
      if (chance(0.5)) {
        rmt(s, a, 'remittance_continue_later_clicked', step, { abandonment_step: step, time_in_step_ms: timeInStep(s, a), quote_id: a.quote!.quoteId, send_amount_usd: a.quote!.sendAmountUsd, amount_band: a.quote!.amountBand });
      } else {
        rmt(s, a, 'remittance_cancelled', step, { abandonment_step: step, cancel_reason: 'user_cancelled', transaction_status: 'cancelled', time_in_step_ms: timeInStep(s, a), quote_id: a.quote!.quoteId, send_amount_usd: a.quote!.sendAmountUsd, amount_band: a.quote!.amountBand });
        stats.cancelled++;
      }
    }
    return 'abandoned' as const;
  };

  // Beneficiario
  s.wait(5, 25);
  if (a.beneficiaryType === 'saved_beneficiary') {
    rmt(s, a, 'remittance_saved_beneficiary_selected', 'beneficiary', { beneficiary_type: 'saved_beneficiary' });
    conv *= 1.12;
  } else {
    rmt(s, a, 'remittance_new_beneficiary_started', 'beneficiary');
    const method = enabledDeliveryMethods(a.corridor)[0];
    const institutions = institutionsFor(a.corridor.destination, method);
    if (chance(cfg.errors.beneficiaryValidationRate * releaseErr)) {
      rmt(s, a, 'remittance_beneficiary_validation_failed', 'beneficiary', { error_field: 'account_number', error_code: 'invalid_length', error_category: 'validation', delivery_method: method });
      vstats.errors++;
      conv *= 0.88;
      if (chance(0.3)) rmt(s, a, 'remittance_help_opened', 'beneficiary', { help_topic: 'beneficiary_data' });
    }
    if (chance(0.15) && institutions.length > 1) {
      rmt(s, a, 'remittance_bank_changed', 'beneficiary', { institution_id: institutions[1].id, previous_institution_id: institutions[0].id, delivery_method: method });
    }
    if (!chance(cfg.conversion.startToBeneficiary * conv)) return abandon('beneficiary', chance(0.35));
    rmt(s, a, 'remittance_beneficiary_saved', 'beneficiary', { delivery_method: method, institution_id: institutions[0]?.id ?? 'unknown' });
    u.savedBeneficiaries++;
  }
  if (a.beneficiaryType === 'saved_beneficiary' && !chance(cfg.conversion.startToBeneficiary * conv * 1.05)) return abandon('beneficiary', chance(0.35));
  rmt(s, a, 'remittance_beneficiary_completed', 'beneficiary', { quote_id: a.quote.quoteId, beneficiary_type: a.beneficiaryType, delivery_method: a.quote.deliveryMethod, time_in_step_ms: timeInStep(s, a) });

  // Entrega
  s.wait(4, 15);
  const methods = enabledDeliveryMethods(a.corridor);
  const delivery = methods[int(0, methods.length - 1)];
  if (delivery !== a.quote.deliveryMethod) requote('delivery_method_changed', delivery, undefined, incentiveId);
  if (!chance(cfg.conversion.beneficiaryToDelivery * conv)) return abandon('delivery_method', chance(0.3));
  rmt(s, a, 'remittance_delivery_method_selected', 'delivery_method', { quote_id: a.quote.quoteId, delivery_method: a.quote.deliveryMethod, estimated_delivery_minutes: a.quote.etaMinutes, fee_amount: a.quote.feeAmount, time_in_step_ms: timeInStep(s, a), delivery_options_count: methods.length });

  // Pago
  s.wait(4, 15);
  let payment: PaymentMethod = weighted<PaymentMethod>({ minders_balance: 0.62, card: 0.28, bank_transfer: 0.1 });
  if (payment === 'minders_balance' && chance(cfg.errors.insufficientBalanceRate)) {
    rmt(s, a, 'remittance_insufficient_balance_shown', 'payment_method', { payment_method: 'minders_balance', error_code: 'insufficient_balance', error_category: 'balance', amount_band: a.quote.amountBand, quote_id: a.quote.quoteId });
    if (chance(0.45)) return abandon('payment_method', chance(0.3));
    rmt(s, a, 'remittance_payment_method_changed', 'payment_method', { payment_method: 'card', previous_payment_method: 'minders_balance' });
    payment = 'card';
    conv *= 0.9;
  }
  const declineRate = cfg.errors.paymentDeclineRate * releaseErr * (u.persona === 'payment_error' ? 5 : 1);
  if (payment === 'card' && chance(declineRate)) {
    rmt(s, a, 'remittance_payment_validation_failed', 'payment_method', { payment_method: 'card', error_code: 'card_declined', error_category: 'payment', amount_band: a.quote.amountBand });
    vstats.errors++;
    if (chance(0.45)) return abandon('payment_method', chance(0.4));
    rmt(s, a, 'remittance_payment_method_changed', 'payment_method', { payment_method: 'minders_balance', previous_payment_method: 'card' });
    payment = 'minders_balance';
    conv *= 0.85;
  }
  if (payment !== a.quote.paymentMethod && !requote('payment_method_changed', a.quote.deliveryMethod, payment, incentiveId)) payment = a.quote.paymentMethod;
  if (!chance(cfg.conversion.deliveryToPayment * conv)) return abandon('payment_method', chance(0.3));
  rmt(s, a, 'remittance_payment_method_selected', 'payment_method', { quote_id: a.quote.quoteId, payment_method: payment, total_payable: a.quote.totalPayable, fee_amount: a.quote.feeAmount, time_in_step_ms: timeInStep(s, a) });

  // Confirmación
  s.wait(3, 12);
  rmt(s, a, 'remittance_review_viewed', 'review', { ...qprops(a.quote, 'quoted'), beneficiary_type: a.beneficiaryType });
  if (chance(0.08)) {
    rmt(s, a, 'remittance_review_edited', 'review', { edited_section: chance(0.5) ? 'amount' : 'payment_method', quote_id: a.quote.quoteId });
    conv *= 0.95;
  }
  if (!chance(cfg.conversion.paymentToReview * cfg.conversion.reviewToConfirm * conv * expUplift * 1.1)) return abandon('review', chance(0.4));

  // Confirmar → procesar (con posible fallo y reintento)
  let remittanceId = synId('rmt');
  const confirm = () => {
    rmt(s, a, 'remittance_confirmed', 'review', { ...qprops(a.quote!, 'confirmed'), remittance_id: remittanceId, beneficiary_type: a.beneficiaryType, transaction_status: 'confirmed', time_to_confirm_ms: s.t - a.startedAt });
    rmt(s, a, 'remittance_processing_started', 'processing', { quote_id: a.quote!.quoteId, remittance_id: remittanceId, payment_method: payment, delivery_method: a.quote!.deliveryMethod, transaction_status: 'processing' });
    s.wait(2, 4);
  };
  confirm();
  if (chance(cfg.errors.processingFailureRate * releaseErr)) {
    const declined = payment === 'card';
    rmt(s, a, 'remittance_failed', 'processing', { quote_id: a.quote.quoteId, remittance_id: remittanceId, transaction_status: 'failed', failure_reason: declined ? 'payment_declined_by_issuer' : 'payout_partner_timeout', error_code: declined ? 'payment_declined' : 'payout_partner_unavailable', error_category: declined ? 'payment' : 'processing', retry_count: a.counters.retry_count, payment_method: payment, delivery_method: a.quote.deliveryMethod, send_amount_usd: a.quote.sendAmountUsd, amount_band: a.quote.amountBand });
    stats.failed++;
    vstats.errors++;
    if (!chance(0.6)) return abandon('processing', chance(0.3));
    a.counters.retry_count++;
    rmt(s, a, 'remittance_step_retried', 'processing', { retry_count: a.counters.retry_count, error_code: declined ? 'payment_declined' : 'payout_partner_unavailable', remittance_id: remittanceId, payment_method: payment });
    remittanceId = synId('rmt');
    confirm();
  }

  if (payment === 'bank_transfer') {
    rmt(s, a, 'remittance_pending', 'result', { ...qprops(a.quote, 'confirmed'), remittance_id: remittanceId, transaction_status: 'pending' });
    if (chance(0.25)) return 'abandoned';
    s.t += Math.round(between(10, 240) * 60_000);
  }

  // Completada: única fuente de revenue realizado y de lifecycle.
  u.completed++;
  const q = a.quote;
  rmt(s, a, 'remittance_completed', 'result', { ...qprops(q, 'realized'), remittance_id: remittanceId, remittance_sequence: u.completed, beneficiary_type: a.beneficiaryType, transaction_status: 'completed', time_to_confirm_ms: s.t - a.startedAt });
  const at = new Date(s.t).toISOString();
  u.firstRemittanceAt ??= s.t;
  u.lifetime.volume += q.sendAmountUsd;
  u.lifetime.revenue += q.grossRevenueUsd;
  u.lifetime.incentive += q.incentiveCostUsd;
  s.identify({
    $setOnce: { first_remittance_at: at },
    $set: { last_remittance_at: at, preferred_corridor: u.corridorId, preferred_delivery_method: q.deliveryMethod, preferred_payment_method: payment },
    $add: { lifetime_remittance_count: 1, lifetime_remittance_volume_usd: q.sendAmountUsd, lifetime_remittance_revenue_usd: q.grossRevenueUsd, lifetime_incentive_cost_usd: q.incentiveCostUsd },
  });
  stats.completed++;
  stats.revenueUsd += q.grossRevenueUsd;
  stats.incentiveCostUsd += q.incentiveCostUsd;
  vstats.completed++;
  if (inExperiment) stats.byVariant[u.variant].completed++;
  return 'completed';
}

// ─── Otros productos (usuario multiproducto) ─────────────────────────────────
function otherProduct(s: Session) {
  const flow = synId(chance(0.5) ? 'transfer' : 'pay_service');
  if (flow.startsWith('transfer')) {
    s.emit('transfer_started', { flow_id: flow, flow_name: 'transfer', transfer_id: flow, transfer_type: 'p2p', transfer_method: 'app', transfer_currency: 'USD', step_name: 'start', step_order: 1, product_area: 'transfers' });
    s.emit('transfer_recipient_filled', { flow_id: flow, flow_name: 'transfer', transfer_id: flow, recipient_type: 'saved_contact', is_saved_recipient: true, validation_status: 'success', step_name: 'recipient', step_order: 2, product_area: 'transfers' });
    s.emit('transfer_confirmed', { flow_id: flow, flow_name: 'transfer', transfer_id: flow, transfer_type: 'p2p', transfer_currency: 'USD', transfer_amount_band: amountBand(between(10, 200)), transaction_status: 'confirmed', step_name: 'confirmation', step_order: 3, product_area: 'transfers' });
  } else {
    s.emit('pay_service_started', { flow_id: flow, flow_name: 'pay_service', step_name: 'start', step_order: 1, product_area: 'pay_services' });
    s.emit('pay_service_completed', { flow_id: flow, flow_name: 'pay_service', service_provider: 'Servicio Demo', amount_bucket: amountBand(between(10, 120)), currency: 'USD', payment_method: 'minders_balance', payment_status: 'completed', step_name: 'completed', step_order: 4, product_area: 'pay_services' });
  }
}

// ─── Simulación por usuario ──────────────────────────────────────────────────
function simulateUser(index: number) {
  const persona = weighted<Persona>(cfg.personas);
  stats.personas[persona] = (stats.personas[persona] ?? 0) + 1;
  const isNew = chance(cfg.newUserShare) || persona === 'kyc_friction' || persona === 'kyc_abandoned';
  const signupAt = isNew ? START + rnd() * (END - START) * 0.85 : START - between(30, 400) * DAY;
  const u: SynUser = {
    index,
    userId: `syn_user_${cfg.seed}_${index}`,
    deviceId: `syn_device_${cfg.seed}_${index}`,
    persona,
    isNew,
    signupAt,
    corridorId: weighted<string>(cfg.geography),
    variant: chance(cfg.experiment.treatmentShare) ? 'treatment' : 'control',
    mobile: chance(0.58),
    completed: 0,
    lifetime: { volume: 0, revenue: 0, incentive: 0 },
    savedBeneficiaries: isNew ? 0 : int(0, 3),
    identified: !isNew,
    kycApproved: !isNew,
  };
  if (!isNew && persona === 'frequent_beneficiary') u.savedBeneficiaries = Math.max(u.savedBeneficiaries, 2);

  let t = isNew ? signupAt : START + rnd() * 10 * DAY;
  // Usuario nuevo: llega por cotización pública o por registro directo.
  if (isNew) {
    const s = new Session(u, t, versionFor(t, u));
    if (chance(cfg.anonymousQuoteShareOfNewUsers)) {
      const r = attempt(s, { entryPoint: 'public_link' });
      if (r === 'kyc_failed') return;
    } else {
      if (!onboarding(s)) return;
    }
    t = s.t + between(0.5, 3) * DAY * (persona === 'successful' || persona === 'incentivized' ? 0.4 : 1);
  }

  let inactiveAfter = persona === 'inactive' ? int(1, 2) : Infinity;
  let reactivationDone = false;
  const meanGap = persona === 'recurrent' || persona === 'frequent_beneficiary' ? cfg.transactionFrequency.recurrenceMeanDays * 0.5 : cfg.transactionFrequency.recurrenceMeanDays;
  while (t < END && events.length < MAX_EVENTS) {
    const s = new Session(u, Math.round(t), versionFor(t, u));
    if (!u.kycApproved) {
      if (!onboarding(s)) return;
    }
    if (persona === 'multiproduct' && chance(0.6)) otherProduct(s);
    const repeat = u.completed > 0 && chance(cfg.recurrence.repeatShare);
    const entry = repeat ? weighted<string>({ remittance_history: 0.4, operation_success: 0.2, movements: 0.4 }) : weighted<string>({ dashboard_quick_action: 0.45, sidebar: 0.15, products_catalog: 0.15, deep_link: 0.15, direct: 0.1 });
    attempt(s, { repeat, entryPoint: entry });
    if (u.completed >= inactiveAfter) break;
    // Reactivación: un periodo largo sin actividad y regreso.
    if (persona === 'reactivated' && u.completed >= 1 && !reactivationDone) {
      t = s.t + int(cfg.recurrence.reactivationGapDays[0], cfg.recurrence.reactivationGapDays[1]) * DAY;
      reactivationDone = true;
      continue;
    }
    t = s.t + -Math.log(1 - rnd()) * meanGap * DAY;
  }
}

// ─── Ejecución ───────────────────────────────────────────────────────────────
for (let i = 0; i < cfg.users && events.length < MAX_EVENTS; i++) simulateUser(i);
events.sort((x, y) => x.time - y.time);

const runId = `run_seed${cfg.seed}_${cfg.endDate}_${cfg.users}u_${cfg.days}d`;
const outDir = join(OUT_DIR, runId);
mkdirSync(outDir, { recursive: true });

const batches: AmpEvent[][] = [];
for (let i = 0; i < events.length; i += BATCH_SIZE) batches.push(events.slice(i, i + BATCH_SIZE));
batches.forEach((b, i) => writeFileSync(join(outDir, `batch-${String(i + 1).padStart(4, '0')}.json`), JSON.stringify({ events: b })));

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const summary = {
  runId,
  generatedWith: { seed: cfg.seed, users: cfg.users, days: cfg.days, endDate: cfg.endDate, config: configPath },
  periodUtc: { from: new Date(START).toISOString(), to: new Date(END).toISOString() },
  totals: { events: events.length, batches: batches.length, users: cfg.users, attempts: stats.attempts, completed: stats.completed, failed: stats.failed, explicitCancellations: stats.cancelled },
  attemptToCompletedPct: pct(stats.completed, stats.attempts),
  revenue: { grossRevenueUsd: round(stats.revenueUsd), incentiveCostUsd: round(stats.incentiveCostUsd) },
  experiment: Object.fromEntries(Object.entries(stats.byVariant).map(([k, v]) => [k, { ...v, completedPerExposurePct: pct(v.completed, v.exposed) }])),
  releaseProblemByVersion: Object.fromEntries(Object.entries(stats.byVersion).map(([k, v]) => [k, { ...v, conversionPct: pct(v.completed, v.attempts) }])),
  personas: stats.personas,
  eventCounts: Object.fromEntries(Object.entries(stats.byEvent).sort((a, b) => b[1] - a[1])),
  truncatedByMaxEvents: events.length >= MAX_EVENTS,
};
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(`\n✔ ${events.length} eventos en ${batches.length} lotes → ${outDir}`);
console.log(`  Intentos: ${stats.attempts} · completadas: ${stats.completed} (${summary.attemptToCompletedPct}%) · revenue bruto US$${summary.revenue.grossRevenueUsd}`);
console.log(`  Experimento: control ${summary.experiment.control.completedPerExposurePct}% · treatment ${summary.experiment.treatment.completedPerExposurePct}% (completadas por exposición)`);

// ─── Envío a sandbox (opcional, con autorización expresa) ───────────────────
async function send() {
  const apiKey = process.env.AMPLITUDE_SANDBOX_API_KEY;
  if (!CONFIRM) throw new Error('Falta --confirm-sandbox: el envío requiere autorización expresa.');
  if (!apiKey) throw new Error('Define AMPLITUDE_SANDBOX_API_KEY con la API key del proyecto SANDBOX.');
  if (apiKey.trim() === PRODUCTION_API_KEY) throw new Error('La API key corresponde al proyecto de Minders Pay: el generador no envía datos sintéticos a ese proyecto.');
  const logPath = join(outDir, 'sent.json');
  const sent: number[] = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : [];
  for (let i = 0; i < batches.length; i++) {
    if (sent.includes(i)) continue; // reanudable
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: '*/*' },
      body: JSON.stringify({ api_key: apiKey, events: batches[i], options: { min_id_length: 5 } }),
    });
    if (res.status === 429) {
      console.warn('429: esperando 30 s');
      await new Promise((r) => setTimeout(r, 30_000));
      i--;
      continue;
    }
    if (!res.ok) throw new Error(`Lote ${i + 1}: HTTP ${res.status} ${await res.text()}`);
    sent.push(i);
    writeFileSync(logPath, JSON.stringify(sent));
    console.log(`  lote ${i + 1}/${batches.length} enviado`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

if (SEND) {
  send().catch((e) => {
    console.error(`✖ ${e.message}`);
    process.exit(1);
  });
} else {
  console.log('  Modo dry-run: no se envió nada. Para enviar a un proyecto SANDBOX: --send --confirm-sandbox y AMPLITUDE_SANDBOX_API_KEY.');
}
