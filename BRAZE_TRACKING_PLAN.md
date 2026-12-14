# Minders Pay · Tracking plan de Braze

> Actualizado con envíos internacionales: 6 eventos y 3 atributos nuevos (ver §1 "Eventos agregados" y §2). Banner nuevo opcional: placement `minders_remittances` (calculadora).

Fuente única: `BRAZE_EVENT_ALLOWLIST` y `BRAZE_ATTRIBUTE_KEYS` en `src/utils/braze.ts`.
Los nombres y valores son exactamente los de la implementación existente de Amplitude. No se inventa ninguna propiedad.

## 1. Eventos (allowlist)

| Evento | Se dispara en | Propiedades enviadas a Braze | Valores observados |
|---|---|---|---|
| `onboarding_started` | Login → "Regístrate gratis" | `account_type`, `flow_id` | `personal`, `onboarding_<uuid>` |
| `onboarding_completed` | Pantalla de bienvenida | `account_type`, `flow_id` | `personal` |
| `activation_started` | Montaje del dashboard | `activation_entry_point`, `account_type` | `dashboard`, `personal` |
| `transfer_started` | Montaje de *Transferir dinero* | `transfer_id`, `transfer_type`, `transfer_method`, `transfer_currency` | `transfer_<uuid>`, `p2p`, `app`, `USD` |
| `transfer_recipient_filled` | Primer destinatario elegido o escrito | `transfer_id`, `recipient_type`, `is_saved_recipient`, `validation_status` | `saved_contact` \| `manual`, `true` \| `false`, `success` |
| `transfer_confirmed` | "Confirmar y enviar" | `transfer_id`, `transfer_currency`, `transfer_amount_band`, `transaction_status` | `USD`, banda, `confirmed` |
| `transfer_cancelled` | "Continuar más tarde" o salida del flujo | `transfer_id`, `cancel_reason`, `transaction_status` | `continue_later` \| `exit_navigation`, `cancelled` |
| `first_transaction_completed` | Pantalla de éxito de transferencia, pago de servicio o recarga | `transaction_type`, `transaction_currency`, `amount_band`, `completion_status` | `transfer` \| `pay_services` \| `mobile_topup`, `USD`, banda, `success` |

**Bandas de monto** (lógica existente `amountBand()`): `0_50`, `51_100`, `101_500`, `501_1000`, `1001_5000`, `5000_plus`, `unknown`.

### Eventos agregados (envíos internacionales y KYC)

Solo los hitos útiles para engagement; la taxonomía conductual completa queda en Amplitude.

| Evento | Se dispara en | Propiedades enviadas a Braze | Caso de engagement |
|---|---|---|---|
| `kyc_validation_result` | Resultado del KYC (aprobado, rechazado, revisión manual) | `status`, `reason`, `retry_count` | KYC rechazado → recordatorio de reintento; revisión manual → aviso de aprobación. |
| `remittance_started` | "Continuar" en la calculadora | `remittance_flow_id`, `corridor`, `origin_country`, `destination_country`, `amount_band`, `entry_point`, `is_first_remittance` | Entrada al Canvas de recuperación de envío. |
| `remittance_continue_later_clicked` | "Continuar más tarde" (pasos 2–5) | `remittance_flow_id`, `corridor`, `abandonment_step`, `amount_band` | Abandono explícito con intención de volver. |
| `remittance_cancelled` | "Cancelar envío" o "Empezar de nuevo" | `remittance_flow_id`, `corridor`, `abandonment_step`, `cancel_reason`, `amount_band` | Abandono explícito. |
| `remittance_incentive_applied` | Incentivo aplicado | `remittance_flow_id`, `incentive_id`, `incentive_type`, `corridor` | Seguimiento de promociones. |
| `remittance_completed` | Procesamiento exitoso | `remittance_id`, `corridor`, `destination_country`, `delivery_method`, `payment_method`, `amount_band`, `send_amount_usd`, `is_first_remittance`, `remittance_sequence` | Conversión (sale del Canvas), bienvenida tras el primer envío, recurrencia. |

- **No** se envían a Braze montos en moneda local, revenue, nombres ni datos del beneficiario.
- `remittance_completed` se registra una sola vez por `remittance_id` (guarda persistente del módulo).
- Las remesas **no** emiten `first_transaction_completed`: el Canvas *DEMO 101 - First Transaction Recovery* no cambia de comportamiento.

Ningún otro evento de Amplitude se envía a Braze: resto de KYC, PIN, login, pagos, crédito, inversión ni los eventos conductuales de remesas.

### Reglas de envío propias de Braze

| Regla | Motivo |
|---|---|
| `first_transaction_completed` solo una vez por usuario (flag persistente `minders_braze_profile_<user_id>.first_transaction_logged`) | Conversión del Canvas sin duplicados. |
| `activation_started` una vez por sesión del navegador y nunca si `is_activated = true` | Amplitude lo emite en cada visita al dashboard; en Braze reingresaría usuarios al Canvas. |
| `onboarding_started` en espera si hay otro usuario identificado en el navegador | No contaminar el perfil anterior. |
| Propiedades string recortadas a 255 caracteres; solo string, number o boolean | Límites del SDK. |

### Cambios en Amplitude (intencionales y acotados)

- **Volver a editar** desde la confirmación ya **no** genera un segundo `transfer_started` con otro `transfer_id`: el intento se conserva. Lo pide el requerimiento de correlación por `transfer_id`.
- **`transfer_cancelled` ahora sí se emite** (antes la función existía pero no estaba conectada): `continue_later` y `exit_navigation`.
- En el recorrido de regresión (registro → transferencia → login), Amplitude recibe los mismos eventos, propiedades, valores, Identify y `setUserId` que en `main`.

> **Nota:** en Amplitude, `first_transaction_completed` se sigue emitiendo en **cada** operación exitosa (comportamiento actual, sin cambios). Si se quiere el mismo guard en Amplitude, basta con aplicar la condición de `brazeLogEvent` dentro de `trackFirstTransactionCompleted()`.

## 2. Custom Attributes

| Atributo | Tipo | Cuándo se actualiza | Valores |
|---|---|---|---|
| `registration_step` | String | Pasos existentes del Identify | `personal_data_completed`, `kyc_completed`, `pin_created`, `onboarding_completed` |
| `is_onboarded` | Boolean | `onboarding_started` → `false` · `onboarding_completed` → `true` | |
| `is_activated` | Boolean | `onboarding_started` → `false` · primera transacción → `true` | |
| `activation_phase` | String | `activation_started` → `started` · primera transacción → `activated` | |
| `activation_transaction_type` | String | Primera transacción | `transfer`, `pay_services`, `mobile_topup` |
| `account_type` | String | `onboarding_started` (o el primer evento que lo informe) | `personal` |
| `lifetime_remittance_count` | Number | Cada `remittance_completed` | 1, 2, 3… (ledger local) |
| `last_remittance_at` | **Date** | Cada `remittance_completed` | Fecha de la última remesa (para reactivación: "más de 30 días") |
| `preferred_corridor` | String | Cada `remittance_completed` | Corredor más frecuente, p. ej. `CL_CO` |

### Reglas

- Solo se llama a `setCustomUserAttribute` cuando el valor **cambia** respecto del último enviado para ese usuario.
- Un usuario ya onboarded no retrocede de `registration_step`.
- `activation_phase = started` nunca sobrescribe a un usuario `activated`. Login, recarga o volver al dashboard no tocan la activación.
- Con `is_activated = true`, las transacciones siguientes no modifican `activation_transaction_type`.
- `kyc_status` (Amplitude) no se envía a Braze como atributo; el resultado del KYC llega como evento `kyc_validation_result`.

### Atributos estándar (perfil)

| Atributo Braze | Origen en Minders Pay | Cuándo |
|---|---|---|
| `first_name` | Nombres | Registro (*Tus datos*) y edición en *Perfil* |
| `last_name` | Apellidos | Registro y edición en *Perfil* |
| `email` | Correo electrónico (debe tener formato válido) | Registro y edición en *Perfil* |
| `phone` | Celular, normalizado a E.164 (`+573001234567`) | Registro (paso del celular) y edición en *Perfil* |

- Se sincronizan desde `UserContext.updateUser()`, el punto único por donde pasan todos los cambios de perfil.
- Solo se envía lo que cambió respecto del último envío para ese usuario.
- No se envían: documento de identidad, PIN ni datos de destinatarios.

## 3. Limitación de la persistencia local

Sin backend, el "una sola vez" y el último valor de cada atributo viven en `localStorage` de cada navegador. En otro navegador, en incógnito o tras borrar datos, el mismo usuario podría volver a emitir `first_transaction_completed` en Braze. Para la demo se recomienda un celular ficticio nuevo por recorrido. En producción, esta garantía debe venir del backend o de Braze (filtros "primera vez" en el Canvas).
