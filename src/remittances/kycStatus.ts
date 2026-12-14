// =============================================================================
// Minders Pay — Estado de verificación (KYC) por usuario
// -----------------------------------------------------------------------------
// El KYC existente no persistía su resultado. Para que los clientes ya
// verificados NO repitan registro ni KYC al enviar al exterior, se guarda el
// estado por user_id en este navegador (simulación: no es fuente de verdad).
//
// Regla de compatibilidad: un usuario SIN registro local es un cliente
// existente que se registró antes de esta versión → se considera aprobado.
// =============================================================================

import { getPersistedIdentity } from '../utils/userId';

export type KycStatus = 'not_started' | 'pending' | 'manual_review' | 'approved' | 'rejected';

export interface KycRecord {
  status: KycStatus;
  updatedAt: string;
  approvedAt?: string;
  /** true si la cuenta se creó en este navegador con el registro actual. */
  createdHere?: boolean;
  accountCreatedAt?: string;
}

const PREFIX = 'minders_kyc_status_';
export const KYC_CHANGED_EVENT = 'minders:kyc-changed';

function key(userId: string | null): string | null {
  return userId ? `${PREFIX}${userId}` : null;
}

export function getKycRecord(userId: string | null = getPersistedIdentity().userId): KycRecord | null {
  const k = key(userId);
  if (!k) return null;
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as KycRecord) : null;
  } catch {
    return null;
  }
}

/** Estado efectivo: sin identidad → not_started · sin registro → approved (cliente existente). */
export function getKycStatus(userId: string | null = getPersistedIdentity().userId): KycStatus {
  if (!userId) return 'not_started';
  return getKycRecord(userId)?.status ?? 'approved';
}

/** Cliente existente (no registrado en este navegador con el flujo actual). */
export function isExistingCustomer(userId: string | null = getPersistedIdentity().userId): boolean {
  return Boolean(userId) && !getKycRecord(userId)?.createdHere;
}

function write(userId: string, record: KycRecord): void {
  const k = key(userId);
  if (!k) return;
  try {
    localStorage.setItem(k, JSON.stringify(record));
  } catch {
    // Sin acción.
  }
  window.dispatchEvent(new CustomEvent(KYC_CHANGED_EVENT));
}

/** Registro: el celular se identificó y se creó la cuenta (KYC aún no iniciado). */
export function markAccountCreated(): string | undefined {
  const userId = getPersistedIdentity().userId;
  if (!userId) return undefined;
  const existing = getKycRecord(userId);
  if (existing?.createdHere) return existing.accountCreatedAt;
  const now = new Date().toISOString();
  write(userId, { status: 'not_started', updatedAt: now, createdHere: true, accountCreatedAt: now });
  return now;
}

export function setKycStatus(status: KycStatus): KycRecord | null {
  const userId = getPersistedIdentity().userId;
  if (!userId) return null;
  const previous = getKycRecord(userId);
  const now = new Date().toISOString();
  const record: KycRecord = {
    ...(previous ?? { createdHere: false }),
    status,
    updatedAt: now,
    approvedAt: status === 'approved' ? previous?.approvedAt ?? now : previous?.approvedAt,
  };
  write(userId, record);
  return record;
}

export function getAccountCreatedAt(userId: string | null = getPersistedIdentity().userId): string | undefined {
  return getKycRecord(userId)?.accountCreatedAt;
}

// ─── Retorno al envío después del KYC ───────────────────────────────────────
const KYC_RETURN_KEY = 'minders_kyc_return_screen';

export function setKycReturnScreen(screen: string): void {
  try {
    sessionStorage.setItem(KYC_RETURN_KEY, screen);
  } catch {
    // Sin acción.
  }
}

export function peekKycReturnScreen(): string | null {
  try {
    return sessionStorage.getItem(KYC_RETURN_KEY);
  } catch {
    return null;
  }
}

export function consumeKycReturnScreen(): string | null {
  const screen = peekKycReturnScreen();
  try {
    sessionStorage.removeItem(KYC_RETURN_KEY);
  } catch {
    // Sin acción.
  }
  return screen;
}
