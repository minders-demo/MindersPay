import React, { useState, useEffect } from 'react';
import { Screen } from '../types';
import { useUser } from '../context/UserContext';
import {
  trackPhoneSubmitted,
  trackPersonalDataSubmitted,
  trackKycDocumentViewed,
  trackKycDocumentUploaded,
  trackKycSelfieViewed,
  trackKycSelfieUploaded,
  trackKycValidationStarted,
  trackKycValidationResult,
  trackPinCreated,
  trackOnboardingCompleted,
  trackOnboardingCtaClicked,
  trackKycErrorShown,
  trackKycHelpOpened,
  identifyUserByPhone,
  updateUserProperties,
} from '../utils/amplitude';
import { isValidE164Phone, normalizePhoneToE164 } from '../utils/userId';
import { KYC_SCENARIOS } from '../remittances/config';
import { getKycAttempt, getQaConfig, registerKycAttempt, shouldKycStageFail } from '../remittances/qa';
import { consumeKycReturnScreen, markAccountCreated, setKycStatus } from '../remittances/kycStatus';
import { consumeResumeScreen } from '../remittances/store';

// ─── Escenarios KYC controlados (QA / demo) ─────────────────────────────────
// Sin escenario configurado (por defecto) el KYC se comporta exactamente igual
// que antes. Ver src/remittances/qa.ts.
const KYC_ERROR_COPY: Record<string, { title: string; body: string; cta: string }> = {
  document_invalid: { title: 'Documento no válido', body: 'El documento no corresponde a una identificación aceptada. Usa tu documento de identidad vigente.', cta: 'Tomar la foto otra vez' },
  document_unreadable: { title: 'No pudimos leer tu documento', body: 'La foto salió con reflejos o desenfocada. Apóyalo sobre una superficie plana y con buena luz.', cta: 'Tomar la foto otra vez' },
  selfie_blurry: { title: 'Tu selfie salió borrosa', body: 'Mantén el celular quieto, a la altura de tu rostro y en un lugar iluminado.', cta: 'Tomar la selfie otra vez' },
  document_number_mismatch: { title: 'El número de documento no coincide', body: 'El número que ingresaste no coincide con el de la foto. Revisa tus datos e intenta de nuevo.', cta: 'Reintentar validación' },
  validation_service_error: { title: 'No pudimos validar tu identidad', body: 'Hubo un problema temporal con el servicio de validación. Intenta de nuevo.', cta: 'Reintentar validación' },
};

function KycErrorPanel({ code, stage, onRetry }: { code: string; stage: 'document' | 'selfie' | 'validation'; onRetry: () => void }) {
  const copy = KYC_ERROR_COPY[code] ?? KYC_ERROR_COPY.validation_service_error;
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="bg-red-400/10 border border-red-400/20 rounded-2xl p-6 mb-8 text-left" role="alert" data-guide-anchor="kyc-error" id="kyc-error">
      <p className="text-white font-semibold mb-1">{copy.title}</p>
      <p className="text-sm text-brand-gray mb-4">{copy.body}</p>
      {helpOpen && <p className="text-xs text-brand-gray mb-4">Consejo: evita fondos con patrones, quita fundas o protectores y asegúrate de que se vean las cuatro esquinas.</p>}
      <div className="flex gap-3">
        <button onClick={onRetry} className="flex-1 h-11 bg-brand-orange hover:bg-orange-600 text-white rounded-xl font-semibold text-sm">{copy.cta}</button>
        {!helpOpen && (
          <button onClick={() => { setHelpOpen(true); trackKycHelpOpened(stage, code, getKycAttempt(stage)); }} className="h-11 px-4 bg-brand-card border border-brand-border text-white rounded-xl text-sm font-semibold">Ayuda</button>
        )}
      </div>
    </div>
  );
}

export function RegisterPhoneScreen({ navigate }: { navigate: (s: Screen) => void }) {
  // Prefill opcional desde la Integration Console ("Nuevo usuario de demostración").
  // Es un número ficticio generado localmente; se consume una sola vez.
  const [demoPrefill] = useState(() => {
    try {
      const raw = sessionStorage.getItem('minders_demo_prefill_phone');
      sessionStorage.removeItem('minders_demo_prefill_phone');
      return raw ? (JSON.parse(raw) as { countryCode: string; phone: string }) : null;
    } catch {
      return null;
    }
  });
  const [countryCode, setCountryCode] = useState(demoPrefill?.countryCode ?? '');
  const [phone, setPhone] = useState(demoPrefill?.phone ?? '');
  const { updateUser } = useUser();

  const normalizedCountryCode = countryCode.trim().startsWith('+')
    ? `+${countryCode.replace(/\D/g, '')}`
    : countryCode.replace(/\D/g, '')
      ? `+${countryCode.replace(/\D/g, '')}`
      : '';

  const fullPhone = phone.trim().startsWith('+')
    ? normalizePhoneToE164(phone)
    : normalizePhoneToE164(`${normalizedCountryCode}${phone}`);

  const isPhoneValid = isValidE164Phone(fullPhone);

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isPhoneValid) return;

    // Generamos un user_id estable con el celular internacional.
    // La app ya no agrega +54 9 automáticamente.
    // El usuario puede ingresar el indicativo de su país, por ejemplo +57, +54, +52.
    await identifyUserByPhone(fullPhone);

    // Después de identificar: el celular se guarda en el perfil correcto de Braze.
    updateUser({ phone: fullPhone });

    // Hito "cuenta creada" (aditivo): fecha de creación, una sola vez.
    const accountCreatedAt = markAccountCreated();
    if (accountCreatedAt) {
      updateUserProperties({ setOnce: { account_created_at: accountCreatedAt } });
    }

    trackPhoneSubmitted(normalizedCountryCode || 'full_phone_input');
    navigate('register_data');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <div className="absolute w-[300px] h-[300px] bg-brand-orange/5 blur-[120px] -top-20 -right-20 rounded-full pointer-events-none"></div>
      
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px]">
          <nav className="mb-8">
            <button onClick={() => navigate('login')} className="inline-flex items-center text-brand-gray hover:text-white transition-colors gap-2 text-sm font-medium">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
              Volver al login
            </button>
          </nav>
          
          <header className="mb-10">
            <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Comencemos</h1>
            <p className="text-brand-gray text-sm">
              Ingresa tu número de celular con el indicativo del país para crear tu cuenta en Minders Pay.
            </p>
          </header>
          
          <form className="space-y-6" onSubmit={handleContinue}>
            <div className="space-y-2">
              <label className="text-[12px] font-medium text-brand-gray uppercase tracking-[0.06em]">
                Celular
              </label>

              <div className="grid grid-cols-[104px_1fr] gap-2">
                <input
                  type="tel"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  placeholder="+57"
                  className="h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all"
                  aria-label="Indicativo del país"
                  autoFocus
                />

                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="300 456 7890"
                  className="h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all"
                  aria-label="Número de celular"
                />
              </div>

              <p className="text-xs text-brand-gray leading-relaxed">
                Ejemplos válidos: +57 300 456 7890, +54 9 11 2345 6789 o +52 55 1234 5678.
              </p>

              {countryCode || phone ? (
                <p className={isPhoneValid ? 'text-xs text-emerald-400' : 'text-xs text-red-400'}>
                  {isPhoneValid
                    ? `Se usará este número internacional: ${fullPhone}`
                    : 'Ingresa el indicativo del país y un celular válido. Ejemplo: +57 300 456 7890.'}
                </p>
              ) : null}
            </div>
            
            <button 
              type="submit" 
              disabled={!isPhoneValid}
              className="w-full h-11 bg-brand-orange hover:bg-orange-600 disabled:bg-brand-card disabled:text-brand-gray disabled:cursor-not-allowed text-white rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2"
            >
              Continuar
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export function RegisterDataScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const { updateUser } = useUser();
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    dni: ''
  });

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    updateUser(formData);
    trackPersonalDataSubmitted(!!formData.email, !!formData.dni);
    navigate('kyc_doc');
  };

  const isFormValid = formData.firstName && formData.lastName && formData.email && formData.dni;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <div className="absolute w-[300px] h-[300px] bg-brand-orange/5 blur-[120px] -top-20 -right-20 rounded-full pointer-events-none"></div>
      
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px]">
          <nav className="mb-8">
            <button onClick={() => navigate('register_phone')} className="inline-flex items-center text-brand-gray hover:text-white transition-colors gap-2 text-sm font-medium">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
              Atrás
            </button>
          </nav>
          
          <header className="mb-10">
            <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Tus datos</h1>
            <p className="text-brand-gray text-sm">Completa tu información personal tal como aparece en tu DNI.</p>
          </header>
          
          <form className="space-y-6" onSubmit={handleContinue}>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-[12px] font-medium text-brand-gray uppercase tracking-[0.06em]">Nombre</label>
                <input 
                  type="text" 
                  placeholder="María" 
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  className="w-full h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all" 
                />
              </div>
              <div className="space-y-2">
                <label className="text-[12px] font-medium text-brand-gray uppercase tracking-[0.06em]">Apellido</label>
                <input 
                  type="text" 
                  placeholder="Rodríguez" 
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  className="w-full h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all" 
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-[12px] font-medium text-brand-gray uppercase tracking-[0.06em]">Email</label>
              <input 
                type="email" 
                placeholder="maria@ejemplo.com" 
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all" 
              />
            </div>
            <div className="space-y-2">
              <label className="text-[12px] font-medium text-brand-gray uppercase tracking-[0.06em]">DNI</label>
              <input 
                type="text" 
                placeholder="12.345.678" 
                value={formData.dni}
                onChange={(e) => setFormData({ ...formData, dni: e.target.value })}
                className="w-full h-12 bg-brand-card border border-brand-border rounded-xl px-4 text-white focus:border-brand-orange focus:ring-1 focus:ring-brand-orange outline-none transition-all" 
              />
            </div>
            
            <button 
              type="submit" 
              disabled={!isFormValid}
              className="w-full h-11 bg-brand-orange hover:bg-orange-600 disabled:bg-brand-card disabled:text-brand-gray disabled:cursor-not-allowed text-white rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 mt-8"
            >
              Continuar
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

export function KycDocScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    trackKycDocumentViewed();
    // KYC iniciado: estado pendiente (aditivo, lifecycle).
    if (setKycStatus('pending')) updateUserProperties({ set: { kyc_status: 'pending' } });
  }, []);

  const handleContinue = () => {
    if (shouldKycStageFail('document')) {
      const code = KYC_SCENARIOS[getQaConfig().kycScenario].errorCode ?? 'document_invalid';
      registerKycAttempt('document');
      setErrorCode(code);
      trackKycErrorShown(code, code === 'document_unreadable' ? 'document_image_quality' : 'document_not_accepted', 0, 'document');
      return;
    }
    trackKycDocumentUploaded('front', getKycAttempt('document'));
    navigate('kyc_selfie');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px] text-center">
          <header className="mb-10">
            <div className="w-20 h-20 bg-brand-card border border-brand-border rounded-full flex items-center justify-center mx-auto mb-6 shadow-xl">
              <svg className="h-10 w-10 text-brand-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0m-5 8a2 2 0 100-4 2 2 0 000 4zm0 0c1.306 0 2.417.835 2.83 2M9 14a3.001 3.001 0 00-2.83 2M15 11h3m-3 4h2"></path></svg>
            </div>
            <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Verifica tu identidad</h1>
            <p className="text-brand-gray text-sm">Necesitamos una foto del frente y dorso de tu DNI para cumplir con las regulaciones financieras.</p>
          </header>
          
          {errorCode && <KycErrorPanel code={errorCode} stage="document" onRetry={() => setErrorCode(null)} />}

          <div className="bg-brand-sidebar border border-brand-border rounded-2xl p-6 mb-8" data-amp-block="">
            <div className="aspect-[1.58/1] bg-brand-card border-2 border-dashed border-brand-gray/30 rounded-xl flex flex-col items-center justify-center text-brand-gray hover:border-brand-orange hover:text-brand-orange transition-colors cursor-pointer group">
              <svg className="w-8 h-8 mb-2 group-hover:scale-110 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
              <span className="text-sm font-medium">Tomar foto del frente</span>
            </div>
          </div>
          
          <button onClick={handleContinue} disabled={Boolean(errorCode)} className="w-full h-11 bg-brand-orange hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2">
            Continuar
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
          </button>
        </div>
      </main>
    </div>
  );
}

export function KycSelfieScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    trackKycSelfieViewed();
  }, []);

  const handleContinue = () => {
    if (shouldKycStageFail('selfie')) {
      registerKycAttempt('selfie');
      setErrorCode('selfie_blurry');
      trackKycErrorShown('selfie_blurry', 'selfie_image_quality', 0, 'selfie');
      return;
    }
    trackKycSelfieUploaded(getKycAttempt('selfie'));
    navigate('kyc_review');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px] text-center">
          <header className="mb-10">
            <div className="w-20 h-20 bg-brand-card border border-brand-border rounded-full flex items-center justify-center mx-auto mb-6 shadow-xl">
              <svg className="h-10 w-10 text-brand-orange" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
            </div>
            <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Ahora, una selfie</h1>
            <p className="text-brand-gray text-sm">Asegúrate de estar en un lugar bien iluminado y de que tu rostro se vea claramente.</p>
          </header>
          
          {errorCode && <KycErrorPanel code={errorCode} stage="selfie" onRetry={() => setErrorCode(null)} />}

          <div className="bg-brand-sidebar border border-brand-border rounded-2xl p-6 mb-8" data-amp-block="">
            <div className="w-48 h-48 mx-auto bg-brand-card border-2 border-dashed border-brand-gray/30 rounded-full flex flex-col items-center justify-center text-brand-gray hover:border-brand-orange hover:text-brand-orange transition-colors cursor-pointer group">
              <svg className="w-8 h-8 mb-2 group-hover:scale-110 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
              <span className="text-sm font-medium">Tomar selfie</span>
            </div>
          </div>
          
          <button onClick={handleContinue} disabled={Boolean(errorCode)} className="w-full h-11 bg-brand-orange hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2">
            Continuar
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
          </button>
        </div>
      </main>
    </div>
  );
}

export function KycReviewScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const scenario = getQaConfig().kycScenario;
  const [outcome, setOutcome] = useState<null | { kind: 'error'; code: string } | { kind: 'manual_review' } | { kind: 'rejected' }>(null);

  useEffect(() => {
    trackKycValidationStarted();
  }, []);

  /** Después del KYC: vuelve al envío si se inició desde ahí; si no, sigue el registro. */
  const continueAfterKyc = () => {
    const returnTo = consumeKycReturnScreen() as Screen | null;
    navigate(returnTo ?? 'pin_create');
  };

  const handleValidate = () => {
    const retryCount = getKycAttempt('validation');
    if (shouldKycStageFail('validation')) {
      registerKycAttempt('validation');
      if (scenario === 'manual_review') {
        trackKycValidationResult('manual_review', retryCount);
        setKycStatus('manual_review');
        setOutcome({ kind: 'manual_review' });
        return;
      }
      if (scenario === 'rejected') {
        trackKycValidationResult('failed', retryCount, 'identity_not_verified');
        setKycStatus('rejected');
        setOutcome({ kind: 'rejected' });
        return;
      }
      const code = KYC_SCENARIOS[scenario].errorCode ?? 'validation_service_error';
      trackKycErrorShown(code, code === 'document_number_mismatch' ? 'document_number_mismatch' : 'validation_service_unavailable', retryCount, 'validation');
      setOutcome({ kind: 'error', code });
      return;
    }
    trackKycValidationResult('success', retryCount);
    setKycStatus('approved');
    continueAfterKyc();
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px] text-center">
          <div className="w-24 h-24 bg-brand-orange/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <div className="w-16 h-16 bg-brand-orange rounded-full flex items-center justify-center text-white shadow-lg shadow-brand-orange/30">
              <svg className="w-8 h-8 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
            </div>
          </div>
          
          <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Validando identidad</h1>
          <p className="text-brand-gray text-sm mb-8">Estamos verificando tus datos. Esto tomará solo unos segundos.</p>
          
          <div className="space-y-4 text-left">
            <div className="flex items-center gap-3 text-white">
              <svg className="w-5 h-5 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
              <span className="text-sm font-medium">Documento escaneado</span>
            </div>
            <div className="flex items-center gap-3 text-white">
              <svg className="w-5 h-5 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7"></path></svg>
              <span className="text-sm font-medium">Selfie procesada</span>
            </div>
            <div className="flex items-center gap-3 text-brand-gray">
              <div className="w-5 h-5 border-2 border-brand-gray border-t-brand-orange rounded-full animate-spin"></div>
              <span className="text-sm font-medium">Verificando en bases de datos...</span>
            </div>
          </div>
          
          {outcome?.kind === 'error' && (
            <div className="mt-8">
              <KycErrorPanel code={outcome.code} stage="validation" onRetry={() => { setOutcome(null); handleValidate(); }} />
            </div>
          )}
          {outcome?.kind === 'manual_review' && (
            <div className="mt-8 bg-yellow-400/10 border border-yellow-400/20 rounded-2xl p-6 text-left" role="status">
              <p className="text-white font-semibold mb-1">Tu verificación quedó en revisión</p>
              <p className="text-sm text-brand-gray mb-4">Un analista revisará tus documentos. Puedes seguir configurando tu cuenta; te avisaremos cuando esté aprobada.</p>
              <button onClick={continueAfterKyc} className="w-full h-11 bg-brand-orange hover:bg-orange-600 text-white rounded-xl font-semibold text-sm">Continuar</button>
            </div>
          )}
          {outcome?.kind === 'rejected' && (
            <div className="mt-8 bg-red-400/10 border border-red-400/20 rounded-2xl p-6 text-left" role="alert" data-guide-anchor="kyc-error">
              <p className="text-white font-semibold mb-1">No pudimos verificar tu identidad</p>
              <p className="text-sm text-brand-gray mb-4">Vuelve a intentarlo con fotos nítidas de tu documento y una selfie bien iluminada.</p>
              <button onClick={() => navigate('kyc_doc')} className="w-full h-11 bg-brand-orange hover:bg-orange-600 text-white rounded-xl font-semibold text-sm">Reintentar verificación</button>
            </div>
          )}

          {!outcome && (
            <button onClick={handleValidate} className="w-full mt-12 h-11 bg-brand-card hover:bg-brand-border border border-brand-border text-white rounded-xl font-semibold text-sm transition-all">
              {scenario === 'none' ? 'Simular validación exitosa' : 'Simular validación'}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

export function PinCreateScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const [pin, setPin] = useState('');

  const handleKeyPress = (key: string | number) => {
    if (key === 'del') {
      setPin(prev => prev.slice(0, -1));
    } else if (pin.length < 4) {
      setPin(prev => prev + key);
    }
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-brand-bg overflow-hidden">
      <main className="flex-1 flex items-center justify-center p-6 md:p-12 relative z-10">
        <div className="w-full max-w-[440px] text-center">
          <header className="mb-10">
            <h1 className="text-white text-3xl font-bold tracking-tight mb-2">Crea tu PIN</h1>
            <p className="text-brand-gray text-sm">Este PIN de 4 dígitos protegerá tu cuenta y tus transferencias.</p>
          </header>
          
          <div className="flex justify-center gap-3 mb-12">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`w-12 h-14 bg-brand-sidebar border ${pin.length > i ? 'border-brand-orange' : 'border-brand-border'} rounded-xl flex items-center justify-center text-2xl text-white font-bold transition-all`}>
                {pin.length > i ? '•' : ''}
              </div>
            ))}
          </div>
          
          <div className="grid grid-cols-3 gap-4 max-w-[280px] mx-auto mb-8">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, 'del'].map((key, i) => (
              <button 
                key={i} 
                onClick={() => key !== '' && handleKeyPress(key)}
                className={`h-14 rounded-full flex items-center justify-center text-xl font-medium ${key === '' ? 'invisible' : 'bg-brand-card hover:bg-brand-border text-white transition-colors active:scale-95'}`}
              >
                {key === 'del' ? <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2M3 12l6.414 6.414a2 2 0 001.414.586H19a2 2 0 002-2V7a2 2 0 00-2-2h-8.172a2 2 0 00-1.414.586L3 12z"></path></svg> : key}
              </button>
            ))}
          </div>
          
          <button 
            onClick={() => { trackPinCreated(); navigate('welcome'); }} 
            disabled={pin.length < 4}
            className="w-full h-11 bg-brand-orange hover:bg-orange-600 disabled:bg-brand-card disabled:text-brand-gray disabled:cursor-not-allowed text-white rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2"
          >
            Confirmar PIN
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14 5l7 7m0 0l-7 7m7-7H3"></path></svg>
          </button>
        </div>
      </main>
    </div>
  );
}

export function WelcomeScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const { user } = useUser();

  useEffect(() => {
    // El user_id ya se seteó en RegisterPhoneScreen a partir del teléfono.
    // Acá lo re-afirmamos por si el usuario llegó directo al welcome.
    if (user.phone) {
      identifyUserByPhone(user.phone);
    }
    trackOnboardingCompleted();
  }, []);
  
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-brand-bg relative overflow-hidden">
      <div className="absolute top-0 left-0 w-full h-2 bg-brand-orange"></div>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-brand-orange/10 rounded-full blur-[120px] pointer-events-none"></div>
      
      <div className="w-full max-w-[480px] text-center relative z-10">
        <div className="w-24 h-24 bg-brand-orange/10 rounded-full flex items-center justify-center mx-auto mb-8">
          <div className="w-16 h-16 bg-brand-orange rounded-full flex items-center justify-center text-white shadow-lg shadow-brand-orange/30">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7"></path></svg>
          </div>
        </div>
        
        <h1 className="text-4xl font-bold text-white tracking-tight mb-4">¡Hola, {user.firstName}!</h1>
        <p className="text-brand-gray text-lg mb-12">Tu cuenta de Minders Pay está lista para usar. Comienza a disfrutar de todas las ventajas de tu nueva billetera.</p>
        
        <button onClick={() => { trackOnboardingCtaClicked(); navigate((consumeResumeScreen() as Screen | null) ?? 'dashboard'); }} className="w-full h-14 bg-brand-orange hover:bg-orange-600 text-white rounded-xl font-bold text-base transition-all shadow-lg shadow-brand-orange/20">
          Ir a mi cuenta
        </button>
      </div>
    </div>
  );
}
