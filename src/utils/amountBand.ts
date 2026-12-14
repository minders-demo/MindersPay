/**
 * Bandas de monto en USD compartidas por el tracking de transferencias,
 * pagos y envíos internacionales (y por el generador de datos sintéticos).
 * Valores: 0_50, 51_100, 101_500, 501_1000, 1001_5000, 5000_plus, unknown.
 */
export function amountBand(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return 'unknown';
  if (amount <= 50) return '0_50';
  if (amount <= 100) return '51_100';
  if (amount <= 500) return '101_500';
  if (amount <= 1000) return '501_1000';
  if (amount <= 5000) return '1001_5000';

  return '5000_plus';
}
