# Minders Pay · Tracking plan de Braze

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

Ningún otro evento de Amplitude se envía a Braze: KYC, PIN, login, pagos, crédito ni inversión.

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

### Reglas

- Solo se llama a `setCustomUserAttribute` cuando el valor **cambia** respecto del último enviado para ese usuario.
- Un usuario ya onboarded no retrocede de `registration_step`.
- `activation_phase = started` nunca sobrescribe a un usuario `activated`. Login, recarga o volver al dashboard no tocan la activación.
- Con `is_activated = true`, las transacciones siguientes no modifican `activation_transaction_type`.
- `kyc_status` (Amplitude) no se envía a Braze.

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
