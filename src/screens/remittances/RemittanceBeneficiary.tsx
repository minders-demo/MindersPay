import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, ShieldAlert, ShieldCheck, Clock } from 'lucide-react';
import type { Screen, TransferData } from '../../types';
import {
  BENEFICIARY_RELATIONSHIPS,
  COUNTRIES,
  DELIVERY_METHOD_LABELS,
  enabledDeliveryMethods,
  getCorridor,
  institutionsFor,
  type DeliveryMethod,
} from '../../remittances/config';
import { goBack, nextStage, STAGE_SCREENS } from '../../remittances/flow';
import * as analytics from '../../remittances/analytics';
import {
  createId,
  getBeneficiaries,
  maskAccount,
  saveBeneficiary,
  saveDraft,
  type Beneficiary,
} from '../../remittances/store';
import { getKycStatus, setKycReturnScreen, setKycStatus } from '../../remittances/kycStatus';
import { trackKycValidationResult } from '../../utils/amplitude';
import { hasActiveSession } from '../../utils/session';
import {
  ArrowRight,
  BackLink,
  Card,
  FieldLabel,
  FlowFooterActions,
  HelpButton,
  PageHeader,
  RemittanceStepper,
  inputClass,
  primaryButtonClass,
} from './shared';
import { useRemittanceDraft } from './useRemittanceDraft';

type Navigate = (s: Screen, d?: TransferData) => void;

interface FormState {
  firstName: string;
  lastName: string;
  relationship: string;
  method: DeliveryMethod;
  institutionId: string;
  accountType: string;
  accountNumber: string;
  save: boolean;
}

type FieldError = { field: string; code: string; message: string };

const NAME_PATTERN = /^[A-Za-zÀ-ÿñÑ' -]+$/;

function validateField(field: keyof FormState, form: FormState, country: keyof typeof COUNTRIES): FieldError | null {
  const c = COUNTRIES[country];
  switch (field) {
    case 'firstName':
    case 'lastName': {
      const v = form[field].trim();
      const name = field === 'firstName' ? 'first_name' : 'last_name';
      if (!v) return { field: name, code: 'required', message: 'Este dato es obligatorio.' };
      if (v.length < 2 || !NAME_PATTERN.test(v)) return { field: name, code: 'invalid_format', message: 'Usa solo letras, como figura en su cuenta.' };
      return null;
    }
    case 'relationship':
      return form.relationship ? null : { field: 'relationship', code: 'required', message: 'Selecciona la relación.' };
    case 'institutionId':
      return form.institutionId ? null : { field: form.method === 'cash_pickup' ? 'cash_network' : 'institution', code: 'required', message: 'Selecciona una opción.' };
    case 'accountType':
      return form.method !== 'bank_deposit' || form.accountType ? null : { field: 'account_type', code: 'required', message: 'Selecciona el tipo de cuenta.' };
    case 'accountNumber': {
      if (form.method === 'cash_pickup') return null;
      const digits = form.accountNumber.replace(/\D/g, '');
      const field = form.method === 'wallet' ? 'wallet_number' : 'account_number';
      const rule = form.method === 'wallet' ? { min: c.walletDigits.min, max: c.walletDigits.max } : { min: c.bankAccount.minDigits, max: c.bankAccount.maxDigits };
      if (!digits) return { field, code: 'required', message: 'Este dato es obligatorio.' };
      if (/[^\d\s-]/.test(form.accountNumber)) return { field, code: 'invalid_format', message: 'Usa solo números.' };
      if (digits.length < rule.min || digits.length > rule.max) {
        return { field, code: 'invalid_length', message: rule.min === rule.max ? `Debe tener ${rule.min} dígitos.` : `Debe tener entre ${rule.min} y ${rule.max} dígitos.` };
      }
      return null;
    }
    default:
      return null;
  }
}

const VALIDATED_FIELDS: (keyof FormState)[] = ['firstName', 'lastName', 'relationship', 'institutionId', 'accountType', 'accountNumber'];

export function RemittanceBeneficiaryScreen({ navigate }: { navigate: Navigate }) {
  const { draft, draftRef, setDraft, go, continueLater, cancel } = useRemittanceDraft('beneficiary', navigate);
  const [kycStatus, setKyc] = useState(getKycStatus);
  const saved = useMemo(() => (draft ? getBeneficiaries(draft.destination) : []), [draft?.destination]);
  const [selectedId, setSelectedId] = useState<string | null>(() => (draft?.beneficiaryId && saved.some((b) => b.id === draft.beneficiaryId) ? draft.beneficiaryId : null));
  const corridor = draft ? getCorridor(draft.origin, draft.destination) : undefined;
  const methods = corridor ? enabledDeliveryMethods(corridor) : [];
  const [showForm, setShowForm] = useState(() => saved.length === 0);
  const [form, setForm] = useState<FormState>(() => ({
    firstName: '', lastName: '', relationship: '', method: methods[0] ?? 'bank_deposit', institutionId: '', accountType: '', accountNumber: '', save: true,
  }));
  const [errors, setErrors] = useState<Record<string, FieldError>>({});
  const formStartedTracked = useRef(false);
  const reportedErrors = useRef<Set<string>>(new Set<string>());
  const noSession = !hasActiveSession();

  // Sin sesión, la calculadora pide registrarse o iniciar sesión.
  useEffect(() => {
    if (noSession) navigate('remittance_calculator');
  }, [noSession, navigate]);

  if (!draft || noSession) return null;

  const country = COUNTRIES[draft.destination];

  // ─── KYC gate (no repite KYC si ya está aprobado) ─────────────────────────
  if (kycStatus !== 'approved') {
    const resolveManualReview = () => {
      setKycStatus('approved');
      trackKycValidationResult('success', 0, 'manual_review_approved');
      setKyc('approved');
    };
    const startKyc = () => {
      setKycReturnScreen('remittance_beneficiary');
      navigate('kyc_doc');
    };
    return (
      <div className="max-w-[600px] mx-auto pb-24 md:pb-0">
        <BackLink label="Volver a la cotización" onClick={() => goBack(navigate, 'calculator')} />
        <Card className="text-center" data-guide-anchor="remittance-kyc-error" id="remittance-kyc-error">
          <div className="w-16 h-16 rounded-full bg-brand-orange/10 flex items-center justify-center mx-auto mb-4 text-brand-orange">
            {kycStatus === 'manual_review' ? <Clock className="w-8 h-8" /> : kycStatus === 'rejected' ? <ShieldAlert className="w-8 h-8" /> : <ShieldCheck className="w-8 h-8" />}
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">
            {kycStatus === 'manual_review' ? 'Tu verificación está en revisión' : kycStatus === 'rejected' ? 'No pudimos verificar tu identidad' : 'Verifica tu identidad para enviar'}
          </h1>
          <p className="text-sm text-brand-gray mb-8">
            {kycStatus === 'manual_review'
              ? 'Estamos revisando tus documentos. Tu cotización queda guardada mientras tanto.'
              : kycStatus === 'rejected'
                ? 'Vuelve a intentarlo con fotos nítidas de tu documento y una selfie bien iluminada.'
                : 'Por regulación, necesitamos validar tu identidad antes de tu primer envío internacional. Tu cotización queda guardada.'}
          </p>
          {kycStatus === 'manual_review' ? (
            <button onClick={resolveManualReview} className={primaryButtonClass}>Actualizar estado</button>
          ) : (
            <button onClick={startKyc} className={primaryButtonClass}>{kycStatus === 'rejected' ? 'Reintentar verificación' : 'Verificar ahora'}</button>
          )}
        </Card>
        <FlowFooterActions onContinueLater={continueLater} onCancel={cancel} />
      </div>
    );
  }

  // ─── Beneficiario guardado ────────────────────────────────────────────────
  const selectSaved = (b: Beneficiary) => {
    setSelectedId(b.id);
    setShowForm(false);
    const preferred = methods.includes(b.preferredMethod) ? b.preferredMethod : undefined;
    analytics.trackSavedBeneficiarySelected(draftRef.current ?? draft, preferred);
  };

  const continueWithSaved = () => {
    const b = saved.find((x) => x.id === selectedId);
    if (!b || !draftRef.current) return;
    const current = draftRef.current;
    const method = current.deliveryMethod && methods.includes(current.deliveryMethod) && b.payout[current.deliveryMethod]
      ? current.deliveryMethod
      : methods.includes(b.preferredMethod) ? b.preferredMethod : current.deliveryMethod;
    const next = saveDraft({ ...current, beneficiaryId: b.id, beneficiaryType: 'saved_beneficiary', deliveryMethod: method ?? null });
    setDraft(next);
    analytics.trackBeneficiaryCompleted(next, 'saved_beneficiary', method ?? undefined);
    go(STAGE_SCREENS[nextStage(next, 'delivery')]);
  };

  // ─── Beneficiario nuevo ───────────────────────────────────────────────────
  const openForm = () => {
    setShowForm(true);
    setSelectedId(null);
    if (!formStartedTracked.current) {
      formStartedTracked.current = true;
      analytics.trackNewBeneficiaryStarted(draftRef.current ?? draft);
    }
  };

  const reportError = (error: FieldError) => {
    const key = `${error.field}:${error.code}`;
    if (reportedErrors.current.has(key)) return;
    reportedErrors.current.add(key);
    analytics.trackBeneficiaryValidationFailed(draftRef.current ?? draft, error.field, error.code, form.method);
  };

  const onBlur = (field: keyof FormState) => {
    const error = validateField(field, form, draft.destination);
    setErrors((prev) => {
      const next = { ...prev };
      if (error) next[field] = error;
      else delete next[field];
      return next;
    });
    if (error && error.code !== 'required') reportError(error);
    if (!error) {
      // Corregido: si vuelve a fallar, se registra de nuevo.
      Array.from<string>(reportedErrors.current).filter((k) => k.startsWith(`${validateFieldName(field, form)}:`)).forEach((k) => reportedErrors.current.delete(k));
    }
  };

  const update = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    if (field === 'institutionId' && form.institutionId && value !== form.institutionId) {
      analytics.trackBankChanged(draftRef.current ?? draft, String(value), form.institutionId, form.method);
    }
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'method') {
        next.institutionId = '';
        next.accountType = '';
        next.accountNumber = '';
      }
      return next;
    });
    if (errors[field]) setErrors((prev) => { const n = { ...prev }; delete n[field]; return n; });
  };

  const submitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const found: Record<string, FieldError> = {};
    VALIDATED_FIELDS.forEach((f) => {
      const error = validateField(f, form, draft.destination);
      if (error) found[f] = error;
    });
    setErrors(found);
    if (Object.keys(found).length > 0) {
      Object.values(found).forEach(reportError);
      return;
    }
    const current = draftRef.current!;
    const beneficiary: Beneficiary = {
      id: createId('ben'),
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      country: draft.destination,
      relationship: form.relationship,
      preferredMethod: form.method,
      payout: {
        [form.method]: {
          institutionId: form.institutionId,
          accountType: form.method === 'bank_deposit' ? form.accountType : undefined,
          accountNumber: form.method === 'cash_pickup' ? undefined : form.accountNumber.replace(/\D/g, ''),
        },
      },
      saved: form.save,
      createdAt: new Date().toISOString(),
      useCount: 0,
    };
    saveBeneficiary(beneficiary);
    if (form.save) analytics.trackBeneficiarySaved(current, form.method, form.institutionId);
    const next = saveDraft({ ...current, beneficiaryId: beneficiary.id, beneficiaryType: 'new_beneficiary', deliveryMethod: form.method });
    setDraft(next);
    analytics.trackBeneficiaryCompleted(next, 'new_beneficiary', form.method);
    go(STAGE_SCREENS[nextStage(next, 'delivery')]);
  };

  const institutions = institutionsFor(draft.destination, form.method);

  return (
    <div className="max-w-[600px] mx-auto pb-24 md:pb-0">
      <BackLink label="Volver a la cotización" onClick={() => goBack(navigate, 'calculator')} />
      <PageHeader title="¿A quién le envías?" subtitle={`Beneficiarios en ${country.flag} ${country.name}`} />

      <Card data-guide-anchor="remittance-beneficiary" id="remittance-beneficiary">
        <RemittanceStepper stage="beneficiary" />

        {saved.length > 0 && (
          <div className="space-y-3 mb-6">
            <FieldLabel>Beneficiarios frecuentes</FieldLabel>
            {saved.map((b) => {
              const method = b.preferredMethod;
              const payout = b.payout[method];
              const institution = payout ? institutionsFor(b.country, method).find((i) => i.id === payout.institutionId) : undefined;
              const active = selectedId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => selectSaved(b)}
                  className={`w-full flex items-center justify-between p-4 rounded-xl border text-left transition-colors ${active ? 'border-brand-orange bg-brand-orange/10' : 'border-brand-border bg-brand-card hover:border-brand-orange/50'}`}
                  aria-pressed={active}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-brand-orange/10 text-brand-orange flex items-center justify-center font-bold text-sm" data-amp-mask="">
                      {b.firstName[0]}{b.lastName[0]}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white" data-amp-mask="">{b.firstName} {b.lastName}</p>
                      <p className="text-[11px] text-brand-gray">
                        {DELIVERY_METHOD_LABELS[method].label}{institution ? ` · ${institution.name}` : ''} <span data-amp-mask="">{maskAccount(payout?.accountNumber) ?? ''}</span>
                      </p>
                    </div>
                  </div>
                  {active && <Check className="w-5 h-5 text-brand-orange" />}
                </button>
              );
            })}
            {!showForm && (
              <button type="button" onClick={openForm} className="w-full flex items-center gap-3 p-4 rounded-xl border border-dashed border-brand-border text-brand-gray hover:text-white hover:border-brand-orange/50 transition-colors">
                <Plus className="w-5 h-5" />
                <span className="text-sm font-semibold">Agregar beneficiario</span>
              </button>
            )}
          </div>
        )}

        {!showForm && selectedId && (
          <button type="button" onClick={continueWithSaved} className={primaryButtonClass}>
            Continuar
            <ArrowRight />
          </button>
        )}

        {(showForm || saved.length === 0) && (
          <form onSubmit={submitNew} onFocus={() => { if (!formStartedTracked.current) openForm(); }} className="space-y-5" noValidate>
            {saved.length > 0 && <p className="text-sm font-semibold text-white">Nuevo beneficiario</p>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="ben-first">Nombres</FieldLabel>
                <input id="ben-first" value={form.firstName} onChange={(e) => update('firstName', e.target.value)} onBlur={() => onBlur('firstName')} className={inputClass} autoComplete="off" />
                {errors.firstName && <p className="text-xs text-red-400 mt-1">{errors.firstName.message}</p>}
              </div>
              <div>
                <FieldLabel htmlFor="ben-last">Apellidos</FieldLabel>
                <input id="ben-last" value={form.lastName} onChange={(e) => update('lastName', e.target.value)} onBlur={() => onBlur('lastName')} className={inputClass} autoComplete="off" />
                {errors.lastName && <p className="text-xs text-red-400 mt-1">{errors.lastName.message}</p>}
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="ben-rel">Relación</FieldLabel>
              <select id="ben-rel" value={form.relationship} onChange={(e) => update('relationship', e.target.value)} onBlur={() => onBlur('relationship')} className={inputClass}>
                <option value="">Selecciona</option>
                {BENEFICIARY_RELATIONSHIPS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
              {errors.relationship && <p className="text-xs text-red-400 mt-1">{errors.relationship.message}</p>}
            </div>
            <div>
              <FieldLabel>¿Cómo lo recibe?</FieldLabel>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {methods.map((m) => (
                  <button key={m} type="button" onClick={() => update('method', m)} className={`p-3 rounded-xl border text-left text-xs ${form.method === m ? 'border-brand-orange bg-brand-orange/10 text-white' : 'border-brand-border bg-brand-card text-brand-gray hover:text-white'}`} aria-pressed={form.method === m}>
                    <span className="block font-semibold text-sm">{DELIVERY_METHOD_LABELS[m].label}</span>
                    {DELIVERY_METHOD_LABELS[m].description}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="ben-inst">{form.method === 'bank_deposit' ? 'Banco' : form.method === 'wallet' ? 'Billetera' : 'Red de retiro'}</FieldLabel>
              <select id="ben-inst" value={form.institutionId} onChange={(e) => update('institutionId', e.target.value)} onBlur={() => onBlur('institutionId')} className={inputClass}>
                <option value="">Selecciona</option>
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              {errors.institutionId && <p className="text-xs text-red-400 mt-1">{errors.institutionId.message}</p>}
            </div>
            {form.method === 'bank_deposit' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <FieldLabel htmlFor="ben-type">Tipo de cuenta</FieldLabel>
                  <select id="ben-type" value={form.accountType} onChange={(e) => update('accountType', e.target.value)} onBlur={() => onBlur('accountType')} className={inputClass}>
                    <option value="">Selecciona</option>
                    {country.bankAccount.accountTypes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                  {errors.accountType && <p className="text-xs text-red-400 mt-1">{errors.accountType.message}</p>}
                </div>
                <div>
                  <FieldLabel htmlFor="ben-acc">{country.bankAccount.label}</FieldLabel>
                  <input id="ben-acc" inputMode="numeric" value={form.accountNumber} onChange={(e) => update('accountNumber', e.target.value)} onBlur={() => onBlur('accountNumber')} className={inputClass} autoComplete="off" />
                  {errors.accountNumber && <p className="text-xs text-red-400 mt-1">{errors.accountNumber.message}</p>}
                </div>
              </div>
            )}
            {form.method === 'wallet' && (
              <div>
                <FieldLabel htmlFor="ben-wallet">Celular asociado a la billetera</FieldLabel>
                <input id="ben-wallet" inputMode="numeric" value={form.accountNumber} onChange={(e) => update('accountNumber', e.target.value)} onBlur={() => onBlur('accountNumber')} className={inputClass} autoComplete="off" />
                {errors.accountNumber && <p className="text-xs text-red-400 mt-1">{errors.accountNumber.message}</p>}
              </div>
            )}
            {form.method === 'cash_pickup' && (
              <p className="text-xs text-brand-gray">El beneficiario retira con su documento de identidad y el número de operación que le compartirás.</p>
            )}
            <label className="flex items-center gap-3 text-sm text-white cursor-pointer">
              <input type="checkbox" checked={form.save} onChange={(e) => update('save', e.target.checked)} className="w-4 h-4 accent-[#FF5C1A]" />
              Guardar para futuros envíos
            </label>
            <button type="submit" className={primaryButtonClass}>
              Continuar
              <ArrowRight />
            </button>
          </form>
        )}
        <div className="flex justify-end mt-4">
          <HelpButton topics={['beneficiary_data', 'delivery_times']} onOpen={(t) => analytics.trackHelpOpened(draftRef.current ?? draft, t)} />
        </div>
      </Card>
      <FlowFooterActions onContinueLater={continueLater} onCancel={cancel} />
    </div>
  );
}

function validateFieldName(field: keyof FormState, form: FormState): string {
  switch (field) {
    case 'firstName': return 'first_name';
    case 'lastName': return 'last_name';
    case 'institutionId': return form.method === 'cash_pickup' ? 'cash_network' : 'institution';
    case 'accountType': return 'account_type';
    case 'accountNumber': return form.method === 'wallet' ? 'wallet_number' : 'account_number';
    default: return String(field);
  }
}
