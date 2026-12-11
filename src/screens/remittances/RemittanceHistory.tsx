import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle, Clock, Home, RotateCcw, Send, Landmark } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import {
  COUNTRIES,
  CORRIDORS,
  DELIVERY_METHOD_LABELS,
  PAYMENT_METHODS,
  getCorridor,
  type CountryCode,
} from '../../remittances/config';
import { formatEta, formatMoney, formatRate } from '../../remittances/money';
import { startDraft, startRepeat } from '../../remittances/flow';
import {
  REMITTANCES_CHANGED_EVENT,
  clearDraft,
  getBeneficiaries,
  getDraft,
  getLedger,
  getRecord,
  isResumable,
  lifetimeStats,
  markFundsReceived,
  saveDraft,
  type RemittanceRecord,
} from '../../remittances/store';
import { formatUSD } from '../../utils/format';
import { BackLink, GlobeIcon, PageHeader, SummaryRow, statusMeta } from './shared';

type Navigate = (s: Screen, d?: TransferData) => void;

function useLedger(): RemittanceRecord[] {
  const [ledger, setLedger] = useState(getLedger);
  useEffect(() => {
    const refresh = () => setLedger(getLedger());
    window.addEventListener(REMITTANCES_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(REMITTANCES_CHANGED_EVENT, refresh);
  }, []);
  return ledger;
}

/** Abre la calculadora con un intento nuevo (sin pisar un envío sin terminar). */
function openNewAttempt(navigate: Navigate, options: Parameters<typeof startDraft>[0]): void {
  const existing = getDraft();
  if (existing && isResumable(existing)) {
    // El intento abierto se conserva: la calculadora ofrecerá retomarlo.
    navigate('remittance_calculator');
    return;
  }
  clearDraft();
  startDraft(options);
  navigate('remittance_calculator');
}

function repeat(navigate: Navigate, record: RemittanceRecord, entryPoint: string): void {
  const existing = getDraft();
  if (existing && isResumable(existing)) {
    navigate('remittance_calculator');
    return;
  }
  clearDraft();
  startRepeat(record, entryPoint);
  navigate('remittance_calculator');
}

function originForDestination(destination: CountryCode, ledger: RemittanceRecord[]): CountryCode | undefined {
  const last = ledger.find((r) => r.quote.destination === destination && getCorridor(r.quote.origin, destination)?.enabled);
  if (last) return last.quote.origin;
  return CORRIDORS.find((c) => c.enabled && c.destination === destination)?.origin;
}

// ─── Historial ───────────────────────────────────────────────────────────────
export function RemittanceHistoryScreen({ navigate }: { navigate: Navigate }) {
  const ledger = useLedger();
  const stats = useMemo(() => lifetimeStats(), [ledger]);
  const beneficiaries = useMemo(() => getBeneficiaries().slice(0, 4), [ledger]);

  return (
    <div className="max-w-[1000px] mx-auto pb-24 md:pb-0">
      <BackLink label="Volver al inicio" onClick={() => navigate('dashboard')} />
      <div className="flex items-center justify-between mb-8 gap-4">
        <PageHeader title="Envíos al exterior" subtitle="Tu historial de envíos internacionales." />
        <button onClick={() => openNewAttempt(navigate, { entryPoint: 'remittance_history' })} className="h-11 px-6 bg-brand-orange hover:bg-orange-600 text-white rounded-xl text-sm font-semibold transition-colors shrink-0">Nuevo envío</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-5 shadow-lg">
          <span className="text-xs font-medium text-brand-gray uppercase tracking-wider">Envíos completados</span>
          <p className="text-2xl font-bold font-mono text-white mt-3">{stats.count}</p>
        </div>
        <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-5 shadow-lg">
          <span className="text-xs font-medium text-brand-gray uppercase tracking-wider">Total enviado (equiv. USD)</span>
          <p className="text-2xl font-bold font-mono text-white mt-3">{formatUSD(stats.volumeUsd)}</p>
        </div>
        <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-5 shadow-lg">
          <span className="text-xs font-medium text-brand-gray uppercase tracking-wider">Corredores frecuentes</span>
          <div className="flex flex-wrap gap-2 mt-3">
            {stats.frequentCorridors.length === 0 ? <span className="text-sm text-brand-gray">—</span> : stats.frequentCorridors.map((id) => {
              const c = CORRIDORS.find((x) => x.id === id);
              if (!c) return null;
              return (
                <button key={id} onClick={() => openNewAttempt(navigate, { entryPoint: 'remittance_history', origin: c.origin, destination: c.destination })} className="px-3 py-1 rounded-full text-[11px] bg-brand-card border border-brand-border text-white hover:border-brand-orange/50">
                  {COUNTRIES[c.origin].flag} → {COUNTRIES[c.destination].flag}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {beneficiaries.length > 0 && (
        <section className="mb-8">
          <h3 className="text-xs font-bold text-brand-gray uppercase tracking-[0.1em] mb-4">Beneficiarios frecuentes</h3>
          <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
            {beneficiaries.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  const origin = originForDestination(b.country, ledger);
                  if (!origin) return;
                  openNewAttempt(navigate, { entryPoint: 'frequent_beneficiary', origin, destination: b.country, beneficiaryId: b.id, deliveryMethod: b.preferredMethod });
                  const d = getDraft();
                  if (d && d.beneficiaryId === b.id) saveDraft({ ...d, beneficiaryType: 'saved_beneficiary' });
                }}
                className="flex flex-col items-center gap-2 min-w-[88px] group"
              >
                <div className="w-14 h-14 rounded-full bg-brand-orange/10 text-brand-orange flex items-center justify-center font-bold text-lg border-2 border-transparent group-hover:border-brand-orange transition-all" data-amp-mask="">
                  {b.firstName[0]}{b.lastName[0]}
                </div>
                <span className="text-xs text-brand-gray group-hover:text-white truncate w-full text-center" data-amp-mask="">{b.firstName}</span>
                <span className="text-[10px] text-brand-gray">{COUNTRIES[b.country].flag} {COUNTRIES[b.country].name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3 className="text-xs font-bold text-brand-gray uppercase tracking-[0.1em] mb-4">Historial</h3>
        <div className="bg-brand-sidebar border border-brand-border rounded-[14px] overflow-hidden shadow-lg" data-guide-anchor="remittance-repeat">
          {ledger.length === 0 ? (
            <div className="p-10 text-center">
              <div className="w-12 h-12 bg-brand-orange/10 rounded-2xl flex items-center justify-center text-brand-orange mx-auto mb-4"><GlobeIcon className="w-6 h-6" /></div>
              <p className="text-sm text-brand-gray">Aún no tienes envíos internacionales.</p>
            </div>
          ) : ledger.map((r) => {
            const meta = statusMeta(r.status);
            return (
              <div key={r.remittanceId} className="flex items-center justify-between p-4 border-b border-brand-border/30 last:border-0 hover:bg-brand-card/40 transition-colors">
                <button onClick={() => navigate('transaction_detail', { amount: String(r.quote.totalPayable), recipient: r.beneficiary.displayName, remittanceId: r.remittanceId })} className="flex items-center gap-4 text-left flex-1 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-brand-card flex items-center justify-center text-xl shrink-0">{COUNTRIES[r.quote.destination].flag}</div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-semibold text-white truncate" data-amp-mask="">{r.beneficiary.displayName}</h4>
                    <p className="text-xs text-brand-gray mt-0.5">{new Date(r.confirmedAt).toLocaleDateString()} • {DELIVERY_METHOD_LABELS[r.deliveryMethod].label}</p>
                  </div>
                </button>
                <div className="text-right flex items-center gap-4">
                  <div>
                    <p className="text-sm font-mono font-bold text-white">{formatMoney(r.quote.receiveAmount, r.quote.destinationCurrency)}</p>
                    <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-medium mt-1 ${meta.className}`}>{meta.label}</span>
                  </div>
                  {(r.status === 'completed' || r.status === 'failed') && (
                    <button onClick={() => repeat(navigate, r, 'remittance_history')} className="h-9 px-3 rounded-lg bg-brand-card border border-brand-border text-xs font-semibold text-white hover:border-brand-orange/50 flex items-center gap-1.5" title="Repetir envío">
                      <RotateCcw className="w-3.5 h-3.5" /><span className="hidden sm:inline">Repetir</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ─── Detalle (se muestra dentro de transaction_detail) ──────────────────────
export function RemittanceDetailView({ navigate, remittanceId }: { navigate: Navigate; remittanceId: string }) {
  const ledger = useLedger();
  const record = ledger.find((r) => r.remittanceId === remittanceId);
  if (!record) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <p className="text-brand-gray text-sm">No encontramos este envío.</p>
      </div>
    );
  }
  const q = record.quote;
  const meta = statusMeta(record.status);
  const timeline = [
    { label: 'Confirmado', done: true },
    { label: 'Procesando', done: record.status !== 'pending' },
    { label: record.status === 'failed' ? 'Fallido' : record.status === 'pending' ? 'Esperando tus fondos' : 'Entregado', done: record.status === 'completed' || record.status === 'failed' },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] flex items-start md:items-center justify-center p-0 md:p-4 pb-24 md:pb-4">
      <div className="w-full max-w-[520px] relative z-10">
        <BackLink label="Volver al historial" onClick={() => navigate('remittance_history')} />
        <section className="text-center mb-8 flex flex-col items-center">
          <div className="w-20 h-20 bg-brand-card border border-brand-border rounded-full flex items-center justify-center mb-4 shadow-xl text-4xl">{COUNTRIES[q.destination].flag}</div>
          <h2 className="text-xl font-semibold mb-2 text-white">Envío al exterior</h2>
          <span className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-medium mb-6 ${meta.className}`}>{meta.label}</span>
          <span className="text-[38px] font-bold tracking-[-1.5px] text-white">{formatMoney(q.receiveAmount, q.destinationCurrency)}</span>
          <p className="text-[11px] text-brand-gray">{new Date(record.confirmedAt).toLocaleString()}</p>
        </section>

        <section className="bg-brand-sidebar border border-brand-border rounded-[20px] p-6 mb-6 shadow-2xl">
          <div className="flex justify-between mb-6">
            {timeline.map((t, i) => (
              <div key={t.label} className="flex-1 flex flex-col items-center text-center">
                <div className={`w-3 h-3 rounded-full mb-2 ${t.done ? (record.status === 'failed' && i === 2 ? 'bg-red-400' : 'bg-green-400') : 'bg-brand-border'}`} />
                <span className="text-[10px] text-brand-gray">{t.label}</span>
              </div>
            ))}
          </div>
          <SummaryRow label="Beneficiario" value={record.beneficiary.displayName} mask>
            {record.beneficiary.institutionName && <p className="text-[11px] text-brand-gray">{record.beneficiary.institutionName} <span data-amp-mask="">{record.beneficiary.accountMasked ?? ''}</span></p>}
          </SummaryRow>
          <SummaryRow label="Corredor" value={`${COUNTRIES[q.origin].name} → ${COUNTRIES[q.destination].name}`} />
          <SummaryRow label="Monto enviado" value={formatMoney(q.sendAmount, q.sourceCurrency)} />
          <SummaryRow label="Tipo de cambio" value={formatRate(q.exchangeRate, q.sourceCurrency, q.destinationCurrency)} />
          <SummaryRow label="Comisión" value={formatMoney(q.feeAmount, q.sourceCurrency)} />
          {q.discountAmount > 0 && <SummaryRow label="Descuento" value={`− ${formatMoney(q.discountAmount, q.sourceCurrency)}`} accent="green" />}
          <SummaryRow label="Total pagado" value={formatMoney(q.totalPayable, q.sourceCurrency)} strong />
          {record.paymentMethod === 'minders_balance' && <SummaryRow label="Debitado del saldo" value={record.status === 'failed' ? 'Sin cargo' : formatUSD(q.balanceDebitUsd)} />}
          <SummaryRow label="Método de entrega" value={`${DELIVERY_METHOD_LABELS[record.deliveryMethod].label} · ~${formatEta(q.etaMinutes)}`} />
          <SummaryRow label="Método de pago" value={PAYMENT_METHODS[record.paymentMethod].label} />
          <SummaryRow label="N° de operación" value={<span className="font-mono">{record.operationNumber}</span>} />
        </section>

        {record.status === 'pending' && (
          <section className="bg-brand-sidebar border border-yellow-400/30 rounded-[20px] p-6 mb-6">
            <p className="text-sm font-semibold text-white mb-2 flex items-center gap-2"><Landmark className="w-4 h-4 text-yellow-400" />Transfiere {formatMoney(q.totalPayable, q.sourceCurrency)}</p>
            <p className="text-xs text-brand-gray mb-4">Cuenta recaudadora Minders Pay · Referencia {record.operationNumber}. Enviamos el dinero apenas recibamos tus fondos.</p>
            <button
              onClick={() => {
                const updated = markFundsReceived(record.remittanceId);
                if (updated) navigate('remittance_processing', { amount: String(q.totalPayable), recipient: record.beneficiary.displayName, remittanceId: record.remittanceId });
              }}
              className="w-full h-11 bg-brand-orange hover:bg-orange-600 text-white rounded-xl text-sm font-semibold"
            >
              Ya hice la transferencia
            </button>
          </section>
        )}

        {(record.status === 'completed' || record.status === 'failed') && (
          <button onClick={() => repeat(navigate, record, 'movements')} className="w-full h-12 bg-brand-orange hover:bg-orange-600 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2" data-guide-anchor="remittance-repeat">
            <RotateCcw className="w-5 h-5" />Repetir envío
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Operación exitosa (se muestra dentro de operation_success) ─────────────
export function RemittanceSuccessView({ navigate, remittanceId }: { navigate: Navigate; remittanceId?: string }) {
  const record = remittanceId ? getRecord(remittanceId) : undefined;
  if (!record) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6">
        <p className="text-brand-gray">Tu envío fue registrado.</p>
        <button onClick={() => navigate('remittance_history')} className="h-11 px-6 bg-brand-orange text-white rounded-xl text-sm font-semibold">Ver mis envíos</button>
      </div>
    );
  }
  const q = record.quote;
  const pending = record.status === 'pending';
  return (
    <div className="flex flex-col items-center justify-center min-h-[80vh] max-w-[600px] mx-auto w-full gap-10 pb-24 md:pb-0">
      <div className="flex flex-col items-center text-center animate-fade-in-up">
        <div className="relative mb-8">
          <div className={`absolute inset-0 ${pending ? 'bg-yellow-400/20' : 'bg-emerald-500/20'} rounded-full blur-2xl animate-pulse`}></div>
          <div className={`w-32 h-32 rounded-full ${pending ? 'bg-yellow-400/10 border-yellow-400/30' : 'bg-emerald-500/10 border-emerald-500/30'} flex items-center justify-center border-4 relative z-10`}>
            {pending ? <Clock className="w-16 h-16 text-yellow-400" /> : <CheckCircle className="w-16 h-16 text-emerald-500 drop-shadow-[0_0_15px_rgba(16,185,129,0.5)]" />}
          </div>
        </div>
        <h1 className="text-white text-4xl font-black tracking-tight mb-3">{pending ? 'Envío registrado' : '¡Envío realizado!'}</h1>
        <p className="text-brand-gray text-lg">
          {pending
            ? `Transfiere ${formatMoney(q.totalPayable, q.sourceCurrency)} con la referencia ${record.operationNumber}. Enviamos el dinero apenas recibamos tus fondos.`
            : `${record.beneficiary.displayName.split(' ')[0]} recibirá el dinero en ~${formatEta(q.etaMinutes)}.`}
        </p>
      </div>

      <div className="w-full bg-brand-card border border-brand-border rounded-3xl p-8 shadow-2xl relative overflow-hidden">
        <div className="flex flex-col gap-6">
          <div className="flex justify-between items-end border-b border-brand-border/50 pb-6">
            <div>
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Recibe</p>
              <p className="text-white text-3xl font-black tabular-nums">{formatMoney(q.receiveAmount, q.destinationCurrency)}</p>
            </div>
            <div className="text-right">
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Pagaste</p>
              <p className="text-white font-medium">{formatMoney(q.totalPayable, q.sourceCurrency)}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-y-6 gap-x-4">
            <div>
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Beneficiario</p>
              <p className="text-white font-medium" data-amp-mask="">{record.beneficiary.displayName}</p>
            </div>
            <div>
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Entrega</p>
              <p className="text-white font-medium">{DELIVERY_METHOD_LABELS[record.deliveryMethod].label}</p>
            </div>
            <div>
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Referencia</p>
              <p className="text-white font-mono text-sm">{record.operationNumber}</p>
            </div>
            <div>
              <p className="text-brand-gray text-[10px] font-bold uppercase tracking-widest mb-1">Estado</p>
              <p className={`${pending ? 'text-yellow-400' : 'text-emerald-500'} font-bold flex items-center gap-1`}>{pending ? 'Pendiente' : 'Completado'}{!pending && <CheckCircle className="w-3 h-3" />}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col w-full gap-4">
        <div className="flex gap-4">
          <button onClick={() => navigate('transaction_detail', { amount: String(q.totalPayable), recipient: record.beneficiary.displayName, remittanceId: record.remittanceId })} className="flex-1 bg-brand-bg border border-brand-border hover:bg-brand-card text-white font-bold py-4 rounded-2xl transition-all flex items-center justify-center gap-2">
            Ver detalle
          </button>
          {!pending && (
            <button onClick={() => repeat(navigate, record, 'operation_success')} className="flex-1 bg-brand-bg border border-brand-border hover:bg-brand-card text-white font-bold py-4 rounded-2xl transition-all flex items-center justify-center gap-2" data-guide-anchor="remittance-repeat">
              <Send className="w-5 h-5 text-brand-orange" />Enviar de nuevo
            </button>
          )}
        </div>
        <button onClick={() => navigate('dashboard')} className="w-full bg-brand-orange hover:bg-brand-orange/90 text-white font-black py-5 rounded-2xl shadow-xl shadow-brand-orange/20 transition-all active:scale-[0.98] flex items-center justify-center gap-3">
          <Home className="w-6 h-6" />VOLVER AL INICIO
        </button>
      </div>
    </div>
  );
}
