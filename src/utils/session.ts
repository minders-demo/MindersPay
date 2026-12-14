// =============================================================================
// MindersPay — Sesión de demo y deep links
// -----------------------------------------------------------------------------
// - Cierre de sesión: protege las comunicaciones de Braze del usuario anterior.
//   Amplitude conserva su comportamiento actual (no se resetea su user_id).
// - Deep links: las URL de Braze usan las rutas hash existentes. Si llega un
//   enlace de Braze a una pantalla privada sin sesión, se pide login y luego se
//   lleva al usuario a la pantalla solicitada.
// =============================================================================

import type { Screen } from '../types';
import { brazeDiscardPendingOnboarding, brazeLogout, brazeResumeSessionAfterLogin } from './braze';
import { getPersistedIdentity } from './userId';

const PENDING_DEEP_LINK_KEY = 'minders_pending_deep_link';
const LOGGED_OUT_KEY = 'minders_braze_logged_out';
const SESSION_ACTIVE_KEY = 'minders_session_active';

/** Pantallas accesibles sin sesión (flujo de autenticación y registro). */
export const PUBLIC_SCREENS: Screen[] = [
  'login',
  'register_phone',
  'register_data',
  'kyc_doc',
  'kyc_selfie',
  'kyc_review',
  'pin_create',
  'welcome',
  // Cotización pública de envíos internacionales (no requiere sesión).
  'remittance_calculator',
];

function setSessionActive(active: boolean): void {
  try {
    if (active) sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
    else sessionStorage.removeItem(SESSION_ACTIVE_KEY);
  } catch {
    // Sin acción.
  }
}

export function logoutDemoSession(): void {
  setSessionActive(false);
  brazeLogout();
}

/** Antes de identificar en el login: un login no es un registro nuevo. */
export function prepareLogin(): void {
  brazeDiscardPendingOnboarding();
}

export function resumeSessionAfterLogin(): void {
  setSessionActive(true);
  brazeResumeSessionAfterLogin();
}

export function hasActiveSession(): boolean {
  try {
    if (sessionStorage.getItem(SESSION_ACTIVE_KEY) === '1') return true;
    if (localStorage.getItem(LOGGED_OUT_KEY) === '1') return false;
  } catch {
    // Sin acción.
  }
  return Boolean(getPersistedIdentity().userId);
}

function isBrazeDeepLink(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('utm_source') === 'braze' || params.has('braze_link');
  } catch {
    return false;
  }
}

/**
 * Si un enlace de Braze apunta a una pantalla privada y no hay sesión,
 * guarda el destino y devuelve 'login'. En cualquier otro caso devuelve la
 * pantalla solicitada, sin alterar el comportamiento actual de la app.
 */
export function guardDeepLink(requested: Screen): Screen {
  if (PUBLIC_SCREENS.includes(requested)) return requested;
  if (!isBrazeDeepLink() || hasActiveSession()) return requested;

  try {
    sessionStorage.setItem(PENDING_DEEP_LINK_KEY, requested);
  } catch {
    // Sin acción.
  }
  return 'login';
}

/** Destino pendiente después del login (o undefined si no hay). */
export function consumePendingDeepLink(): Screen | undefined {
  try {
    const pending = sessionStorage.getItem(PENDING_DEEP_LINK_KEY) as Screen | null;
    sessionStorage.removeItem(PENDING_DEEP_LINK_KEY);
    if (pending && !PUBLIC_SCREENS.includes(pending)) return pending;
  } catch {
    // Sin acción.
  }
  return undefined;
}
