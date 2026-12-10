// =============================================================================
// Minders Pay — Envíos internacionales: configuración parametrizable
// -----------------------------------------------------------------------------
// Única fuente de verdad de países, monedas, corredores, tipos de cambio,
// comisiones, límites, métodos de entrega y de pago, incentivos, escenarios y
// variantes. Las pantallas NO contienen valores de negocio: todo se lee de aquí.
//
// Todos los valores son SIMULADOS. No hay integración con servicios financieros.
// Este módulo es TypeScript puro (sin DOM) para poder reutilizarlo desde el
// generador de datos sintéticos (scripts/remittance-synthetic).
// =============================================================================

export const REMITTANCE_MODULE_VERSION = '1.0.0';

/** Versión de la tabla de precios. Cambiarla al modificar FX, comisiones o incentivos. */
export const PRICING_VERSION = 'pricing_2026_12_v1';

/** Versión de la experiencia (se envía como experience_version). */
export const EXPERIENCE_VERSION = 'remittances_v1';

/** Vigencia por defecto de una cotización (segundos). QA puede reducirla. */
export const DEFAULT_QUOTE_TTL_SECONDS = 600;

/** Duración simulada del procesamiento (ms). */
export const PROCESSING_DURATION_MS = 2600;

/** Un intento sin actividad por más de este tiempo se descarta sin evento (abandono inferido). */
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

// ─── Monedas ─────────────────────────────────────────────────────────────────
export type CurrencyCode = 'USD' | 'CLP' | 'COP' | 'PEN' | 'ARS' | 'MXN' | 'VES';

export interface CurrencyConfig {
  code: CurrencyCode;
  name: string;
  /**
   * Decimales operativos. Siguen ISO 4217 salvo COP, que se opera sin
   * centavos (ISO define 2, pero en Colombia no circulan ni se acreditan).
   */
  decimals: number;
  /** Locale para formatear importes. */
  locale: string;
  /** Unidades de la moneda por 1 USD (tipo de cambio de referencia simulado). */
  unitsPerUsd: number;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  USD: { code: 'USD', name: 'Dólar estadounidense', decimals: 2, locale: 'en-US', unitsPerUsd: 1 },
  CLP: { code: 'CLP', name: 'Peso chileno', decimals: 0, locale: 'es-CL', unitsPerUsd: 945 },
  COP: { code: 'COP', name: 'Peso colombiano', decimals: 0, locale: 'es-CO', unitsPerUsd: 4120 },
  PEN: { code: 'PEN', name: 'Sol peruano', decimals: 2, locale: 'es-PE', unitsPerUsd: 3.74 },
  ARS: { code: 'ARS', name: 'Peso argentino', decimals: 2, locale: 'es-AR', unitsPerUsd: 1080 },
  MXN: { code: 'MXN', name: 'Peso mexicano', decimals: 2, locale: 'es-MX', unitsPerUsd: 18.35 },
  VES: { code: 'VES', name: 'Bolívar', decimals: 2, locale: 'es-VE', unitsPerUsd: 52.4 },
};

// ─── Métodos ─────────────────────────────────────────────────────────────────
export type DeliveryMethod = 'bank_deposit' | 'wallet' | 'cash_pickup';
export type PaymentMethod = 'minders_balance' | 'card' | 'bank_transfer';

export const DELIVERY_METHOD_LABELS: Record<DeliveryMethod, { label: string; description: string }> = {
  bank_deposit: { label: 'Depósito bancario', description: 'Directo a una cuenta bancaria' },
  wallet: { label: 'Billetera digital', description: 'Al celular del beneficiario' },
  cash_pickup: { label: 'Retiro en efectivo', description: 'En un punto de pago autorizado' },
};

export interface PaymentMethodConfig {
  id: PaymentMethod;
  label: string;
  description: string;
  enabled: boolean;
  /** Recargo al cliente sobre el monto enviado (%). Se suma a la comisión. */
  surchargePct: number;
  /** Costo de procesamiento para Minders Pay sobre el total cobrado (%). No lo ve el cliente. */
  processingCostPct: number;
  /** instant: se liquida al confirmar · deferred: queda pendiente hasta recibir los fondos. */
  settlement: 'instant' | 'deferred';
}

export const PAYMENT_METHODS: Record<PaymentMethod, PaymentMethodConfig> = {
  minders_balance: {
    id: 'minders_balance',
    label: 'Saldo Minders Pay',
    description: 'Se debita en USD de tu saldo disponible',
    enabled: true,
    surchargePct: 0,
    processingCostPct: 0,
    settlement: 'instant',
  },
  card: {
    id: 'card',
    label: 'Tarjeta Minders Pay •••• 8245',
    description: 'Débito inmediato · recargo por uso de tarjeta',
    enabled: true,
    surchargePct: 1.5,
    processingCostPct: 1.8,
    settlement: 'instant',
  },
  bank_transfer: {
    id: 'bank_transfer',
    label: 'Transferencia bancaria',
    description: 'Sin recargo · se envía cuando recibimos tus fondos',
    enabled: true,
    surchargePct: 0,
    processingCostPct: 0.2,
    settlement: 'deferred',
  },
};

/**
 * Conversión al saldo en USD (pago con Saldo Minders Pay):
 *   débito_usd = redondeo_hacia_arriba_al_centavo( total_a_pagar_moneda_origen / unitsPerUsd(origen) )
 * Se usa el tipo de referencia de la moneda de origen sin spread adicional
 * (balanceConversionSpreadPct = 0). Nunca se descuenta del saldo un importe en
 * moneda local: siempre se convierte primero.
 */
export const BALANCE_CONVERSION_SPREAD_PCT = 0;

// ─── Países e instituciones (datos ficticios) ───────────────────────────────
export type CountryCode = 'CL' | 'CO' | 'PE' | 'AR' | 'MX' | 'VE';

export interface InstitutionConfig {
  id: string;
  name: string;
}

export interface AccountRule {
  /** Etiqueta visible del número de cuenta. */
  label: string;
  /** Tipos de cuenta permitidos. */
  accountTypes: { id: string; label: string }[];
  minDigits: number;
  maxDigits: number;
}

export interface CountryConfig {
  code: CountryCode;
  name: string;
  flag: string;
  currency: CurrencyCode;
  canSend: boolean;
  canReceive: boolean;
  banks: InstitutionConfig[];
  wallets: InstitutionConfig[];
  cashNetworks: InstitutionConfig[];
  bankAccount: AccountRule;
  /** Dígitos del número celular local para billeteras. */
  walletDigits: { min: number; max: number };
}

export const COUNTRIES: Record<CountryCode, CountryConfig> = {
  CL: {
    code: 'CL', name: 'Chile', flag: '🇨🇱', currency: 'CLP', canSend: true, canReceive: true,
    banks: [
      { id: 'cl_banco_pacifico', name: 'Banco del Pacífico Sur' },
      { id: 'cl_banco_cordillera', name: 'Banco Cordillera' },
      { id: 'cl_banco_austral', name: 'Banco Austral' },
    ],
    wallets: [],
    cashNetworks: [],
    bankAccount: {
      label: 'Número de cuenta',
      accountTypes: [
        { id: 'vista', label: 'Cuenta vista' },
        { id: 'corriente', label: 'Cuenta corriente' },
        { id: 'ahorro', label: 'Cuenta de ahorro' },
      ],
      minDigits: 8, maxDigits: 12,
    },
    walletDigits: { min: 9, max: 9 },
  },
  CO: {
    code: 'CO', name: 'Colombia', flag: '🇨🇴', currency: 'COP', canSend: true, canReceive: true,
    banks: [
      { id: 'co_banco_valle', name: 'Banco del Valle' },
      { id: 'co_banco_andino', name: 'Banco Andino' },
      { id: 'co_banco_caribe', name: 'Banco Caribe' },
    ],
    wallets: [
      { id: 'co_wallet_movil', name: 'Billetera Móvil CO' },
      { id: 'co_wallet_ahorro', name: 'Ahorro a la Mano' },
    ],
    cashNetworks: [{ id: 'co_red_pagos', name: 'Red de Pagos Nacional' }],
    bankAccount: {
      label: 'Número de cuenta',
      accountTypes: [
        { id: 'ahorros', label: 'Ahorros' },
        { id: 'corriente', label: 'Corriente' },
      ],
      minDigits: 9, maxDigits: 16,
    },
    walletDigits: { min: 10, max: 10 },
  },
  PE: {
    code: 'PE', name: 'Perú', flag: '🇵🇪', currency: 'PEN', canSend: true, canReceive: true,
    banks: [
      { id: 'pe_banco_inca', name: 'Banco Inca' },
      { id: 'pe_banco_lima', name: 'Banco de Lima' },
    ],
    wallets: [{ id: 'pe_wallet_yaku', name: 'Yaku Billetera' }],
    cashNetworks: [],
    bankAccount: {
      label: 'Código de cuenta interbancario (CCI)',
      accountTypes: [
        { id: 'ahorros', label: 'Ahorros' },
        { id: 'corriente', label: 'Corriente' },
      ],
      minDigits: 20, maxDigits: 20,
    },
    walletDigits: { min: 9, max: 9 },
  },
  AR: {
    code: 'AR', name: 'Argentina', flag: '🇦🇷', currency: 'ARS', canSend: true, canReceive: true,
    banks: [
      { id: 'ar_banco_plata', name: 'Banco del Plata' },
      { id: 'ar_banco_pampa', name: 'Banco Pampa' },
    ],
    wallets: [],
    cashNetworks: [{ id: 'ar_punto_pago', name: 'Punto Pago' }],
    bankAccount: {
      label: 'CBU / CVU',
      accountTypes: [
        { id: 'caja_ahorro', label: 'Caja de ahorro' },
        { id: 'cuenta_corriente', label: 'Cuenta corriente' },
      ],
      minDigits: 22, maxDigits: 22,
    },
    walletDigits: { min: 10, max: 10 },
  },
  MX: {
    code: 'MX', name: 'México', flag: '🇲🇽', currency: 'MXN', canSend: true, canReceive: true,
    banks: [
      { id: 'mx_banco_mesoamerica', name: 'Banco Mesoamérica' },
      { id: 'mx_banco_norte', name: 'Banco del Norte' },
    ],
    wallets: [{ id: 'mx_wallet_peso', name: 'Peso Digital' }],
    cashNetworks: [{ id: 'mx_red_tiendas', name: 'Red de Tiendas' }],
    bankAccount: {
      label: 'CLABE',
      accountTypes: [{ id: 'clabe', label: 'CLABE interbancaria' }],
      minDigits: 18, maxDigits: 18,
    },
    walletDigits: { min: 10, max: 10 },
  },
  VE: {
    code: 'VE', name: 'Venezuela', flag: '🇻🇪', currency: 'VES', canSend: false, canReceive: true,
    banks: [
      { id: 've_banco_orinoco', name: 'Banco Orinoco' },
      { id: 've_banco_avila', name: 'Banco Ávila' },
    ],
    wallets: [{ id: 've_pago_movil', name: 'Pago Móvil' }],
    cashNetworks: [],
    bankAccount: {
      label: 'Número de cuenta',
      accountTypes: [
        { id: 'corriente', label: 'Corriente' },
        { id: 'ahorros', label: 'Ahorros' },
      ],
      minDigits: 20, maxDigits: 20,
    },
    walletDigits: { min: 10, max: 11 },
  },
};

export const BENEFICIARY_RELATIONSHIPS = [
  { id: 'family', label: 'Familiar' },
  { id: 'friend', label: 'Amistad' },
  { id: 'self', label: 'Cuenta propia' },
  { id: 'other', label: 'Otro' },
] as const;

// ─── Corredores ──────────────────────────────────────────────────────────────
export interface DeliveryMethodPricing {
  enabled: boolean;
  /** Comisión fija adicional en moneda de origen. */
  extraFeeFixed: number;
  /** Tiempo estimado de entrega (minutos). */
  etaMinutes: number;
  /** Límite máximo propio del método en moneda de origen (opcional). */
  maxSend?: number;
}

export interface CorridorConfig {
  id: string;
  origin: CountryCode;
  destination: CountryCode;
  enabled: boolean;
  /** Mercado emisor que registra el ingreso (segmentación comercial). */
  market: string;
  /** Margen cambiario sobre el tipo de referencia (%). */
  fxMarkupPct: number;
  /** Comisión fija en moneda de origen. */
  feeFixed: number;
  /** Comisión variable sobre el monto enviado (%). */
  feePct: number;
  minSend: number;
  maxSend: number;
  /** Paso de los montos sugeridos en la calculadora. */
  suggestedAmounts: number[];
  deliveryMethods: Partial<Record<DeliveryMethod, DeliveryMethodPricing>>;
}

const CL_BASE = { feeFixed: 2990, feePct: 0.8, minSend: 10000, maxSend: 3000000, suggestedAmounts: [50000, 100000, 250000] };
const CO_BASE = { feeFixed: 9900, feePct: 1.0, minSend: 40000, maxSend: 12000000, suggestedAmounts: [200000, 500000, 1000000] };
const PE_BASE = { feeFixed: 9.9, feePct: 1.0, minSend: 40, maxSend: 12000, suggestedAmounts: [200, 500, 1000] };
const MX_BASE = { feeFixed: 49, feePct: 0.9, minSend: 200, maxSend: 60000, suggestedAmounts: [1000, 2500, 5000] };
const AR_BASE = { feeFixed: 2900, feePct: 1.2, minSend: 10000, maxSend: 3000000, suggestedAmounts: [50000, 100000, 250000] };

export const CORRIDORS: CorridorConfig[] = [
  {
    id: 'CL_CO', origin: 'CL', destination: 'CO', enabled: true, market: 'chile_outbound', fxMarkupPct: 1.6, ...CL_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 30 },
      wallet: { enabled: true, extraFeeFixed: 0, etaMinutes: 10, maxSend: 1500000 },
      cash_pickup: { enabled: true, extraFeeFixed: 1500, etaMinutes: 60, maxSend: 800000 },
    },
  },
  {
    id: 'CL_PE', origin: 'CL', destination: 'PE', enabled: true, market: 'chile_outbound', fxMarkupPct: 1.4, ...CL_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      wallet: { enabled: true, extraFeeFixed: 0, etaMinutes: 15, maxSend: 1500000 },
    },
  },
  {
    id: 'CL_VE', origin: 'CL', destination: 'VE', enabled: true, market: 'chile_outbound', fxMarkupPct: 3.2, ...CL_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 240 },
      wallet: { enabled: true, extraFeeFixed: 990, etaMinutes: 30, maxSend: 600000 },
    },
  },
  {
    id: 'CL_AR', origin: 'CL', destination: 'AR', enabled: true, market: 'chile_outbound', fxMarkupPct: 2.4, ...CL_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 120 },
      cash_pickup: { enabled: true, extraFeeFixed: 1990, etaMinutes: 60, maxSend: 800000 },
    },
  },
  {
    id: 'CL_MX', origin: 'CL', destination: 'MX', enabled: true, market: 'chile_outbound', fxMarkupPct: 1.8, ...CL_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      cash_pickup: { enabled: true, extraFeeFixed: 1500, etaMinutes: 30, maxSend: 800000 },
    },
  },
  {
    id: 'CO_MX', origin: 'CO', destination: 'MX', enabled: true, market: 'colombia_outbound', fxMarkupPct: 1.9, ...CO_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      cash_pickup: { enabled: true, extraFeeFixed: 6000, etaMinutes: 30, maxSend: 4000000 },
    },
  },
  {
    id: 'CO_PE', origin: 'CO', destination: 'PE', enabled: true, market: 'colombia_outbound', fxMarkupPct: 1.5, ...CO_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      wallet: { enabled: true, extraFeeFixed: 0, etaMinutes: 15, maxSend: 6000000 },
    },
  },
  {
    id: 'CO_VE', origin: 'CO', destination: 'VE', enabled: true, market: 'colombia_outbound', fxMarkupPct: 3.0, ...CO_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 240 },
      wallet: { enabled: true, extraFeeFixed: 3900, etaMinutes: 30, maxSend: 2500000 },
    },
  },
  {
    id: 'CO_CL', origin: 'CO', destination: 'CL', enabled: true, market: 'colombia_outbound', fxMarkupPct: 1.5, ...CO_BASE,
    deliveryMethods: { bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 120 } },
  },
  {
    id: 'PE_CO', origin: 'PE', destination: 'CO', enabled: true, market: 'peru_outbound', fxMarkupPct: 1.5, ...PE_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      wallet: { enabled: true, extraFeeFixed: 0, etaMinutes: 15, maxSend: 6000 },
    },
  },
  {
    id: 'PE_VE', origin: 'PE', destination: 'VE', enabled: true, market: 'peru_outbound', fxMarkupPct: 3.1, ...PE_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 240 },
      wallet: { enabled: true, extraFeeFixed: 3.9, etaMinutes: 30, maxSend: 2400 },
    },
  },
  {
    id: 'PE_CL', origin: 'PE', destination: 'CL', enabled: true, market: 'peru_outbound', fxMarkupPct: 1.5, ...PE_BASE,
    deliveryMethods: { bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 120 } },
  },
  {
    id: 'MX_CO', origin: 'MX', destination: 'CO', enabled: true, market: 'mexico_outbound', fxMarkupPct: 1.7, ...MX_BASE,
    deliveryMethods: {
      bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 60 },
      wallet: { enabled: true, extraFeeFixed: 0, etaMinutes: 15, maxSend: 25000 },
    },
  },
  // Corredores configurados pero deshabilitados: no se muestran en la interfaz.
  {
    id: 'AR_CL', origin: 'AR', destination: 'CL', enabled: false, market: 'argentina_outbound', fxMarkupPct: 2.5, ...AR_BASE,
    deliveryMethods: { bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 120 } },
  },
  {
    id: 'MX_VE', origin: 'MX', destination: 'VE', enabled: false, market: 'mexico_outbound', fxMarkupPct: 3.2, ...MX_BASE,
    deliveryMethods: { bank_deposit: { enabled: true, extraFeeFixed: 0, etaMinutes: 240 } },
  },
];

/** Corredor por defecto de la calculadora. */
export const DEFAULT_CORRIDOR_ID = 'CL_CO';

// ─── Incentivos ──────────────────────────────────────────────────────────────
export type IncentiveType = 'first_remittance_fee_waiver' | 'promo_code_fee_discount';

export interface IncentiveConfig {
  id: string;
  type: IncentiveType;
  label: string;
  description: string;
  enabled: boolean;
  /** Código que debe ingresar el usuario (solo promo_code). */
  code?: string;
  /** Porcentaje de la comisión que se descuenta. */
  feeDiscountPct: number;
  /** Tope del descuento en USD. */
  maxDiscountUsd: number;
  /** Monto mínimo de envío en USD para ser elegible. */
  minSendUsd: number;
  /** Solo para la primera remesa del usuario. */
  firstRemittanceOnly: boolean;
  /** Corredores elegibles (vacío = todos). */
  corridors: string[];
}

export const INCENTIVES: IncentiveConfig[] = [
  {
    id: 'first_send_free',
    type: 'first_remittance_fee_waiver',
    label: 'Tu primer envío sin comisión',
    description: 'Te devolvemos la comisión de tu primer envío internacional.',
    enabled: true,
    feeDiscountPct: 100,
    maxDiscountUsd: 10,
    minSendUsd: 20,
    firstRemittanceOnly: true,
    corridors: [],
  },
  {
    id: 'promo_minders50',
    type: 'promo_code_fee_discount',
    label: '50% menos en la comisión',
    description: 'Código promocional para envíos desde Chile.',
    enabled: true,
    code: 'MINDERS50',
    feeDiscountPct: 50,
    maxDiscountUsd: 6,
    minSendUsd: 50,
    firstRemittanceOnly: false,
    corridors: ['CL_CO', 'CL_PE', 'CL_VE', 'CL_AR', 'CL_MX'],
  },
];

// ─── Experimentación ─────────────────────────────────────────────────────────
export const PRICING_EXPERIMENT = {
  flagKey: 'remittance_pricing_transparency',
  variants: ['control', 'treatment'] as const,
  fallbackVariant: 'control' as const,
  /** Instancia separada del SDK de Experiment (no comparte estado con Quick Transfer). */
  instanceName: 'minders-pay-remittances',
  fetchTimeoutMillis: 3000,
};

/**
 * Arquitectura reservada para un futuro experimento de incentivos de primer envío.
 * NO está activo: documentado en REMITTANCES_MODULE.md §Experimentación.
 */
export const FUTURE_INCENTIVE_EXPERIMENT = {
  flagKey: 'remittance_first_send_incentive',
  variants: ['control', 'fee_waiver', 'fx_boost'] as const,
  active: false,
};

// ─── Escenarios simulados (QA / demo) ────────────────────────────────────────
export type KycScenario =
  | 'none'
  | 'document_invalid'
  | 'document_number_error'
  | 'document_unreadable'
  | 'selfie_blurry'
  | 'validation_error'
  | 'manual_review'
  | 'rejected';

export const KYC_SCENARIOS: Record<KycScenario, { label: string; stage: 'document' | 'selfie' | 'validation' | null; errorCode?: string }> = {
  none: { label: 'Comportamiento actual (aprobado)', stage: null },
  document_invalid: { label: 'Documento inválido → reintento exitoso', stage: 'document', errorCode: 'document_invalid' },
  document_number_error: { label: 'Error en número de documento → reintento exitoso', stage: 'validation', errorCode: 'document_number_mismatch' },
  document_unreadable: { label: 'Documento ilegible → reintento exitoso', stage: 'document', errorCode: 'document_unreadable' },
  selfie_blurry: { label: 'Selfie borrosa → reintento exitoso', stage: 'selfie', errorCode: 'selfie_blurry' },
  validation_error: { label: 'Error de validación → reintento exitoso', stage: 'validation', errorCode: 'validation_service_error' },
  manual_review: { label: 'Revisión manual → aprobado al actualizar', stage: 'validation' },
  rejected: { label: 'KYC rechazado → reintento exitoso', stage: 'validation' },
};

export type PaymentScenario = 'none' | 'card_declined';
export type ProcessingScenario = 'success' | 'fail_once' | 'fail_always' | 'pending';

export const PROCESSING_FAILURES = {
  payment_declined: { error_code: 'payment_declined', failure_reason: 'payment_declined_by_issuer' },
  partner_unavailable: { error_code: 'payout_partner_unavailable', failure_reason: 'payout_partner_timeout' },
} as const;

// ─── Bandas de monto (USD) ───────────────────────────────────────────────────
// Se reutiliza amountBand() del tracking existente para mantener las mismas bandas.

// ─── Helpers de lectura ──────────────────────────────────────────────────────
export function getCorridor(origin: CountryCode, destination: CountryCode): CorridorConfig | undefined {
  return CORRIDORS.find((c) => c.origin === origin && c.destination === destination);
}

export function getCorridorById(id: string): CorridorConfig | undefined {
  return CORRIDORS.find((c) => c.id === id);
}

export function enabledOrigins(): CountryConfig[] {
  const ids = new Set(CORRIDORS.filter((c) => c.enabled).map((c) => c.origin));
  return (Object.values(COUNTRIES) as CountryConfig[]).filter((c) => c.canSend && ids.has(c.code));
}

export function enabledDestinations(origin: CountryCode): CountryConfig[] {
  return CORRIDORS.filter((c) => c.enabled && c.origin === origin)
    .map((c) => COUNTRIES[c.destination])
    .filter((c) => c.canReceive);
}

export function enabledDeliveryMethods(corridor: CorridorConfig): DeliveryMethod[] {
  return (Object.keys(corridor.deliveryMethods) as DeliveryMethod[]).filter(
    (m) => corridor.deliveryMethods[m]?.enabled
  );
}

export function enabledPaymentMethods(): PaymentMethodConfig[] {
  return (Object.values(PAYMENT_METHODS) as PaymentMethodConfig[]).filter((m) => m.enabled);
}

export function institutionsFor(country: CountryCode, method: DeliveryMethod): InstitutionConfig[] {
  const c = COUNTRIES[country];
  if (method === 'bank_deposit') return c.banks;
  if (method === 'wallet') return c.wallets;
  return c.cashNetworks;
}
