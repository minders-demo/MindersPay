// =============================================================================
// MindersPay — Borrador local de transferencia ("Continuar más tarde")
// -----------------------------------------------------------------------------
// Conserva el estado mínimo del flujo SIMULADO para poder retomarlo.
// - Solo vive en localStorage de este navegador y por usuario.
// - Nunca se envía a Amplitude ni a Braze (ni monto ni destinatario).
// - Expira a los 7 días.
// =============================================================================

import { getPersistedIdentity } from './userId';

const DRAFT_PREFIX = 'minders_transfer_draft_';
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type RecipientMethod = 'contact_selected' | 'manual_input';

export interface TransferDraft {
  amount: string;
  recipient: string;
  recipientMethod?: RecipientMethod;
  savedAt: number;
}

function draftKey(): string {
  return `${DRAFT_PREFIX}${getPersistedIdentity().userId ?? 'anonymous'}`;
}

export function saveTransferDraft(draft: Omit<TransferDraft, 'savedAt'>): void {
  try {
    localStorage.setItem(draftKey(), JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // Sin acción.
  }
}

export function loadTransferDraft(): TransferDraft | null {
  try {
    const raw = localStorage.getItem(draftKey());
    if (!raw) return null;
    const draft = JSON.parse(raw) as TransferDraft;
    if (typeof draft.savedAt !== 'number' || Date.now() - draft.savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(draftKey());
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function clearTransferDraft(): void {
  try {
    localStorage.removeItem(draftKey());
  } catch {
    // Sin acción.
  }
}
