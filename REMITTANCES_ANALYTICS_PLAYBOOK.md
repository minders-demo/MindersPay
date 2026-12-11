# Minders Pay · Playbook de Amplitude para envíos internacionales

Guía paso a paso para construir en Amplitude los análisis del módulo de remesas. Eventos y propiedades: [AMPLITUDE_TRACKING_PLAN.md](AMPLITUDE_TRACKING_PLAN.md). Referencia técnica: documentación oficial de Amplitude (https://amplitude.com/docs).

> **Correlación ≠ causalidad.** Conversion Drivers, segmentaciones y cohortes muestran asociaciones. Solo el experimento (`remittance_pricing_transparency`) permite atribuir un efecto causal, y únicamente a la variable experimental.

## 0. Antes de empezar

| Decisión | Recomendación |
|---|---|
| Filtro de datos | App de demo: `data_source = web_app`. Generador: `data_source = synthetic_generator` (solo en el proyecto sandbox). Nunca mezclar en el mismo gráfico sin segmentar por `data_source`. |
| Identidad | `user_id` seudonimizado (hash del celular). Antes de registrarse, los eventos de la cotización pública van con `device_id` y se unen al usuario cuando se identifica. |
| Funnels de usuarios vs. de intentos | **Usuarios únicos:** configuración por defecto (cada usuario cuenta una vez). **Intentos:** *Hold property constant* = `remittance_flow_id`. Solo es válido si **todos** los pasos elegidos llevan `remittance_flow_id` (todos los eventos `remittance_*` lo llevan; los de KYC/onboarding **no**). |
| Ventana de conversión | El default de Funnel es 1 día. Usar la indicada en cada análisis. |
| Conversion Drivers | Requiere un Funnel con métrica **Conversion** y orden **This order**. |
| Alta cardinalidad | `remittance_flow_id`, `quote_id`, `remittance_id`: no usarlos como *Segment by*. |
| Revenue | Sumar `gross_revenue_usd` / `net_revenue_usd` **solo** de `remittance_completed` (`value_stage = realized`). |

## 1. KPIs

| KPI | Definición |
|---|---|
| Quote-to-send | Únicos o intentos `remittance_quote_generated` → `remittance_completed` (7 días). |
| Activación de remesas | Usuarios con `phone_submitted` (cuenta creada) que hacen `remittance_completed` en ≤ 7 días. |
| Retención de 2.ª remesa | `remittance_completed` → `remittance_completed` en ≤ 30 días. |
| Take rate | Σ `gross_revenue_usd` ÷ Σ `send_amount_usd` en `remittance_completed`. |
| Revenue neto por remesa | Promedio de `net_revenue_usd` en `remittance_completed`. |
| Costo de incentivos | Σ `incentive_cost_usd` en `remittance_completed` (realizado) y en `remittance_incentive_applied` (comprometido). |
| Tasa de falla | `remittance_failed` ÷ `remittance_confirmed`. |
| Abandono explícito | `remittance_cancelled` + `remittance_continue_later_clicked` ÷ `remittance_started`. |

## 2. Análisis

### 2.1 Funnel de onboarding — ¿dónde abandonan antes de completar el KYC?
- **Gráfico:** Funnel Analysis, Conversion, This order, únicos.
- **Pasos:** `onboarding_started` → `phone_submitted` → `personal_data_submitted` → `kyc_document_uploaded` → `kyc_selfie_uploaded` → `kyc_validation_result` (where `status = approved`).
- **Ventana:** 1 día (o 7 días si se incluye revisión manual).
- **Segmentar por:** `entry_point` del primer paso (`register_cta`) vs. usuarios que venían de cotizar (cohorte "Cotizó sin cuenta", §3); plataforma; `kyc_stage` en `kyc_error_shown`.
- **Complementos:** Event Segmentation de `kyc_error_shown` agrupado por `error_code` y `kyc_stage`; `kyc_help_opened`; distribución de `retry_count` en `kyc_selfie_uploaded`.
- **Interpretación:** el paso con mayor caída y su error dominante (p. ej. `selfie_blurry`) indican dónde intervenir; usar Session Replay (§2.7) sobre esos usuarios.

### 2.2 Funnel de activación — primera remesa ≤ 7 días tras el registro
- **Pasos:** `phone_submitted` → `kyc_validation_result` (`status = approved`) → `remittance_completed` (where `is_first_remittance = true`).
- **Ventana:** 7 días. **Métrica:** conversión total.
- **Segmentar por:** `corridor`, `entry_point` (del completed), `incentive_applied`, `customer_type`.
- **Cohorte relacionada:** "Activados en remesas" (§3).
- **Interpretación:** distingue cuentas nuevas que llegan a su primer envío de las que se quedan en KYC aprobado sin remesas.

### 2.3 Funnel de calculadora — de cotizar a completar
- **Pasos (intentos):** `remittance_calculator_viewed` → `remittance_quote_generated` → `remittance_started` → `remittance_beneficiary_completed` → `remittance_delivery_method_selected` → `remittance_payment_method_selected` → `remittance_review_viewed` → `remittance_confirmed` → `remittance_completed`.
- **Hold property constant:** `remittance_flow_id` (por intento). Duplicar el gráfico sin hold para la vista por usuario.
- **Ventana:** 1 día (intento), 7 días (usuario).
- **Segmentar por:** `corridor`, `device_type`, `pricing_experiment_variant`, `entry_point`, `is_repeat`.
- **Interpretación:** la vista por intento muestra cuántas cotizaciones terminan en envío; la vista por usuario, cuántas personas lo logran al menos una vez.

### 2.4 Conversion Drivers — comportamientos asociados con convertir o abandonar
- **Base:** Funnel de 2 pasos, Conversion, This order: `remittance_started` → `remittance_completed` (ventana 1 día). Variante: `remittance_quote_generated` → `remittance_started`.
- **Pasos:** clic en el paso final → Microscope → **Explore Conversion Drivers**; alternar *converted* / *dropped off*.
- **Señales esperables (correlaciones):**
  - Asociadas a conversión: `remittance_saved_beneficiary_selected`, `remittance_incentive_applied`, `remittance_exchange_rate_details_viewed`, `remittance_repeat_selected`.
  - Asociadas a abandono: `remittance_limit_error_shown`, `remittance_beneficiary_validation_failed`, `remittance_payment_validation_failed`, `remittance_insufficient_balance_shown`, varios `remittance_corridor_changed`, `remittance_quote_expired`, `remittance_help_opened`.
- **Profundizar:** clic en un driver → filtrar por propiedad (`error_field`, `error_code`, `help_topic`) → abrir Session Replay de los usuarios.
- **Interpretación:** son *drivers* correlacionados; validar con experimento antes de concluir causalidad.

### 2.5 Pricing Analysis — conversión según comisión, monto y corredor
- **Funnel** `remittance_quote_generated` → `remittance_completed` (7 días) segmentado por `amount_band`, `corridor` y `pricing_version`.
- **Event Segmentation** de `remittance_quote_generated`: promedio de `fee_percentage` y `fx_markup_percentage` por `corridor`.
- **Data table** (o Event Segmentation con *Formula*): conversión por bucket de `fee_percentage` (Group by con buckets numéricos).
- **Interpretación:** corredores con mayor `fx_markup_percentage` (p. ej. hacia VE) suelen convertir menos; comparar `pricing_version` para ver cambios de tabla.

### 2.6 Incentive Analysis — costo vs. conversión
- **Event Segmentation:** Σ `incentive_cost_usd` en `remittance_completed` por `incentive_id`; uniques de `remittance_incentive_viewed` → `remittance_incentive_applied` → `remittance_incentive_rejected` por `incentive_eligibility`.
- **Funnel** `remittance_quote_generated` → `remittance_completed` segmentado por `incentive_applied` (en completed) o con cohortes "vio incentivo" / "aplicó incentivo".
- **Interpretación:** costo por remesa incremental *observado*; la incrementalidad real requiere el experimento futuro de incentivos (ver REMITTANCES_MODULE.md §9).

### 2.7 Session Replay — ¿qué ocurre en los pasos con mayor fricción?
- Desde cualquier Funnel: clic en la caída → Microscope → **View Session Replays** (usuarios que no convirtieron).
- Filtros útiles: `remittance_beneficiary_validation_failed`, `remittance_limit_error_shown`, `kyc_error_shown`.
- Los nombres y cuentas aparecen enmascarados; documento y selfie bloqueados.
- **No hay replays de datos sintéticos** (el generador no los fabrica): usar solo sesiones reales de la demo.

### 2.8 Retention — segunda remesa ≤ 30 días
- **Gráfico:** Retention Analysis. *Start event:* `remittance_completed` (where `remittance_sequence = 1`). *Return event:* `remittance_completed`.
- **Método:** Unbounded (*on or after*) con intervalo diario y lectura en el día 30; o N-day para ver la curva.
- **Segmentar por:** `beneficiary_type`, `delivery_method`, `corridor`, `incentive_applied` de la primera.
- **Interpretación:** beneficiario guardado y repetir envío deberían mostrar mayor retorno.

### 2.9 Lifecycle — nuevos, actuales, reactivados, inactivos
- **Gráfico:** Lifecycle. *Event:* `remittance_completed` (evento crítico). Intervalo semanal o mensual.
- **Reglas nativas (docs de Amplitude):**
  - **New:** usuario nuevo **en Amplitude** (primer evento de cualquier tipo) dentro del intervalo en que hizo el evento. *No* significa "primera remesa".
  - **Current:** hizo el evento en el intervalo actual y en el anterior.
  - **Resurrected:** hizo el evento en el intervalo actual, no en el anterior, y ya existía en Amplitude.
  - **Dormant:** lo hizo en el intervalo anterior pero no en el actual.
  - Nota de la documentación: un usuario antiguo que dispara por primera vez un evento recién instrumentado puede aparecer como *resurrected* y no como *new*.
- **Primera remesa ≠ usuario nuevo:** para "primer envío" usar `is_first_remittance = true` o la user property `first_remittance_at`.
- **Etapas de negocio (cohortes, §3):** registrado · KYC pendiente · KYC aprobado sin remesas · activado · recurrente · inactivo · reactivado. No se envían eventos artificiales de inactividad.

### 2.10 Experiment Results — ¿qué presentación de pricing funciona mejor?
- **Experiment:** `remittance_pricing_transparency` (deployment existente de Minders Pay).
- **Métrica primaria:** conversión de exposición a `remittance_completed` (Funnel metric: `$exposure` → `remittance_completed`, ventana 7 días). Alternativa más estricta: `remittance_quote_generated` → `remittance_completed`.
- **Secundarias:** tiempo hasta completar (`time_to_confirm_ms` promedio en `remittance_confirmed`), abandono (`remittance_cancelled` + `remittance_continue_later_clicked` por usuario expuesto), revenue por usuario expuesto (Σ `net_revenue_usd` de `remittance_completed` ÷ expuestos).
- **Guardrails:** `remittance_failed` por expuesto, comisión efectiva (promedio de `fee_percentage` en completed), costo de incentivos (Σ `incentive_cost_usd`).
- **Exclusiones:** Experiment Results usa `$exposure`; los eventos con `pricing_variant_source` = `fallback` o `qa_override` no generan exposición. En gráficos de Analytics, filtrar `pricing_variant_source = experiment`.
- **No mezclar con Quick Transfer:** flags, instancias y propiedades distintas.

### 2.11 Root Cause Analysis — ¿qué versión, mercado o condición explica una caída?
- **Event Segmentation** de `remittance_completed` (uniques/día) y **Funnel** quote→completed por `app_version`, `market`, `corridor`, `device_type`, `pricing_version`, `experience_version`.
- Errores por versión: `remittance_failed`, `remittance_payment_validation_failed`, `remittance_beneficiary_validation_failed`, `kyc_error_shown` agrupados por `app_version`.
- En datos sintéticos, la versión `2.4.0` (hace 24–15 días) tiene más errores y menor conversión.
- `app_version` de la app = `VITE_APP_VERSION` del build (por defecto `0.0.0`).

### 2.12 Product Adoption — ¿los usuarios de remesas adoptan otros productos?
- Cohorte "Remitentes" (`remittance_completed` ≥ 1). Event Segmentation de `transfer_confirmed`, `pay_service_completed`, `first_transaction_completed` comparando Remitentes vs. no remitentes.
- Stickiness o Event Segmentation "Active users" por cohorte.

### 2.13 Revenue Analysis — corredores y segmentos que generan más revenue
- **Event Segmentation** de `remittance_completed`: *Sum of property* `gross_revenue_usd` y `net_revenue_usd`, Group by `corridor`, `delivery_method`, `payment_method`, `customer_type`.
- Take rate con Formula: `SUM(gross_revenue_usd) / SUM(send_amount_usd)`.
- Revenue por usuario: user property `lifetime_remittance_revenue_usd`.
- Siempre usar `value_stage = realized` (completed). Todo es **revenue simulado**.

### 2.14 Cross-product — ¿remesas complementa o desplaza?
- Comparar, antes y después del primer `remittance_completed`, la frecuencia de `transfer_confirmed` y `pay_service_completed` (Event Segmentation con cohortes por `first_remittance_at`).
- Cohorte "Multiproducto": remittance_completed ≥ 1 y (transfer_confirmed ≥ 1 o pay_service_completed ≥ 1) en 30 días.
- Interpretación: si la frecuencia de otros productos no cae tras la primera remesa, complementa; correlacional.

## 3. Cohortes

| Cohorte | Definición |
|---|---|
| Cotizó sin cuenta | `remittance_calculator_viewed` con `customer_type = anonymous`. |
| Registrado | `phone_submitted` ≥ 1. |
| KYC pendiente | user property `kyc_status` ∈ {pending, manual_review, rejected}. |
| KYC aprobado sin remesas | `kyc_status = approved` y `remittance_completed` = 0 (all time). |
| Activado en remesas | `remittance_completed` con `is_first_remittance = true` ≤ 7 días después de `phone_submitted`. |
| Recurrente | `remittance_completed` ≥ 2 en 30 días. |
| Inactivo | `lifetime_remittance_count` ≥ 1 y `remittance_completed` = 0 en los últimos 30 días. |
| Reactivado | Inactivo ≥ 30 días y `remittance_completed` ≥ 1 en los últimos 7. |
| Sensible al precio | `remittance_fee_details_viewed` ≥ 1 y `remittance_amount_changed` ≥ 2 en el intento, sin `remittance_completed`. |
| Vio / aplicó incentivo | `remittance_incentive_viewed` ≥ 1 / `remittance_incentive_applied` ≥ 1. |

## 4. Configuraciones pendientes en Amplitude

1. Crear el flag/experimento `remittance_pricing_transparency` (variantes `control`, `treatment`) en el deployment de Minders Pay (`client-e5i3wQ…`). Sin él, la app usa control sin exposición.
2. Planificar los eventos y propiedades en Amplitude Data a partir del tracking plan (descripciones, tipos, valores permitidos).
3. Marcar `remittance_completed` como evento clave y como evento de revenue en los gráficos que corresponda.
4. Configurar Guides & Surveys con las anclas `data-guide-anchor` (ver REMITTANCES_MODULE.md §10).
5. Para datos sintéticos: proyecto **sandbox** separado y su API key.
