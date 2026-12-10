# Minders Pay · Integración de Braze Customer Engagement

Minders Pay es un ambiente de demostración de **Amplitude + Braze**. Esta integración agrega Braze como capa de Customer Engagement sin modificar el diseño, la navegación, Amplitude Analytics, Amplitude Experiment ni el tracking plan existente.

- SDK: `@braze/web-sdk` **7.1.x** (npm, empaquetado por Vite)
- Despliegue: GitHub Pages en `https://minders-demo.github.io/MindersPay/`
- Sin backend. Solo datos ficticios.

---

## 1. Arquitectura

```
Pantallas de Minders Pay
        │  trackXxx() / identifyUserByPhone()
        ▼
Tracking Layer  ── src/utils/amplitude.ts  (safeTrack · identifyUser)
        │
        ├──► Amplitude (sin cambios: mismo payload, mismos eventos)
        │
        └──► src/utils/braze.ts
               ├─ allowlist de 14 eventos + selección de propiedades
               ├─ 6 custom attributes con reglas de negocio
               ├─ identidad (external_id = user_id de Amplitude)
               └─ canales: IAM · Content Cards · Banners · Web Push · Email
```

- `safeTrack()` arma el payload **una sola vez**. Primero lo entrega a `brazeLogEvent()` (que aplica la allowlist) y después a Amplitude, exactamente como antes.
- `identifyUser()` entrega las mismas propiedades a `brazeSyncIdentifyProperties()`, que solo sincroniza los 6 atributos definidos.
- **Independencia:** si el script de Amplitude no carga, Braze sigue recibiendo eventos. Si Braze está apagado, no está configurado o falla, todas sus funciones son no-op y la app funciona igual. Ninguno de los dos SDK llama al otro.

### Archivos

| Archivo | Rol |
|---|---|
| `src/utils/braze.ts` | Servicio centralizado de Braze (init, identidad, eventos, atributos, canales, push, deep links). |
| `src/utils/amplitude.ts` | Tracking Layer: ahora también distribuye a Braze. Agrega `hasActiveTransferFlow()` y `getAmplitudeDiagnostics()`. |
| `src/utils/integrationLog.ts` | Bitácora técnica en memoria para la Integration Console. |
| `src/utils/session.ts` | Cierre de sesión seguro y protección de deep links. |
| `src/components/braze/*` | `BrazeBanner`, `BrazeContentCards`, `BrazeSettings`, hooks de estado. |
| `src/screens/IntegrationConsole.tsx` | Minders Pay \| Integration Console. |
| `public/service-worker.js` | Service worker oficial de Braze (Web Push). |
| `src/vite-env.d.ts` | Tipos de las variables `VITE_BRAZE_*`. |

---

## 2. Configuración

| Variable | Valor | Notas |
|---|---|---|
| `VITE_BRAZE_API_KEY` | SDK API Key de la **app Web** del workspace de demo | Identificador público. Nunca una REST API Key. |
| `VITE_BRAZE_SDK_ENDPOINT` | p. ej. `sdk.iad-0X.braze.com` | Debe suministrarlo el propietario. Sin `https://`. |
| `VITE_BRAZE_ENABLED` | `true` / `false` | Cualquier valor distinto de `true` deja la app sin Braze. |
| `VITE_BRAZE_ALLOW_USER_JS` | `true` (defecto) | Necesario para **HTML IAM y Banners** (`allowUserSuppliedJavascript`). |
| `VITE_BRAZE_LOGGING` | `false` | `true` muestra los logs del SDK en la consola. |

**Local:** copia `.env.example` a `.env.local` y completa los valores.

**Valores del workspace de demo:** endpoint `sdk.iad-06.braze.com` · API Key Web `0dc17891-c8b6-4ae2-8a94-9cec71b70a98`.

**GitHub Actions:** `deploy.yml` usa esos valores por defecto, con Braze habilitado. Si existen Actions Variables con el mismo nombre (*Settings → Secrets and variables → Actions → Variables*), tienen prioridad: así puedes cambiar de app o apagar Braze (`VITE_BRAZE_ENABLED=false`) sin tocar el código.

> Las variables `VITE_*` quedan dentro del JavaScript publicado. Por eso solo se usan identificadores públicos del SDK.

### Encender o apagar Braze sin romper Minders Pay

1. **Por build:** `VITE_BRAZE_ENABLED=false`.
2. **En caliente, por navegador:** botón *Desactivar/Reactivar Braze* en la Integration Console, o agregar `?braze=off` / `?braze=on` a la URL. Se guarda en `localStorage` y aplica al recargar.

### Inicialización (`initBraze()` en `main.tsx`)

`initialize()` → `changeUser(user_id persistido)` → `automaticallyShowInAppMessages()` → suscripciones a Content Cards, Banners e IAM → `openSession()` → `requestBannersRefresh()`. Este orden sigue la documentación del SDK: `changeUser` y las suscripciones van antes de `openSession`.

---

## 3. Identidad

- **external_id = user_id de Amplitude**: `user_` + los primeros 16 hex de `SHA-256(teléfono E.164 sin "+")`, generado por `src/utils/userId.ts` (sin cambios). No hay un segundo identificador.
- `identifyUserByPhone()` llama a `amplitude.setUserId(userId)` y a `brazeChangeUser(userId)`.
- **Recarga:** `initBraze()` restaura el `minders_user_id` persistido antes de abrir la sesión.
- **Comportamiento anónimo:** los eventos previos a la identificación (p. ej. `onboarding_started`) viajan como usuario anónimo. Con el primer `changeUser`, Braze fusiona ese historial en el perfil identificado.
- **Nuevo registro con un usuario anterior aún identificado en el navegador:** `onboarding_started` queda en espera y se envía al perfil nuevo cuando registra su celular. Así no se marca como "no onboarded" al usuario anterior.
- **Cambio de usuario:** `changeUser` limpia de inmediato las tarjetas y banners en pantalla y pide un refresh para el nuevo usuario.
- **Cierre de sesión** ("Cerrar sesión" del menú lateral): flush de lo pendiente y luego `wipeData()`, como recomienda Braze para que los mensajes cacheados no queden visibles para el siguiente usuario. Mientras la sesión está cerrada no se muestran Content Cards ni Banners. Amplitude **no** cambia (hoy no resetea su `user_id` al salir).
- **Login por email:** no genera `user_id`, igual que hoy. Ambos SDK conservan la identidad persistida del navegador. Si no hay ninguna, ambos quedan anónimos.
- **Perfil → atributos estándar de Braze** (decisión del propietario, 3 dic 2026): al registrarse y en cada cambio guardado en *Perfil → Datos personales*, Minders Pay envía `first_name`, `last_name`, `email` y `phone` (celular en E.164, con `setPhoneNumber`). Solo se envían los campos que cambiaron. Si el registro empieza mientras otro usuario sigue identificado en el navegador, los datos esperan al nuevo perfil.
- **Nunca se envían** el documento de identidad, el PIN, montos crudos ni destinatarios. Amplitude sigue sin recibir el teléfono ni los datos personales.
- **Efecto sobre la seudonimización:** como el `user_id` es un hash del celular y ahora el celular también está en Braze, en Braze el External ID queda asociado al teléfono real. Para la demo se usan solo celulares ficticios.

### Inconsistencias detectadas (documentadas, no corregidas)

1. **Email vs. teléfono:** un usuario que entra por email en un navegador nuevo queda anónimo en Amplitude y en Braze. Si entra por teléfono, queda identificado. La misma persona puede tener historiales distintos.
2. **Login por email después de otro usuario:** se conserva el `user_id` del último teléfono identificado en ese navegador. Es el comportamiento actual de Amplitude, y Braze lo replica para mantener la paridad.
3. **Re-registro con un teléfono existente:** se obtiene el mismo `user_id`. En Braze, el historial anónimo previo no se fusiona con un `external_id` que ya existe. Para cada demo conviene un número nuevo (la consola los genera).
4. **Permiso push compartido:** el permiso de notificaciones es por origen (`minders-demo.github.io`). Si se concedió en otra demo (p. ej. MindersMall), el SDK registra la suscripción de Minders Pay al abrir sesión sin mostrar aviso. «Activar notificaciones» usa `registerPush()` en ese caso.
5. **Amplitude Web Experiment:** en producción hay una variante visual que cambia el texto de un botón naranja (aparece como «Enviar platica🤑» incluso en la Integration Console). Conviene acotar el selector CSS de ese experimento en Amplitude a la pantalla donde se quiere aplicar.
6. **Origen compartido:** todas las apps de `minders-demo.github.io` comparten `localStorage` (por ejemplo `minders_user_id`) y las cookies del dominio. Si en el mismo navegador se usan otras demos de Minders, la identidad puede cruzarse.

---

## 4. Tracking plan hacia Braze

Ver `BRAZE_TRACKING_PLAN.md`. Resumen:

- Allowlist de **14 eventos** (8 originales + `kyc_validation_result` y 5 de envíos internacionales), cada uno con sus propiedades priorizadas. Ver BRAZE_TRACKING_PLAN.md.
- **6 custom attributes**, que solo se envían cuando cambia el valor (`setCustomUserAttribute`).
- `first_transaction_completed` se envía **una sola vez por usuario y navegador**.
- `activation_started` llega a Braze una vez por sesión del navegador y nunca para usuarios ya activados. Amplitude lo sigue recibiendo en cada visita al dashboard.
- Flush automático cerca de 1 s después de cada evento, para que el Canvas evalúe rápido.

---

## 5. Abandono de transferencia

- **Continuar más tarde** (en *Transferir dinero* y en *Confirma el envío*): `transfer_cancelled` con `cancel_reason = continue_later` y regreso al dashboard. No se guarda borrador: la recuperación del abandono la hace Braze (IAM, Content Card, push o email) y, al volver, el formulario empieza vacío.
- **Salida por la navegación existente** (Volver al inicio, menú, navegación inferior, botón atrás): `transfer_cancelled` con `cancel_reason = exit_navigation`.
- **Volver a editar** desde la confirmación **no** cancela. Conserva el mismo `transfer_id` y los datos del formulario, y ya no registra un segundo `transfer_started` para el mismo intento.
- No depende del cierre de la pestaña.

---

## 6. Canales

| Canal | Implementación |
|---|---|
| **In-App Messages** | `automaticallyShowInAppMessages()`: modal, slide-up, full screen y HTML (este último solo con `VITE_BRAZE_ALLOW_USER_JS=true`). z-index del SDK (9001+) por encima del layout. Ningún IAM se construye en React. |
| **Content Cards** | `subscribeToContentCardsEvents()` (SDK ≥ 7). UI propia con imagen, título, descripción, CTA, URL, no leída, vencimiento y dismiss. Impresión cuando la tarjeta es visible (≥ 50 %, `IntersectionObserver`), una vez por carga. Clic con `logContentCardClick`, dismiss con `logCardDismissal`. Las tarjetas de control no se muestran, solo registran impresión. |
| **Banners** | `subscribeToBannersEvents()` + `requestBannersRefresh()` + `insertBanner()`. Placements `minders_home`, `minders_transfer`, `minders_benefits` y `minders_remittances` (calculadora de envíos al exterior). Sin Banner no se renderiza contenedor (altura 0). |
| **Web Push** | `public/service-worker.js` → `/MindersPay/service-worker.js`, scope `/MindersPay/`. El SW oficial de Braze abre `"/"` cuando el push no trae URL, y en GitHub Pages eso es la landing del dominio. Por eso el SW de Minders Pay envuelve el listener `notificationclick` de Braze y redirige esos casos a `/MindersPay/#/dashboard`; el clic se sigue registrando en Braze. Usa `skipWaiting`/`clients.claim` para que las nuevas versiones apliquen de inmediato. El permiso solo se pide con clic en *Perfil → Configuración → Activar notificaciones* o en la consola. |
| **Email** | `setEmail` (junto con `setFirstName`, `setLastName` y `setPhoneNumber`) en el registro y en cada edición de Perfil. Envío y suscripción se gestionan en Braze. |

**Ubicación de Content Cards** (key-value `placement` en Braze): `dashboard`, `notifications`, `benefits`. Acepta varios valores separados por coma. Sin key-value, la tarjeta se muestra en `dashboard` y en `notifications`.

---

## 7. Integration Console

*Perfil → Configuración → Minders Pay | Integration Console* (`#/integration_console`).

Tiene dos columnas independientes:

- **Amplitude:** inicialización, User ID, Device ID, Session ID, estado de Experiment con sus variantes en caché (leerlas no genera exposiciones) y eventos.
- **Braze:** estado, External ID, coincidencia con Amplitude, endpoint, API Key configurada, HTML IAM/Banners, Web Push, Content Cards por placement, Banners por placement, custom attributes y registro técnico.

**Estados del registro** (de menor a mayor evidencia):

1. **Registrado localmente:** la Tracking Layer procesó la llamada.
2. **Aceptado / encolado por el SDK:** `logCustomEvent` o `setCustomUserAttribute` retornó `true`.
3. **Enviado:** el endpoint respondió OK (flush exitoso; en Content Cards y Banners, `AnalyticsAction.FLUSHED`).
4. **Omitido** o **No enviado**, cuando corresponde.

La **recepción verificada en Braze** no se afirma nunca desde la app. Se comprueba en *User Search* o *Event User Log*.

**Acciones:** actualizar Content Cards, actualizar Banners, data flush, habilitar push, copiar External ID, limpiar registro, desactivar o reactivar Braze, iniciar onboarding con un usuario nuevo (celular ficticio prellenado) e identificar con un número de demo.

---

## 8. Pruebas

Ver la sección "Pruebas realizadas" en `BRAZE_DEMO_GUIDE.md`.
