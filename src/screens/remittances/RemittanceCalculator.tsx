import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Gift, Info, ShieldCheck, Tag, Zap } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import {
  COUNTRIES,
  DELIVERY_METHOD_LABELS,
  enabledDestinations,
  enabledOrigins,
  getCorridor,
  type CountryCode,
} from '../../remittances/config';
import { autoIncentiveFor, evaluateIncentive, findIncentiveByCode, type Quote, type QuoteError } from '../../remittances/pricing';
import { formatEta, formatMoney, formatRate, parseAmountInput, toUsd } from '../../remittances/money';
import { amountBand } from '../../utils/amountBand';
import {
  commitQuote,
  consumeInFlowNavigation,
  enterStage,
  quoteFor,
  refreshIfExpired,
  startDraft,
  STAGE_SCREENS,
} from '../../remittances/flow';
import * as analytics from '../../remittances/analytics';
import {
  clearDraft,
  consumeEntryPoint,
  getDraft,
  getLedger,
  getRecord,
  isResumable,
  saveDraft,
  setResumeScreen,
  type RemittanceDraft,
} from '../../remittances/store';
import { loadPricingVariant, trackPricingExposure, type PricingAssignment } from '../../remittances/pricingExperiment';
import { hasActiveSession } from '../../utils/session';
import { trackOnboardingStarted } from '../../utils/amplitude';
import { BrazeBanner } from '../../components/braze/BrazeBanner';
import {
  ArrowRight,
  BackLink,
  Card,
  FieldLabel,
  GlobeIcon,
  HelpButton,
  PageHeader,
  RemittanceStepper,
  inputClass,
  primaryButtonClass,
  statusMeta,
} from './shared';

type Navigate = (s: Screen, d?: TransferData) => void;

function hashParams(): URLSearchParams {
  const raw = window.location.hash.split('?')[1] ?? '';
  return new URLSearchParams(raw);
}

/** Abre (o retoma) el intento al entrar a la calculadora. */
function resolveDraftOnEntry(): { draft: RemittanceDraft; offerResume: boolean } {
  const inFlow = consumeInFlowNavigation();
  const entry = consumeEntryPoint();
  const params = hashParams();
  const corridorParam = params.get('corridor');
  const amountParam = params.get('amount');
  const deepLinkCorridor = corridorParam ? getCorridor(corridorParam.split('_')[0] as CountryCode, corridorParam.split('_')[1] as CountryCode) : undefined;

  let draft = getDraft();

  // Un intento cuya remesa ya terminó (o sigue en curso) no se reabre aquí.
  if (draft?.remittanceId) {
    const record = getRecord(draft.remittanceId);
    if (!record || record.status !== 'failed') {
      clearDraft();
      draft = null;
    }
  }

  // Deep link con corredor/monto explícitos: intento nuevo.
  if (deepLinkCorridor?.enabled && draft && !draft.started) {
    clearDraft();
    draft = null;
  }

  if (!draft) {
    const created = startDraft({
      entryPoint: entry ?? (deepLinkCorridor ? 'deep_link' : hasActiveSession() ? 'direct' : 'public_link'),
      origin: deepLinkCorridor?.enabled ? deepLinkCorridor.origin : undefined,
      destination: deepLinkCorridor?.enabled ? deepLinkCorridor.destination : undefined,
      amountInput: deepLinkCorridor?.enabled && amountParam ? amountParam : undefined,
    });
    return { draft: created, offerResume: false };
  }

  return { draft, offerResume: !inFlow && isResumable(draft) };
}

export function RemittanceCalculatorScreen({ navigate }: { navigate: Navigate }) {
  const [{ draft: initialDraft, offerResume }] = useState(resolveDraftOnEntry);
  const draftRef = useRef<RemittanceDraft>(initialDraft);
  const [draft, setDraftState] = useState<RemittanceDraft>(initialDraft);
  const [amountInput, setAmountInput] = useState(initialDraft.amountInput);
  const [quote, setQuote] = useState<Quote | null>(initialDraft.quote);
  const [quoteError, setQuoteError] = useState<QuoteError | null>(null);
  const [assignment, setAssignment] = useState<PricingAssignment | null>(null);
  const [showResume, setShowResume] = useState(offerResume);
  const [showFeeDetails, setShowFeeDetails] = useState(false);
  const [showFxDetails, setShowFxDetails] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);
  const [showPromo, setShowPromo] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [incentiveMessage, setIncentiveMessage] = useState<string | null>(null);
  const [authPrompt, setAuthPrompt] = useState(false);
  const [now, setNow] = useState(Date.now());
  const committedAmount = useRef<number | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialized = useRef(false);
  const authenticated = hasActiveSession();
  const ledger = useMemo(() => getLedger(), []);

  const setDraft = useCallback((next: RemittanceDraft) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const currency = COUNTRIES[draft.origin].currency;
  const destinationCurrency = COUNTRIES[draft.destination].currency;
  const corridor = getCorridor(draft.origin, draft.destination);
  const autoIncentive = autoIncentiveFor(draft.isFirstRemittance);

  // ─── Cotización ────────────────────────────────────────────────────────────
  const requote = useCallback((reason: string) => {
    const current = draftRef.current;
    const result = quoteFor(current);
    if (result.ok) {
      setQuote(result.quote);
      setQuoteError(null);
      setDraft(commitQuote(current, result.quote, reason, 'calculator', Boolean(result.quote.incentive) || Boolean(autoIncentiveFor(current.isFirstRemittance))));
      return result.quote;
    }
    setQuote(null);
    setQuoteError(result.error);
    setDraft(saveDraft({ ...current, quote: null }));
    if (result.error.code === 'below_minimum' || result.error.code === 'above_maximum') {
      const amount = parseAmountInput(current.amountInput, COUNTRIES[current.origin].currency);
      const usd = Math.round(toUsd(amount, COUNTRIES[current.origin].currency) * 100) / 100;
      analytics.trackLimitErrorShown(current, result.error.code, amount, usd, amountBand(usd), current.deliveryMethod ?? undefined);
    }
    return null;
  }, [setDraft]);

  // ─── Montaje: variante → vista → cotización inicial ───────────────────────
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    setDraft(enterStage('calculator') ?? draftRef.current);
    committedAmount.current = parseAmountInput(draftRef.current.amountInput, COUNTRIES[draftRef.current.origin].currency);

    loadPricingVariant().then((result) => {
      if (!mounted.current) return;
      const withVariant = saveDraft({ ...draftRef.current, pricingVariant: result.variant, pricingVariantSource: result.source });
      setDraft(withVariant);
      setAssignment(result);
      analytics.trackCalculatorViewed(withVariant, {
        incentiveAvailable: Boolean(autoIncentiveFor(withVariant.isFirstRemittance)),
        previousStage: withVariant.previousStage,
      });
      // Cotización inicial (o refresco si la guardada venció).
      const fresh = withVariant.quote ? refreshIfExpired(withVariant, 'calculator') : null;
      if (fresh?.refreshed) {
        setDraft(fresh.draft);
        setQuote(fresh.draft.quote);
      } else if (!withVariant.quote) {
        requote('initial');
      }
    });
  }, [requote, setDraft]);

  // Exposición: solo cuando la variante ya se está mostrando.
  useEffect(() => {
    if (assignment) trackPricingExposure(draftRef.current.flowId, assignment);
  }, [assignment]);

  // Incentivo visible: una vez por elegibilidad.
  useEffect(() => {
    if (!assignment || !autoIncentive || !quote) return;
    const eligibility = evaluateIncentive(autoIncentive, { corridorId: quote.corridor, sendAmountUsd: quote.sendAmountUsd, isFirstRemittance: draft.isFirstRemittance });
    analytics.trackIncentiveViewed(draftRef.current, autoIncentive, eligibility);
  }, [assignment, autoIncentive, quote, draft.isFirstRemittance]);

  // Reloj de vigencia de la cotización.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!quote || now < quote.expiresAt) return;
    const { draft: refreshed, refreshed: ok } = refreshIfExpired(draftRef.current, 'calculator');
    if (ok) {
      setDraft(refreshed);
      setQuote(refreshed.quote);
    }
  }, [now, quote, setDraft]);

  useEffect(() => () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
  }, []);

  // ─── Monto (debounce + blur: no se registra por tecla) ────────────────────
  const commitAmount = useCallback((raw: string) => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    const current = draftRef.current;
    const value = parseAmountInput(raw, COUNTRIES[current.origin].currency);
    const saved = saveDraft({ ...current, amountInput: raw });
    setDraft(saved);
    if (!Number.isFinite(value) || value <= 0) {
      setQuote(null);
      setQuoteError({ code: 'invalid_amount', currency: COUNTRIES[current.origin].currency });
      return;
    }
    if (committedAmount.current === value) return;
    const previous = committedAmount.current;
    committedAmount.current = value;
    if (previous !== null && Number.isFinite(previous)) {
      const bumped = saveDraft({ ...saved, counters: { ...saved.counters, amountChanges: saved.counters.amountChanges + 1 } });
      setDraft(bumped);
      const usd = Math.round(toUsd(value, COUNTRIES[current.origin].currency) * 100) / 100;
      analytics.trackAmountChanged(bumped, value, usd, amountBand(usd), value > previous ? 'increase' : 'decrease');
    }
    requote('amount_changed');
  }, [requote, setDraft]);

  const onAmountChange = (raw: string) => {
    setAmountInput(raw);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => commitAmount(raw), 800);
  };

  // ─── Corredor ──────────────────────────────────────────────────────────────
  const changeCorridor = (field: 'origin' | 'destination', code: CountryCode) => {
    const current = draftRef.current;
    const previousCorridor = `${current.origin}_${current.destination}`;
    let origin = current.origin;
    let destination = current.destination;
    if (field === 'origin') {
      origin = code;
      const destinations = enabledDestinations(origin).map((c) => c.code);
      if (!destinations.includes(destination)) destination = destinations[0];
    } else {
      destination = code;
    }
    if (`${origin}_${destination}` === previousCorridor) return;
    const next = getCorridor(origin, destination);
    const currencyChanged = COUNTRIES[origin].currency !== COUNTRIES[current.origin].currency;
    const newAmount = currencyChanged && next ? String(next.suggestedAmounts[1]) : current.amountInput;
    const updated = saveDraft({
      ...current,
      origin,
      destination,
      amountInput: newAmount,
      deliveryMethod: null,
      beneficiaryId: current.beneficiaryId && current.destination === destination ? current.beneficiaryId : null,
      counters: { ...current.counters, corridorChanges: current.counters.corridorChanges + 1 },
    });
    setDraft(updated);
    setAmountInput(newAmount);
    committedAmount.current = parseAmountInput(newAmount, COUNTRIES[origin].currency);
    analytics.trackCorridorChanged(updated, previousCorridor, field);
    setIncentiveMessage(null);
    requote('corridor_changed');
  };

  // ─── Incentivos ────────────────────────────────────────────────────────────
  const applyIncentive = (incentiveId: string, viaCode: boolean) => {
    const current = draftRef.current;
    const incentive = viaCode ? findIncentiveByCode(incentiveId) : autoIncentiveFor(current.isFirstRemittance);
    if (!incentive) {
      analytics.trackIncentiveRejected(current, 'invalid_code', undefined, viaCode);
      setIncentiveMessage('El código no es válido.');
      return;
    }
    const sendUsd = quote?.sendAmountUsd ?? 0;
    const eligibility = evaluateIncentive(incentive, { corridorId: `${current.origin}_${current.destination}`, sendAmountUsd: sendUsd, isFirstRemittance: current.isFirstRemittance });
    if (eligibility !== 'eligible') {
      analytics.trackIncentiveRejected(current, eligibility, incentive, viaCode);
      setIncentiveMessage(
        eligibility === 'below_minimum'
          ? `Aplica para envíos desde ${formatMoney(incentive.minSendUsd, 'USD')} (equivalente).`
          : eligibility === 'not_first_remittance'
            ? 'Este beneficio es solo para tu primer envío.'
            : eligibility === 'corridor_not_eligible'
              ? 'Este código no aplica para este destino.'
              : 'No pudimos aplicar el beneficio.'
      );
      return;
    }
    const updated = saveDraft({ ...current, incentiveId: incentive.id });
    setDraft(updated);
    const applied = requote('incentive_changed');
    if (applied?.incentive) {
      analytics.trackIncentiveApplied(draftRef.current, applied);
      setIncentiveMessage(null);
      setShowPromo(false);
      setPromoCode('');
    }
  };

  const removeIncentive = () => {
    setDraft(saveDraft({ ...draftRef.current, incentiveId: null }));
    requote('incentive_changed');
  };

  // ─── Retomar / descartar ───────────────────────────────────────────────────
  const resume = () => {
    const current = draftRef.current;
    const target = current.stage === 'calculator' ? current.previousStage ?? 'beneficiary' : current.stage;
    analytics.trackResumed({ ...current, stage: target });
    setShowResume(false);
    navigate(STAGE_SCREENS[target === 'processing' || target === 'result' ? 'review' : target]);
  };

  const discard = () => {
    const current = draftRef.current;
    analytics.trackCancelled({ ...current, stage: current.previousStage ?? current.stage }, 'draft_discarded');
    clearDraft();
    const fresh = startDraft({ entryPoint: current.entryPoint });
    setDraft(fresh);
    setAmountInput(fresh.amountInput);
    committedAmount.current = parseAmountInput(fresh.amountInput, COUNTRIES[fresh.origin].currency);
    setQuote(null);
    setShowResume(false);
    if (assignment) {
      const withVariant = saveDraft({ ...fresh, pricingVariant: assignment.variant, pricingVariantSource: assignment.source });
      setDraft(withVariant);
      trackPricingExposure(withVariant.flowId, assignment);
      analytics.trackCalculatorViewed(withVariant, { incentiveAvailable: Boolean(autoIncentiveFor(withVariant.isFirstRemittance)) });
    }
    requote('initial');
  };

  // ─── Continuar ─────────────────────────────────────────────────────────────
  const onContinue = () => {
    if (debounceTimer.current) commitAmount(amountInput);
    let current = draftRef.current;
    const refreshed = refreshIfExpired(current, 'calculator');
    current = refreshed.draft;
    if (!current.quote) return;

    if (!current.started) {
      current = saveDraft({ ...current, started: true, startedAt: Date.now() });
      analytics.trackStarted(current, current.quote!, Boolean(current.quote?.incentive) || Boolean(autoIncentive));
    }

    const target = current.returnToReview ? 'review' : 'beneficiary';
    if (current.returnToReview) current = saveDraft({ ...current, returnToReview: false });
    setDraft(current);

    if (!authenticated) {
      setResumeScreen(STAGE_SCREENS[target]);
      setAuthPrompt(true);
      return;
    }
    navigate(STAGE_SCREENS[target]);
  };

  // ─── Render ────────────────────────────────────────────────────────────────
  const secondsLeft = quote ? Math.max(0, Math.ceil((quote.expiresAt - now) / 1000)) : 0;
  const deliveryMethods = corridor ? (Object.keys(corridor.deliveryMethods) as Array<keyof typeof DELIVERY_METHOD_LABELS>).filter((m) => corridor.deliveryMethods[m]?.enabled) : [];
  const isTreatment = assignment?.variant === 'treatment';
  const recent = ledger.filter((r) => r.status === 'completed').slice(0, 2);

  const errorText = quoteError
    ? quoteError.code === 'below_minimum'
      ? `El monto mínimo es ${formatMoney(quoteError.min ?? 0, quoteError.currency)}.`
      : quoteError.code === 'above_maximum'
        ? `El monto máximo por envío es ${formatMoney(quoteError.max ?? 0, quoteError.currency)}.`
        : quoteError.code === 'invalid_amount'
          ? 'Ingresa un monto válido.'
          : 'Este destino no está disponible por ahora.'
    : null;

  const content = (
    <div className="max-w-[1000px] mx-auto pb-24 md:pb-0" data-guide-anchor="remittance-calculator" id="remittance-calculator">
      {authenticated ? <BackLink label="Volver al inicio" onClick={() => navigate('dashboard')} /> : null}
      <PageHeader title="Enviar al exterior" subtitle="Envía dinero a Latinoamérica con el tipo de cambio y el costo total claros desde el inicio." />

      {showResume && (
        <div className="mb-6 bg-brand-orange/10 border border-brand-orange/30 rounded-[14px] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">Tienes un envío sin terminar</p>
            <p className="text-xs text-brand-gray">
              {COUNTRIES[draft.destination].flag} {COUNTRIES[draft.destination].name}
              {draft.quote ? ` · ${formatMoney(draft.quote.sendAmount, draft.quote.sourceCurrency)}` : ''}
            </p>
          </div>
          <div className="flex gap-2">
            <button onClick={discard} className="h-9 px-4 rounded-lg text-xs font-semibold text-brand-gray hover:text-white border border-brand-border">Empezar de nuevo</button>
            <button onClick={resume} className="h-9 px-4 rounded-lg text-xs font-bold bg-brand-orange hover:bg-orange-600 text-white">Retomar envío</button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3">
          <Card>
            <RemittanceStepper stage="calculator" />

            {/* Selector de países */}
            <div className="grid grid-cols-2 gap-3 mb-6" data-guide-anchor="remittance-country-selector" id="remittance-country-selector">
              <div>
                <FieldLabel htmlFor="rmt-origin">Envías desde</FieldLabel>
                <select id="rmt-origin" value={draft.origin} onChange={(e) => changeCorridor('origin', e.target.value as CountryCode)} className={inputClass}>
                  {enabledOrigins().map((c) => (
                    <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.currency})</option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="rmt-destination">Recibe en</FieldLabel>
                <select id="rmt-destination" value={draft.destination} onChange={(e) => changeCorridor('destination', e.target.value as CountryCode)} className={inputClass}>
                  {enabledDestinations(draft.origin).map((c) => (
                    <option key={c.code} value={c.code}>{c.flag} {c.name} ({c.currency})</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Monto */}
            <div className="space-y-3">
              <FieldLabel htmlFor="rmt-amount">Tú envías</FieldLabel>
              <div className="relative">
                <input
                  id="rmt-amount"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => onAmountChange(e.target.value)}
                  onBlur={() => commitAmount(amountInput)}
                  onKeyDown={(e) => { if (e.key === 'Enter') commitAmount(amountInput); }}
                  className={`w-full h-16 bg-brand-card border rounded-xl pl-4 pr-20 text-3xl font-bold text-white focus:ring-1 outline-none transition-all ${errorText ? 'border-red-400 focus:border-red-400 focus:ring-red-400' : 'border-brand-border focus:border-brand-orange focus:ring-brand-orange'}`}
                  data-amp-unmask=""
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg font-bold text-brand-gray">{currency}</span>
              </div>
              {errorText ? <p className="text-xs text-red-400" role="alert">{errorText}</p> : null}
              <div className="flex gap-2 flex-wrap">
                {corridor?.suggestedAmounts.map((value) => (
                  <button key={value} type="button" onClick={() => { setAmountInput(String(value)); commitAmount(String(value)); }} className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-brand-card border border-brand-border text-brand-gray hover:text-white hover:border-brand-orange/50">
                    {formatMoney(value, currency)}
                  </button>
                ))}
              </div>
            </div>

            {/* Recibe */}
            <div className="mt-6 p-4 bg-brand-card border border-brand-border rounded-xl flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-brand-gray uppercase tracking-widest">Recibe</p>
                <p className={`font-bold text-white ${isTreatment ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl'}`}>
                  {quote ? formatMoney(quote.receiveAmount, destinationCurrency) : '—'}
                </p>
              </div>
              <span className="text-3xl ml-3 shrink-0" aria-hidden="true">{COUNTRIES[draft.destination].flag}</span>
            </div>

            {/* Pricing: variante del experimento */}
            <div className="mt-6" data-guide-anchor="remittance-pricing" id="remittance-pricing">
              {!assignment ? (
                <div className="h-24 bg-brand-card/60 rounded-xl animate-pulse" aria-label="Cargando cotización" />
              ) : quote ? (
                isTreatment ? (
                  <TreatmentPricing quote={quote} onFee={() => { setShowFeeDetails(!showFeeDetails); if (!showFeeDetails) analytics.trackFeeDetailsViewed(draftRef.current, quote); }} onFx={() => { setShowFxDetails(!showFxDetails); if (!showFxDetails) analytics.trackExchangeRateDetailsViewed(draftRef.current, quote); }} />
                ) : (
                  <ControlPricing quote={quote} onFee={() => { setShowFeeDetails(!showFeeDetails); if (!showFeeDetails) analytics.trackFeeDetailsViewed(draftRef.current, quote); }} onFx={() => { setShowFxDetails(!showFxDetails); if (!showFxDetails) analytics.trackExchangeRateDetailsViewed(draftRef.current, quote); }} />
                )
              ) : null}

              {quote && showFeeDetails && (
                <div className="mt-3 p-4 bg-brand-card border border-brand-border rounded-xl text-xs text-brand-gray space-y-1" data-guide-anchor="remittance-fee-details" id="remittance-fee-details">
                  <p className="text-white font-semibold text-sm mb-2">Detalle de la comisión</p>
                  <p>Tarifa del corredor: {formatMoney(corridor?.feeFixed ?? 0, currency)} + {corridor?.feePct}% del monto.</p>
                  {quote.deliveryMethod !== 'bank_deposit' && <p>Recargo por {DELIVERY_METHOD_LABELS[quote.deliveryMethod].label.toLowerCase()} incluido.</p>}
                  <p>Comisión total: {formatMoney(quote.feeAmount, currency)} ({quote.feePct}% del monto).</p>
                  {quote.discountAmount > 0 && <p className="text-green-400">Descuento aplicado: −{formatMoney(quote.discountAmount, currency)}.</p>}
                  <p>Pagar con tarjeta agrega un recargo que verás antes de confirmar.</p>
                </div>
              )}
              {quote && showFxDetails && (
                <div className="mt-3 p-4 bg-brand-card border border-brand-border rounded-xl text-xs text-brand-gray space-y-1">
                  <p className="text-white font-semibold text-sm mb-2">Tipo de cambio</p>
                  <p>Referencia de mercado: {formatRate(quote.referenceExchangeRate, currency, destinationCurrency)}.</p>
                  <p>Tu tipo de cambio: {formatRate(quote.exchangeRate, currency, destinationCurrency)} (incluye un margen de {quote.fxMarkupPct}%).</p>
                  <p>Queda fijo mientras la cotización esté vigente.</p>
                </div>
              )}
            </div>

            {/* Incentivos */}
            {quote && (
              <div className="mt-4 space-y-2">
                {quote.incentive ? (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-green-400/10 border border-green-400/20">
                    <span className="text-xs font-semibold text-green-400 flex items-center gap-2"><Gift className="w-4 h-4" />{quote.incentive.label} · −{formatMoney(quote.discountAmount, currency)}</span>
                    <button onClick={removeIncentive} className="text-[11px] text-brand-gray hover:text-white">Quitar</button>
                  </div>
                ) : autoIncentive ? (
                  <div className="flex items-center justify-between p-3 rounded-xl bg-brand-orange/10 border border-brand-orange/20">
                    <span className="text-xs font-semibold text-brand-orange flex items-center gap-2"><Gift className="w-4 h-4" />{autoIncentive.label}</span>
                    <button onClick={() => applyIncentive(autoIncentive.id, false)} className="text-[11px] font-bold text-white bg-brand-orange hover:bg-orange-600 rounded-lg px-3 h-7">Aplicar</button>
                  </div>
                ) : null}
                {!quote.incentive && (
                  showPromo ? (
                    <div className="flex gap-2">
                      <input value={promoCode} onChange={(e) => setPromoCode(e.target.value)} placeholder="Código promocional" className={`${inputClass} h-10 text-sm`} aria-label="Código promocional" />
                      <button onClick={() => promoCode.trim() && applyIncentive(promoCode, true)} className="h-10 px-4 rounded-xl bg-brand-card border border-brand-border text-sm font-semibold text-white hover:border-brand-orange/50">Aplicar</button>
                    </div>
                  ) : (
                    <button onClick={() => setShowPromo(true)} className="text-xs font-semibold text-brand-gray hover:text-white inline-flex items-center gap-1.5"><Tag className="w-3.5 h-3.5" />¿Tienes un código promocional?</button>
                  )
                )}
                {incentiveMessage && <p className="text-xs text-yellow-400" role="alert">{incentiveMessage}</p>}
              </div>
            )}

            {/* Entrega estimada */}
            {quote && (
              <div className="mt-5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-brand-gray flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" />Llega en ~{formatEta(quote.etaMinutes)} · {DELIVERY_METHOD_LABELS[quote.deliveryMethod].label}</span>
                  <button onClick={() => { setShowDelivery(!showDelivery); if (!showDelivery) analytics.trackDeliveryOptionsViewed(draftRef.current, deliveryMethods.length); }} className="text-brand-orange font-semibold hover:underline">
                    {showDelivery ? 'Ocultar opciones' : 'Ver opciones de entrega'}
                  </button>
                </div>
                {showDelivery && corridor && (
                  <div className="mt-3 space-y-2">
                    {deliveryMethods.map((m) => (
                      <div key={m} className="flex items-center justify-between p-3 bg-brand-card border border-brand-border rounded-xl text-xs">
                        <span className="text-white font-medium">{DELIVERY_METHOD_LABELS[m].label}</span>
                        <span className="text-brand-gray">~{formatEta(corridor.deliveryMethods[m]!.etaMinutes)}{corridor.deliveryMethods[m]!.extraFeeFixed > 0 ? ` · +${formatMoney(corridor.deliveryMethods[m]!.extraFeeFixed, currency)}` : ' · sin recargo'}</span>
                      </div>
                    ))}
                    <p className="text-[11px] text-brand-gray">Eliges el método de entrega más adelante.</p>
                  </div>
                )}
              </div>
            )}

            <button type="button" onClick={onContinue} disabled={!quote} className={`${primaryButtonClass} mt-8`}>
              Continuar
              <ArrowRight />
            </button>

            <div className="flex items-center justify-between mt-4">
              {quote ? (
                <span className="text-[11px] text-brand-gray flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" />Cotización válida por {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</span>
              ) : <span />}
              <HelpButton topics={['fees', 'exchange_rate', 'delivery_times', 'limits']} onOpen={(topic) => analytics.trackHelpOpened(draftRef.current, topic)} />
            </div>
          </Card>
        </div>

        <aside className="lg:col-span-2 space-y-6">
          {authenticated && <BrazeBanner placementId="minders_remittances" />}
          {recent.length > 0 ? (
            <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-6 shadow-lg" data-guide-anchor="remittance-repeat" id="remittance-repeat">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold text-white">Envíos recientes</h3>
                <button onClick={() => navigate('remittance_history')} className="text-brand-orange text-xs font-semibold">Ver historial</button>
              </div>
              <div className="space-y-3">
                {recent.map((r) => (
                  <button key={r.remittanceId} onClick={() => navigate('remittance_history')} className="w-full flex items-center justify-between p-3 bg-brand-card rounded-xl border border-brand-border/40 hover:border-brand-orange/50 transition-colors text-left">
                    <div>
                      <p className="text-sm font-medium text-white" data-amp-mask="">{r.beneficiary.displayName}</p>
                      <p className="text-[11px] text-brand-gray">{COUNTRIES[r.quote.destination].flag} {formatMoney(r.quote.sendAmount, r.quote.sourceCurrency)}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] ${statusMeta(r.status).className}`}>{statusMeta(r.status).label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-6 shadow-lg">
              <div className="w-12 h-12 bg-brand-orange/10 rounded-2xl flex items-center justify-center text-brand-orange mb-4"><GlobeIcon className="w-6 h-6" /></div>
              <h3 className="text-base font-semibold text-white mb-4">Cómo funciona</h3>
              <ol className="space-y-3 text-sm text-brand-gray">
                <li className="flex gap-3"><span className="text-brand-orange font-bold">1</span>Cotiza y ve el costo total antes de empezar.</li>
                <li className="flex gap-3"><span className="text-brand-orange font-bold">2</span>Elige a quién le envías y cómo lo recibe.</li>
                <li className="flex gap-3"><span className="text-brand-orange font-bold">3</span>Paga con tu saldo, tarjeta o transferencia.</li>
              </ol>
            </div>
          )}
          <div className="bg-brand-sidebar border border-brand-border rounded-[14px] p-6 shadow-lg">
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2"><Zap className="w-4 h-4 text-brand-orange" />Destinos disponibles</h3>
            <div className="flex flex-wrap gap-2">
              {enabledDestinations(draft.origin).map((c) => (
                <span key={c.code} className="px-3 py-1 rounded-full text-[11px] bg-brand-card border border-brand-border text-brand-gray">{c.flag} {c.name}</span>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {authPrompt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-brand-sidebar border border-brand-border w-full max-w-md rounded-2xl p-6 shadow-2xl" role="dialog" aria-label="Crea tu cuenta para enviar">
            <h2 className="text-xl font-semibold text-white mb-2">Crea tu cuenta para enviar</h2>
            <p className="text-sm text-brand-gray mb-6">Guardamos tu cotización. Después de verificar tu identidad seguirás con tu envío.</p>
            <div className="space-y-3">
              <button onClick={() => { trackOnboardingStarted(); navigate('register_phone'); }} className={primaryButtonClass}>Crear cuenta</button>
              <button onClick={() => navigate('login')} className="w-full h-11 bg-brand-card border border-brand-border text-white rounded-xl text-sm font-semibold">Ya tengo cuenta</button>
              <button onClick={() => setAuthPrompt(false)} className="w-full h-10 text-sm text-brand-gray hover:text-white">Volver a la cotización</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (authenticated) return content;

  // Cotización pública (sin sesión): misma UI, sin el layout privado.
  return (
    <div className="min-h-screen bg-brand-bg">
      <header className="h-16 border-b border-brand-border bg-brand-sidebar flex items-center justify-between px-6 md:px-8">
        <span className="text-2xl font-bold tracking-tight text-white">Minders<span className="text-brand-orange">Pay</span></span>
        <button onClick={() => navigate('login')} className="text-sm font-semibold text-brand-orange hover:underline">Iniciar sesión</button>
      </header>
      <div className="p-4 md:p-8">{content}</div>
    </div>
  );
}

// ─── Variantes de presentación del pricing ──────────────────────────────────
// Ambas informan el costo total antes de confirmar. La diferencia experimental
// es la jerarquía y la transparencia temprana del desglose.

function ControlPricing({ quote, onFee, onFx }: { quote: Quote; onFee: () => void; onFx: () => void }) {
  return (
    <div className="space-y-2 text-sm" data-variant="control">
      <div className="flex justify-between"><span className="text-brand-gray">Comisión</span><span className="text-white font-medium">{formatMoney(quote.feeAmount - quote.discountAmount, quote.sourceCurrency)}</span></div>
      <div className="flex justify-between"><span className="text-brand-gray">Total a pagar</span><span className="text-white font-semibold">{formatMoney(quote.totalPayable, quote.sourceCurrency)}</span></div>
      <div className="flex gap-4 pt-1">
        <button onClick={onFee} className="text-xs font-semibold text-brand-orange hover:underline">Ver detalle de comisiones</button>
        <button onClick={onFx} className="text-xs font-semibold text-brand-gray hover:text-white inline-flex items-center gap-1"><Info className="w-3 h-3" />Tipo de cambio</button>
      </div>
    </div>
  );
}

function TreatmentPricing({ quote, onFee, onFx }: { quote: Quote; onFee: () => void; onFx: () => void }) {
  return (
    <div className="bg-brand-card border border-brand-border rounded-xl p-4" data-variant="treatment">
      <div className="flex items-center justify-between pb-3 border-b border-brand-border/50">
        <span className="text-xs font-bold text-brand-gray uppercase tracking-widest">Tipo de cambio</span>
        <span className="text-sm font-bold text-white">{formatRate(quote.exchangeRate, quote.sourceCurrency, quote.destinationCurrency)}</span>
      </div>
      <div className="py-3 space-y-2 text-sm border-b border-brand-border/50">
        <div className="flex justify-between"><span className="text-brand-gray">Monto enviado</span><span className="text-white">{formatMoney(quote.sendAmount, quote.sourceCurrency)}</span></div>
        <div className="flex justify-between"><span className="text-brand-gray">Comisión ({quote.feePct}%)</span><span className="text-white">+ {formatMoney(quote.feeAmount, quote.sourceCurrency)}</span></div>
        {quote.discountAmount > 0 && (
          <div className="flex justify-between"><span className="text-green-400">Descuento</span><span className="text-green-400">− {formatMoney(quote.discountAmount, quote.sourceCurrency)}</span></div>
        )}
      </div>
      <div className="pt-3 flex items-end justify-between">
        <div>
          <p className="text-[11px] font-bold text-brand-gray uppercase tracking-widest">Total a pagar</p>
          <p className="text-xl md:text-2xl font-bold text-white">{formatMoney(quote.totalPayable, quote.sourceCurrency)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-bold text-brand-gray uppercase tracking-widest">Recibe</p>
          <p className="text-xl md:text-2xl font-bold text-brand-orange">{formatMoney(quote.receiveAmount, quote.destinationCurrency)}</p>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-green-400 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" />Sin costos ocultos: esto es todo lo que pagas.</p>
      <div className="flex gap-4 pt-2">
        <button onClick={onFee} className="text-xs font-semibold text-brand-orange hover:underline">Ver detalle de comisiones</button>
        <button onClick={onFx} className="text-xs font-semibold text-brand-gray hover:text-white inline-flex items-center gap-1"><Info className="w-3 h-3" />Cómo calculamos el tipo de cambio</button>
      </div>
    </div>
  );
}
