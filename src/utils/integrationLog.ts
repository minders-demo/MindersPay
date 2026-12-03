// =============================================================================
// MindersPay — Registro técnico de la integración (Integration Console)
// -----------------------------------------------------------------------------
// Bitácora en memoria, sin dependencias de ningún SDK. Amplitude y Braze
// escriben aquí lo que la Tracking Layer hizo con cada evento o atributo.
//
// Estados (de menor a mayor evidencia):
//   local        → La Tracking Layer registró la llamada en Minders Pay.
//   sdk_queued   → El SDK aceptó/encoló el dato (retornó true o un resultado).
//   sent         → El SDK confirmó el envío: respuesta exitosa del endpoint
//                  (Amplitude: code 200 · Braze: flush exitoso o FLUSHED).
//   skipped      → La Tracking Layer decidió NO enviarlo (regla de negocio).
//   not_sent     → No se envió (SDK deshabilitado, no inicializado o error).
//
// La "recepción verificada en Braze/Amplitude" NUNCA se marca aquí: solo puede
// confirmarse en el dashboard (Braze: User Search / Event User Log ·
// Amplitude: User Look-Up / Ingestion Debugger).
// =============================================================================

export type IntegrationSystem = 'amplitude' | 'braze';
export type IntegrationKind = 'event' | 'attribute' | 'identity' | 'channel';
export type IntegrationStatus =
  | 'local'
  | 'sdk_queued'
  | 'sent'
  | 'skipped'
  | 'not_sent';

export interface IntegrationEntry {
  id: number;
  ts: number;
  system: IntegrationSystem;
  kind: IntegrationKind;
  name: string;
  props?: Record<string, unknown>;
  status: IntegrationStatus;
  detail?: string;
}

const MAX_ENTRIES = 200;

let entries: IntegrationEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Un listener de UI nunca debe romper el tracking.
    }
  });
}

export function logIntegration(
  entry: Omit<IntegrationEntry, 'id' | 'ts'>
): number {
  const id = nextId++;
  entries = [{ ...entry, id, ts: Date.now() }, ...entries].slice(0, MAX_ENTRIES);
  emit();
  return id;
}

export function updateIntegrationEntry(
  id: number,
  patch: Partial<Pick<IntegrationEntry, 'status' | 'detail'>>
): void {
  let changed = false;
  entries = entries.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    return { ...entry, ...patch };
  });
  if (changed) emit();
}

export function getIntegrationEntries(): IntegrationEntry[] {
  return entries;
}

export function clearIntegrationEntries(): void {
  entries = [];
  emit();
}

export function subscribeIntegrationLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
