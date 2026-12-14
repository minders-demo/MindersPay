// =============================================================================
// MindersPay — Servicio centralizado de Braze (Customer Engagement)
// -----------------------------------------------------------------------------
// Arquitectura:  Minders Pay → Tracking Layer (amplitude.ts) → Amplitude + Braze
//
// Reglas de este módulo:
//   1. No depende del SDK de Amplitude. Si Amplitude no carga, Braze funciona.
//   2. Si Braze está deshabilitado o falla, todas las funciones son no-op seguras.
//   3. Solo salen hacia Braze los 8 eventos de la allowlist y los 6 custom
//      attributes definidos. Nunca teléfono, documento, PIN, montos crudos ni
//      datos de destinatarios.
//   4. El external_id de Braze es exactamente el user_id de Amplitude
//      (user_<sha256(teléfono E.164)[0..16]>). No se genera otro identificador.
//
// API oficial utilizada: @braze/web-sdk 7.x (ver BRAZE_INTEGRATION.md).
// =============================================================================

import * as braze from '@braze/web-sdk';
import { getPersistedIdentity, isValidE164Phone, normalizePhoneToE164 } from './userId';
import {
  logIntegration,
  updateIntegrationEntry,
  type IntegrationStatus,
} from './integrationLog';

// ─── Configuración (variables VITE: visibles en el frontend) ────────────────
const ENV = import.meta.env;
const API_KEY = (ENV.VITE_BRAZE_API_KEY ?? '').trim();
const SDK_ENDPOINT = (ENV.VITE_BRAZE_SDK_ENDPOINT ?? '')
  .trim()
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');
const ENABLED_BY_BUILD = (ENV.VITE_BRAZE_ENABLED ?? '').trim().toLowerCase() === 'true';
const ALLOW_USER_JS = (ENV.VITE_BRAZE_ALLOW_USER_JS ?? 'true').trim().toLowerCase() !== 'false';
const SDK_LOGGING = (ENV.VITE_BRAZE_LOGGING ?? '').trim().toLowerCase() === 'true';
const BASE_URL = ENV.BASE_URL || '/';
const APP_VERSION = __APP_VERSION__;

export const BRAZE_SERVICE_WORKER_PATH = `${BASE_URL}service-worker.js`;
export const BRAZE_SERVICE_WORKER_SCOPE = BASE_URL;

const RUNTIME_SWITCH_KEY = 'minders_braze_runtime';
const LOGGED_OUT_KEY = 'minders_braze_logged_out';
const PROFILE_STATE_PREFIX = 'minders_braze_profile_';
const ANONYMOUS_PROFILE = '__anonymous__';
const ACTIVATION_SENT_PREFIX = 'minders_braze_activation_started_';
const PENDING_ONBOARDING_TTL_MS = 30 * 60 * 1000;

// ─── Tracking plan de Braze ─────────────────────────────────────────────────
/**
 * Allowlist de eventos → propiedades que viajan a Braze.
 * Las propiedades se toman del payload que ya construye la Tracking Layer
 * para Amplitude; aquí solo se selecciona el subconjunto relevante.
 */
export const BRAZE_EVENT_ALLOWLIST: Readonly<Record<string, readonly string[]>> = {
  onboarding_started: ['account_type', 'flow_id'],
  onboarding_completed: ['account_type', 'flow_id'],
  activation_started: ['activation_entry_point', 'account_type'],
  transfer_started: ['transfer_id', 'transfer_type', 'transfer_method', 'transfer_currency'],
  transfer_recipient_filled: ['transfer_id', 'recipient_type', 'is_saved_recipient', 'validation_status'],
  transfer_confirmed: ['transfer_id', 'transfer_currency', 'transfer_amount_band', 'transaction_status'],
  transfer_cancelled: ['transfer_id', 'cancel_reason', 'transaction_status'],
  first_transaction_completed: ['transaction_type', 'transaction_currency', 'amount_band', 'completion_status'],

  // KYC rechazado / en revisión (casos de engagement de recuperación).
  kyc_validation_result: ['status', 'reason', 'retry_count'],

  // Envíos internacionales: solo los hitos útiles para engagement. La taxonomía
  // completa de comportamiento queda únicamente en Amplitude.
  remittance_started: ['remittance_flow_id', 'corridor', 'origin_country', 'destination_country', 'amount_band', 'entry_point', 'is_first_remittance'],
  remittance_continue_later_clicked: ['remittance_flow_id', 'corridor', 'abandonment_step', 'amount_band'],
  remittance_cancelled: ['remittance_flow_id', 'corridor', 'abandonment_step', 'cancel_reason', 'amount_band'],
  remittance_incentive_applied: ['remittance_flow_id', 'incentive_id', 'incentive_type', 'corridor'],
  remittance_completed: ['remittance_id', 'corridor', 'destination_country', 'delivery_method', 'payment_method', 'amount_band', 'send_amount_usd', 'is_first_remittance', 'remittance_sequence'],
};

export const BRAZE_ATTRIBUTE_KEYS = [
  'registration_step',
  'is_onboarded',
  'is_activated',
  'activation_phase',
  'activation_transaction_type',
  'account_type',
  // Envíos internacionales (se actualizan solo tras una remesa completada).
  'lifetime_remittance_count',
  'last_remittance_at',
  'preferred_corridor',
] as const;

/** Atributos que se envían a Braze como fecha (Date) y se guardan como ISO string. */
const DATE_ATTRIBUTES = new Set<string>(['last_remittance_at']);

type BrazeAttributeKey = (typeof BRAZE_ATTRIBUTE_KEYS)[number];
type BrazeAttributeValue = string | boolean | number;
export type BrazeAttributes = Partial<Record<BrazeAttributeKey, BrazeAttributeValue>>;

export const BRAZE_BANNER_PLACEMENTS = [
  'minders_home',
  'minders_transfer',
  'minders_benefits',
  'minders_remittances',
] as const;
export type BrazeBannerPlacement = (typeof BRAZE_BANNER_PLACEMENTS)[number];

export const CONTENT_CARD_PLACEMENTS = ['dashboard', 'notifications', 'benefits'] as const;
export type ContentCardPlacement = (typeof CONTENT_CARD_PLACEMENTS)[number];

// ─── Estado observable (para React y la Integration Console) ────────────────
export type BrazeStatus =
  | 'not_started'
  | 'disabled_by_config'
  | 'disabled_runtime'
  | 'missing_config'
  | 'init_failed'
  | 'initialized';

export interface BrazePushState {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  granted: boolean;
  blocked: boolean;
  serviceWorker: 'unknown' | 'registered' | 'not_registered' | 'unsupported';
}

interface ProfileState extends BrazeAttributes {
  first_transaction_logged?: boolean;
  // Último valor enviado de los atributos estándar (para no reenviar sin cambios).
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
}

/** Datos de perfil de Minders Pay que se sincronizan con los atributos estándar de Braze. */
export interface BrazeProfileFields {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

export const BRAZE_STANDARD_ATTRIBUTES = ['first_name', 'last_name', 'email', 'phone'] as const;

export interface BrazeSnapshot {
  status: BrazeStatus;
  statusDetail: string;
  endpoint: string | null;
  apiKeyConfigured: boolean;
  allowUserJs: boolean;
  externalId: string | null;
  deviceId: string | null;
  loggedOut: boolean;
  cards: braze.Card[];
  cardsLastSyncAt: number | null;
  cardsError: string | null;
  banners: Record<string, braze.Banner | undefined>;
  bannersLastSyncAt: number | null;
  bannersError: string | null;
  push: BrazePushState;
  attributes: BrazeAttributes;
  pendingOnboarding: boolean;
}

let initialized = false;
let initAttempted = false;
let currentExternalId: string | null = null;
let cachedCards: braze.Card[] = [];
let cachedBanners: Record<string, braze.Banner | undefined> = {};
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingFlushEntryIds: number[] = [];
let pendingOnboarding:
  | { at: number; events: Array<{ name: string; props: Record<string, unknown> }> }
  | null = null;
let pendingProfile: BrazeProfileFields | null = null;
const impressedCardIds = new Set<string>();
const listeners = new Set<() => void>();

let snapshot: BrazeSnapshot = {
  status: 'not_started',
  statusDetail: 'Braze aún no se ha inicializado.',
  endpoint: SDK_ENDPOINT || null,
  apiKeyConfigured: Boolean(API_KEY),
  allowUserJs: ALLOW_USER_JS,
  externalId: null,
  deviceId: null,
  loggedOut: false,
  cards: [],
  cardsLastSyncAt: null,
  cardsError: null,
  banners: {},
  bannersLastSyncAt: null,
  bannersError: null,
  push: initialPushState(),
  attributes: {},
  pendingOnboarding: false,
};

function emit(patch: Partial<BrazeSnapshot> = {}): void {
  const loggedOut = isLoggedOut();
  snapshot = {
    ...snapshot,
    ...patch,
    loggedOut,
    externalId: currentExternalId,
    deviceId: initialized ? safe(() => braze.getDeviceId() ?? null, null) : null,
    // Al cerrar sesión nunca se exponen comunicaciones cacheadas.
    cards: loggedOut ? [] : cachedCards,
    banners: loggedOut ? {} : cachedBanners,
    attributes: readProfileState(profileKey()),
    pendingOnboarding: pendingOnboarding !== null,
  };
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Sin acción.
    }
  });
}

export function subscribeBraze(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBrazeSnapshot(): BrazeSnapshot {
  return snapshot;
}

export function isBrazeReady(): boolean {
  return initialized;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function readStorage(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage | undefined, key: string, value: string | null): void {
  try {
    if (!storage) return;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Storage bloqueado: la app sigue funcionando.
  }
}

function isLoggedOut(): boolean {
  return readStorage(localStorage, LOGGED_OUT_KEY) === '1';
}

function profileKey(externalId: string | null = currentExternalId): string {
  return `${PROFILE_STATE_PREFIX}${externalId ?? ANONYMOUS_PROFILE}`;
}

function readProfileState(key: string): ProfileState {
  const raw = readStorage(localStorage, key);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ProfileState) : {};
  } catch {
    return {};
  }
}

function writeProfileState(key: string, state: ProfileState): void {
  writeStorage(localStorage, key, JSON.stringify(state));
}

function initialPushState(): BrazePushState {
  const hasNotification = typeof window !== 'undefined' && 'Notification' in window;
  const hasPushManager = typeof window !== 'undefined' && 'PushManager' in window;
  const hasServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const permission = hasNotification ? Notification.permission : 'unsupported';
  return {
    supported: hasNotification && hasPushManager && hasServiceWorker,
    permission,
    granted: permission === 'granted',
    blocked: permission === 'denied',
    serviceWorker: hasServiceWorker ? 'unknown' : 'unsupported',
  };
}

/** Normaliza propiedades a tipos aceptados por Braze (string ≤255, number, boolean). */
function pickProperties(
  payload: Record<string, unknown>,
  allowed: readonly string[]
): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};
  allowed.forEach((key) => {
    const value = payload[key];
    if (typeof value === 'string' && value.trim() !== '') result[key] = value.slice(0, 255);
    else if (typeof value === 'number' && Number.isFinite(value)) result[key] = value;
    else if (typeof value === 'boolean') result[key] = value;
  });
  return result;
}

function statusLabel(ok: boolean | undefined): IntegrationStatus {
  return ok ? 'sdk_queued' : 'not_sent';
}

function notReadyDetail(): string {
  if (isLoggedOut()) return 'Sesión cerrada: Braze no recibe datos hasta el siguiente login.';
  return snapshot.statusDetail;
}

function scheduleFlush(entryId?: number): void {
  if (entryId !== undefined) pendingFlushEntryIds.push(entryId);
  if (!initialized || flushTimer) return;
  // Envío casi inmediato: en la demo, el Canvas debe evaluar el evento sin
  // esperar el intervalo estándar de 10 s del SDK.
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushNow();
  }, 1000);
}

/** Ejecuta un data flush y actualiza la bitácora con el resultado real. */
export function flushNow(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!initialized) {
      resolve(false);
      return;
    }
    const ids = pendingFlushEntryIds.splice(0);
    try {
      braze.requestImmediateDataFlush((success) => {
        ids.forEach((id) =>
          updateIntegrationEntry(
            id,
            success
              ? { status: 'sent', detail: 'Flush exitoso: el endpoint SDK de Braze respondió OK.' }
              : { detail: 'Flush fallido: el SDK conserva el dato y reintentará.' }
          )
        );
        resolve(success);
      });
    } catch {
      resolve(false);
    }
  });
}

// ─── Inicialización ──────────────────────────────────────────────────────────
function applyRuntimeSwitchFromUrl(): void {
  try {
    const param = new URLSearchParams(window.location.search).get('braze');
    if (param === 'off') writeStorage(localStorage, RUNTIME_SWITCH_KEY, 'off');
    if (param === 'on') writeStorage(localStorage, RUNTIME_SWITCH_KEY, null);
  } catch {
    // Sin acción.
  }
}

export function isBrazeRuntimeDisabled(): boolean {
  return readStorage(localStorage, RUNTIME_SWITCH_KEY) === 'off';
}

/**
 * Interruptor en caliente (sin rebuild). Se guarda en este navegador y
 * requiere recargar la página para iniciar o detener el SDK limpiamente.
 */
export function setBrazeRuntimeEnabled(enabled: boolean): void {
  writeStorage(localStorage, RUNTIME_SWITCH_KEY, enabled ? null : 'off');
}

export function initBraze(): void {
  if (initAttempted) return;
  initAttempted = true;
  applyRuntimeSwitchFromUrl();

  if (!ENABLED_BY_BUILD) {
    emit({ status: 'disabled_by_config', statusDetail: 'VITE_BRAZE_ENABLED no es "true" en este build.' });
    return;
  }
  if (isBrazeRuntimeDisabled()) {
    emit({ status: 'disabled_runtime', statusDetail: 'Braze fue desactivado en este navegador desde la Integration Console.' });
    return;
  }
  if (!API_KEY || !SDK_ENDPOINT) {
    emit({
      status: 'missing_config',
      statusDetail: 'Faltan VITE_BRAZE_API_KEY y/o VITE_BRAZE_SDK_ENDPOINT.',
    });
    console.info('[MindersBraze] Braze deshabilitado: falta API Key o SDK Endpoint.');
    return;
  }

  try {
    const ok = braze.initialize(API_KEY, {
      baseUrl: SDK_ENDPOINT,
      enableLogging: SDK_LOGGING,
      allowUserSuppliedJavascript: ALLOW_USER_JS,
      serviceWorkerLocation: BRAZE_SERVICE_WORKER_PATH,
      serviceWorkerScope: BRAZE_SERVICE_WORKER_SCOPE,
      appVersion: APP_VERSION,
      localization: 'es',
      // Demo: permite disparar IAMs consecutivos con menos espera (mínimo recomendado: 10 s).
      minimumIntervalBetweenTriggerActionsInSeconds: 10,
    });

    if (!ok) {
      emit({ status: 'init_failed', statusDetail: 'braze.initialize() retornó false (API Key/endpoint inválidos, opt-out o bot).' });
      return;
    }

    initialized = true;
    currentExternalId = safe(() => braze.getUser()?.getUserId() ?? null, null);

    // 1) Identidad ANTES de openSession (evita un session_start adicional).
    const { userId } = getPersistedIdentity();
    if (userId && !isLoggedOut() && currentExternalId !== userId) {
      changeUserInternal(userId, 'Identidad persistida restaurada al cargar la app');
    }

    // 2) Canales: suscripciones ANTES de openSession, según la documentación.
    braze.automaticallyShowInAppMessages();
    braze.subscribeToInAppMessage((message) => {
      const isControl = message instanceof braze.ControlMessage;
      logIntegration({
        system: 'braze',
        kind: 'channel',
        name: isControl ? 'iam_control_received' : 'iam_received',
        status: 'sent',
        detail: isControl
          ? 'Mensaje de control (grupo de control): no se muestra.'
          : 'In-App Message entregado por Braze al navegador; el SDK lo muestra automáticamente.',
      });
    });
    braze.subscribeToContentCardsEvents(handleContentCardsEvent);
    // Al volver a la pestaña (p. ej. tras tocar un push) se piden tarjetas nuevas.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void requestContentCardsRefresh();
    });
    braze.subscribeToBannersEvents(handleBannersEvent);

    // 3) Sesión y primera carga de Banners.
    braze.openSession();
    requestBannersRefresh();

    emit({ status: 'initialized', statusDetail: `SDK inicializado contra ${SDK_ENDPOINT}.` });
    void refreshPushState();
    // El SDK sincroniza el token push al abrir sesión si el permiso ya existe.
    setTimeout(() => void refreshPushState(), 4000);
  } catch (error) {
    initialized = false;
    console.error('[MindersBraze] Error inicializando Braze', error);
    emit({ status: 'init_failed', statusDetail: 'Excepción durante braze.initialize(). Ver consola.' });
  }
}

// ─── Identidad ───────────────────────────────────────────────────────────────
function changeUserInternal(userId: string, reason: string): void {
  if (!initialized || !userId) return;
  const previous = currentExternalId;
  if (previous === userId) return;

  // Si el perfil actual es anónimo, Braze fusiona su historial con el primer
  // usuario identificado. Replicamos esa fusión en el estado local.
  if (!previous) {
    const targetKey = profileKey(userId);
    const anonymousKey = profileKey(null);
    const target = readProfileState(targetKey);
    if (Object.keys(target).length === 0) {
      writeProfileState(targetKey, readProfileState(anonymousKey));
    }
    writeStorage(localStorage, anonymousKey, null);
  }

  try {
    braze.changeUser(userId);
  } catch (error) {
    console.error('[MindersBraze] Error en changeUser', error);
    return;
  }

  currentExternalId = userId;
  writeStorage(localStorage, LOGGED_OUT_KEY, null);
  // Nunca mostrar tarjetas/banners del usuario anterior.
  cachedCards = [];
  cachedBanners = {};
  impressedCardIds.clear();

  logIntegration({
    system: 'braze',
    kind: 'identity',
    name: 'changeUser',
    props: { external_id: userId, previous_external_id: previous ?? 'anonymous' },
    status: 'sdk_queued',
    detail: reason,
  });

  emit();
  safe(() => braze.requestContentCardsRefresh(), undefined);
}

/**
 * Identifica al usuario en Braze con el MISMO user_id de Amplitude.
 * Lo invoca la Tracking Layer (identifyUserByPhone / setAmplitudeUserId).
 */
export function brazeChangeUser(userId: string, reason = 'Identificación por teléfono'): void {
  if (!userId || userId.length < 5) return;
  writeStorage(localStorage, LOGGED_OUT_KEY, null);
  if (!initialized) {
    emit();
    return;
  }
  changeUserInternal(userId, reason);
  flushPendingOnboarding(userId);
  emit();
}

/** Un login (no un registro) descarta cualquier onboarding_started en espera. */
export function brazeDiscardPendingOnboarding(): void {
  pendingProfile = null;
  if (!pendingOnboarding) return;
  pendingOnboarding = null;
  logIntegration({
    system: 'braze',
    kind: 'event',
    name: 'onboarding_started',
    status: 'skipped',
    detail: 'Descartado: el usuario inició sesión en lugar de completar el registro.',
  });
  emit();
}

/** Login exitoso: reactiva la sesión de Braze con la identidad persistida (misma de Amplitude). */
export function brazeResumeSessionAfterLogin(): void {
  pendingOnboarding = null;
  pendingProfile = null;
  writeStorage(localStorage, LOGGED_OUT_KEY, null);
  const { userId } = getPersistedIdentity();
  if (initialized && userId) changeUserInternal(userId, 'Login con identidad persistida');
  emit();
}

/**
 * Cierre de sesión: envía lo pendiente y luego borra los datos locales del SDK
 * (recomendación de Braze para que mensajes y banners cacheados no queden
 * visibles para el siguiente usuario). Amplitude no se modifica.
 */
export function brazeLogout(): void {
  pendingOnboarding = null;
  pendingProfile = null;
  writeStorage(localStorage, LOGGED_OUT_KEY, '1');
  cachedCards = [];
  cachedBanners = {};
  impressedCardIds.clear();

  if (!initialized) {
    emit();
    return;
  }

  const previous = currentExternalId;
  const entryId = logIntegration({
    system: 'braze',
    kind: 'identity',
    name: 'logout',
    props: { external_id: previous ?? 'anonymous' },
    status: 'local',
    detail: 'Flush de datos pendientes y wipeData() del SDK.',
  });

  safe(
    () =>
      braze.requestImmediateDataFlush(() => {
        // Si entretanto se identificó a otra persona, no se borra su sesión.
        if (currentExternalId !== previous || !isLoggedOut()) {
          updateIntegrationEntry(entryId, { status: 'skipped', detail: 'wipeData omitido: ya hay una nueva identificación.' });
          return;
        }
        safe(() => braze.wipeData(), undefined);
        currentExternalId = null;
        writeStorage(localStorage, profileKey(null), null);
        updateIntegrationEntry(entryId, { status: 'sdk_queued' });
        emit();
      }),
    undefined
  );
  emit();
}

// ─── Eventos ─────────────────────────────────────────────────────────────────
/**
 * Punto único de salida de eventos hacia Braze. Lo invoca safeTrack() con el
 * mismo payload que recibe Amplitude; aquí se aplica la allowlist.
 */
export function brazeLogEvent(eventName: string, payload: Record<string, unknown>): void {
  const allowed = BRAZE_EVENT_ALLOWLIST[eventName];
  if (!allowed) return; // Fuera del tracking plan de Braze: no sale.

  try {
    const props = pickProperties(payload, allowed);
    const state = readProfileState(profileKey());

    // first_transaction_completed: una sola vez por usuario (persistencia local).
    if (eventName === 'first_transaction_completed' && state.first_transaction_logged) {
      logIntegration({
        system: 'braze',
        kind: 'event',
        name: eventName,
        props,
        status: 'skipped',
        detail: 'Ya registrado para este usuario en este navegador (guard de primera transacción).',
      });
      return;
    }

    // activation_started: Amplitude lo recibe en cada visita al dashboard.
    // Braze solo lo recibe una vez por sesión del navegador y nunca para usuarios ya activados.
    if (eventName === 'activation_started') {
      const sessionKey = `${ACTIVATION_SENT_PREFIX}${currentExternalId ?? ANONYMOUS_PROFILE}`;
      if (state.is_activated === true || readStorage(sessionStorage, sessionKey) === '1') {
        logIntegration({
          system: 'braze',
          kind: 'event',
          name: eventName,
          props,
          status: 'skipped',
          detail:
            state.is_activated === true
              ? 'Usuario ya activado: no se reenvía activation_started.'
              : 'Ya enviado en esta sesión del navegador.',
        });
        return;
      }
    }

    // onboarding_started con un usuario identificado en el navegador: el
    // registro pertenece a una persona nueva. Se pospone hasta identificarla
    // para no marcar como "no onboarded" al usuario anterior.
    if (eventName === 'onboarding_started' && initialized && currentExternalId) {
      pendingOnboarding = { at: Date.now(), events: [{ name: eventName, props }] };
      logIntegration({
        system: 'braze',
        kind: 'event',
        name: eventName,
        props,
        status: 'local',
        detail: 'En espera: se enviará al perfil del nuevo usuario cuando registre su celular.',
      });
      emit();
      return;
    }

    // Registro nuevo en un navegador con sesión cerrada (perfil ya anónimo):
    // el registro reabre la sesión de Braze para la persona que se registra.
    if (eventName === 'onboarding_started') {
      writeStorage(localStorage, LOGGED_OUT_KEY, null);
    }

    sendEvent(eventName, props);
  } catch (error) {
    console.error(`[MindersBraze] Error procesando ${eventName}`, error);
  }
}

function sendEvent(eventName: string, props: Record<string, string | number | boolean>): void {
  if (!initialized || isLoggedOut()) {
    logIntegration({
      system: 'braze',
      kind: 'event',
      name: eventName,
      props,
      status: 'not_sent',
      detail: notReadyDetail(),
    });
    return;
  }

  const ok = safe(() => braze.logCustomEvent(eventName, props), false);
  const entryId = logIntegration({
    system: 'braze',
    kind: 'event',
    name: eventName,
    props,
    status: statusLabel(ok),
    detail: ok ? 'logCustomEvent() aceptó el evento (encolado).' : 'logCustomEvent() rechazó el evento.',
  });

  if (!ok) return;

  if (eventName === 'activation_started') {
    writeStorage(sessionStorage, `${ACTIVATION_SENT_PREFIX}${currentExternalId ?? ANONYMOUS_PROFILE}`, '1');
  }

  applyEventAttributeRules(eventName, props);
  scheduleFlush(entryId);
}

function flushPendingOnboarding(userId: string): void {
  if (!pendingOnboarding) return;
  const pending = pendingOnboarding;
  pendingOnboarding = null;

  const state = readProfileState(profileKey(userId));
  const profile = pendingProfile;
  pendingProfile = null;
  if (profile) applyProfile(profile, 'Datos del registro (en espera hasta identificar al nuevo usuario).');

  if (Date.now() - pending.at > PENDING_ONBOARDING_TTL_MS || state.is_onboarded === true) {
    logIntegration({
      system: 'braze',
      kind: 'event',
      name: 'onboarding_started',
      status: 'skipped',
      detail: 'Descartado: el usuario identificado ya estaba onboarded o el registro expiró.',
    });
    emit();
    return;
  }

  pending.events.forEach(({ name, props }) =>
    sendEvent(name, props as Record<string, string | number | boolean>)
  );
  emit();
}

// ─── Custom Attributes ───────────────────────────────────────────────────────
function applyAttributes(patch: BrazeAttributes, reason: string): void {
  if (!initialized || isLoggedOut()) return;
  const key = profileKey();
  const state = readProfileState(key);
  const user = safe(() => braze.getUser(), undefined);
  if (!user) return;

  let changed = false;
  (Object.keys(patch) as BrazeAttributeKey[]).forEach((attribute) => {
    const value = patch[attribute];
    if (value === undefined || state[attribute] === value) return; // Solo cambios efectivos.

    const sdkValue = DATE_ATTRIBUTES.has(attribute) && typeof value === 'string' ? new Date(value) : value;
    const ok = safe(() => user.setCustomUserAttribute(attribute, sdkValue), false);
    const entryId = logIntegration({
      system: 'braze',
      kind: 'attribute',
      name: attribute,
      props: { value },
      status: statusLabel(ok),
      detail: reason,
    });
    if (ok) {
      state[attribute] = value as never;
      changed = true;
      scheduleFlush(entryId);
    }
  });

  if (changed) {
    writeProfileState(key, state);
    emit();
  }
}

function applyEventAttributeRules(
  eventName: string,
  props: Record<string, string | number | boolean>
): void {
  const state = readProfileState(profileKey());
  const accountType = typeof props.account_type === 'string' ? props.account_type : undefined;

  switch (eventName) {
    case 'onboarding_started':
      applyAttributes(
        { is_onboarded: false, is_activated: false, ...(accountType ? { account_type: accountType } : {}) },
        'Regla: inicio de registro de un usuario nuevo.'
      );
      break;
    case 'onboarding_completed':
    case 'activation_started':
      if (accountType && !state.account_type) {
        applyAttributes({ account_type: accountType }, `Regla: account_type informado en ${eventName}.`);
      }
      break;
    case 'first_transaction_completed': {
      const key = profileKey();
      writeProfileState(key, { ...readProfileState(key), first_transaction_logged: true });
      break;
    }
    default:
      break;
  }
}

/**
 * Recibe las propiedades que la Tracking Layer envía a Amplitude Identify y
 * sincroniza en Braze solo los 6 atributos definidos, aplicando las reglas
 * de negocio (no se sobrescribe la activación de usuarios existentes).
 */
export function brazeSyncIdentifyProperties(properties: Record<string, unknown>): void {
  try {
    const state = readProfileState(profileKey());
    const patch: BrazeAttributes = {};
    const alreadyActivated = state.is_activated === true || state.activation_phase === 'activated';

    const step = properties.registration_step;
    if (typeof step === 'string') {
      // Un usuario ya onboarded no retrocede de paso.
      if (state.is_onboarded !== true || step === 'onboarding_completed') patch.registration_step = step;
    }

    if (typeof properties.is_onboarded === 'boolean') patch.is_onboarded = properties.is_onboarded;

    const phase = properties.activation_phase;
    if (phase === 'started' && !alreadyActivated) patch.activation_phase = 'started';

    if (properties.is_activated === true && !alreadyActivated) {
      patch.is_activated = true;
      patch.activation_phase = 'activated';
      if (typeof properties.activation_transaction_type === 'string') {
        patch.activation_transaction_type = properties.activation_transaction_type;
      }
    }

    if (typeof properties.account_type === 'string') patch.account_type = properties.account_type;

    if (Object.keys(patch).length > 0) applyAttributes(patch, 'Sincronizado desde la Tracking Layer (identify).');
  } catch (error) {
    console.error('[MindersBraze] Error sincronizando atributos', error);
  }
}

/**
 * Envíos internacionales: atributos de engagement tras una remesa completada.
 * Usa la misma regla de "solo cambios efectivos" de applyAttributes.
 */
export function brazeSyncRemittanceAttributes(attributes: {
  lifetime_remittance_count: number;
  last_remittance_at: string;
  preferred_corridor?: string;
}): void {
  try {
    const patch: BrazeAttributes = {
      lifetime_remittance_count: attributes.lifetime_remittance_count,
      last_remittance_at: attributes.last_remittance_at,
    };
    if (attributes.preferred_corridor) patch.preferred_corridor = attributes.preferred_corridor;
    applyAttributes(patch, 'Regla: remesa completada (envíos internacionales).');
  } catch (error) {
    console.error('[MindersBraze] Error sincronizando atributos de remesas', error);
  }
}

// ─── Atributos estándar del perfil ──────────────────────────────────────────
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Envía a Braze los datos de perfil de Minders Pay (registro y ediciones en
 * Perfil) como atributos estándar: first_name, last_name, email y phone.
 * Solo se envían campos con valor y que cambiaron respecto del último envío.
 * El documento de identidad y el PIN nunca se envían.
 */
export function brazeSyncProfile(
  fields: BrazeProfileFields,
  reason = 'Actualización de perfil en Minders Pay'
): void {
  try {
    const clean: BrazeProfileFields = {};
    (['firstName', 'lastName', 'email', 'phone'] as const).forEach((key) => {
      const value = fields[key];
      if (typeof value === 'string' && value.trim() !== '') clean[key] = value.trim();
    });
    if (Object.keys(clean).length === 0) return;

    // Registro en curso con otro usuario todavía identificado: se espera al nuevo perfil.
    if (pendingOnboarding) {
      pendingProfile = { ...(pendingProfile ?? {}), ...clean };
      logIntegration({
        system: 'braze',
        kind: 'attribute',
        name: 'profile',
        props: { fields: Object.keys(clean).join(', ') },
        status: 'local',
        detail: 'En espera: se enviará al perfil del nuevo usuario cuando registre su celular.',
      });
      emit();
      return;
    }

    if (!initialized || isLoggedOut()) {
      logIntegration({
        system: 'braze',
        kind: 'attribute',
        name: 'profile',
        props: { fields: Object.keys(clean).join(', ') },
        status: 'not_sent',
        detail: notReadyDetail(),
      });
      return;
    }

    applyProfile(clean, reason);
  } catch (error) {
    console.error('[MindersBraze] Error sincronizando el perfil', error);
  }
}

function applyProfile(fields: BrazeProfileFields, reason: string): void {
  if (!initialized || isLoggedOut()) return;
  const user = safe(() => braze.getUser(), undefined);
  if (!user) return;

  const key = profileKey();
  const state = readProfileState(key);
  let changed = false;

  const send = (
    attribute: 'first_name' | 'last_name' | 'email' | 'phone',
    value: string | undefined,
    setter: (value: string) => boolean,
    invalidDetail?: string
  ) => {
    if (value === undefined || state[attribute] === value) return;
    if (invalidDetail) {
      logIntegration({ system: 'braze', kind: 'attribute', name: attribute, status: 'not_sent', detail: invalidDetail });
      return;
    }
    const ok = safe(() => setter(value), false);
    const entryId = logIntegration({
      system: 'braze',
      kind: 'attribute',
      name: attribute,
      props: { value },
      status: statusLabel(ok),
      detail: `Atributo estándar · ${reason}`,
    });
    if (ok) {
      state[attribute] = value;
      changed = true;
      scheduleFlush(entryId);
    }
  };

  send('first_name', fields.firstName, (v) => user.setFirstName(v));
  send('last_name', fields.lastName, (v) => user.setLastName(v));
  if (fields.email !== undefined) {
    send('email', fields.email, (v) => user.setEmail(v), EMAIL_PATTERN.test(fields.email) ? undefined : 'Email con formato inválido: no se envía.');
  }
  if (fields.phone !== undefined) {
    const e164 = normalizePhoneToE164(fields.phone);
    send('phone', e164, (v) => user.setPhoneNumber(v), isValidE164Phone(e164) ? undefined : 'Celular sin indicativo internacional válido: no se envía.');
  }

  if (changed) {
    writeProfileState(key, state);
    emit();
  }
}

// ─── Content Cards ───────────────────────────────────────────────────────────
function handleContentCardsEvent(event: braze.ContentCardsEvent): void {
  switch (event.type) {
    case braze.ChannelEventType.CACHE_REPLAY:
    case braze.ChannelEventType.CACHE_LOAD:
    case braze.ChannelEventType.DATA_UPDATED:
      cachedCards = event.cacheSnapshot.contentCards.cards ?? [];
      emit({ cardsLastSyncAt: event.cacheSnapshot.lastSyncAt, cardsError: null });
      break;
    case braze.ChannelEventType.IMPRESSION:
    case braze.ChannelEventType.CLICK:
    case braze.ChannelEventType.DISMISS: {
      const flushed = event.action === braze.AnalyticsAction.FLUSHED;
      logIntegration({
        system: 'braze',
        kind: 'channel',
        name: `content_card_${event.type.toLowerCase()}`,
        props: { card_id: event.card.id ?? 'unknown' },
        status: flushed ? 'sent' : 'sdk_queued',
        detail: flushed ? 'Braze aceptó el registro (FLUSHED).' : 'Encolado por el SDK (ENQUEUED).',
      });
      break;
    }
    case braze.ChannelEventType.ERROR:
      emit({ cardsError: `${event.reason} · ${event.retryState}` });
      break;
    default:
      break;
  }
}

export function requestContentCardsRefresh(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!initialized || isLoggedOut()) {
      resolve(false);
      return;
    }
    safe(
      () =>
        braze.requestContentCardsRefresh(
          () => resolve(true),
          () => resolve(false)
        ),
      undefined
    );
  });
}

function cardPlacements(card: braze.Card): ContentCardPlacement[] {
  const raw = card.extras?.placement ?? card.extras?.minders_placement ?? '';
  const values = raw
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is ContentCardPlacement =>
      (CONTENT_CARD_PLACEMENTS as readonly string[]).includes(value)
    );
  // Sin key-value `placement`: la tarjeta se muestra en el dashboard (destino
  // habitual al abrir un push o un deep link) y en Notificaciones.
  return values.length > 0 ? values : ['dashboard', 'notifications'];
}

function isCardActive(card: braze.Card): boolean {
  const dismissed = (card as { dismissed?: boolean }).dismissed === true;
  const expired = card.expiresAt instanceof Date && card.expiresAt.getTime() <= Date.now();
  return !dismissed && !expired;
}

export function selectCardsForPlacement(
  cards: braze.Card[],
  placement: ContentCardPlacement
): { visible: braze.Card[]; control: braze.Card[] } {
  const active = cards.filter((card) => isCardActive(card) && cardPlacements(card).includes(placement));
  const sorted = [...active].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updated?.getTime() ?? 0) - (a.updated?.getTime() ?? 0);
  });
  return {
    visible: sorted.filter((card) => !card.isControl),
    control: sorted.filter((card) => card.isControl),
  };
}

/** Registra la impresión una sola vez por tarjeta y carga de página. */
export function logCardImpression(card: braze.Card): void {
  if (!initialized || !card.id || impressedCardIds.has(card.id)) return;
  impressedCardIds.add(card.id);
  safe(() => braze.logContentCardImpressions([card]), false);
}

export function logCardClick(card: braze.Card): void {
  if (!initialized) return;
  safe(() => braze.logContentCardClick(card), false);
}

export function dismissCard(card: braze.Card): void {
  if (!initialized) return;
  safe(() => braze.logCardDismissal(card), false);
}

export function getCardKind(card: braze.Card): 'captioned' | 'classic' | 'image_only' | 'control' | 'unknown' {
  if (card.isControl) return 'control';
  if (card instanceof braze.CaptionedImage) return 'captioned';
  if (card instanceof braze.ClassicCard) return 'classic';
  if (card instanceof braze.ImageOnly) return 'image_only';
  return 'unknown';
}

// ─── Banners ─────────────────────────────────────────────────────────────────
function handleBannersEvent(event: braze.BannersEvent): void {
  switch (event.type) {
    case braze.ChannelEventType.CACHE_REPLAY:
    case braze.ChannelEventType.CACHE_LOAD:
    case braze.ChannelEventType.DATA_UPDATED:
      cachedBanners = { ...event.cacheSnapshot.banners };
      emit({ bannersLastSyncAt: event.cacheSnapshot.lastSyncAt, bannersError: null });
      break;
    case braze.ChannelEventType.IMPRESSION:
    case braze.ChannelEventType.CLICK:
    case braze.ChannelEventType.DISMISS: {
      const flushed = event.action === braze.AnalyticsAction.FLUSHED;
      logIntegration({
        system: 'braze',
        kind: 'channel',
        name: `banner_${event.type.toLowerCase()}`,
        props: { placement_id: event.banner.placementId },
        status: flushed ? 'sent' : 'sdk_queued',
        detail: flushed ? 'Braze aceptó el registro (FLUSHED).' : 'Encolado por el SDK (ENQUEUED).',
      });
      break;
    }
    case braze.ChannelEventType.ERROR:
      emit({ bannersError: `${event.reason} · ${event.retryState}` });
      break;
    default:
      break;
  }
}

export function requestBannersRefresh(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!initialized || isLoggedOut()) {
      resolve(false);
      return;
    }
    safe(
      () =>
        braze.requestBannersRefresh(
          [...BRAZE_BANNER_PLACEMENTS],
          () => resolve(true),
          () => resolve(false)
        ),
      undefined
    );
  });
}

export function insertBrazeBanner(banner: braze.Banner, container: HTMLElement): void {
  if (!initialized) return;
  safe(() => braze.insertBanner(banner, container), undefined);
}

// ─── Web Push ────────────────────────────────────────────────────────────────
export async function refreshPushState(): Promise<BrazePushState> {
  const base = initialPushState();
  let serviceWorker: BrazePushState['serviceWorker'] = base.serviceWorker;

  if (base.serviceWorker !== 'unsupported') {
    try {
      const registration = await navigator.serviceWorker.getRegistration(BRAZE_SERVICE_WORKER_SCOPE);
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      serviceWorker = registration && subscription ? 'registered' : 'not_registered';
    } catch {
      serviceWorker = 'unknown';
    }
  }

  const push: BrazePushState = initialized
    ? {
        supported: safe(() => braze.isPushSupported() ?? false, false),
        permission: base.permission,
        granted: safe(() => braze.isPushPermissionGranted() ?? false, false),
        blocked: safe(() => braze.isPushBlocked() ?? false, false),
        serviceWorker,
      }
    : { ...base, serviceWorker };

  emit({ push });
  return push;
}

/** Debe invocarse únicamente desde una interacción explícita del usuario (click). */
export function enableWebPush(): Promise<{ ok: boolean; message: string }> {
  return new Promise((resolve) => {
    if (!initialized) {
      resolve({ ok: false, message: 'Braze no está inicializado en este build.' });
      return;
    }
    if (!safe(() => braze.isPushSupported() ?? false, false)) {
      resolve({
        ok: false,
        message:
          'Este navegador no soporta Web Push. En iPhone/iPad se requiere iOS 16.4+ y agregar la app a la pantalla de inicio.',
      });
      return;
    }
    if (safe(() => braze.isPushBlocked() ?? false, false)) {
      resolve({
        ok: false,
        message: 'Las notificaciones están bloqueadas para este sitio. Habilítalas desde la configuración del navegador.',
      });
      return;
    }

    // Permiso ya concedido en este origen (p. ej. por otra demo de minders-demo.github.io):
    // registrar la suscripción para este usuario sin volver a mostrar el aviso.
    if (safe(() => braze.isPushPermissionGranted() ?? false, false)) {
      try {
        braze.registerPush(
          () => {
            logIntegration({
              system: 'braze',
              kind: 'channel',
              name: 'push_registered',
              status: 'sdk_queued',
              detail: 'Permiso ya concedido: suscripción push registrada por el SDK sin nuevo aviso.',
            });
            void flushNow();
            void refreshPushState();
            resolve({ ok: true, message: 'Notificaciones activadas en este navegador.' });
          },
          () => {
            void refreshPushState();
            resolve({ ok: false, message: 'No fue posible registrar la suscripción push. Intenta de nuevo.' });
          }
        );
      } catch {
        resolve({ ok: false, message: 'No fue posible registrar la suscripción push.' });
      }
      return;
    }

    try {
      braze.requestPushPermission(
        () => {
          logIntegration({
            system: 'braze',
            kind: 'channel',
            name: 'push_registered',
            status: 'sdk_queued',
            detail: 'Permiso concedido y suscripción push registrada por el SDK.',
          });
          void flushNow();
          void refreshPushState();
          resolve({ ok: true, message: 'Notificaciones activadas en este navegador.' });
        },
        (temporaryDenial) => {
          void refreshPushState();
          resolve({
            ok: false,
            message: temporaryDenial
              ? 'Cerraste el aviso sin decidir. Puedes intentarlo de nuevo.'
              : 'Permiso denegado. Habilítalo desde la configuración del navegador.',
          });
        }
      );
    } catch {
      resolve({ ok: false, message: 'No fue posible solicitar el permiso de notificaciones.' });
    }
  });
}

// ─── Deep links desde Content Cards ──────────────────────────────────────────
/**
 * Abre una URL proveniente de Braze. Si apunta a esta misma app (GitHub Pages
 * o localhost), navega por hash sin recargar; en otro caso delega en el SDK.
 */
export function openBrazeUrl(url: string, newTab = false): void {
  try {
    const target = new URL(url, window.location.href);
    const samePage =
      target.origin === window.location.origin &&
      target.pathname.replace(/\/+$/, '') === window.location.pathname.replace(/\/+$/, '');

    if (samePage && !newTab) {
      window.history.pushState(null, '', `${target.pathname}${target.search}${target.hash || '#/dashboard'}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      return;
    }
  } catch {
    // URL relativa o inválida: se delega.
  }

  if (initialized) {
    safe(() => braze.handleBrazeAction(url, newTab), undefined);
  } else if (newTab) {
    window.open(url, '_blank', 'noopener');
  } else {
    window.location.assign(url);
  }
}
