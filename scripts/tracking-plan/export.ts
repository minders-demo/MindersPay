/**
 * Exporta el tracking plan consolidado de Minders Pay:
 *   - tracking-plan/minders_pay_tracking_plan.json  (estructurado, para gobierno / revisión)
 *   - tracking-plan/remittances_events.csv            (un evento por fila)
 *   - tracking-plan/remittances_event_properties.csv  (matriz evento × propiedad)
 *   - AMPLITUDE_TRACKING_PLAN.md                      (documento legible)
 *
 * Fuente: src/remittances/trackingPlan.ts (la misma matriz que filtra la app)
 * + scripts/tracking-plan/metadata.ts (descripciones y reglas).
 *
 * Uso: npm run tracking-plan:export
 *
 * Nota: estos archivos NO están en el formato de importación de Amplitude Data;
 * ver la sección "Incorporación a Amplitude Data" del documento generado.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PROPERTIES, REMITTANCE_EVENT_SCHEMA } from '../../src/remittances/trackingPlan';
import { computeQuote } from '../../src/remittances/pricing';
import { COMMON_PROPERTIES, EXISTING_EVENT_DOCS, REMITTANCE_EVENT_DOCS, USER_PROPERTIES } from './metadata';

const root = resolve(import.meta.dirname, '../..');
const outDir = resolve(root, 'tracking-plan');
mkdirSync(outDir, { recursive: true });

// ─── Valores de ejemplo para los payloads ───────────────────────────────────
const q = computeQuote({ origin: 'CL', destination: 'CO', sendAmount: 100000, isFirstRemittance: true, incentiveId: 'first_send_free', now: Date.UTC(2026, 11, 10, 15), idFactory: (p) => `${p}_7f3c2a91-demo` }).quote!;
const SAMPLE: Record<string, unknown> = {
  remittance_flow_id: 'rmtflow_1b6e0c4d-demo', quote_id: q.quoteId, remittance_id: 'rmt_9a41e2f0-demo', source_remittance_id: 'rmt_51c0aa3e-demo',
  product_type: 'international_remittance', entry_point: 'dashboard_quick_action', step_name: 'calculator', step_number: 1,
  is_first_remittance: true, remittance_sequence: 1, is_repeat: false, is_simulated: true, data_source: 'web_app',
  origin_country: 'CL', destination_country: 'CO', corridor: 'CL_CO', source_currency: 'CLP', destination_currency: 'COP', market: 'chile_outbound',
  previous_corridor: 'CL_PE', corridor_change_field: 'destination',
  send_amount: q.sendAmount, receive_amount: q.receiveAmount, exchange_rate: q.exchangeRate, reference_exchange_rate: q.referenceExchangeRate,
  fx_markup_percentage: q.fxMarkupPct, fee_amount: q.feeAmount, fee_percentage: q.feePct, discount_amount: q.discountAmount, total_payable: q.totalPayable,
  send_amount_usd: q.sendAmountUsd, fee_amount_usd: q.feeAmountUsd, incentive_cost_usd: q.incentiveCostUsd, gross_revenue_usd: q.grossRevenueUsd,
  net_revenue_usd: q.netRevenueUsd, pricing_version: q.pricingVersion, amount_band: q.amountBand, value_stage: 'quoted',
  amount_change_direction: 'increase', recalculation_reason: 'amount_changed', quote_ttl_seconds: 600,
  incentive_available: true, incentive_applied: true, incentive_type: 'first_remittance_fee_waiver', incentive_id: 'first_send_free', incentive_eligibility: 'eligible',
  error_code: 'invalid_length', error_field: 'account_number', error_category: 'validation', failure_reason: 'payout_partner_timeout', cancel_reason: 'user_cancelled',
  retry_count: 0, quote_recalculation_count: 1, corridor_change_count: 0, amount_change_count: 1, time_in_step_ms: 18450, time_to_confirm_ms: 96210,
  abandonment_step: 'payment_method', previous_step: 'beneficiary', help_topic: 'fees', edited_section: 'amount', previous_payment_method: 'card',
  institution_id: 'co_banco_valle', previous_institution_id: 'co_banco_andino', delivery_options_count: 3,
  beneficiary_type: 'saved_beneficiary', delivery_method: 'bank_deposit', payment_method: 'minders_balance', estimated_delivery_minutes: 30,
  transaction_status: 'completed', kyc_status: 'approved', customer_type: 'existing_account', device_type: 'desktop', experience_version: 'remittances_v1',
  pricing_experiment_variant: 'treatment', pricing_variant_source: 'experiment',
};

const EVENT_SAMPLE_OVERRIDES: Record<string, Record<string, unknown>> = {
  remittance_confirmed: { transaction_status: 'confirmed', value_stage: 'confirmed', step_name: 'review', step_number: 5 },
  remittance_completed: { transaction_status: 'completed', value_stage: 'realized', step_name: 'result', step_number: 7 },
  remittance_pending: { transaction_status: 'pending', value_stage: 'confirmed', step_name: 'result', step_number: 7, payment_method: 'bank_transfer' },
  remittance_failed: { transaction_status: 'failed', error_code: 'payout_partner_unavailable', error_category: 'processing', step_name: 'processing', step_number: 6 },
  remittance_processing_started: { transaction_status: 'processing', step_name: 'processing', step_number: 6 },
  remittance_cancelled: { transaction_status: 'cancelled', step_name: 'payment_method', step_number: 4 },
  remittance_limit_error_shown: { error_code: 'below_minimum', error_category: 'limit' },
  remittance_incentive_rejected: { incentive_eligibility: 'below_minimum', error_code: 'incentive_below_minimum', error_category: 'incentive' },
  remittance_payment_validation_failed: { payment_method: 'card', error_code: 'card_declined', error_category: 'payment', step_name: 'payment_method', step_number: 4 },
  remittance_insufficient_balance_shown: { error_code: 'insufficient_balance', error_category: 'balance', step_name: 'payment_method', step_number: 4 },
  remittance_step_retried: { error_code: 'payout_partner_unavailable', retry_count: 1, step_name: 'processing', step_number: 6 },
  remittance_payment_method_changed: { payment_method: 'minders_balance', previous_payment_method: 'card', step_name: 'payment_method', step_number: 4 },
};

function samplePayload(event: string) {
  const schema = REMITTANCE_EVENT_SCHEMA[event as keyof typeof REMITTANCE_EVENT_SCHEMA];
  const out: Record<string, unknown> = {};
  for (const k of [...schema.required, ...schema.optional]) {
    const override = EVENT_SAMPLE_OVERRIDES[event]?.[k];
    out[k] = override ?? SAMPLE[k];
  }
  return out;
}

// ─── JSON ────────────────────────────────────────────────────────────────────
const remittanceEvents = Object.entries(REMITTANCE_EVENT_SCHEMA).map(([name, schema]) => {
  const doc = REMITTANCE_EVENT_DOCS[name];
  if (!doc) throw new Error(`Falta documentación para ${name}`);
  return {
    event_name: name,
    display_name: doc.display,
    category: doc.category,
    status: 'active',
    description: doc.description,
    trigger: doc.trigger,
    screen: doc.screen,
    required_properties: schema.required,
    optional_properties: schema.optional,
    business_question: doc.question,
    use_cases: doc.useCases,
    deduplication_rule: doc.dedupe,
    source: doc.source,
    privacy: doc.privacy,
    sent_to_braze: Boolean(doc.braze),
    example_payload: samplePayload(name),
  };
});

const existingEvents = Object.entries(EXISTING_EVENT_DOCS).map(([name, doc]) => ({
  event_name: name,
  category: doc.category,
  status: doc.status ?? 'active',
  trigger: doc.trigger,
  screen: doc.screen,
  properties: doc.properties,
  changes_in_this_release: doc.changes ?? null,
  sent_to_braze: Boolean(doc.braze),
}));

const plan = {
  name: 'Minders Pay — Tracking plan consolidado',
  schema_version: '1.0.0',
  naming_convention: 'snake_case (eventos y propiedades). Los candidatos de Crédito/Inversión conservan su nombre histórico.',
  common_properties: COMMON_PROPERTIES,
  events: { existing: existingEvents, international_remittances: remittanceEvents },
  properties: Object.entries(PROPERTIES).map(([name, p]) => ({ property_name: name, type: p.type, category: p.category, description: p.description, allowed_values: p.allowed ?? null, unit: p.unit ?? null, high_cardinality: Boolean(p.highCardinality) })),
  user_properties: USER_PROPERTIES,
  note: 'Formato propio para revisión y gobierno. No es el formato de importación de Amplitude Data.',
};
writeFileSync(resolve(outDir, 'minders_pay_tracking_plan.json'), JSON.stringify(plan, null, 2) + '\n');

// ─── CSV ─────────────────────────────────────────────────────────────────────
const csv = (rows: unknown[][]) => rows.map((r) => r.map((c) => {
  const v = c === null || c === undefined ? '' : Array.isArray(c) ? c.join('|') : String(c);
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}).join(',')).join('\n') + '\n';

writeFileSync(resolve(outDir, 'remittances_events.csv'), csv([
  ['event_name', 'display_name', 'category', 'description', 'trigger', 'screen', 'required_properties', 'optional_properties', 'business_question', 'use_cases', 'deduplication_rule', 'source', 'privacy', 'sent_to_braze'],
  ...remittanceEvents.map((e) => [e.event_name, e.display_name, e.category, e.description, e.trigger, e.screen, e.required_properties, e.optional_properties, e.business_question, e.use_cases, e.deduplication_rule, e.source, e.privacy, e.sent_to_braze]),
]));

const matrixRows: unknown[][] = [['event_name', 'property_name', 'requirement', 'type', 'allowed_values', 'description']];
for (const [event, schema] of Object.entries(REMITTANCE_EVENT_SCHEMA)) {
  const req = new Set<string>(schema.required);
  for (const p of [...schema.required, ...schema.optional]) {
    const def = PROPERTIES[p];
    matrixRows.push([event, p, req.has(p) ? 'required' : 'optional', def.type, def.allowed ?? '', def.description]);
  }
}
writeFileSync(resolve(outDir, 'remittances_event_properties.csv'), csv(matrixRows));

// ─── Markdown ────────────────────────────────────────────────────────────────
const md: string[] = [];
const code = (s: string) => `\`${s}\``;
md.push('# Minders Pay · Tracking plan de Amplitude (consolidado)');
md.push('');
md.push('> Documento **generado** con `npm run tracking-plan:export` a partir de `src/remittances/trackingPlan.ts` (la misma matriz que filtra los eventos en la app) y `scripts/tracking-plan/metadata.ts`. No editar a mano: editar las fuentes y regenerar.');
md.push('');
md.push('Versiones estructuradas: [`tracking-plan/minders_pay_tracking_plan.json`](tracking-plan/minders_pay_tracking_plan.json) · [`remittances_events.csv`](tracking-plan/remittances_events.csv) · [`remittances_event_properties.csv`](tracking-plan/remittances_event_properties.csv).');
md.push('');
md.push('## 1. Reglas generales');
md.push('');
md.push('- Nomenclatura `snake_case` para eventos y propiedades (los candidatos de Crédito/Inversión conservan su nombre histórico).');
md.push('- Barrera central: `safeTrack()` en `src/utils/amplitude.ts` descarta todo evento fuera del catálogo aprobado. Los eventos de remesas además se filtran contra la matriz evento × propiedad (lo que no está declarado no sale) y se advierte en consola si falta una propiedad requerida.');
md.push('- Sin Autocapture, sin Remote Config; Session Replay y Guides & Surveys sin cambios de configuración global.');
md.push('- Sin PII: nunca nombres, teléfonos, emails, documentos, números de cuenta, códigos promocionales tecleados ni texto libre.');
md.push('- **Decisión explícita (remesas):** a diferencia de transferencias (que envían solo bandas), los eventos de remesas incluyen montos (`send_amount`, `fee_amount`, revenue en USD). Son valores de la operación, no identifican personas y son imprescindibles para Pricing y Revenue Analysis. También se envía `amount_band` para segmentar.');
md.push('- Identificadores de alta cardinalidad (`remittance_flow_id`, `quote_id`, `remittance_id`, `source_remittance_id`) son para trazabilidad y para *holding constant* en funnels por intento; no usarlos como segmentación por defecto.');
md.push('');
md.push('### Propiedades comunes (agregadas por la Tracking Layer a todos los eventos)');
md.push('');
md.push('| Propiedad | Tipo | Descripción |');
md.push('|---|---|---|');
COMMON_PROPERTIES.forEach((p) => md.push(`| ${code(p.name)} | ${p.type} | ${p.description} |`));
md.push('');
md.push('## 2. Eventos existentes (taxonomía preservada)');
md.push('');
md.push('| Evento | Categoría | Estado | Trigger | Pantalla | Braze | Cambios en esta versión |');
md.push('|---|---|---|---|---|---|---|');
existingEvents.forEach((e) => md.push(`| ${code(e.event_name)} | ${e.category} | ${e.status} | ${e.trigger} | ${e.screen} | ${e.sent_to_braze ? 'Sí' : '—'} | ${e.changes_in_this_release ?? '—'} |`));
md.push('');
md.push('### Hitos de onboarding y KYC');
md.push('');
md.push('| Hito | Cómo se mide |');
md.push('|---|---|');
md.push('| Cuenta creada | `phone_submitted` (se asigna `user_id`) · user property `account_created_at` ($setOnce). |');
md.push('| KYC iniciado | `kyc_document_viewed` · user property `kyc_status = pending`. |');
md.push('| KYC completado | `kyc_validation_result` (cualquier `status`). |');
md.push('| KYC aprobado | `kyc_validation_result` con `status = approved` · `kyc_approved_at` ($setOnce). Incluye aprobaciones tras revisión manual (`reason = manual_review_approved`). |');
md.push('| Primer envío internacional | `remittance_completed` con `is_first_remittance = true` (o `remittance_sequence = 1`). Distinto de `first_transaction_completed`, que **no** se emite para remesas. |');
md.push('');
md.push('## 3. Envíos internacionales — catálogo de eventos');
md.push('');
md.push('| Evento | Display name | Categoría | Pregunta de negocio | Braze |');
md.push('|---|---|---|---|---|');
remittanceEvents.forEach((e) => md.push(`| ${code(e.event_name)} | ${e.display_name} | ${e.category} | ${e.business_question} | ${e.sent_to_braze ? 'Sí' : '—'} |`));
md.push('');
md.push('## 4. Detalle por evento');
md.push('');
for (const e of remittanceEvents) {
  md.push(`### ${code(e.event_name)}`);
  md.push('');
  md.push(`**Display name:** ${e.display_name} · **Categoría:** ${e.category} · **Origen:** ${e.source}`);
  md.push('');
  md.push(`- **Descripción:** ${e.description}`);
  md.push(`- **Trigger exacto:** ${e.trigger}`);
  md.push(`- **Pantalla:** ${e.screen}`);
  md.push(`- **Pregunta de negocio:** ${e.business_question}`);
  md.push(`- **Casos de uso:** ${e.use_cases.join(', ')}`);
  md.push(`- **Deduplicación:** ${e.deduplication_rule}`);
  md.push(`- **Privacidad:** ${e.privacy}`);
  md.push(`- **Braze:** ${e.sent_to_braze ? 'Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)' : 'No'}`);
  md.push('');
  md.push('| Propiedad | Requerida | Tipo | Valores permitidos |');
  md.push('|---|---|---|---|');
  const req = new Set<string>(e.required_properties);
  [...e.required_properties, ...e.optional_properties].forEach((p) => {
    const def = PROPERTIES[p];
    md.push(`| ${code(p)} | ${req.has(p) ? 'Sí' : 'Opcional'} | ${def.type} | ${def.allowed ? def.allowed.map(String).join(', ') : '—'} |`);
  });
  md.push('');
  md.push('<details><summary>Ejemplo de payload</summary>');
  md.push('');
  md.push('```json');
  md.push(JSON.stringify(e.example_payload, null, 2));
  md.push('```');
  md.push('');
  md.push('</details>');
  md.push('');
}
md.push('## 5. Diccionario de propiedades de remesas');
md.push('');
md.push('| Propiedad | Tipo | Categoría | Unidad | Valores permitidos | Descripción |');
md.push('|---|---|---|---|---|---|');
Object.entries(PROPERTIES).forEach(([name, p]) => md.push(`| ${code(name)}${p.highCardinality ? ' ⚑' : ''} | ${p.type} | ${p.category} | ${p.unit ?? '—'} | ${p.allowed ? p.allowed.map(String).join(', ') : '—'} | ${p.description} |`));
md.push('');
md.push('⚑ Alta cardinalidad: trazabilidad y correlación, no segmentación por defecto.');
md.push('');
md.push('### Valores cotizados, confirmados y realizados');
md.push('');
md.push('`value_stage` distingue el momento de los montos: `quoted` (calculadora, recálculos, confirmación visible, started), `confirmed` (`remittance_confirmed`, `remittance_pending`) y `realized` (`remittance_completed`). **Solo `realized` representa revenue realizado.**');
md.push('');
md.push('### Fórmulas (moneda y momento de cálculo)');
md.push('');
md.push('Todas se calculan en el cliente al cotizar (`src/remittances/pricing.ts`) y se congelan en el `quote_id`; el evento informa los valores de la cotización vigente en ese momento.');
md.push('');
md.push('| Propiedad | Fórmula | Moneda |');
md.push('|---|---|---|');
md.push('| `reference_exchange_rate` | unitsPerUsd(destino) ÷ unitsPerUsd(origen) | destino por 1 origen |');
md.push('| `exchange_rate` | reference × (1 − fx_markup_percentage/100) | destino por 1 origen |');
md.push('| `fee_amount` | fija corredor + fija método de entrega + send × (fee% corredor + recargo% método de pago) | origen |');
md.push('| `discount_amount` | min(fee × descuento%, tope USD × unitsPerUsd(origen)) | origen |');
md.push('| `total_payable` | send + fee − discount | origen |');
md.push('| `receive_amount` | floor(send × exchange_rate) a la precisión de destino | destino |');
md.push('| `send_amount_usd` | send ÷ unitsPerUsd(origen) | USD (principal, **no es revenue**) |');
md.push('| `fee_amount_usd` | fee ÷ unitsPerUsd(origen) | USD |');
md.push('| `gross_revenue_usd` | fee_amount_usd + send_amount_usd × fx_markup_percentage/100 | USD |');
md.push('| `incentive_cost_usd` | discount ÷ unitsPerUsd(origen) | USD |');
md.push('| `net_revenue_usd` | gross − incentive_cost − total_payable_usd × costo de procesamiento% del método de pago | USD |');
md.push('');
md.push('Normalización a USD: siempre con el tipo de referencia de la moneda de origen de la tabla `pricing_version` vigente; half-up a 2 decimales.');
md.push('');
md.push('## 6. User properties');
md.push('');
md.push('| Propiedad | Tipo | Operación | Cuándo | Fuente |');
md.push('|---|---|---|---|---|');
USER_PROPERTIES.forEach((u) => md.push(`| ${code(u.name)} | ${u.type} | ${u.op} | ${u.when} | ${u.source} |`));
md.push('');
md.push('Los acumulados se actualizan **solo** tras `remittance_completed` y con la guarda de idempotencia `completed:<remittance_id>`, por lo que recargar o volver a la pantalla no los incrementa. La secuencia de remesas persiste entre sesiones en `localStorage` (simulación: no es fuente de verdad transaccional).');
md.push('');
md.push('## 7. Experimentación');
md.push('');
md.push('| Elemento | Valor |');
md.push('|---|---|');
md.push('| Flag | `remittance_pricing_transparency` (instancia propia del SDK, independiente de `feature_quick-transfer`) |');
md.push('| Exposición | `$exposure` (`flag_key`, `variant`) al mostrarse la calculadora con la variante; 1 vez por `remittance_flow_id` en la sesión |');
md.push('| Propiedades de evento | `pricing_experiment_variant`, `pricing_variant_source` (`experiment` · `fallback` · `qa_override`) |');
md.push('| Exclusiones | `fallback` y `qa_override` nunca registran `$exposure` |');
md.push('');
md.push('## 8. Incorporación a Amplitude Data');
md.push('');
md.push('El JSON y los CSV de `tracking-plan/` están en un formato propio para revisión y gobierno; **no se verificó que puedan importarse directamente en Amplitude Data**. Para planificar los eventos en Amplitude Data, usar la creación manual o el flujo de importación que el proyecto tenga habilitado, tomando estos archivos como fuente (nombre, descripción, categoría, propiedades, tipos y valores permitidos).');
md.push('');
writeFileSync(resolve(root, 'AMPLITUDE_TRACKING_PLAN.md'), md.join('\n'));

console.log(`✔ ${remittanceEvents.length} eventos de remesas + ${existingEvents.length} existentes → tracking-plan/ y AMPLITUDE_TRACKING_PLAN.md`);
