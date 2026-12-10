import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Copy, RefreshCw, Send, Bell, UserPlus, Power, Trash2, CheckCircle2, CircleDashed, XCircle, MinusCircle, Clock } from 'lucide-react';
import { Screen } from '../types';
import {
  getAmplitudeDiagnostics,
  identifyUserByPhone,
  trackOnboardingStarted,
} from '../utils/amplitude';
import {
  BRAZE_BANNER_PLACEMENTS,
  BRAZE_EVENT_ALLOWLIST,
  BRAZE_ATTRIBUTE_KEYS,
  BRAZE_STANDARD_ATTRIBUTES,
  CONTENT_CARD_PLACEMENTS,
  enableWebPush,
  flushNow,
  refreshPushState,
  isBrazeRuntimeDisabled,
  requestBannersRefresh,
  requestContentCardsRefresh,
  selectCardsForPlacement,
  setBrazeRuntimeEnabled,
} from '../utils/braze';
import { clearIntegrationEntries, type IntegrationEntry, type IntegrationStatus } from '../utils/integrationLog';
import { logoutDemoSession, resumeSessionAfterLogin } from '../utils/session';
import { useBrazeState, useIntegrationLog } from '../components/braze/useBrazeState';
import { RemittanceQaPanel } from './remittances/RemittanceQaPanel';

const STATUS_META: Record<IntegrationStatus, { label: string; className: string; icon: React.ReactNode }> = {
  local: { label: 'Registrado localmente', className: 'text-brand-gray', icon: <CircleDashed className="w-3.5 h-3.5" /> },
  sdk_queued: { label: 'Aceptado / encolado por el SDK', className: 'text-sky-400', icon: <Clock className="w-3.5 h-3.5" /> },
  sent: { label: 'Enviado (respuesta OK del endpoint)', className: 'text-emerald-400', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  skipped: { label: 'Omitido por regla de negocio', className: 'text-amber-400', icon: <MinusCircle className="w-3.5 h-3.5" /> },
  not_sent: { label: 'No enviado', className: 'text-red-400', icon: <XCircle className="w-3.5 h-3.5" /> },
};

function randomDemoPhone(): { countryCode: string; phone: string } {
  // Número ficticio colombiano (prefijo 3XX). Solo se usa para derivar el user_id.
  const digits = Array.from({ length: 7 }, () => Math.floor(Math.random() * 10)).join('');
  const prefix = 300 + Math.floor(Math.random() * 60);
  return { countryCode: '+57', phone: `${prefix}${digits}` };
}

function Row({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-brand-border/40 last:border-0">
      <span className="text-[11px] font-medium text-brand-gray uppercase tracking-widest shrink-0">{label}</span>
      <span className={`text-sm text-white text-right break-all ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
    </div>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
        ok ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-brand-card text-brand-gray border-brand-border'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-brand-gray'}`} />
      {label}
    </span>
  );
}

function ActionButton({ onClick, icon, label, disabled = false }: { onClick: () => void; icon: React.ReactNode; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-10 px-3 rounded-xl bg-brand-card border border-brand-border text-xs font-semibold text-white hover:border-brand-orange/50 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-all"
    >
      {icon}
      {label}
    </button>
  );
}

function LogList({ entries }: { entries: IntegrationEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-xs text-brand-gray py-4">Sin registros en esta carga de página.</p>;
  }
  return (
    <ul className="divide-y divide-brand-border/40 max-h-[420px] overflow-y-auto custom-scrollbar pr-1">
      {entries.map((entry) => {
        const meta = STATUS_META[entry.status];
        return (
          <li key={entry.id} className="py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-mono text-white truncate">
                <span className="text-[10px] uppercase tracking-widest text-brand-gray mr-2">{entry.kind}</span>
                {entry.name}
              </span>
              <span className="text-[11px] text-brand-gray shrink-0">
                {new Date(entry.ts).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>
            <div className={`flex items-center gap-1.5 text-[11px] mt-1 ${meta.className}`}>
              {meta.icon}
              {meta.label}
            </div>
            {entry.detail && <p className="text-[11px] text-brand-gray mt-0.5">{entry.detail}</p>}
            {entry.props && Object.keys(entry.props).length > 0 && (
              <pre className="mt-1.5 text-[11px] leading-relaxed text-brand-gray bg-brand-bg border border-brand-border rounded-lg p-2 overflow-x-auto">
                {JSON.stringify(entry.props, null, 2)}
              </pre>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function IntegrationConsoleScreen({ navigate }: { navigate: (s: Screen) => void }) {
  const braze = useBrazeState();
  const log = useIntegrationLog();
  const [amp, setAmp] = useState(getAmplitudeDiagnostics);
  const [notice, setNotice] = useState<string | null>(null);
  const [demoPhone, setDemoPhone] = useState(randomDemoPhone);
  const runtimeDisabled = isBrazeRuntimeDisabled();

  // Refresca el estado de Amplitude (identidad, Experiment) mientras la consola está abierta.
  useEffect(() => {
    void refreshPushState();
    const timer = setInterval(() => setAmp(getAmplitudeDiagnostics()), 2000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => setAmp(getAmplitudeDiagnostics()), [log]);

  const ampEntries = useMemo(() => log.filter((entry) => entry.system === 'amplitude'), [log]);
  const brazeEntries = useMemo(() => log.filter((entry) => entry.system === 'braze'), [log]);
  const brazeReady = braze.status === 'initialized' && !braze.loggedOut;

  const cardsByPlacement = CONTENT_CARD_PLACEMENTS.map((placement) => {
    const { visible, control } = selectCardsForPlacement(braze.cards, placement);
    return { placement, visible: visible.length, control: control.length };
  });

  const say = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((current) => (current === text ? null : current)), 5000);
  };

  const handleCopyExternalId = async () => {
    if (!braze.externalId) return;
    try {
      await navigator.clipboard.writeText(braze.externalId);
      say('External ID copiado al portapapeles.');
    } catch {
      say(`External ID: ${braze.externalId}`);
    }
  };

  const fullDemoPhone = `${demoPhone.countryCode}${demoPhone.phone}`;

  const handleStartOnboarding = () => {
    // Cierra la sesión actual (sin exponer comunicaciones del usuario anterior)
    // e inicia un registro real con un celular ficticio prellenado.
    logoutDemoSession();
    try {
      sessionStorage.setItem('minders_demo_prefill_phone', JSON.stringify(demoPhone));
    } catch {
      // Sin acción.
    }
    trackOnboardingStarted();
    navigate('register_phone');
  };

  const handleUseDemoUser = async () => {
    const userId = await identifyUserByPhone(fullDemoPhone);
    resumeSessionAfterLogin();
    say(userId ? `Identificado como ${userId} en Amplitude y Braze.` : 'No fue posible identificar el número.');
  };

  const handleToggleRuntime = () => {
    setBrazeRuntimeEnabled(runtimeDisabled);
    window.location.reload();
  };

  return (
    <div className="max-w-[1100px] mx-auto space-y-6 pb-24 md:pb-8">
      <nav>
        <button onClick={() => navigate('profile')} className="inline-flex items-center text-brand-gray hover:text-white transition-colors gap-2 text-sm font-medium">
          <ArrowLeft className="w-4 h-4" />
          Volver al perfil
        </button>
      </nav>

      <header>
        <h1 className="text-[28px] md:text-[32px] font-bold text-white tracking-[-1px] leading-tight">Minders Pay | Integration Console</h1>
        <p className="text-brand-gray text-sm mt-1">
          Estado técnico de Amplitude y Braze en este navegador. Los datos son ficticios y nada aquí confirma recepción en los dashboards.
        </p>
      </header>

      {notice && (
        <div className="bg-brand-orange/10 border border-brand-orange/30 text-sm text-white rounded-xl px-4 py-3">{notice}</div>
      )}

      {/* Acciones */}
      <section className="bg-brand-sidebar border border-brand-border rounded-[16px] p-5 shadow-lg">
        <h2 className="text-sm font-semibold text-white mb-3">Acciones</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <ActionButton
            icon={<RefreshCw className="w-4 h-4" />}
            label="Actualizar Content Cards"
            disabled={!brazeReady}
            onClick={async () => say((await requestContentCardsRefresh()) ? 'Content Cards actualizadas.' : 'No se pudo actualizar (ver estado).')}
          />
          <ActionButton
            icon={<RefreshCw className="w-4 h-4" />}
            label="Actualizar Banners"
            disabled={!brazeReady}
            onClick={async () =>
              say((await requestBannersRefresh()) ? 'Banners actualizados.' : 'No se pudo actualizar (límite: 5 por sesión + 1 cada 3 min).')
            }
          />
          <ActionButton
            icon={<Send className="w-4 h-4" />}
            label="Data flush"
            disabled={!brazeReady}
            onClick={async () => say((await flushNow()) ? 'Flush exitoso: el endpoint SDK respondió OK.' : 'Flush fallido o sin conexión.')}
          />
          <ActionButton
            icon={<Bell className="w-4 h-4" />}
            label="Habilitar push"
            disabled={!brazeReady || (braze.push.granted && braze.push.serviceWorker === 'registered')}
            onClick={async () => say((await enableWebPush()).message)}
          />
          <ActionButton icon={<Copy className="w-4 h-4" />} label="Copiar External ID" disabled={!braze.externalId} onClick={handleCopyExternalId} />
          <ActionButton icon={<Trash2 className="w-4 h-4" />} label="Limpiar registro" onClick={clearIntegrationEntries} />
          <ActionButton
            icon={<Power className="w-4 h-4" />}
            label={runtimeDisabled ? 'Reactivar Braze' : 'Desactivar Braze'}
            disabled={braze.status === 'disabled_by_config' || braze.status === 'missing_config'}
            onClick={handleToggleRuntime}
          />
        </div>

        <div className="mt-4 p-4 rounded-xl bg-brand-card border border-brand-border">
          <div className="flex items-center gap-2 mb-2">
            <UserPlus className="w-4 h-4 text-brand-orange" />
            <p className="text-sm font-semibold text-white">Usuario de demostración</p>
          </div>
          <p className="text-xs text-brand-gray mb-3">
            Celular ficticio: <span className="font-mono text-white">{fullDemoPhone}</span>. El user_id se deriva con la misma
            regla de hoy (SHA-256); el número nunca se envía a Amplitude ni a Braze.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleStartOnboarding} className="h-9 px-4 rounded-lg text-xs font-bold text-white bg-brand-orange hover:bg-orange-600 transition-all">
              Iniciar onboarding con usuario nuevo
            </button>
            <button type="button" onClick={handleUseDemoUser} className="h-9 px-4 rounded-lg text-xs font-semibold text-white border border-brand-border hover:border-brand-gray transition-all">
              Identificar con este número
            </button>
            <button type="button" onClick={() => setDemoPhone(randomDemoPhone())} className="h-9 px-3 rounded-lg text-xs font-semibold text-brand-gray hover:text-white transition-all">
              Generar otro
            </button>
          </div>
        </div>
      </section>

      <RemittanceQaPanel />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* ── Amplitude ───────────────────────────────────── */}
        <section className="bg-brand-sidebar border border-brand-border rounded-[16px] p-5 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Amplitude</h2>
            <StatusPill ok={amp.initialized} label={amp.initialized ? 'Inicializado' : amp.scriptLoaded ? 'No inicializado' : 'Script no cargado'} />
          </div>
          <Row label="User ID" value={amp.userId ?? '— (anónimo)'} mono />
          <Row label="Device ID" value={amp.deviceId ?? 'No disponible'} mono />
          <Row label="Session ID" value={amp.sessionId ?? '—'} mono />
          <Row label="Experiment" value={amp.experiment.initialized ? 'Cliente inicializado' : 'No inicializado'} />
          {Object.keys(amp.experiment.variants).length > 0 ? (
            <div className="mt-2 space-y-1">
              {Object.entries(amp.experiment.variants).map(([flag, value]) => (
                <div key={flag} className="flex justify-between text-xs">
                  <span className="font-mono text-brand-gray">{flag}</span>
                  <span className="font-mono text-white">{value ?? 'off'}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-brand-gray mt-2">Sin variantes asignadas en caché.</p>
          )}
          <p className="text-[11px] text-brand-gray mt-2">Leer las variantes aquí no genera exposiciones.</p>

          <h3 className="text-sm font-semibold text-white mt-6 mb-1">Eventos registrados ({ampEntries.length})</h3>
          <p className="text-[11px] text-brand-gray mb-2">Verificación final: Amplitude → User Look-Up o Ingestion Debugger.</p>
          <LogList entries={ampEntries} />
        </section>

        {/* ── Braze ───────────────────────────────────────── */}
        <section className="bg-brand-sidebar border border-brand-border rounded-[16px] p-5 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-white">Braze</h2>
            <StatusPill ok={brazeReady} label={braze.loggedOut ? 'Sesión cerrada' : braze.status === 'initialized' ? 'Inicializado' : 'Inactivo'} />
          </div>
          <Row label="Estado" value={braze.statusDetail} />
          <Row label="External ID" value={braze.externalId ?? '— (anónimo)'} mono />
          <Row
            label="¿Igual a Amplitude?"
            value={
              braze.externalId && amp.userId
                ? braze.externalId === amp.userId
                  ? '✓ Mismo identificador'
                  : '✗ Diferente'
                : '—'
            }
          />
          <Row label="SDK Endpoint" value={braze.endpoint ?? 'No configurado'} mono />
          <Row label="API Key" value={braze.apiKeyConfigured ? 'Configurada' : 'No configurada'} />
          <Row label="HTML IAM / Banners" value={braze.allowUserJs ? 'Habilitados (allowUserSuppliedJavascript)' : 'Deshabilitados'} />
          <Row
            label="Web Push"
            value={`${braze.push.supported ? 'Soportado' : 'No soportado'} · permiso: ${braze.push.permission} · suscripción: ${braze.push.serviceWorker === 'registered' ? 'registrada' : braze.push.serviceWorker === 'not_registered' ? 'no registrada' : braze.push.serviceWorker}`}
          />
          <Row
            label="Content Cards"
            value={
              <span className="flex flex-col items-end gap-0.5">
                {cardsByPlacement.map(({ placement, visible, control }) => (
                  <span key={placement} className="text-xs">
                    {placement}: {visible} visibles{control ? ` · ${control} control` : ''}
                  </span>
                ))}
                <span className="text-[11px] text-brand-gray">
                  Última sync: {braze.cardsLastSyncAt ? new Date(braze.cardsLastSyncAt * 1000).toLocaleTimeString('es-CO') : 'nunca'}
                  {braze.cardsError ? ` · Error: ${braze.cardsError}` : ''}
                </span>
              </span>
            }
          />
          <Row
            label="Banners"
            value={
              <span className="flex flex-col items-end gap-0.5">
                {BRAZE_BANNER_PLACEMENTS.map((placement) => {
                  const banner = braze.banners[placement];
                  return (
                    <span key={placement} className="text-xs font-mono">
                      {placement}: {banner ? (banner.isControl ? 'control' : 'disponible') : 'sin banner'}
                    </span>
                  );
                })}
                <span className="text-[11px] text-brand-gray">
                  Última sync: {braze.bannersLastSyncAt ? new Date(braze.bannersLastSyncAt * 1000).toLocaleTimeString('es-CO') : 'nunca'}
                  {braze.bannersError ? ` · Error: ${braze.bannersError}` : ''}
                </span>
              </span>
            }
          />
          {braze.pendingOnboarding && (
            <p className="text-xs text-amber-400 mt-2">onboarding_started en espera de identificación del nuevo usuario.</p>
          )}

          <h3 className="text-sm font-semibold text-white mt-6 mb-2">Atributos estándar (último valor enviado)</h3>
          <div className="space-y-1">
            {BRAZE_STANDARD_ATTRIBUTES.map((key) => {
              const value = (braze.attributes as Record<string, unknown>)[key];
              return (
                <div key={key} className="flex justify-between text-xs gap-3">
                  <span className="font-mono text-brand-gray">{key}</span>
                  <span className="font-mono text-white truncate">{value === undefined ? '—' : String(value)}</span>
                </div>
              );
            })}
          </div>

          <h3 className="text-sm font-semibold text-white mt-6 mb-2">Custom Attributes (último valor enviado)</h3>
          <div className="space-y-1">
            {BRAZE_ATTRIBUTE_KEYS.map((key) => (
              <div key={key} className="flex justify-between text-xs">
                <span className="font-mono text-brand-gray">{key}</span>
                <span className="font-mono text-white">{braze.attributes[key] === undefined ? '—' : String(braze.attributes[key])}</span>
              </div>
            ))}
          </div>

          <h3 className="text-sm font-semibold text-white mt-6 mb-1">Allowlist de eventos</h3>
          <p className="text-[11px] text-brand-gray mb-2">{Object.keys(BRAZE_EVENT_ALLOWLIST).join(' · ')}</p>

          <h3 className="text-sm font-semibold text-white mt-4 mb-1">Registro técnico ({brazeEntries.length})</h3>
          <p className="text-[11px] text-brand-gray mb-2">Verificación final: Braze → User Search (External ID) o Event User Log.</p>
          <LogList entries={brazeEntries} />
        </section>
      </div>
    </div>
  );
}
