# Minders Pay · Tracking plan de Amplitude (consolidado)

> Documento **generado** con `npm run tracking-plan:export` a partir de `src/remittances/trackingPlan.ts` (la misma matriz que filtra los eventos en la app) y `scripts/tracking-plan/metadata.ts`. No editar a mano: editar las fuentes y regenerar.

Versiones estructuradas: [`tracking-plan/minders_pay_tracking_plan.json`](tracking-plan/minders_pay_tracking_plan.json) · [`remittances_events.csv`](tracking-plan/remittances_events.csv) · [`remittances_event_properties.csv`](tracking-plan/remittances_event_properties.csv).

## 1. Reglas generales

- Nomenclatura `snake_case` para eventos y propiedades (los candidatos de Crédito/Inversión conservan su nombre histórico).
- Barrera central: `safeTrack()` en `src/utils/amplitude.ts` descarta todo evento fuera del catálogo aprobado. Los eventos de remesas además se filtran contra la matriz evento × propiedad (lo que no está declarado no sale) y se advierte en consola si falta una propiedad requerida.
- Sin Autocapture, sin Remote Config; Session Replay y Guides & Surveys sin cambios de configuración global.
- Sin PII: nunca nombres, teléfonos, emails, documentos, números de cuenta, códigos promocionales tecleados ni texto libre.
- **Decisión explícita (remesas):** a diferencia de transferencias (que envían solo bandas), los eventos de remesas incluyen montos (`send_amount`, `fee_amount`, revenue en USD). Son valores de la operación, no identifican personas y son imprescindibles para Pricing y Revenue Analysis. También se envía `amount_band` para segmentar.
- Identificadores de alta cardinalidad (`remittance_flow_id`, `quote_id`, `remittance_id`, `source_remittance_id`) son para trazabilidad y para *holding constant* en funnels por intento; no usarlos como segmentación por defecto.

### Propiedades comunes (agregadas por la Tracking Layer a todos los eventos)

| Propiedad | Tipo | Descripción |
|---|---|---|
| `event_schema_version` | string | Versión del contrato de eventos (1.0.0). |
| `channel` | string | Canal (web). |
| `platform` | string | Plataforma (web). |
| `app_version` | string | Versión del build (VITE_APP_VERSION; por defecto package.json = 0.0.0). |
| `screen_name` | string | Ruta hash actual. |
| `synthetic_data` | boolean | true: ambiente de demostración (app y generador). |
| `session_id` | number | Session ID del SDK de Amplitude. |
| `user_journey_id` | string | Id persistente del navegador para correlación. |
| `utm_source / utm_medium / utm_campaign / utm_content` | string | Atribución de la sesión (si existe). |

## 2. Eventos existentes (taxonomía preservada)

| Evento | Categoría | Estado | Trigger | Pantalla | Braze | Cambios en esta versión |
|---|---|---|---|---|---|---|
| `onboarding_started` | Onboarding | active | Login → "Regístrate gratis" (y "Crear cuenta" desde la calculadora pública). | login | Sí | — |
| `login_submitted` | Acceso | active | Iniciar sesión / biometría. | login | — | — |
| `phone_submitted` | Onboarding · Cuenta creada | active | Celular válido enviado (se asigna user_id). Hito "cuenta creada". | register_phone | — | Aditivo: Identify $setOnce account_created_at. |
| `personal_data_submitted` | Onboarding | active | Formulario de datos personales. | register_data | — | — |
| `kyc_document_viewed` | KYC · KYC iniciado | active | Montaje de la captura de documento. Hito "KYC iniciado". | kyc_doc | — | Aditivo: Identify kyc_status=pending. |
| `kyc_document_uploaded` | KYC | active | Continuar con el documento. | kyc_doc | — | retry_count refleja reintentos reales (antes siempre 0). |
| `kyc_selfie_viewed` | KYC | active | Montaje de la selfie. | kyc_selfie | — | — |
| `kyc_selfie_uploaded` | KYC | active | Continuar con la selfie. | kyc_selfie | — | retry_count refleja reintentos reales. |
| `kyc_validation_started` | KYC | active | Montaje de la validación. | kyc_review | — | — |
| `kyc_validation_result` | KYC · KYC completado/aprobado | active | Resultado de la validación (aprobado, rechazado, revisión manual). Hitos "KYC completado" (cualquier resultado) y "KYC aprobado" (status=approved). | kyc_review · remittance_beneficiary (resolución de revisión manual) | Sí | Aditivo: retry_count real; reason=identity_not_verified / manual_review_approved; Identify $setOnce kyc_approved_at. Ahora también se envía a Braze. |
| `kyc_error_shown` | KYC · Fricción | active | Error controlado de documento, selfie o validación (escenarios QA). | kyc_doc · kyc_selfie · kyc_review | — | Aditivo: parámetro de etapa (document/selfie/validation). Sin cambios para la etapa validation. |
| `kyc_help_opened` | KYC · Fricción | active | NUEVO (aditivo). "Ayuda" en un error de KYC. | kyc_doc · kyc_selfie · kyc_review | — | — |
| `pin_created` | Onboarding | active | Confirmar PIN. | pin_create | — | — |
| `onboarding_completed` | Onboarding | active | Montaje de la bienvenida. | welcome | Sí | — |
| `onboarding_cta_clicked` | Onboarding | active | "Ir a mi cuenta" (retoma el envío al exterior si venía de la calculadora). | welcome | — | — |
| `activation_started` | Activación | active | Montaje del dashboard. | dashboard | Sí | — |
| `transfer_started` | Transferencias | active | Montaje de Transferir (no al volver a editar). | transfer | Sí | — |
| `transfer_recipient_filled` | Transferencias | active | Primer destinatario elegido o escrito. | transfer | Sí | — |
| `transfer_confirmed` | Transferencias | active | "Confirmar y enviar". | transfer_confirm | Sí | — |
| `transfer_cancelled` | Transferencias | active | "Continuar más tarde" o salida del flujo. | transfer · transfer_confirm | Sí | — |
| `transfer_failed` | Transferencias | active | API disponible; hoy no se dispara desde la UI. | — | — | — |
| `first_transaction_completed` | Activación | active | Éxito de transferencia, pago de servicio o recarga. NO se emite para remesas (el primer envío internacional se mide con remittance_completed + is_first_remittance). | operation_success | Sí | — |
| `pay_service_started` | Pagos de servicios | active | Inicio del pago de servicios. | pay_services | — | — |
| `pay_service_completed` | Pagos de servicios | active | Pago completado. | operation_success | — | — |
| `Credit Simulation Started` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Simulation Completed` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Application Started` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Application Submitted` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Application Approved` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Application Rejected` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Credit Disbursed` | Crédito (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Hub Viewed` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Product Viewed` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Account Opening Started` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Account Opened` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Simulation Started` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Simulation Completed` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Purchase Started` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Purchase Completed` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |
| `Investment Purchase Failed` | Inversión (candidato) | candidate_inactive | API canónica, no conectada. | — | — | — |

### Hitos de onboarding y KYC

| Hito | Cómo se mide |
|---|---|
| Cuenta creada | `phone_submitted` (se asigna `user_id`) · user property `account_created_at` ($setOnce). |
| KYC iniciado | `kyc_document_viewed` · user property `kyc_status = pending`. |
| KYC completado | `kyc_validation_result` (cualquier `status`). |
| KYC aprobado | `kyc_validation_result` con `status = approved` · `kyc_approved_at` ($setOnce). Incluye aprobaciones tras revisión manual (`reason = manual_review_approved`). |
| Primer envío internacional | `remittance_completed` con `is_first_remittance = true` (o `remittance_sequence = 1`). Distinto de `first_transaction_completed`, que **no** se emite para remesas. |

## 3. Envíos internacionales — catálogo de eventos

| Evento | Display name | Categoría | Pregunta de negocio | Braze |
|---|---|---|---|---|
| `remittance_calculator_viewed` | Remittance Calculator Viewed | Remesas · Funnel | ¿Cuántos usuarios llegan a cotizar y desde qué punto de entrada? | — |
| `remittance_quote_generated` | Remittance Quote Generated | Remesas · Funnel | ¿Cuántos intentos obtienen un precio válido? | — |
| `remittance_started` | Remittance Started | Remesas · Funnel | ¿Qué proporción de cotizaciones se convierte en intención de envío? | Sí |
| `remittance_beneficiary_completed` | Remittance Beneficiary Completed | Remesas · Funnel | ¿Cuánta fricción genera el paso de beneficiario (nuevo vs. guardado)? | — |
| `remittance_delivery_method_selected` | Remittance Delivery Method Selected | Remesas · Funnel | ¿Qué métodos de entrega prefieren por corredor? | — |
| `remittance_payment_method_selected` | Remittance Payment Method Selected | Remesas · Funnel | ¿Con qué método pagan y cuánto cuesta cada uno? | — |
| `remittance_review_viewed` | Remittance Review Viewed | Remesas · Funnel | ¿Cuántos llegan a ver el total final? | — |
| `remittance_confirmed` | Remittance Confirmed | Remesas · Funnel | ¿Cuántos confirman y con qué valores confirmados? | — |
| `remittance_processing_started` | Remittance Processing Started | Remesas · Operación | ¿Cuántas operaciones entran a procesamiento? | — |
| `remittance_completed` | Remittance Completed | Remesas · Funnel | ¿Cuántas remesas se completan, con qué revenue realizado, y cuál es la primera de cada usuario? | Sí |
| `remittance_pending` | Remittance Pending | Remesas · Operación | ¿Cuántas operaciones esperan fondos y cuántas se completan después? | — |
| `remittance_failed` | Remittance Failed | Remesas · Operación | ¿Qué fallas transaccionales ocurren y en qué corredores/versiones? | — |
| `remittance_cancelled` | Remittance Cancelled | Remesas · Abandono explícito | ¿En qué paso abandonan explícitamente? | Sí |
| `remittance_resumed` | Remittance Resumed | Remesas · Recuperación | ¿Cuántos intentos pausados se recuperan? | — |
| `remittance_repeat_selected` | Remittance Repeat Selected | Remesas · Recurrencia | ¿Cuánto se usa repetir envío y cuánto acelera la segunda remesa? | — |
| `remittance_corridor_changed` | Remittance Corridor Changed | Remesas · Comportamiento | ¿Los usuarios que comparan corredores convierten menos? | — |
| `remittance_amount_changed` | Remittance Amount Changed | Remesas · Comportamiento | ¿La sensibilidad al precio se refleja en cambios de monto? | — |
| `remittance_quote_recalculated` | Remittance Quote Recalculated | Remesas · Pricing | ¿Cuántas veces se recotiza antes de convertir? | — |
| `remittance_fee_details_viewed` | Remittance Fee Details Viewed | Remesas · Comportamiento | ¿Consultar las comisiones se asocia con convertir o abandonar? | — |
| `remittance_exchange_rate_details_viewed` | Remittance Exchange Rate Details Viewed | Remesas · Comportamiento | ¿La transparencia del FX influye en la conversión? | — |
| `remittance_delivery_options_viewed` | Remittance Delivery Options Viewed | Remesas · Comportamiento | ¿Los usuarios comparan tiempos de entrega? | — |
| `remittance_limit_error_shown` | Remittance Limit Error Shown | Remesas · Fricción | ¿Qué tan seguido los límites bloquean envíos? | — |
| `remittance_quote_expired` | Remittance Quote Expired | Remesas · Pricing | ¿Las demoras hacen vencer las cotizaciones? | — |
| `remittance_incentive_viewed` | Remittance Incentive Viewed | Remesas · Incentivos | ¿Cuántos usuarios ven el incentivo? | — |
| `remittance_incentive_applied` | Remittance Incentive Applied | Remesas · Incentivos | ¿Cuánto cuesta el incentivo y convierte más quien lo aplica? | Sí |
| `remittance_incentive_rejected` | Remittance Incentive Rejected | Remesas · Incentivos | ¿Por qué no se aplican los incentivos? | — |
| `remittance_saved_beneficiary_selected` | Remittance Saved Beneficiary Selected | Remesas · Beneficiarios | ¿Los beneficiarios guardados aceleran la conversión? | — |
| `remittance_new_beneficiary_started` | Remittance New Beneficiary Started | Remesas · Beneficiarios | ¿Cuántos deben registrar beneficiario nuevo? | — |
| `remittance_beneficiary_validation_failed` | Remittance Beneficiary Validation Failed | Remesas · Fricción | ¿Qué campos generan más errores? | — |
| `remittance_beneficiary_saved` | Remittance Beneficiary Saved | Remesas · Beneficiarios | ¿Cuántos guardan beneficiarios? | — |
| `remittance_bank_changed` | Remittance Bank Changed | Remesas · Beneficiarios | ¿Dudas sobre la institución de destino? | — |
| `remittance_help_opened` | Remittance Help Opened | Remesas · Fricción | ¿Dónde se necesita ayuda? | — |
| `remittance_step_back_clicked` | Remittance Step Back Clicked | Remesas · Fricción | ¿En qué pasos dudan los usuarios? | — |
| `remittance_step_retried` | Remittance Step Retried | Remesas · Recuperación | ¿Los reintentos recuperan la conversión? | — |
| `remittance_payment_method_changed` | Remittance Payment Method Changed | Remesas · Fricción | ¿Qué métodos se abandonan y por cuáles? | — |
| `remittance_payment_validation_failed` | Remittance Payment Validation Failed | Remesas · Fricción | ¿Cuánto abandono generan los rechazos de pago? | — |
| `remittance_insufficient_balance_shown` | Remittance Insufficient Balance Shown | Remesas · Fricción | ¿Cuántos envíos frena el saldo y se recuperan con otro método o una recarga? | — |
| `remittance_review_edited` | Remittance Review Edited | Remesas · Fricción | ¿Qué se corrige a último momento? | — |
| `remittance_continue_later_clicked` | Remittance Continue Later Clicked | Remesas · Abandono explícito | ¿Cuántos pausan y cuántos retoman? | Sí |

## 4. Detalle por evento

### `remittance_calculator_viewed`

**Display name:** Remittance Calculator Viewed · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El usuario ve la calculadora de envíos al exterior.
- **Trigger exacto:** Al montar la calculadora, después de resolver la variante de pricing (máx. 3 s).
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Cuántos usuarios llegan a cotizar y desde qué punto de entrada?
- **Casos de uso:** Funnel de calculadora, Product Adoption, Experimentation (denominador)
- **Deduplicación:** Ventana de 1 s por flow_id (re-render / StrictMode). Un regreso a la calculadora vuelve a contar como vista.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |
| `incentive_available` | Opcional | boolean | — |
| `previous_step` | Opcional | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `is_repeat` | Opcional | boolean | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment",
  "incentive_available": true,
  "previous_step": "beneficiary",
  "is_repeat": false
}
```

</details>

### `remittance_quote_generated`

**Display name:** Remittance Quote Generated · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Primera cotización válida del intento.
- **Trigger exacto:** Primera cotización válida calculada en el intento (monto por defecto o ingresado).
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Cuántos intentos obtienen un precio válido?
- **Casos de uso:** Funnel de calculadora, Pricing Analysis
- **Deduplicación:** Una vez por intento (flag quoteGenerated) y por quote_id.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |
| `is_repeat` | Opcional | boolean | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "quoted",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment",
  "is_repeat": false
}
```

</details>

### `remittance_started`

**Display name:** Remittance Started · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El usuario decide continuar con el envío.
- **Trigger exacto:** Clic en "Continuar" de la calculadora la primera vez del intento (también sin sesión).
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Qué proporción de cotizaciones se convierte en intención de envío?
- **Casos de uso:** Funnel de calculadora, Conversion Drivers, Braze: recuperación de abandono
- **Deduplicación:** Una vez por intento (flag started).
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `quote_recalculation_count` | Sí | number | — |
| `corridor_change_count` | Sí | number | — |
| `amount_change_count` | Sí | number | — |
| `retry_count` | Sí | number | — |
| `time_in_step_ms` | Sí | number | — |
| `is_repeat` | Sí | boolean | — |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "quoted",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "quote_recalculation_count": 1,
  "corridor_change_count": 0,
  "amount_change_count": 1,
  "retry_count": 0,
  "time_in_step_ms": 18450,
  "is_repeat": false,
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_beneficiary_completed`

**Display name:** Remittance Beneficiary Completed · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Beneficiario válido confirmado.
- **Trigger exacto:** Continuar con un beneficiario guardado seleccionado o enviar el formulario de beneficiario nuevo sin errores.
- **Pantalla:** remittance_beneficiary
- **Pregunta de negocio:** ¿Cuánta fricción genera el paso de beneficiario (nuevo vs. guardado)?
- **Casos de uso:** Funnel, Conversion Drivers
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Solo beneficiary_type; nunca nombre ni cuenta.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `time_in_step_ms` | Sí | number | — |
| `delivery_method` | Opcional | string | bank_deposit, wallet, cash_pickup |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "beneficiary_type": "saved_beneficiary",
  "time_in_step_ms": 18450,
  "delivery_method": "bank_deposit",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_delivery_method_selected`

**Display name:** Remittance Delivery Method Selected · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Método de entrega confirmado.
- **Trigger exacto:** Clic en "Continuar" del paso de entrega.
- **Pantalla:** remittance_delivery
- **Pregunta de negocio:** ¿Qué métodos de entrega prefieren por corredor?
- **Casos de uso:** Funnel, Revenue Analysis
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `estimated_delivery_minutes` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `time_in_step_ms` | Sí | number | — |
| `delivery_options_count` | Sí | number | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "delivery_method": "bank_deposit",
  "estimated_delivery_minutes": 30,
  "fee_amount": 3790,
  "time_in_step_ms": 18450,
  "delivery_options_count": 3,
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_payment_method_selected`

**Display name:** Remittance Payment Method Selected · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Método de pago confirmado (pasó la validación).
- **Trigger exacto:** Clic en "Continuar" del paso de pago sin saldo insuficiente ni rechazo.
- **Pantalla:** remittance_payment
- **Pregunta de negocio:** ¿Con qué método pagan y cuánto cuesta cada uno?
- **Casos de uso:** Funnel, Revenue Analysis
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `total_payable` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `time_in_step_ms` | Sí | number | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "payment_method": "minders_balance",
  "total_payable": 100000,
  "fee_amount": 3790,
  "time_in_step_ms": 18450,
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_review_viewed`

**Display name:** Remittance Review Viewed · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Resumen de confirmación visible.
- **Trigger exacto:** Al montar la confirmación (tras renovar la cotización si venció).
- **Pantalla:** remittance_review
- **Pregunta de negocio:** ¿Cuántos llegan a ver el total final?
- **Casos de uso:** Funnel, Session Replay
- **Deduplicación:** Ventana de 1 s; cada regreso a la confirmación cuenta.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "quoted",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "beneficiary_type": "saved_beneficiary",
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_confirmed`

**Display name:** Remittance Confirmed · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El usuario confirmó la operación; se crea remittance_id.
- **Trigger exacto:** Clic en "Confirmar y enviar" (o "Reintentar" tras un fallo).
- **Pantalla:** remittance_review
- **Pregunta de negocio:** ¿Cuántos confirman y con qué valores confirmados?
- **Casos de uso:** Funnel, Experimentation, Revenue (confirmado)
- **Deduplicación:** Clave persistente confirmed:<remittance_id> + idempotencia del registro (flow_id:intento). Doble clic o recarga no duplican.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `quote_recalculation_count` | Sí | number | — |
| `corridor_change_count` | Sí | number | — |
| `amount_change_count` | Sí | number | — |
| `retry_count` | Sí | number | — |
| `remittance_id` | Sí | string | — |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `time_to_confirm_ms` | Sí | number | — |
| `is_repeat` | Sí | boolean | — |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "review",
  "step_number": 5,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "confirmed",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "quote_recalculation_count": 1,
  "corridor_change_count": 0,
  "amount_change_count": 1,
  "retry_count": 0,
  "remittance_id": "rmt_9a41e2f0-demo",
  "beneficiary_type": "saved_beneficiary",
  "transaction_status": "confirmed",
  "time_to_confirm_ms": 96210,
  "is_repeat": false,
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_processing_started`

**Display name:** Remittance Processing Started · **Categoría:** Remesas · Operación · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Comienza el procesamiento simulado.
- **Trigger exacto:** Pantalla de procesamiento con la remesa en estado processing.
- **Pantalla:** remittance_processing
- **Pregunta de negocio:** ¿Cuántas operaciones entran a procesamiento?
- **Casos de uso:** Monitoreo operativo
- **Deduplicación:** Clave persistente processing:<remittance_id>:<fin>. Una recarga no lo repite.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `remittance_id` | Sí | string | — |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "processing",
  "step_number": 6,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "remittance_id": "rmt_9a41e2f0-demo",
  "payment_method": "minders_balance",
  "delivery_method": "bank_deposit",
  "transaction_status": "processing",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_completed`

**Display name:** Remittance Completed · **Categoría:** Remesas · Funnel · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El procesamiento confirmó el éxito. Evento crítico de activación, retención y lifecycle.
- **Trigger exacto:** Fin del procesamiento simulado con resultado completed (o fondos recibidos de una transferencia pendiente).
- **Pantalla:** remittance_processing
- **Pregunta de negocio:** ¿Cuántas remesas se completan, con qué revenue realizado, y cuál es la primera de cada usuario?
- **Casos de uso:** Funnels, Retention, Lifecycle, Revenue Analysis, Experiment (métrica primaria), Braze
- **Deduplicación:** Clave persistente completed:<remittance_id>; la transición del ledger solo ocurre una vez. Actualiza user properties solo aquí.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `quote_recalculation_count` | Sí | number | — |
| `corridor_change_count` | Sí | number | — |
| `amount_change_count` | Sí | number | — |
| `retry_count` | Sí | number | — |
| `remittance_id` | Sí | string | — |
| `remittance_sequence` | Sí | number | — |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `time_to_confirm_ms` | Sí | number | — |
| `is_repeat` | Sí | boolean | — |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "result",
  "step_number": 7,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "realized",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "quote_recalculation_count": 1,
  "corridor_change_count": 0,
  "amount_change_count": 1,
  "retry_count": 0,
  "remittance_id": "rmt_9a41e2f0-demo",
  "remittance_sequence": 1,
  "beneficiary_type": "saved_beneficiary",
  "transaction_status": "completed",
  "time_to_confirm_ms": 96210,
  "is_repeat": false,
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_pending`

**Display name:** Remittance Pending · **Categoría:** Remesas · Operación · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Aditivo. La operación queda pendiente de fondeo (transferencia bancaria).
- **Trigger exacto:** Fin del procesamiento con pago por transferencia bancaria o escenario QA pending.
- **Pantalla:** remittance_processing
- **Pregunta de negocio:** ¿Cuántas operaciones esperan fondos y cuántas se completan después?
- **Casos de uso:** Funnel por método de pago
- **Deduplicación:** Clave persistente pending:<remittance_id>.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `remittance_id` | Sí | string | — |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "result",
  "step_number": 7,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "confirmed",
  "delivery_method": "bank_deposit",
  "payment_method": "bank_transfer",
  "estimated_delivery_minutes": 30,
  "remittance_id": "rmt_9a41e2f0-demo",
  "transaction_status": "pending",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_failed`

**Display name:** Remittance Failed · **Categoría:** Remesas · Operación · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** La operación falló (sin débito).
- **Trigger exacto:** Fin del procesamiento con resultado failed.
- **Pantalla:** remittance_processing
- **Pregunta de negocio:** ¿Qué fallas transaccionales ocurren y en qué corredores/versiones?
- **Casos de uso:** Guardrail del experimento, Root Cause Analysis
- **Deduplicación:** Clave persistente failed:<remittance_id>.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `remittance_id` | Sí | string | — |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `failure_reason` | Sí | string | payment_declined_by_issuer, payout_partner_timeout |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `retry_count` | Sí | number | — |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `send_amount_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "processing",
  "step_number": 6,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "remittance_id": "rmt_9a41e2f0-demo",
  "transaction_status": "failed",
  "failure_reason": "payout_partner_timeout",
  "error_code": "payout_partner_unavailable",
  "error_category": "processing",
  "retry_count": 0,
  "payment_method": "minders_balance",
  "delivery_method": "bank_deposit",
  "send_amount_usd": 105.82,
  "amount_band": "101_500",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_cancelled`

**Display name:** Remittance Cancelled · **Categoría:** Remesas · Abandono explícito · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Abandono EXPLÍCITO del intento.
- **Trigger exacto:** "Cancelar envío" confirmado (pasos 2–5 o tras un fallo) o "Empezar de nuevo" sobre un envío sin terminar.
- **Pantalla:** remittance_beneficiary … remittance_review
- **Pregunta de negocio:** ¿En qué paso abandonan explícitamente?
- **Casos de uso:** Funnel, Braze: recuperación
- **Deduplicación:** Ventana de 1 s. El abandono inferido NO genera eventos.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_recalculation_count` | Sí | number | — |
| `corridor_change_count` | Sí | number | — |
| `amount_change_count` | Sí | number | — |
| `retry_count` | Sí | number | — |
| `abandonment_step` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `cancel_reason` | Sí | string | user_cancelled, draft_discarded |
| `transaction_status` | Sí | string | confirmed, processing, completed, pending, failed, cancelled |
| `time_in_step_ms` | Sí | number | — |
| `quote_id` | Opcional | string | — |
| `send_amount_usd` | Opcional | number | — |
| `amount_band` | Opcional | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "payment_method",
  "step_number": 4,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_recalculation_count": 1,
  "corridor_change_count": 0,
  "amount_change_count": 1,
  "retry_count": 0,
  "abandonment_step": "payment_method",
  "cancel_reason": "user_cancelled",
  "transaction_status": "cancelled",
  "time_in_step_ms": 18450,
  "quote_id": "quote_7f3c2a91-demo",
  "send_amount_usd": 105.82,
  "amount_band": "101_500",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_resumed`

**Display name:** Remittance Resumed · **Categoría:** Remesas · Recuperación · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Se retoma un intento guardado.
- **Trigger exacto:** "Retomar envío" en la calculadora cuando existe un intento iniciado sin terminar.
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Cuántos intentos pausados se recuperan?
- **Casos de uso:** Funnel de recuperación
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `previous_step` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `quote_id` | Opcional | string | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "previous_step": "beneficiary",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_repeat_selected`

**Display name:** Remittance Repeat Selected · **Categoría:** Remesas · Recurrencia · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Se elige repetir un envío anterior (crea un intento y una cotización nuevos).
- **Trigger exacto:** "Repetir" en historial, detalle o "Enviar de nuevo" en la pantalla de éxito.
- **Pantalla:** remittance_history · transaction_detail · operation_success
- **Pregunta de negocio:** ¿Cuánto se usa repetir envío y cuánto acelera la segunda remesa?
- **Casos de uso:** Retention, Conversion Drivers
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `source_remittance_id` | Sí | string | — |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "source_remittance_id": "rmt_51c0aa3e-demo",
  "beneficiary_type": "saved_beneficiary",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance"
}
```

</details>

### `remittance_corridor_changed`

**Display name:** Remittance Corridor Changed · **Categoría:** Remesas · Comportamiento · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Cambio de país de origen o destino.
- **Trigger exacto:** onChange de los selectores de país (solo si el corredor cambia).
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Los usuarios que comparan corredores convierten menos?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Por contador del intento.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `previous_corridor` | Sí | string | — |
| `corridor_change_field` | Sí | string | origin, destination |
| `corridor_change_count` | Sí | number | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "previous_corridor": "CL_PE",
  "corridor_change_field": "destination",
  "corridor_change_count": 0
}
```

</details>

### `remittance_amount_changed`

**Display name:** Remittance Amount Changed · **Categoría:** Remesas · Comportamiento · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Cambio relevante del monto.
- **Trigger exacto:** Debounce de 800 ms, blur o Enter; solo si el valor confirmado cambió. No por tecla.
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿La sensibilidad al precio se refleja en cambios de monto?
- **Casos de uso:** Conversion Drivers, Pricing Analysis
- **Deduplicación:** Por contador del intento; nunca por tecla.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `send_amount` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `amount_change_direction` | Sí | string | increase, decrease |
| `amount_change_count` | Sí | number | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "send_amount": 100000,
  "send_amount_usd": 105.82,
  "amount_band": "101_500",
  "amount_change_direction": "increase",
  "amount_change_count": 1
}
```

</details>

### `remittance_quote_recalculated`

**Display name:** Remittance Quote Recalculated · **Categoría:** Remesas · Pricing · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Recotización válida (nuevo quote_id).
- **Trigger exacto:** Cambio de monto, corredor, método de entrega/pago, incentivo o vencimiento.
- **Pantalla:** calculadora, entrega, pago, confirmación
- **Pregunta de negocio:** ¿Cuántas veces se recotiza antes de convertir?
- **Casos de uso:** Conversion Drivers, Pricing Analysis
- **Deduplicación:** Por quote_id.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `pricing_version` | Sí | string | — |
| `send_amount` | Sí | number | — |
| `receive_amount` | Sí | number | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `total_payable` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `fee_amount_usd` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `gross_revenue_usd` | Sí | number | — |
| `net_revenue_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `value_stage` | Sí | string | quoted, confirmed, realized |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `estimated_delivery_minutes` | Sí | number | — |
| `recalculation_reason` | Sí | string | amount_changed, corridor_changed, delivery_method_changed, payment_method_changed, incentive_changed, quote_expired, resumed |
| `quote_recalculation_count` | Sí | number | — |
| `incentive_available` | Opcional | boolean | — |
| `incentive_applied` | Opcional | boolean | — |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_version": "pricing_2026_12_v1",
  "send_amount": 100000,
  "receive_amount": 429003,
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "total_payable": 100000,
  "send_amount_usd": 105.82,
  "fee_amount_usd": 4.01,
  "incentive_cost_usd": 4.01,
  "gross_revenue_usd": 5.7,
  "net_revenue_usd": 1.69,
  "amount_band": "101_500",
  "value_stage": "quoted",
  "delivery_method": "bank_deposit",
  "payment_method": "minders_balance",
  "estimated_delivery_minutes": 30,
  "recalculation_reason": "amount_changed",
  "quote_recalculation_count": 1,
  "incentive_available": true,
  "incentive_applied": true,
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_id": "first_send_free",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_fee_details_viewed`

**Display name:** Remittance Fee Details Viewed · **Categoría:** Remesas · Comportamiento · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Consulta del detalle de comisiones.
- **Trigger exacto:** Abrir "Ver detalle de comisiones".
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Consultar las comisiones se asocia con convertir o abandonar?
- **Casos de uso:** Conversion Drivers, Experimentation
- **Deduplicación:** Ventana de 1 s; solo al abrir.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `fee_amount` | Sí | number | — |
| `fee_percentage` | Sí | number | — |
| `discount_amount` | Sí | number | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "fee_amount": 3790,
  "fee_percentage": 3.79,
  "discount_amount": 3790,
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_exchange_rate_details_viewed`

**Display name:** Remittance Exchange Rate Details Viewed · **Categoría:** Remesas · Comportamiento · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Consulta del tipo de cambio.
- **Trigger exacto:** Abrir "Tipo de cambio".
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿La transparencia del FX influye en la conversión?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Ventana de 1 s; solo al abrir.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `exchange_rate` | Sí | number | — |
| `reference_exchange_rate` | Sí | number | — |
| `fx_markup_percentage` | Sí | number | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "exchange_rate": 4.290032,
  "reference_exchange_rate": 4.359788,
  "fx_markup_percentage": 1.6,
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_delivery_options_viewed`

**Display name:** Remittance Delivery Options Viewed · **Categoría:** Remesas · Comportamiento · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Consulta de alternativas de entrega.
- **Trigger exacto:** Abrir "Ver opciones de entrega".
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Los usuarios comparan tiempos de entrega?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `delivery_options_count` | Sí | number | — |
| `quote_id` | Opcional | string | — |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "delivery_options_count": 3,
  "quote_id": "quote_7f3c2a91-demo",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_limit_error_shown`

**Display name:** Remittance Limit Error Shown · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El monto queda fuera de los límites.
- **Trigger exacto:** Cotización inválida por mínimo o máximo (tras debounce/blur).
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Qué tan seguido los límites bloquean envíos?
- **Casos de uso:** Conversion Drivers, Root Cause
- **Deduplicación:** Por flow_id + código + monto.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `send_amount` | Sí | number | — |
| `send_amount_usd` | Sí | number | — |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `delivery_method` | Opcional | string | bank_deposit, wallet, cash_pickup |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "error_code": "below_minimum",
  "error_category": "limit",
  "send_amount": 100000,
  "send_amount_usd": 105.82,
  "amount_band": "101_500",
  "delivery_method": "bank_deposit"
}
```

</details>

### `remittance_quote_expired`

**Display name:** Remittance Quote Expired · **Categoría:** Remesas · Pricing · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Venció la cotización.
- **Trigger exacto:** Reloj de vigencia en 0, o al entrar/confirmar con una cotización vencida.
- **Pantalla:** calculadora, entrega, pago, confirmación
- **Pregunta de negocio:** ¿Las demoras hacen vencer las cotizaciones?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Clave persistente quote_expired:<quote_id>.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `quote_ttl_seconds` | Sí | number | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "quote_ttl_seconds": 600
}
```

</details>

### `remittance_incentive_viewed`

**Display name:** Remittance Incentive Viewed · **Categoría:** Remesas · Incentivos · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Se muestra un incentivo (con su elegibilidad).
- **Trigger exacto:** Calculadora con incentivo de primer envío visible; una vez por elegibilidad.
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Cuántos usuarios ven el incentivo?
- **Casos de uso:** Incentive Analysis
- **Deduplicación:** Por flow_id + incentivo + elegibilidad.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `incentive_id` | Sí | string | first_send_free, promo_minders50 |
| `incentive_type` | Sí | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `incentive_eligibility` | Sí | string | eligible, not_first_remittance, below_minimum, corridor_not_eligible, invalid_code, disabled |
| `incentive_available` | Sí | boolean | — |
| `quote_id` | Opcional | string | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "incentive_id": "first_send_free",
  "incentive_type": "first_remittance_fee_waiver",
  "incentive_eligibility": "eligible",
  "incentive_available": true,
  "quote_id": "quote_7f3c2a91-demo"
}
```

</details>

### `remittance_incentive_applied`

**Display name:** Remittance Incentive Applied · **Categoría:** Remesas · Incentivos · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Incentivo aplicado a la cotización.
- **Trigger exacto:** "Aplicar" (primer envío) o código promocional válido.
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Cuánto cuesta el incentivo y convierte más quien lo aplica?
- **Casos de uso:** Incentive Analysis, Braze
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `quote_id` | Sí | string | — |
| `incentive_id` | Sí | string | first_send_free, promo_minders50 |
| `incentive_type` | Sí | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `discount_amount` | Sí | number | — |
| `incentive_cost_usd` | Sí | number | — |
| `incentive_applied` | Sí | boolean | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "quote_id": "quote_7f3c2a91-demo",
  "incentive_id": "first_send_free",
  "incentive_type": "first_remittance_fee_waiver",
  "discount_amount": 3790,
  "incentive_cost_usd": 4.01,
  "incentive_applied": true
}
```

</details>

### `remittance_incentive_rejected`

**Display name:** Remittance Incentive Rejected · **Categoría:** Remesas · Incentivos · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** No fue posible aplicar el incentivo.
- **Trigger exacto:** Aplicar sin elegibilidad o código inválido.
- **Pantalla:** remittance_calculator
- **Pregunta de negocio:** ¿Por qué no se aplican los incentivos?
- **Casos de uso:** Incentive Analysis
- **Deduplicación:** Cada intento de aplicación cuenta.
- **Privacidad:** Nunca se envía el código tecleado, solo error_field=promo_code.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `incentive_eligibility` | Sí | string | eligible, not_first_remittance, below_minimum, corridor_not_eligible, invalid_code, disabled |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `incentive_id` | Opcional | string | first_send_free, promo_minders50 |
| `incentive_type` | Opcional | string | first_remittance_fee_waiver, promo_code_fee_discount |
| `error_field` | Opcional | string | first_name, last_name, relationship, institution, account_type, account_number, wallet_number, cash_network, promo_code |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "incentive_eligibility": "below_minimum",
  "error_code": "incentive_below_minimum",
  "error_category": "incentive",
  "incentive_id": "first_send_free",
  "incentive_type": "first_remittance_fee_waiver",
  "error_field": "account_number"
}
```

</details>

### `remittance_saved_beneficiary_selected`

**Display name:** Remittance Saved Beneficiary Selected · **Categoría:** Remesas · Beneficiarios · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Selección de un beneficiario guardado.
- **Trigger exacto:** Clic en un beneficiario frecuente.
- **Pantalla:** remittance_beneficiary
- **Pregunta de negocio:** ¿Los beneficiarios guardados aceleran la conversión?
- **Casos de uso:** Conversion Drivers, Retention
- **Deduplicación:** Cada selección cuenta.
- **Privacidad:** Nunca nombre ni cuenta.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `beneficiary_type` | Sí | string | saved_beneficiary, new_beneficiary |
| `delivery_method` | Opcional | string | bank_deposit, wallet, cash_pickup |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "beneficiary_type": "saved_beneficiary",
  "delivery_method": "bank_deposit"
}
```

</details>

### `remittance_new_beneficiary_started`

**Display name:** Remittance New Beneficiary Started · **Categoría:** Remesas · Beneficiarios · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Inicio del registro de un beneficiario.
- **Trigger exacto:** "Agregar beneficiario" o primer foco del formulario.
- **Pantalla:** remittance_beneficiary
- **Pregunta de negocio:** ¿Cuántos deben registrar beneficiario nuevo?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Una vez por montaje.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound"
}
```

</details>

### `remittance_beneficiary_validation_failed`

**Display name:** Remittance Beneficiary Validation Failed · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Error de validación en datos del beneficiario.
- **Trigger exacto:** Blur con formato/longitud inválidos o envío del formulario con errores.
- **Pantalla:** remittance_beneficiary · remittance_delivery
- **Pregunta de negocio:** ¿Qué campos generan más errores?
- **Casos de uso:** Conversion Drivers, Session Replay
- **Deduplicación:** Una vez por campo+código hasta que se corrige.
- **Privacidad:** Solo el nombre técnico del campo, nunca su valor.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `error_field` | Sí | string | first_name, last_name, relationship, institution, account_type, account_number, wallet_number, cash_network, promo_code |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `delivery_method` | Opcional | string | bank_deposit, wallet, cash_pickup |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "error_field": "account_number",
  "error_code": "invalid_length",
  "error_category": "validation",
  "delivery_method": "bank_deposit"
}
```

</details>

### `remittance_beneficiary_saved`

**Display name:** Remittance Beneficiary Saved · **Categoría:** Remesas · Beneficiarios · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Beneficiario guardado para futuros envíos.
- **Trigger exacto:** Formulario válido con "Guardar para futuros envíos".
- **Pantalla:** remittance_beneficiary
- **Pregunta de negocio:** ¿Cuántos guardan beneficiarios?
- **Casos de uso:** Retention
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** institution_id es configuración, no dato personal.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `institution_id` | Sí | string | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "delivery_method": "bank_deposit",
  "institution_id": "co_banco_valle"
}
```

</details>

### `remittance_bank_changed`

**Display name:** Remittance Bank Changed · **Categoría:** Remesas · Beneficiarios · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Se modifica la institución financiera.
- **Trigger exacto:** Cambio de institución cuando ya había una seleccionada.
- **Pantalla:** remittance_beneficiary
- **Pregunta de negocio:** ¿Dudas sobre la institución de destino?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Por institución nueva.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `institution_id` | Sí | string | — |
| `delivery_method` | Sí | string | bank_deposit, wallet, cash_pickup |
| `previous_institution_id` | Opcional | string | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "institution_id": "co_banco_valle",
  "delivery_method": "bank_deposit",
  "previous_institution_id": "co_banco_andino"
}
```

</details>

### `remittance_help_opened`

**Display name:** Remittance Help Opened · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Consulta de ayuda contextual.
- **Trigger exacto:** Abrir un tema en "¿Tienes dudas?".
- **Pantalla:** calculadora, beneficiario, entrega, pago
- **Pregunta de negocio:** ¿Dónde se necesita ayuda?
- **Casos de uso:** Conversion Drivers, Guides & Surveys
- **Deduplicación:** Por flow_id + tema (ventana 1 s).
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `help_topic` | Sí | string | fees, exchange_rate, delivery_times, beneficiary_data, payment_methods, limits |
| `pricing_experiment_variant` | Opcional | string | control, treatment |
| `pricing_variant_source` | Opcional | string | experiment, fallback, qa_override |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "help_topic": "fees",
  "pricing_experiment_variant": "treatment",
  "pricing_variant_source": "experiment"
}
```

</details>

### `remittance_step_back_clicked`

**Display name:** Remittance Step Back Clicked · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Regreso a un paso anterior.
- **Trigger exacto:** Enlace "Volver" dentro del journey.
- **Pantalla:** pasos 2–5
- **Pregunta de negocio:** ¿En qué pasos dudan los usuarios?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `previous_step` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `time_in_step_ms` | Sí | number | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "previous_step": "beneficiary",
  "time_in_step_ms": 18450
}
```

</details>

### `remittance_step_retried`

**Display name:** Remittance Step Retried · **Categoría:** Remesas · Recuperación · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Reintento de una operación fallida.
- **Trigger exacto:** "Reintentar" tras remittance_failed.
- **Pantalla:** remittance_processing
- **Pregunta de negocio:** ¿Los reintentos recuperan la conversión?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Por contador de reintentos.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `retry_count` | Sí | number | — |
| `error_code` | Sí | string | — |
| `remittance_id` | Opcional | string | — |
| `payment_method` | Opcional | string | minders_balance, card, bank_transfer |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "processing",
  "step_number": 6,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "retry_count": 1,
  "error_code": "payout_partner_unavailable",
  "remittance_id": "rmt_9a41e2f0-demo",
  "payment_method": "minders_balance"
}
```

</details>

### `remittance_payment_method_changed`

**Display name:** Remittance Payment Method Changed · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Cambio de método de pago.
- **Trigger exacto:** Seleccionar un método distinto al vigente.
- **Pantalla:** remittance_payment
- **Pregunta de negocio:** ¿Qué métodos se abandonan y por cuáles?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Por contador.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `previous_payment_method` | Sí | string | minders_balance, card, bank_transfer |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "payment_method",
  "step_number": 4,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "payment_method": "minders_balance",
  "previous_payment_method": "card"
}
```

</details>

### `remittance_payment_validation_failed`

**Display name:** Remittance Payment Validation Failed · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Error de financiación (p. ej. tarjeta rechazada).
- **Trigger exacto:** Continuar con un medio de pago que falla la validación.
- **Pantalla:** remittance_payment
- **Pregunta de negocio:** ¿Cuánto abandono generan los rechazos de pago?
- **Casos de uso:** Conversion Drivers, Root Cause
- **Deduplicación:** Cada intento cuenta.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `amount_band` | Opcional | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "payment_method",
  "step_number": 4,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "payment_method": "card",
  "error_code": "card_declined",
  "error_category": "payment",
  "amount_band": "101_500"
}
```

</details>

### `remittance_insufficient_balance_shown`

**Display name:** Remittance Insufficient Balance Shown · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El saldo en USD no alcanza.
- **Trigger exacto:** Saldo Minders Pay seleccionado con débito > saldo.
- **Pantalla:** remittance_payment
- **Pregunta de negocio:** ¿Cuántos envíos frena el saldo y se recuperan con otro método o una recarga?
- **Casos de uso:** Conversion Drivers, Cross-product
- **Deduplicación:** Por quote_id.
- **Privacidad:** No se envía el saldo del usuario; solo amount_band.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `payment_method` | Sí | string | minders_balance, card, bank_transfer |
| `error_code` | Sí | string | — |
| `error_category` | Sí | string | validation, limit, payment, processing, balance, incentive |
| `amount_band` | Sí | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |
| `quote_id` | Opcional | string | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "payment_method",
  "step_number": 4,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "payment_method": "minders_balance",
  "error_code": "insufficient_balance",
  "error_category": "balance",
  "amount_band": "101_500",
  "quote_id": "quote_7f3c2a91-demo"
}
```

</details>

### `remittance_review_edited`

**Display name:** Remittance Review Edited · **Categoría:** Remesas · Fricción · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** Edición desde la confirmación.
- **Trigger exacto:** "Editar" en una sección de la confirmación.
- **Pantalla:** remittance_review
- **Pregunta de negocio:** ¿Qué se corrige a último momento?
- **Casos de uso:** Conversion Drivers
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Sin PII: solo ids técnicos, códigos y valores controlados.
- **Braze:** No

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `edited_section` | Sí | string | amount, beneficiary, delivery_method, payment_method |
| `quote_id` | Opcional | string | — |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "edited_section": "amount",
  "quote_id": "quote_7f3c2a91-demo"
}
```

</details>

### `remittance_continue_later_clicked`

**Display name:** Remittance Continue Later Clicked · **Categoría:** Remesas · Abandono explícito · **Origen:** Cliente web (Tracking Layer `safeTrack`)

- **Descripción:** El usuario pausa el envío (el intento queda guardado 24 h).
- **Trigger exacto:** "Continuar más tarde" en los pasos 2–5.
- **Pantalla:** pasos 2–5
- **Pregunta de negocio:** ¿Cuántos pausan y cuántos retoman?
- **Casos de uso:** Funnel de recuperación, Braze
- **Deduplicación:** Ventana de 1 s.
- **Privacidad:** Incluye montos de la operación (no son datos personales; necesarios para pricing y revenue). Sin PII.
- **Braze:** Sí (subconjunto de propiedades, ver BRAZE_TRACKING_PLAN.md)

| Propiedad | Requerida | Tipo | Valores permitidos |
|---|---|---|---|
| `remittance_flow_id` | Sí | string | — |
| `product_type` | Sí | string | international_remittance |
| `step_name` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `step_number` | Sí | number | 1, 2, 3, 4, 5, 6, 7 |
| `entry_point` | Sí | string | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct |
| `is_first_remittance` | Sí | boolean | — |
| `is_simulated` | Sí | boolean | true |
| `data_source` | Sí | string | web_app, synthetic_generator |
| `experience_version` | Sí | string | — |
| `device_type` | Sí | string | mobile, desktop |
| `kyc_status` | Sí | string | not_started, pending, manual_review, approved, rejected |
| `customer_type` | Sí | string | new_account, existing_account, anonymous |
| `origin_country` | Sí | string | CL, CO, PE, AR, MX |
| `destination_country` | Sí | string | CL, CO, PE, AR, MX, VE |
| `corridor` | Sí | string | — |
| `source_currency` | Sí | string | CLP, COP, PEN, ARS, MXN |
| `destination_currency` | Sí | string | CLP, COP, PEN, ARS, MXN, VES |
| `market` | Sí | string | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound |
| `abandonment_step` | Sí | string | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc |
| `time_in_step_ms` | Sí | number | — |
| `quote_id` | Opcional | string | — |
| `send_amount_usd` | Opcional | number | — |
| `amount_band` | Opcional | string | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown |

<details><summary>Ejemplo de payload</summary>

```json
{
  "remittance_flow_id": "rmtflow_1b6e0c4d-demo",
  "product_type": "international_remittance",
  "step_name": "calculator",
  "step_number": 1,
  "entry_point": "dashboard_quick_action",
  "is_first_remittance": true,
  "is_simulated": true,
  "data_source": "web_app",
  "experience_version": "remittances_v1",
  "device_type": "desktop",
  "kyc_status": "approved",
  "customer_type": "existing_account",
  "origin_country": "CL",
  "destination_country": "CO",
  "corridor": "CL_CO",
  "source_currency": "CLP",
  "destination_currency": "COP",
  "market": "chile_outbound",
  "abandonment_step": "payment_method",
  "time_in_step_ms": 18450,
  "quote_id": "quote_7f3c2a91-demo",
  "send_amount_usd": 105.82,
  "amount_band": "101_500"
}
```

</details>

## 5. Diccionario de propiedades de remesas

| Propiedad | Tipo | Categoría | Unidad | Valores permitidos | Descripción |
|---|---|---|---|---|---|
| `remittance_flow_id` ⚑ | string | identification | — | — | Id del intento de envío. Estable desde la calculadora hasta el resultado, incluso al editar o navegar entre pasos. Un intento nuevo (o repetir un envío) genera otro. |
| `quote_id` ⚑ | string | identification | — | — | Id de la cotización vigente. Cada cotización o recotización válida tiene un id nuevo. |
| `remittance_id` ⚑ | string | identification | — | — | Id de la operación, creado al confirmar. Un reintento tras un fallo crea otro remittance_id dentro del mismo remittance_flow_id. |
| `source_remittance_id` ⚑ | string | identification | — | — | remittance_id del envío anterior que se repite. |
| `product_type` | string | identification | — | international_remittance | Producto de Minders Pay. |
| `entry_point` | string | identification | — | dashboard_quick_action, sidebar, products_catalog, movements, remittance_history, operation_success, frequent_beneficiary, deep_link, public_link, resume, direct | Punto de entrada del intento. |
| `step_name` | string | identification | — | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc | Paso del journey en el que ocurre el evento. |
| `step_number` | number | identification | — | 1, 2, 3, 4, 5, 6, 7 | Orden del paso: 1 calculadora · 2 beneficiario · 3 entrega · 4 pago · 5 confirmación · 6 procesamiento · 7 resultado. |
| `is_first_remittance` | boolean | identification | — | — | true si el usuario no tiene remesas completadas antes de esta. Distinto de la primera transacción general (first_transaction_completed). |
| `remittance_sequence` | number | identification | — | — | Número de remesa completada del usuario (1 = primera). Persistente entre sesiones (simulación local). |
| `is_repeat` | boolean | identification | — | — | true si el intento nació de "Repetir envío". |
| `is_simulated` | boolean | identification | — | true | Operación financiera simulada (siempre true en Minders Pay). |
| `data_source` | string | identification | — | web_app, synthetic_generator | Origen del dato: interacción real en la app de demo o generador sintético. |
| `origin_country` | string | geography | — | CL, CO, PE, AR, MX | País de origen (ISO 3166-1 alfa-2). |
| `destination_country` | string | geography | — | CL, CO, PE, AR, MX, VE | País de destino (ISO 3166-1 alfa-2). |
| `corridor` | string | geography | — | — | Corredor ORIGEN_DESTINO, p. ej. CL_CO. |
| `source_currency` | string | geography | — | CLP, COP, PEN, ARS, MXN | Moneda de origen (ISO 4217). |
| `destination_currency` | string | geography | — | CLP, COP, PEN, ARS, MXN, VES | Moneda de destino (ISO 4217). |
| `market` | string | geography | — | chile_outbound, colombia_outbound, peru_outbound, mexico_outbound, argentina_outbound | Mercado emisor que registra el ingreso. |
| `previous_corridor` | string | geography | — | — | Corredor anterior al cambio. |
| `corridor_change_field` | string | geography | — | origin, destination | Qué país cambió. |
| `send_amount` | number | pricing | source_currency | — | Monto enviado en moneda de origen. |
| `receive_amount` | number | pricing | destination_currency | — | Monto que recibe el beneficiario en moneda de destino (redondeo hacia abajo). |
| `exchange_rate` | number | pricing | — | — | Tipo de cambio aplicado al cliente: unidades de destino por 1 unidad de origen. |
| `reference_exchange_rate` | number | pricing | — | — | Tipo de cambio de referencia (mid simulado) antes del margen. |
| `fx_markup_percentage` | number | pricing | % | — | Margen cambiario del corredor. |
| `fee_amount` | number | pricing | source_currency | — | Comisión total antes de descuentos (fija + variable + método de entrega + recargo de pago). |
| `fee_percentage` | number | pricing | % | — | Comisión efectiva = fee_amount / send_amount × 100. |
| `discount_amount` | number | pricing | source_currency | — | Descuento por incentivo. |
| `total_payable` | number | pricing | source_currency | — | send_amount + fee_amount − discount_amount. |
| `send_amount_usd` | number | pricing | USD | — | send_amount / tipo de referencia USD de la moneda de origen. Principal: NO es revenue. |
| `fee_amount_usd` | number | pricing | USD | — | fee_amount normalizado a USD. |
| `incentive_cost_usd` | number | pricing | USD | — | discount_amount normalizado a USD (costo del incentivo). |
| `gross_revenue_usd` | number | pricing | USD | — | fee_amount_usd + margen FX (send_amount_usd × fx_markup_percentage/100). |
| `net_revenue_usd` | number | pricing | USD | — | gross_revenue_usd − incentive_cost_usd − costo de procesamiento del método de pago. |
| `pricing_version` | string | pricing | — | — | Versión de la tabla de precios simulada. |
| `amount_band` | string | pricing | — | 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown | Banda de send_amount_usd (mismas bandas del tracking existente). |
| `value_stage` | string | pricing | — | quoted, confirmed, realized | Estado de los valores monetarios del evento: cotizado, confirmado por el usuario o realizado (completado). |
| `amount_change_direction` | string | pricing | — | increase, decrease | Dirección del cambio de monto. |
| `recalculation_reason` | string | pricing | — | amount_changed, corridor_changed, delivery_method_changed, payment_method_changed, incentive_changed, quote_expired, resumed | Motivo del recálculo. |
| `quote_ttl_seconds` | number | pricing | s | — | Vigencia configurada de la cotización. |
| `incentive_available` | boolean | incentive | — | — | Hay un incentivo visible y elegible para el intento. |
| `incentive_applied` | boolean | incentive | — | — | El incentivo está aplicado en la cotización. |
| `incentive_type` | string | incentive | — | first_remittance_fee_waiver, promo_code_fee_discount | Tipo de incentivo. |
| `incentive_id` | string | incentive | — | first_send_free, promo_minders50 | Id del incentivo (configuración). Nunca el código tecleado. |
| `incentive_eligibility` | string | incentive | — | eligible, not_first_remittance, below_minimum, corridor_not_eligible, invalid_code, disabled | Resultado de la evaluación de elegibilidad. |
| `error_code` | string | friction | — | — | Código de error controlado (nunca texto libre). |
| `error_field` | string | friction | — | first_name, last_name, relationship, institution, account_type, account_number, wallet_number, cash_network, promo_code | Campo con error (nombre técnico, no su valor). |
| `error_category` | string | friction | — | validation, limit, payment, processing, balance, incentive | Familia del error. |
| `failure_reason` | string | friction | — | payment_declined_by_issuer, payout_partner_timeout | Motivo de la falla de la operación. |
| `cancel_reason` | string | friction | — | user_cancelled, draft_discarded | Motivo del abandono explícito. |
| `retry_count` | number | friction | — | — | Reintentos acumulados en el intento. |
| `quote_recalculation_count` | number | friction | — | — | Recálculos acumulados en el intento. |
| `corridor_change_count` | number | friction | — | — | Cambios de corredor acumulados en el intento. |
| `amount_change_count` | number | friction | — | — | Cambios de monto acumulados en el intento. |
| `time_in_step_ms` | number | friction | ms | — | Tiempo desde que se entró al paso hasta el evento. |
| `time_to_confirm_ms` | number | friction | ms | — | Tiempo desde el inicio del intento (calculadora) hasta la confirmación. |
| `abandonment_step` | string | friction | — | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc | Paso en el que el usuario abandona o pausa. |
| `previous_step` | string | friction | — | calculator, beneficiary, delivery_method, payment_method, review, processing, result, kyc | Paso anterior (o destino al regresar). |
| `help_topic` | string | friction | — | fees, exchange_rate, delivery_times, beneficiary_data, payment_methods, limits | Tema de ayuda consultado. |
| `edited_section` | string | friction | — | amount, beneficiary, delivery_method, payment_method | Sección editada desde la confirmación. |
| `previous_payment_method` | string | friction | — | minders_balance, card, bank_transfer | Método de pago anterior. |
| `institution_id` | string | friction | — | — | Id de configuración de la institución (no es dato personal). |
| `previous_institution_id` | string | friction | — | — | Institución anterior. |
| `delivery_options_count` | number | friction | — | — | Métodos de entrega habilitados para el corredor. |
| `beneficiary_type` | string | operation | — | saved_beneficiary, new_beneficiary | Beneficiario guardado o nuevo. |
| `delivery_method` | string | operation | — | bank_deposit, wallet, cash_pickup | Método de entrega. |
| `payment_method` | string | operation | — | minders_balance, card, bank_transfer | Método de pago. |
| `estimated_delivery_minutes` | number | operation | min | — | Tiempo estimado de entrega del método. |
| `transaction_status` | string | operation | — | confirmed, processing, completed, pending, failed, cancelled | Estado de la operación en el evento. |
| `kyc_status` | string | operation | — | not_started, pending, manual_review, approved, rejected | Estado de verificación del usuario al momento del evento. |
| `customer_type` | string | operation | — | new_account, existing_account, anonymous | Cuenta creada con el registro actual, cliente existente o visitante sin cuenta. |
| `device_type` | string | technology | — | mobile, desktop | Layout en uso (viewport < 768 px = mobile). Complementa las propiedades nativas del SDK. |
| `experience_version` | string | technology | — | — | Versión de la experiencia de envíos. |
| `pricing_experiment_variant` | string | experiment | — | control, treatment | Variante de remittance_pricing_transparency que vio el usuario. |
| `pricing_variant_source` | string | experiment | — | experiment, fallback, qa_override | Origen de la variante. Excluir qa_override y fallback del análisis del experimento. |

⚑ Alta cardinalidad: trazabilidad y correlación, no segmentación por defecto.

### Valores cotizados, confirmados y realizados

`value_stage` distingue el momento de los montos: `quoted` (calculadora, recálculos, confirmación visible, started), `confirmed` (`remittance_confirmed`, `remittance_pending`) y `realized` (`remittance_completed`). **Solo `realized` representa revenue realizado.**

### Fórmulas (moneda y momento de cálculo)

Todas se calculan en el cliente al cotizar (`src/remittances/pricing.ts`) y se congelan en el `quote_id`; el evento informa los valores de la cotización vigente en ese momento.

| Propiedad | Fórmula | Moneda |
|---|---|---|
| `reference_exchange_rate` | unitsPerUsd(destino) ÷ unitsPerUsd(origen) | destino por 1 origen |
| `exchange_rate` | reference × (1 − fx_markup_percentage/100) | destino por 1 origen |
| `fee_amount` | fija corredor + fija método de entrega + send × (fee% corredor + recargo% método de pago) | origen |
| `discount_amount` | min(fee × descuento%, tope USD × unitsPerUsd(origen)) | origen |
| `total_payable` | send + fee − discount | origen |
| `receive_amount` | floor(send × exchange_rate) a la precisión de destino | destino |
| `send_amount_usd` | send ÷ unitsPerUsd(origen) | USD (principal, **no es revenue**) |
| `fee_amount_usd` | fee ÷ unitsPerUsd(origen) | USD |
| `gross_revenue_usd` | fee_amount_usd + send_amount_usd × fx_markup_percentage/100 | USD |
| `incentive_cost_usd` | discount ÷ unitsPerUsd(origen) | USD |
| `net_revenue_usd` | gross − incentive_cost − total_payable_usd × costo de procesamiento% del método de pago | USD |

Normalización a USD: siempre con el tipo de referencia de la moneda de origen de la tabla `pricing_version` vigente; half-up a 2 decimales.

## 6. User properties

| Propiedad | Tipo | Operación | Cuándo | Fuente |
|---|---|---|---|---|
| `account_created_at` | ISO date string | $setOnce | phone_submitted (cuenta creada) | Registration.tsx |
| `kyc_status` | string | $set | kyc_document_viewed (pending) y kyc_validation_result (approved/rejected/manual_review) | Registration.tsx · amplitude.ts |
| `kyc_approved_at` | ISO date string | $setOnce | kyc_validation_result con status=approved | amplitude.ts |
| `first_remittance_at` | ISO date string | $setOnce | remittance_completed | remittances/analytics.ts |
| `last_remittance_at` | ISO date string | $set | remittance_completed | remittances/analytics.ts |
| `lifetime_remittance_count` | number | $add 1 | remittance_completed | remittances/analytics.ts |
| `lifetime_remittance_volume_usd` | number | $add send_amount_usd | remittance_completed | remittances/analytics.ts |
| `lifetime_remittance_revenue_usd` | number | $add gross_revenue_usd | remittance_completed | remittances/analytics.ts |
| `lifetime_incentive_cost_usd` | number | $add incentive_cost_usd | remittance_completed | remittances/analytics.ts |
| `preferred_corridor` | string | $set (moda del historial) | remittance_completed | remittances/analytics.ts |
| `preferred_delivery_method` | string | $set (moda) | remittance_completed | remittances/analytics.ts |
| `preferred_payment_method` | string | $set (moda) | remittance_completed | remittances/analytics.ts |

Los acumulados se actualizan **solo** tras `remittance_completed` y con la guarda de idempotencia `completed:<remittance_id>`, por lo que recargar o volver a la pantalla no los incrementa. La secuencia de remesas persiste entre sesiones en `localStorage` (simulación: no es fuente de verdad transaccional).

## 7. Experimentación

| Elemento | Valor |
|---|---|
| Flag | `remittance_pricing_transparency` (instancia propia del SDK, independiente de `feature_quick-transfer`) |
| Exposición | `$exposure` (`flag_key`, `variant`) al mostrarse la calculadora con la variante; 1 vez por `remittance_flow_id` en la sesión |
| Propiedades de evento | `pricing_experiment_variant`, `pricing_variant_source` (`experiment` · `fallback` · `qa_override`) |
| Exclusiones | `fallback` y `qa_override` nunca registran `$exposure` |

## 8. Incorporación a Amplitude Data

El JSON y los CSV de `tracking-plan/` están en un formato propio para revisión y gobierno; **no se verificó que puedan importarse directamente en Amplitude Data**. Para planificar los eventos en Amplitude Data, usar la creación manual o el flujo de importación que el proyecto tenga habilitado, tomando estos archivos como fuente (nombre, descripción, categoría, propiedades, tipos y valores permitidos).
