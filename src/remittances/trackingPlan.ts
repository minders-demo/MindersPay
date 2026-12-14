// =============================================================================
// Minders Pay — Envíos internacionales: matriz evento × propiedad (runtime)
// -----------------------------------------------------------------------------
// Fuente única de las propiedades REQUERIDAS y OPCIONALES de cada evento de
// remesas. analytics.ts filtra cada payload contra esta matriz (lo que no está
// aquí no sale) y advierte si falta una propiedad requerida.
// La documentación y el tracking plan estructurado (JSON/CSV) se generan desde
// este archivo con `npm run tracking-plan:export`.
//
// Propiedades comunes que agrega la Tracking Layer existente a TODOS los
// eventos (no se repiten aquí): event_schema_version, channel, platform,
// app_version, screen_name, synthetic_data, session_id, user_journey_id, utm_*.
// =============================================================================

export type PropType = 'string' | 'number' | 'boolean';

export interface PropertyDefinition {
  type: PropType;
  category: 'identification' | 'geography' | 'pricing' | 'incentive' | 'friction' | 'operation' | 'technology' | 'experiment';
  description: string;
  allowed?: readonly (string | number | boolean)[];
  /** Alta cardinalidad: usar para trazabilidad, no como segmentación por defecto. */
  highCardinality?: boolean;
  unit?: string;
}

export const ENTRY_POINTS = [
  'dashboard_quick_action',
  'sidebar',
  'products_catalog',
  'movements',
  'remittance_history',
  'operation_success',
  'frequent_beneficiary',
  'deep_link',
  'public_link',
  'resume',
  'direct',
] as const;

export const STEP_NAMES = ['calculator', 'beneficiary', 'delivery_method', 'payment_method', 'review', 'processing', 'result', 'kyc'] as const;

export const PROPERTIES: Record<string, PropertyDefinition> = {
  // Identificación y trazabilidad
  remittance_flow_id: { type: 'string', category: 'identification', highCardinality: true, description: 'Id del intento de envío. Estable desde la calculadora hasta el resultado, incluso al editar o navegar entre pasos. Un intento nuevo (o repetir un envío) genera otro.' },
  quote_id: { type: 'string', category: 'identification', highCardinality: true, description: 'Id de la cotización vigente. Cada cotización o recotización válida tiene un id nuevo.' },
  remittance_id: { type: 'string', category: 'identification', highCardinality: true, description: 'Id de la operación, creado al confirmar. Un reintento tras un fallo crea otro remittance_id dentro del mismo remittance_flow_id.' },
  source_remittance_id: { type: 'string', category: 'identification', highCardinality: true, description: 'remittance_id del envío anterior que se repite.' },
  product_type: { type: 'string', category: 'identification', allowed: ['international_remittance'], description: 'Producto de Minders Pay.' },
  entry_point: { type: 'string', category: 'identification', allowed: ENTRY_POINTS, description: 'Punto de entrada del intento.' },
  step_name: { type: 'string', category: 'identification', allowed: STEP_NAMES, description: 'Paso del journey en el que ocurre el evento.' },
  step_number: { type: 'number', category: 'identification', allowed: [1, 2, 3, 4, 5, 6, 7], description: 'Orden del paso: 1 calculadora · 2 beneficiario · 3 entrega · 4 pago · 5 confirmación · 6 procesamiento · 7 resultado.' },
  is_first_remittance: { type: 'boolean', category: 'identification', description: 'true si el usuario no tiene remesas completadas antes de esta. Distinto de la primera transacción general (first_transaction_completed).' },
  remittance_sequence: { type: 'number', category: 'identification', description: 'Número de remesa completada del usuario (1 = primera). Persistente entre sesiones (simulación local).' },
  is_repeat: { type: 'boolean', category: 'identification', description: 'true si el intento nació de "Repetir envío".' },
  is_simulated: { type: 'boolean', category: 'identification', allowed: [true], description: 'Operación financiera simulada (siempre true en Minders Pay).' },
  data_source: { type: 'string', category: 'identification', allowed: ['web_app', 'synthetic_generator'], description: 'Origen del dato: interacción real en la app de demo o generador sintético.' },

  // Contexto geográfico
  origin_country: { type: 'string', category: 'geography', allowed: ['CL', 'CO', 'PE', 'AR', 'MX'], description: 'País de origen (ISO 3166-1 alfa-2).' },
  destination_country: { type: 'string', category: 'geography', allowed: ['CL', 'CO', 'PE', 'AR', 'MX', 'VE'], description: 'País de destino (ISO 3166-1 alfa-2).' },
  corridor: { type: 'string', category: 'geography', description: 'Corredor ORIGEN_DESTINO, p. ej. CL_CO.' },
  source_currency: { type: 'string', category: 'geography', allowed: ['CLP', 'COP', 'PEN', 'ARS', 'MXN'], description: 'Moneda de origen (ISO 4217).' },
  destination_currency: { type: 'string', category: 'geography', allowed: ['CLP', 'COP', 'PEN', 'ARS', 'MXN', 'VES'], description: 'Moneda de destino (ISO 4217).' },
  market: { type: 'string', category: 'geography', allowed: ['chile_outbound', 'colombia_outbound', 'peru_outbound', 'mexico_outbound', 'argentina_outbound'], description: 'Mercado emisor que registra el ingreso.' },
  previous_corridor: { type: 'string', category: 'geography', description: 'Corredor anterior al cambio.' },
  corridor_change_field: { type: 'string', category: 'geography', allowed: ['origin', 'destination'], description: 'Qué país cambió.' },

  // Pricing y monetización
  send_amount: { type: 'number', category: 'pricing', unit: 'source_currency', description: 'Monto enviado en moneda de origen.' },
  receive_amount: { type: 'number', category: 'pricing', unit: 'destination_currency', description: 'Monto que recibe el beneficiario en moneda de destino (redondeo hacia abajo).' },
  exchange_rate: { type: 'number', category: 'pricing', description: 'Tipo de cambio aplicado al cliente: unidades de destino por 1 unidad de origen.' },
  reference_exchange_rate: { type: 'number', category: 'pricing', description: 'Tipo de cambio de referencia (mid simulado) antes del margen.' },
  fx_markup_percentage: { type: 'number', category: 'pricing', unit: '%', description: 'Margen cambiario del corredor.' },
  fee_amount: { type: 'number', category: 'pricing', unit: 'source_currency', description: 'Comisión total antes de descuentos (fija + variable + método de entrega + recargo de pago).' },
  fee_percentage: { type: 'number', category: 'pricing', unit: '%', description: 'Comisión efectiva = fee_amount / send_amount × 100.' },
  discount_amount: { type: 'number', category: 'pricing', unit: 'source_currency', description: 'Descuento por incentivo.' },
  total_payable: { type: 'number', category: 'pricing', unit: 'source_currency', description: 'send_amount + fee_amount − discount_amount.' },
  send_amount_usd: { type: 'number', category: 'pricing', unit: 'USD', description: 'send_amount / tipo de referencia USD de la moneda de origen. Principal: NO es revenue.' },
  fee_amount_usd: { type: 'number', category: 'pricing', unit: 'USD', description: 'fee_amount normalizado a USD.' },
  incentive_cost_usd: { type: 'number', category: 'pricing', unit: 'USD', description: 'discount_amount normalizado a USD (costo del incentivo).' },
  gross_revenue_usd: { type: 'number', category: 'pricing', unit: 'USD', description: 'fee_amount_usd + margen FX (send_amount_usd × fx_markup_percentage/100).' },
  net_revenue_usd: { type: 'number', category: 'pricing', unit: 'USD', description: 'gross_revenue_usd − incentive_cost_usd − costo de procesamiento del método de pago.' },
  pricing_version: { type: 'string', category: 'pricing', description: 'Versión de la tabla de precios simulada.' },
  amount_band: { type: 'string', category: 'pricing', allowed: ['0_50', '51_100', '101_500', '501_1000', '1001_5000', '5000_plus', 'unknown'], description: 'Banda de send_amount_usd (mismas bandas del tracking existente).' },
  value_stage: { type: 'string', category: 'pricing', allowed: ['quoted', 'confirmed', 'realized'], description: 'Estado de los valores monetarios del evento: cotizado, confirmado por el usuario o realizado (completado).' },
  amount_change_direction: { type: 'string', category: 'pricing', allowed: ['increase', 'decrease'], description: 'Dirección del cambio de monto.' },
  recalculation_reason: { type: 'string', category: 'pricing', allowed: ['amount_changed', 'corridor_changed', 'delivery_method_changed', 'payment_method_changed', 'incentive_changed', 'quote_expired', 'resumed'], description: 'Motivo del recálculo.' },
  quote_ttl_seconds: { type: 'number', category: 'pricing', unit: 's', description: 'Vigencia configurada de la cotización.' },

  // Incentivos
  incentive_available: { type: 'boolean', category: 'incentive', description: 'Hay un incentivo visible y elegible para el intento.' },
  incentive_applied: { type: 'boolean', category: 'incentive', description: 'El incentivo está aplicado en la cotización.' },
  incentive_type: { type: 'string', category: 'incentive', allowed: ['first_remittance_fee_waiver', 'promo_code_fee_discount'], description: 'Tipo de incentivo.' },
  incentive_id: { type: 'string', category: 'incentive', allowed: ['first_send_free', 'promo_minders50'], description: 'Id del incentivo (configuración). Nunca el código tecleado.' },
  incentive_eligibility: { type: 'string', category: 'incentive', allowed: ['eligible', 'not_first_remittance', 'below_minimum', 'corridor_not_eligible', 'invalid_code', 'disabled'], description: 'Resultado de la evaluación de elegibilidad.' },

  // Fricción y comportamiento
  error_code: { type: 'string', category: 'friction', description: 'Código de error controlado (nunca texto libre).' },
  error_field: { type: 'string', category: 'friction', allowed: ['first_name', 'last_name', 'relationship', 'institution', 'account_type', 'account_number', 'wallet_number', 'cash_network', 'promo_code'], description: 'Campo con error (nombre técnico, no su valor).' },
  error_category: { type: 'string', category: 'friction', allowed: ['validation', 'limit', 'payment', 'processing', 'balance', 'incentive'], description: 'Familia del error.' },
  failure_reason: { type: 'string', category: 'friction', allowed: ['payment_declined_by_issuer', 'payout_partner_timeout'], description: 'Motivo de la falla de la operación.' },
  cancel_reason: { type: 'string', category: 'friction', allowed: ['user_cancelled', 'draft_discarded'], description: 'Motivo del abandono explícito.' },
  retry_count: { type: 'number', category: 'friction', description: 'Reintentos acumulados en el intento.' },
  quote_recalculation_count: { type: 'number', category: 'friction', description: 'Recálculos acumulados en el intento.' },
  corridor_change_count: { type: 'number', category: 'friction', description: 'Cambios de corredor acumulados en el intento.' },
  amount_change_count: { type: 'number', category: 'friction', description: 'Cambios de monto acumulados en el intento.' },
  time_in_step_ms: { type: 'number', category: 'friction', unit: 'ms', description: 'Tiempo desde que se entró al paso hasta el evento.' },
  time_to_confirm_ms: { type: 'number', category: 'friction', unit: 'ms', description: 'Tiempo desde el inicio del intento (calculadora) hasta la confirmación.' },
  abandonment_step: { type: 'string', category: 'friction', allowed: STEP_NAMES, description: 'Paso en el que el usuario abandona o pausa.' },
  previous_step: { type: 'string', category: 'friction', allowed: STEP_NAMES, description: 'Paso anterior (o destino al regresar).' },
  help_topic: { type: 'string', category: 'friction', allowed: ['fees', 'exchange_rate', 'delivery_times', 'beneficiary_data', 'payment_methods', 'limits'], description: 'Tema de ayuda consultado.' },
  edited_section: { type: 'string', category: 'friction', allowed: ['amount', 'beneficiary', 'delivery_method', 'payment_method'], description: 'Sección editada desde la confirmación.' },
  previous_payment_method: { type: 'string', category: 'friction', allowed: ['minders_balance', 'card', 'bank_transfer'], description: 'Método de pago anterior.' },
  institution_id: { type: 'string', category: 'friction', description: 'Id de configuración de la institución (no es dato personal).' },
  previous_institution_id: { type: 'string', category: 'friction', description: 'Institución anterior.' },
  delivery_options_count: { type: 'number', category: 'friction', description: 'Métodos de entrega habilitados para el corredor.' },

  // Operación
  beneficiary_type: { type: 'string', category: 'operation', allowed: ['saved_beneficiary', 'new_beneficiary'], description: 'Beneficiario guardado o nuevo.' },
  delivery_method: { type: 'string', category: 'operation', allowed: ['bank_deposit', 'wallet', 'cash_pickup'], description: 'Método de entrega.' },
  payment_method: { type: 'string', category: 'operation', allowed: ['minders_balance', 'card', 'bank_transfer'], description: 'Método de pago.' },
  estimated_delivery_minutes: { type: 'number', category: 'operation', unit: 'min', description: 'Tiempo estimado de entrega del método.' },
  transaction_status: { type: 'string', category: 'operation', allowed: ['confirmed', 'processing', 'completed', 'pending', 'failed', 'cancelled'], description: 'Estado de la operación en el evento.' },
  kyc_status: { type: 'string', category: 'operation', allowed: ['not_started', 'pending', 'manual_review', 'approved', 'rejected'], description: 'Estado de verificación del usuario al momento del evento.' },
  customer_type: { type: 'string', category: 'operation', allowed: ['new_account', 'existing_account', 'anonymous'], description: 'Cuenta creada con el registro actual, cliente existente o visitante sin cuenta.' },

  // Tecnología y experiencia
  device_type: { type: 'string', category: 'technology', allowed: ['mobile', 'desktop'], description: 'Layout en uso (viewport < 768 px = mobile). Complementa las propiedades nativas del SDK.' },
  experience_version: { type: 'string', category: 'technology', description: 'Versión de la experiencia de envíos.' },

  // Experimento
  pricing_experiment_variant: { type: 'string', category: 'experiment', allowed: ['control', 'treatment'], description: 'Variante de remittance_pricing_transparency que vio el usuario.' },
  pricing_variant_source: { type: 'string', category: 'experiment', allowed: ['experiment', 'fallback', 'qa_override'], description: 'Origen de la variante. Excluir qa_override y fallback del análisis del experimento.' },
};

// ─── Grupos reutilizables ───────────────────────────────────────────────────
const FLOW = ['remittance_flow_id', 'product_type', 'step_name', 'step_number', 'entry_point', 'is_first_remittance', 'is_simulated', 'data_source', 'experience_version', 'device_type', 'kyc_status', 'customer_type'] as const;
const GEO = ['origin_country', 'destination_country', 'corridor', 'source_currency', 'destination_currency', 'market'] as const;
const QUOTE = ['quote_id', 'pricing_version', 'send_amount', 'receive_amount', 'exchange_rate', 'reference_exchange_rate', 'fx_markup_percentage', 'fee_amount', 'fee_percentage', 'discount_amount', 'total_payable', 'send_amount_usd', 'fee_amount_usd', 'incentive_cost_usd', 'gross_revenue_usd', 'net_revenue_usd', 'amount_band', 'value_stage', 'delivery_method', 'payment_method', 'estimated_delivery_minutes'] as const;
const COUNTERS = ['quote_recalculation_count', 'corridor_change_count', 'amount_change_count', 'retry_count'] as const;
const INCENTIVE = ['incentive_available', 'incentive_applied', 'incentive_type', 'incentive_id'] as const;
const EXPERIMENT = ['pricing_experiment_variant', 'pricing_variant_source'] as const;
const BASE = [...FLOW, ...GEO] as const;

export interface EventSchema {
  required: readonly string[];
  optional: readonly string[];
}

export const REMITTANCE_EVENT_SCHEMA = {
  // Funnel principal
  remittance_calculator_viewed: { required: [...BASE], optional: [...EXPERIMENT, 'incentive_available', 'previous_step', 'is_repeat'] },
  remittance_quote_generated: { required: [...BASE, ...QUOTE], optional: [...INCENTIVE, ...EXPERIMENT, 'is_repeat'] },
  remittance_started: { required: [...BASE, ...QUOTE, ...COUNTERS, 'time_in_step_ms', 'is_repeat'], optional: [...INCENTIVE, ...EXPERIMENT] },
  remittance_beneficiary_completed: { required: [...BASE, 'quote_id', 'beneficiary_type', 'time_in_step_ms'], optional: ['delivery_method', ...EXPERIMENT] },
  remittance_delivery_method_selected: { required: [...BASE, 'quote_id', 'delivery_method', 'estimated_delivery_minutes', 'fee_amount', 'time_in_step_ms', 'delivery_options_count'], optional: [...EXPERIMENT] },
  remittance_payment_method_selected: { required: [...BASE, 'quote_id', 'payment_method', 'total_payable', 'fee_amount', 'time_in_step_ms'], optional: [...EXPERIMENT] },
  remittance_review_viewed: { required: [...BASE, ...QUOTE, 'beneficiary_type'], optional: [...INCENTIVE, ...EXPERIMENT] },
  remittance_confirmed: { required: [...BASE, ...QUOTE, ...COUNTERS, 'remittance_id', 'beneficiary_type', 'transaction_status', 'time_to_confirm_ms', 'is_repeat'], optional: [...INCENTIVE, ...EXPERIMENT] },
  remittance_processing_started: { required: [...BASE, 'quote_id', 'remittance_id', 'payment_method', 'delivery_method', 'transaction_status'], optional: [...EXPERIMENT] },
  remittance_completed: { required: [...BASE, ...QUOTE, ...COUNTERS, 'remittance_id', 'remittance_sequence', 'beneficiary_type', 'transaction_status', 'time_to_confirm_ms', 'is_repeat'], optional: [...INCENTIVE, ...EXPERIMENT] },
  remittance_pending: { required: [...BASE, ...QUOTE, 'remittance_id', 'transaction_status'], optional: [...EXPERIMENT] },
  remittance_failed: { required: [...BASE, 'quote_id', 'remittance_id', 'transaction_status', 'failure_reason', 'error_code', 'error_category', 'retry_count', 'payment_method', 'delivery_method', 'send_amount_usd', 'amount_band'], optional: [...EXPERIMENT] },
  remittance_cancelled: { required: [...BASE, ...COUNTERS, 'abandonment_step', 'cancel_reason', 'transaction_status', 'time_in_step_ms'], optional: ['quote_id', 'send_amount_usd', 'amount_band', ...EXPERIMENT] },
  remittance_resumed: { required: [...BASE, 'previous_step'], optional: ['quote_id', ...EXPERIMENT] },
  remittance_repeat_selected: { required: [...BASE, 'source_remittance_id', 'beneficiary_type', 'delivery_method', 'payment_method'], optional: [] },

  // Calculadora y pricing
  remittance_corridor_changed: { required: [...BASE, 'previous_corridor', 'corridor_change_field', 'corridor_change_count'], optional: [] },
  remittance_amount_changed: { required: [...BASE, 'send_amount', 'send_amount_usd', 'amount_band', 'amount_change_direction', 'amount_change_count'], optional: [] },
  remittance_quote_recalculated: { required: [...BASE, ...QUOTE, 'recalculation_reason', 'quote_recalculation_count'], optional: [...INCENTIVE, ...EXPERIMENT] },
  remittance_fee_details_viewed: { required: [...BASE, 'quote_id', 'fee_amount', 'fee_percentage', 'discount_amount'], optional: [...EXPERIMENT] },
  remittance_exchange_rate_details_viewed: { required: [...BASE, 'quote_id', 'exchange_rate', 'reference_exchange_rate', 'fx_markup_percentage'], optional: [...EXPERIMENT] },
  remittance_delivery_options_viewed: { required: [...BASE, 'delivery_options_count'], optional: ['quote_id', ...EXPERIMENT] },
  remittance_limit_error_shown: { required: [...BASE, 'error_code', 'error_category', 'send_amount', 'send_amount_usd', 'amount_band'], optional: ['delivery_method'] },
  remittance_quote_expired: { required: [...BASE, 'quote_id', 'quote_ttl_seconds'], optional: [] },
  remittance_incentive_viewed: { required: [...BASE, 'incentive_id', 'incentive_type', 'incentive_eligibility', 'incentive_available'], optional: ['quote_id'] },
  remittance_incentive_applied: { required: [...BASE, 'quote_id', 'incentive_id', 'incentive_type', 'discount_amount', 'incentive_cost_usd', 'incentive_applied'], optional: [] },
  remittance_incentive_rejected: { required: [...BASE, 'incentive_eligibility', 'error_code', 'error_category'], optional: ['incentive_id', 'incentive_type', 'error_field'] },

  // Beneficiarios
  remittance_saved_beneficiary_selected: { required: [...BASE, 'beneficiary_type'], optional: ['delivery_method'] },
  remittance_new_beneficiary_started: { required: [...BASE], optional: [] },
  remittance_beneficiary_validation_failed: { required: [...BASE, 'error_field', 'error_code', 'error_category'], optional: ['delivery_method'] },
  remittance_beneficiary_saved: { required: [...BASE, 'delivery_method', 'institution_id'], optional: [] },
  remittance_bank_changed: { required: [...BASE, 'institution_id', 'delivery_method'], optional: ['previous_institution_id'] },

  // Fricción y recuperación
  remittance_help_opened: { required: [...BASE, 'help_topic'], optional: [...EXPERIMENT] },
  remittance_step_back_clicked: { required: [...BASE, 'previous_step', 'time_in_step_ms'], optional: [] },
  remittance_step_retried: { required: [...BASE, 'retry_count', 'error_code'], optional: ['remittance_id', 'payment_method'] },
  remittance_payment_method_changed: { required: [...BASE, 'payment_method', 'previous_payment_method'], optional: [] },
  remittance_payment_validation_failed: { required: [...BASE, 'payment_method', 'error_code', 'error_category'], optional: ['amount_band'] },
  remittance_insufficient_balance_shown: { required: [...BASE, 'payment_method', 'error_code', 'error_category', 'amount_band'], optional: ['quote_id'] },
  remittance_review_edited: { required: [...BASE, 'edited_section'], optional: ['quote_id'] },
  remittance_continue_later_clicked: { required: [...BASE, 'abandonment_step', 'time_in_step_ms'], optional: ['quote_id', 'send_amount_usd', 'amount_band'] },
} as const satisfies Record<string, EventSchema>;

export type RemittanceEventName = keyof typeof REMITTANCE_EVENT_SCHEMA;

export const REMITTANCE_EVENT_NAMES = Object.keys(REMITTANCE_EVENT_SCHEMA) as RemittanceEventName[];
