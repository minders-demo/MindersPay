// =============================================================================
// Minders Pay — Envíos internacionales: utilidades monetarias
// -----------------------------------------------------------------------------
// Reglas de precisión y redondeo (documentadas en REMITTANCES_MODULE.md):
// - Decimales operativos por moneda (CLP y COP = 0, el resto = 2). Ver config.ts.
// - Los cálculos se hacen en unidades menores (enteros) cuando hay redondeo.
// - Comisiones: redondeo half-up a la precisión de la moneda de origen.
// - Monto recibido: redondeo hacia ABAJO (nunca se promete más de lo que se paga).
// - Débito en USD del saldo: redondeo hacia ARRIBA al centavo.
// - Métricas analíticas en USD: half-up a 2 decimales.
// =============================================================================

import { CURRENCIES, type CurrencyCode } from './config';

function factor(currency: CurrencyCode): number {
  return 10 ** CURRENCIES[currency].decimals;
}

/** Corrige el ruido binario antes de redondear (p. ej. 1.005 * 100 = 100.4999…). */
function scaled(amount: number, f: number): number {
  return Number((amount * f).toPrecision(15));
}

export function roundHalfUp(amount: number, currency: CurrencyCode): number {
  const f = factor(currency);
  return Math.round(scaled(amount, f)) / f;
}

export function roundDown(amount: number, currency: CurrencyCode): number {
  const f = factor(currency);
  return Math.floor(scaled(amount, f)) / f;
}

export function roundUp(amount: number, currency: CurrencyCode): number {
  const f = factor(currency);
  return Math.ceil(scaled(amount, f)) / f;
}

/** Redondeo half-up a n decimales (métricas analíticas, tipos de cambio). */
export function round(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(scaled(value, f)) / f;
}

/** Convierte un importe en moneda local a USD con el tipo de referencia. */
export function toUsd(amount: number, currency: CurrencyCode): number {
  return amount / CURRENCIES[currency].unitsPerUsd;
}

/**
 * Interpreta lo que escribe el usuario. Acepta "100000", "100.000" (CLP/COP),
 * "1,500.50" o "1.500,50". Devuelve NaN si no es un número válido.
 */
export function parseAmountInput(raw: string, currency: CurrencyCode): number {
  const cleaned = raw.replace(/[^\d.,]/g, '');
  if (!cleaned) return NaN;
  const decimals = CURRENCIES[currency].decimals;

  if (decimals === 0) {
    return Number(cleaned.replace(/[.,]/g, ''));
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  const sepIndex = Math.max(lastComma, lastDot);
  if (sepIndex === -1) return Number(cleaned);

  const fractional = cleaned.slice(sepIndex + 1);
  // Un separador seguido de exactamente 3 dígitos se interpreta como miles.
  if (fractional.length === 3 && (lastComma === -1 || lastDot === -1)) {
    return Number(cleaned.replace(/[.,]/g, ''));
  }
  const integer = cleaned.slice(0, sepIndex).replace(/[.,]/g, '');
  return Number(`${integer}.${fractional}`);
}

export function formatMoney(amount: number, currency: CurrencyCode, opts: { compact?: boolean } = {}): string {
  const cfg = CURRENCIES[currency];
  if (!Number.isFinite(amount)) return `— ${currency}`;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  }
  const hasFraction = cfg.decimals > 0 && !opts.compact && Math.round(amount * factor(currency)) % factor(currency) !== 0;
  const number = new Intl.NumberFormat(cfg.locale, {
    minimumFractionDigits: hasFraction ? cfg.decimals : 0,
    maximumFractionDigits: hasFraction ? cfg.decimals : 0,
  }).format(amount);
  return `${number} ${currency}`;
}

/** Tipo de cambio legible: siempre "1 ORIGEN = x DESTINO" con 4 cifras significativas mínimo. */
export function formatRate(rate: number, source: CurrencyCode, destination: CurrencyCode): string {
  const digits = rate >= 100 ? 2 : rate >= 1 ? 4 : 6;
  const value = new Intl.NumberFormat(CURRENCIES[destination].locale, {
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  }).format(rate);
  return `1 ${source} = ${value} ${destination}`;
}

export function formatEta(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 24) return Number.isInteger(hours) ? `${hours} h` : `${hours.toFixed(1)} h`;
  return `${Math.round(hours / 24)} días`;
}
