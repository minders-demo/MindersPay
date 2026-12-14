// =============================================================================
// Minders Pay — Envíos internacionales: escenarios de QA / demo
// -----------------------------------------------------------------------------
// Configuración local (este navegador) para forzar escenarios de KYC, pago,
// procesamiento, vigencia de cotización y variante de pricing.
//
// Por defecto TODO está desactivado y la app se comporta como siempre.
// Se configura desde Perfil → Configuración → Integration Console →
// "Envíos internacionales · Escenarios QA", o por URL:
//   ?rmt_kyc=selfie_blurry&rmt_processing=fail_once&rmt_payment=card_declined
//   &rmt_quote_ttl=60&rmt_variant=treatment
// Los parámetros de URL se guardan en este navegador hasta que se restablezcan.
//
// Una variante forzada por QA NUNCA registra $exposure: no contamina el
// experimento real (ver pricingExperiment.ts).
// =============================================================================

import {
  KYC_SCENARIOS,
  type KycScenario,
  type PaymentScenario,
  type ProcessingScenario,
} from './config';

export interface RemittanceQaConfig {
  kycScenario: KycScenario;
  paymentScenario: PaymentScenario;
  processingScenario: ProcessingScenario;
  quoteTtlSeconds: number | null;
  pricingVariantOverride: 'control' | 'treatment' | null;
}

const QA_KEY = 'minders_rmt_qa';
const KYC_ATTEMPTS_KEY = 'minders_kyc_scenario_attempts';
export const QA_CHANGED_EVENT = 'minders:remittance-qa-changed';

export const DEFAULT_QA_CONFIG: RemittanceQaConfig = {
  kycScenario: 'none',
  paymentScenario: 'none',
  processingScenario: 'success',
  quoteTtlSeconds: null,
  pricingVariantOverride: null,
};

const PROCESSING_VALUES: ProcessingScenario[] = ['success', 'fail_once', 'fail_always', 'pending'];
const PAYMENT_VALUES: PaymentScenario[] = ['none', 'card_declined'];

function sanitize(raw: Partial<RemittanceQaConfig>): RemittanceQaConfig {
  const cfg = { ...DEFAULT_QA_CONFIG };
  if (raw.kycScenario && raw.kycScenario in KYC_SCENARIOS) cfg.kycScenario = raw.kycScenario;
  if (raw.paymentScenario && PAYMENT_VALUES.includes(raw.paymentScenario)) cfg.paymentScenario = raw.paymentScenario;
  if (raw.processingScenario && PROCESSING_VALUES.includes(raw.processingScenario)) cfg.processingScenario = raw.processingScenario;
  if (typeof raw.quoteTtlSeconds === 'number' && raw.quoteTtlSeconds >= 15 && raw.quoteTtlSeconds <= 3600) {
    cfg.quoteTtlSeconds = Math.round(raw.quoteTtlSeconds);
  }
  if (raw.pricingVariantOverride === 'control' || raw.pricingVariantOverride === 'treatment') {
    cfg.pricingVariantOverride = raw.pricingVariantOverride;
  }
  return cfg;
}

export function getQaConfig(): RemittanceQaConfig {
  try {
    const raw = localStorage.getItem(QA_KEY);
    return raw ? sanitize(JSON.parse(raw)) : { ...DEFAULT_QA_CONFIG };
  } catch {
    return { ...DEFAULT_QA_CONFIG };
  }
}

export function setQaConfig(patch: Partial<RemittanceQaConfig>): RemittanceQaConfig {
  const previous = getQaConfig();
  const next = sanitize({ ...previous, ...patch });
  try {
    localStorage.setItem(QA_KEY, JSON.stringify(next));
    if (previous.kycScenario !== next.kycScenario) sessionStorage.removeItem(KYC_ATTEMPTS_KEY);
  } catch {
    // Sin acción.
  }
  window.dispatchEvent(new CustomEvent(QA_CHANGED_EVENT));
  return next;
}

export function resetQaConfig(): void {
  try {
    localStorage.removeItem(QA_KEY);
    sessionStorage.removeItem(KYC_ATTEMPTS_KEY);
  } catch {
    // Sin acción.
  }
  window.dispatchEvent(new CustomEvent(QA_CHANGED_EVENT));
}

/** true si hay al menos un escenario distinto del comportamiento por defecto. */
export function isQaActive(cfg = getQaConfig()): boolean {
  return JSON.stringify(cfg) !== JSON.stringify(DEFAULT_QA_CONFIG);
}

/** Aplica escenarios recibidos por URL (se ejecuta una vez al iniciar la app). */
export function applyQaFromUrl(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    const patch: Partial<RemittanceQaConfig> = {};
    const kyc = params.get('rmt_kyc');
    const processing = params.get('rmt_processing');
    const payment = params.get('rmt_payment');
    const ttl = params.get('rmt_quote_ttl');
    const variant = params.get('rmt_variant');
    if (kyc) patch.kycScenario = kyc as KycScenario;
    if (processing) patch.processingScenario = processing as ProcessingScenario;
    if (payment) patch.paymentScenario = payment as PaymentScenario;
    if (ttl) patch.quoteTtlSeconds = Number(ttl);
    if (variant === 'control' || variant === 'treatment') patch.pricingVariantOverride = variant;
    if (params.get('rmt_qa') === 'reset') {
      resetQaConfig();
      return;
    }
    if (Object.keys(patch).length > 0) setQaConfig(patch);
  } catch {
    // Sin acción.
  }
}

// ─── Intentos de KYC por escenario ──────────────────────────────────────────
// Cada escenario de error falla solo en el PRIMER intento de su etapa; el
// reintento es exitoso. Así se demuestran error → reintento → aprobación.

function readAttempts(): Record<string, number> {
  try {
    return JSON.parse(sessionStorage.getItem(KYC_ATTEMPTS_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}

export function getKycAttempt(stage: string): number {
  return readAttempts()[stage] ?? 0;
}

export function registerKycAttempt(stage: string): number {
  const attempts = readAttempts();
  attempts[stage] = (attempts[stage] ?? 0) + 1;
  try {
    sessionStorage.setItem(KYC_ATTEMPTS_KEY, JSON.stringify(attempts));
  } catch {
    // Sin acción.
  }
  return attempts[stage];
}

/** ¿Debe fallar el intento actual de esta etapa según el escenario QA? */
export function shouldKycStageFail(stage: 'document' | 'selfie' | 'validation'): boolean {
  const scenario = getQaConfig().kycScenario;
  const meta = KYC_SCENARIOS[scenario];
  if (scenario === 'none' || meta.stage !== stage) return false;
  return getKycAttempt(stage) === 0;
}
