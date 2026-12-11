// =============================================================================
// Minders Pay — Envíos internacionales: estado y persistencia (simulación)
// -----------------------------------------------------------------------------
// IMPORTANTE: la persistencia usa localStorage de ESTE navegador. Es propia de
// una simulación de demo y NO es una fuente de verdad transaccional de
// producción (en producción, el ledger y la secuencia de remesas los gobierna
// el backend). Todo se guarda por user_id; antes de identificarse se usa el
// espacio "anon", que se transfiere al usuario al registrarse o iniciar sesión.
//
// Idempotencia:
// - Una remesa confirmada se guarda UNA vez por (flow_id, intento): volver a
//   pulsar "Confirmar", recargar o regresar no crea otra ni debita otra vez.
// - El saldo se DERIVA del ledger (no se resta en cada render): una operación
//   fallida o cancelada nunca descuenta saldo.
// - Los eventos de resultado se registran con claves de idempotencia
//   persistentes (markTracked).
// =============================================================================

import { getPersistedIdentity, IDENTITY_CHANGED_EVENT } from '../utils/userId';
import {
  DRAFT_TTL_MS,
  PROCESSING_DURATION_MS,
  type CountryCode,
  type DeliveryMethod,
  type PaymentMethod,
} from './config';
import type { Quote } from './pricing';
import { isExistingCustomer } from './kycStatus';

export const REMITTANCES_CHANGED_EVENT = 'minders:remittances-changed';
const ANON = 'anon';

const DRAFT_PREFIX = 'minders_rmt_draft_';
const LEDGER_PREFIX = 'minders_rmt_ledger_';
const BENEFICIARIES_PREFIX = 'minders_rmt_beneficiaries_';
const TRACKED_PREFIX = 'minders_rmt_tracked_';
const RESUME_KEY = 'minders_rmt_resume_screen';
const ENTRY_KEY = 'minders_rmt_entry_point';

// ─── Tipos ───────────────────────────────────────────────────────────────────
export type RemittanceStage = 'calculator' | 'beneficiary' | 'delivery' | 'payment' | 'review' | 'processing' | 'result';

export const STAGE_NUMBERS: Record<RemittanceStage, number> = {
  calculator: 1,
  beneficiary: 2,
  delivery: 3,
  payment: 4,
  review: 5,
  processing: 6,
  result: 7,
};

export interface FlowCounters {
  quoteRecalculations: number;
  corridorChanges: number;
  amountChanges: number;
  retries: number;
  paymentChanges: number;
  stepBacks: number;
  reviewEdits: number;
}

export type PricingVariantSource = 'experiment' | 'fallback' | 'qa_override';

export interface RemittanceDraft {
  flowId: string;
  createdAt: number;
  updatedAt: number;
  stage: RemittanceStage;
  previousStage?: RemittanceStage;
  /** remittance_started ya se registró para este intento. */
  started: boolean;
  startedAt?: number;
  entryPoint: string;
  origin: CountryCode;
  destination: CountryCode;
  amountInput: string;
  quote: Quote | null;
  /** Ya se registró remittance_quote_generated en este intento. */
  quoteGenerated: boolean;
  incentiveId: string | null;
  beneficiaryId: string | null;
  /** Cómo se eligió el beneficiario en este intento. */
  beneficiaryType?: 'saved_beneficiary' | 'new_beneficiary';
  deliveryMethod: DeliveryMethod | null;
  paymentMethod: PaymentMethod | null;
  counters: FlowCounters;
  stepEnteredAt: number;
  /** Remesa confirmada del intento actual (idempotencia del botón Confirmar). */
  remittanceId?: string;
  attemptRemittanceIds: string[];
  repeatOf?: string;
  returnToReview?: boolean;
  pricingVariant?: 'control' | 'treatment';
  pricingVariantSource?: PricingVariantSource;
  isFirstRemittance: boolean;
}

export type RemittanceStatus = 'processing' | 'completed' | 'pending' | 'failed';

export interface BeneficiarySnapshot {
  id: string;
  displayName: string;
  country: CountryCode;
  institutionName?: string;
  accountMasked?: string;
  isSaved: boolean;
}

export interface RemittanceRecord {
  remittanceId: string;
  flowId: string;
  operationNumber: string;
  idempotencyKey: string;
  createdAt: string;
  confirmedAt: string;
  processingEndsAt: number;
  finishedAt?: string;
  status: RemittanceStatus;
  /** Resultado predeterminado al confirmar (simulación reproducible ante recargas). */
  plannedOutcome: 'completed' | 'pending' | 'failed';
  failure?: { error_code: string; failure_reason: string };
  quote: Quote;
  beneficiary: BeneficiarySnapshot;
  deliveryMethod: DeliveryMethod;
  paymentMethod: PaymentMethod;
  entryPoint: string;
  attemptNumber: number;
  repeatOf?: string;
  /** Secuencia de remesas completadas del usuario (se asigna al completar). */
  sequence?: number;
  isFirstRemittance?: boolean;
  /** Tiempo desde el inicio del intento hasta confirmar (ms). */
  timeToConfirmMs: number;
  pricingVariant?: 'control' | 'treatment';
  pricingVariantSource?: PricingVariantSource;
}

export interface PayoutDetails {
  institutionId: string;
  accountType?: string;
  /** Solo dígitos. Dato ficticio; nunca sale del navegador. */
  accountNumber?: string;
}

export interface Beneficiary {
  id: string;
  firstName: string;
  lastName: string;
  country: CountryCode;
  relationship: string;
  payout: Partial<Record<DeliveryMethod, PayoutDetails>>;
  preferredMethod: DeliveryMethod;
  saved: boolean;
  createdAt: string;
  lastUsedAt?: string;
  useCount: number;
}

// ─── Helpers de storage ──────────────────────────────────────────────────────
export function currentUserKey(): string {
  return getPersistedIdentity().userId ?? ANON;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sin acción.
  }
}

function notify(): void {
  window.dispatchEvent(new CustomEvent(REMITTANCES_CHANGED_EVENT));
}

export function createId(prefix: string): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${uuid}`;
}

export function emptyCounters(): FlowCounters {
  return { quoteRecalculations: 0, corridorChanges: 0, amountChanges: 0, retries: 0, paymentChanges: 0, stepBacks: 0, reviewEdits: 0 };
}

// ─── Intento activo (draft) ──────────────────────────────────────────────────
export function getDraft(): RemittanceDraft | null {
  const draft = read<RemittanceDraft | null>(`${DRAFT_PREFIX}${currentUserKey()}`, null);
  if (!draft) return null;
  // Intento inactivo por más de DRAFT_TTL_MS: se descarta sin evento.
  // En Amplitude se observa como abandono inferido (no hay completed ni cancelled).
  if (Date.now() - draft.updatedAt > DRAFT_TTL_MS) {
    write(`${DRAFT_PREFIX}${currentUserKey()}`, null);
    return null;
  }
  return draft;
}

export function saveDraft(draft: RemittanceDraft): RemittanceDraft {
  const next = { ...draft, updatedAt: Date.now() };
  write(`${DRAFT_PREFIX}${currentUserKey()}`, next);
  return next;
}

export function updateDraft(patch: Partial<RemittanceDraft>): RemittanceDraft | null {
  const draft = getDraft();
  if (!draft) return null;
  return saveDraft({ ...draft, ...patch });
}

export function clearDraft(): void {
  write(`${DRAFT_PREFIX}${currentUserKey()}`, null);
}

export function bumpCounter(name: keyof FlowCounters, by = 1): RemittanceDraft | null {
  const draft = getDraft();
  if (!draft) return null;
  return saveDraft({ ...draft, counters: { ...draft.counters, [name]: draft.counters[name] + by } });
}

/** Un intento "retomable" es uno que ya pasó de la calculadora. */
export function isResumable(draft: RemittanceDraft | null): boolean {
  return Boolean(draft && draft.started && !draft.remittanceId && draft.stage !== 'calculator');
}

// ─── Ledger ──────────────────────────────────────────────────────────────────
export function getLedger(userKey = currentUserKey()): RemittanceRecord[] {
  return read<RemittanceRecord[]>(`${LEDGER_PREFIX}${userKey}`, []);
}

export function getRecord(remittanceId: string): RemittanceRecord | undefined {
  return getLedger().find((r) => r.remittanceId === remittanceId);
}

function saveLedger(records: RemittanceRecord[]): void {
  write(`${LEDGER_PREFIX}${currentUserKey()}`, records);
  notify();
}

export function completedRemittances(userKey = currentUserKey()): RemittanceRecord[] {
  return getLedger(userKey).filter((r) => r.status === 'completed');
}

export function hasCompletedRemittance(): boolean {
  return completedRemittances().length > 0;
}

/**
 * Crea la remesa del intento actual. Idempotente: si ya existe un registro con
 * la misma clave (flow_id + número de intento) devuelve el existente.
 */
export function createRemittanceRecord(
  input: Omit<RemittanceRecord, 'remittanceId' | 'operationNumber' | 'createdAt' | 'confirmedAt' | 'processingEndsAt' | 'status'>
): { record: RemittanceRecord; created: boolean } {
  const ledger = getLedger();
  const existing = ledger.find((r) => r.idempotencyKey === input.idempotencyKey);
  if (existing) return { record: existing, created: false };

  const now = new Date();
  const record: RemittanceRecord = {
    ...input,
    remittanceId: createId('rmt'),
    operationNumber: `#INT-${now.getTime().toString().slice(-9)}`,
    createdAt: now.toISOString(),
    confirmedAt: now.toISOString(),
    processingEndsAt: now.getTime() + PROCESSING_DURATION_MS,
    status: 'processing',
  };
  saveLedger([record, ...ledger]);
  return { record, created: true };
}

/**
 * Cierra el procesamiento. Solo transiciona desde "processing" (o "pending"
 * cuando se reciben los fondos). Devuelve transitioned=false si ya estaba
 * cerrada: así recargar la pantalla no repite el resultado.
 */
export function finalizeRemittance(
  remittanceId: string,
  outcome: 'completed' | 'pending' | 'failed'
): { record: RemittanceRecord | undefined; transitioned: boolean } {
  const ledger = getLedger();
  const index = ledger.findIndex((r) => r.remittanceId === remittanceId);
  if (index === -1) return { record: undefined, transitioned: false };
  const record = ledger[index];
  const allowed = record.status === 'processing' || (record.status === 'pending' && outcome === 'completed');
  if (!allowed) return { record, transitioned: false };

  const next: RemittanceRecord = { ...record, status: outcome, finishedAt: new Date().toISOString() };
  if (outcome === 'completed') {
    const previous = ledger.filter((r) => r.status === 'completed').length;
    next.sequence = previous + 1;
    next.isFirstRemittance = previous === 0;
  }
  const updated = [...ledger];
  updated[index] = next;
  saveLedger(updated);
  return { record: next, transitioned: true };
}

/** Fondos recibidos de una transferencia bancaria pendiente → vuelve a procesamiento. */
export function markFundsReceived(remittanceId: string): RemittanceRecord | undefined {
  const ledger = getLedger();
  const index = ledger.findIndex((r) => r.remittanceId === remittanceId);
  if (index === -1 || ledger[index].status !== 'pending') return ledger[index];
  const updated = [...ledger];
  updated[index] = { ...ledger[index], status: 'processing', plannedOutcome: 'completed', processingEndsAt: Date.now() + PROCESSING_DURATION_MS };
  saveLedger(updated);
  return updated[index];
}

/** Débito total vigente sobre el saldo USD (holds + liquidadas). Fallidas no cuentan. */
export function balanceDebitTotal(userKey = currentUserKey()): number {
  return getLedger(userKey)
    .filter((r) => r.paymentMethod === 'minders_balance' && r.status !== 'failed')
    .reduce((acc, r) => acc + r.quote.balanceDebitUsd, 0);
}

function mode<T extends string>(values: T[]): T | undefined {
  const counts = new Map<T, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  let best: T | undefined;
  let bestCount = 0;
  counts.forEach((count, value) => {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  });
  return best;
}

export function lifetimeStats(userKey = currentUserKey()) {
  const done = completedRemittances(userKey);
  return {
    count: done.length,
    volumeUsd: Math.round(done.reduce((a, r) => a + r.quote.sendAmountUsd, 0) * 100) / 100,
    revenueUsd: Math.round(done.reduce((a, r) => a + r.quote.grossRevenueUsd, 0) * 100) / 100,
    incentiveCostUsd: Math.round(done.reduce((a, r) => a + r.quote.incentiveCostUsd, 0) * 100) / 100,
    preferredCorridor: mode(done.map((r) => r.quote.corridor)),
    preferredDeliveryMethod: mode(done.map((r) => r.deliveryMethod)),
    preferredPaymentMethod: mode(done.map((r) => r.paymentMethod)),
    frequentCorridors: Array.from(new Set(done.map((r) => r.quote.corridor))).slice(0, 4),
  };
}

// ─── Beneficiarios ───────────────────────────────────────────────────────────
const DEMO_BENEFICIARIES: Array<Omit<Beneficiary, 'id' | 'createdAt'>> = [
  {
    firstName: 'Camila', lastName: 'Torres', country: 'CO', relationship: 'family', preferredMethod: 'bank_deposit', saved: true, useCount: 4,
    payout: { bank_deposit: { institutionId: 'co_banco_valle', accountType: 'ahorros', accountNumber: '4521098877' } },
  },
  {
    firstName: 'Luis', lastName: 'Paredes', country: 'PE', relationship: 'family', preferredMethod: 'wallet', saved: true, useCount: 2,
    payout: { wallet: { institutionId: 'pe_wallet_yaku', accountNumber: '987654321' } },
  },
  {
    firstName: 'Andrea', lastName: 'Rivas', country: 'VE', relationship: 'friend', preferredMethod: 'bank_deposit', saved: true, useCount: 1,
    payout: { bank_deposit: { institutionId: 've_banco_orinoco', accountType: 'corriente', accountNumber: '01020304050607080910' } },
  },
];

export function getBeneficiaries(country?: CountryCode): Beneficiary[] {
  const key = `${BENEFICIARIES_PREFIX}${currentUserKey()}`;
  let list = read<Beneficiary[] | null>(key, null);
  if (list === null) {
    // Clientes existentes llegan con beneficiarios frecuentes de ejemplo (ficticios).
    // Una cuenta nueva empieza sin beneficiarios.
    list = isExistingCustomer()
      ? DEMO_BENEFICIARIES.map((b, i) => ({ ...b, id: `ben_demo_${i + 1}`, createdAt: new Date(Date.now() - (i + 2) * 864e5 * 10).toISOString() }))
      : [];
    write(key, list);
  }
  const filtered = list.filter((b) => b.saved && (!country || b.country === country));
  return filtered.sort((a, b) => b.useCount - a.useCount);
}

function allBeneficiaries(): Beneficiary[] {
  getBeneficiaries();
  return read<Beneficiary[]>(`${BENEFICIARIES_PREFIX}${currentUserKey()}`, []);
}

export function getBeneficiary(id: string | null | undefined): Beneficiary | undefined {
  if (!id) return undefined;
  return allBeneficiaries().find((b) => b.id === id);
}

export function saveBeneficiary(beneficiary: Beneficiary): Beneficiary {
  const list = allBeneficiaries().filter((b) => b.id !== beneficiary.id);
  write(`${BENEFICIARIES_PREFIX}${currentUserKey()}`, [beneficiary, ...list]);
  notify();
  return beneficiary;
}

export function touchBeneficiary(id: string): void {
  const b = getBeneficiary(id);
  if (!b) return;
  saveBeneficiary({ ...b, useCount: b.useCount + 1, lastUsedAt: new Date().toISOString() });
}

export function maskAccount(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return `•••• ${value.slice(-4)}`;
}

// ─── Idempotencia de eventos ─────────────────────────────────────────────────
/** Devuelve true la primera vez que se marca la clave; false si ya existía. */
export function markTracked(key: string): boolean {
  const storageKey = `${TRACKED_PREFIX}${currentUserKey()}`;
  const tracked = read<string[]>(storageKey, []);
  if (tracked.includes(key)) return false;
  write(storageKey, [key, ...tracked].slice(0, 500));
  return true;
}

// ─── Punto de entrada y reanudación ─────────────────────────────────────────
export function setEntryPoint(entryPoint: string): void {
  try {
    sessionStorage.setItem(ENTRY_KEY, entryPoint);
  } catch {
    // Sin acción.
  }
}

export function consumeEntryPoint(): string | null {
  try {
    const value = sessionStorage.getItem(ENTRY_KEY);
    sessionStorage.removeItem(ENTRY_KEY);
    return value;
  } catch {
    return null;
  }
}

/** Pantalla del envío a retomar después de registrarse o iniciar sesión. */
export function setResumeScreen(screen: string): void {
  try {
    sessionStorage.setItem(RESUME_KEY, screen);
  } catch {
    // Sin acción.
  }
}

export function consumeResumeScreen(): string | null {
  try {
    const value = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    return value;
  } catch {
    return null;
  }
}

// ─── Transferencia del espacio anónimo al identificarse ─────────────────────
function adoptAnonymousDraft(userId: string): void {
  const anonDraft = read<RemittanceDraft | null>(`${DRAFT_PREFIX}${ANON}`, null);
  if (!anonDraft) return;
  write(`${DRAFT_PREFIX}${userId}`, anonDraft);
  write(`${DRAFT_PREFIX}${ANON}`, null);
  notify();
}

let identityListenerInstalled = false;
export function installIdentityListener(): void {
  if (identityListenerInstalled) return;
  identityListenerInstalled = true;
  window.addEventListener(IDENTITY_CHANGED_EVENT, (event) => {
    const userId = (event as CustomEvent<{ userId?: string }>).detail?.userId;
    if (userId) adoptAnonymousDraft(userId);
    notify();
  });
}

/** Restablece los datos de envíos internacionales de este navegador (QA). */
export function resetRemittanceData(): void {
  try {
    Object.keys(localStorage)
      .filter((k) => [DRAFT_PREFIX, LEDGER_PREFIX, BENEFICIARIES_PREFIX, TRACKED_PREFIX].some((p) => k.startsWith(p)))
      .forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem(RESUME_KEY);
    sessionStorage.removeItem(ENTRY_KEY);
  } catch {
    // Sin acción.
  }
  notify();
}
