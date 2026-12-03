import React, { useEffect, useState } from 'react';
import { Bell, Mail, TerminalSquare, ChevronRight } from 'lucide-react';
import { Screen } from '../../types';
import { useUser } from '../../context/UserContext';
import { brazeSetDemoProfile, enableWebPush, refreshPushState } from '../../utils/braze';
import { useBrazeState } from './useBrazeState';

/**
 * Configuración de usuario para Customer Engagement:
 *  - «Activar notificaciones» (Web Push, solo tras un click explícito).
 *  - Email y nombre de demostración como atributos estándar de Braze.
 *  - Acceso a «Minders Pay | Integration Console».
 */
export function BrazeSettings({ navigate }: { navigate: (s: Screen) => void }) {
  const { user } = useUser();
  const { status, push, loggedOut } = useBrazeState();
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [form, setForm] = useState({ firstName: user.firstName, lastName: user.lastName, email: user.email });
  const [authorized, setAuthorized] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const ready = status === 'initialized' && !loggedOut;

  useEffect(() => {
    void refreshPushState();
  }, []);

  const handleEnablePush = async () => {
    setPushBusy(true);
    const result = await enableWebPush();
    setPushMessage(result.message);
    setPushBusy(false);
  };

  const handleSyncProfile = () => {
    const result = brazeSetDemoProfile(form);
    setProfileMessage({ ok: result.ok, text: result.message });
  };

  const pushActive = push.granted && push.serviceWorker === 'registered';
  const pushLabel = !push.supported
    ? 'No soportado en este navegador'
    : pushActive
      ? 'Activadas en este navegador'
      : push.blocked
        ? 'Bloqueadas en el navegador'
        : 'Desactivadas';

  return (
    <section className="bg-brand-sidebar border border-brand-border rounded-[14px] p-6 shadow-xl">
      <h3 className="text-lg font-semibold text-white mb-1">Configuración</h3>
      <p className="text-xs text-brand-gray mb-6">Comunicaciones y herramientas de la demo.</p>

      <div className="space-y-4">
        {/* Web Push */}
        <div className="p-4 rounded-xl bg-brand-card border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-orange border border-brand-border">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Activar notificaciones</p>
              <p className={`text-[11px] ${pushActive ? 'text-emerald-500' : 'text-brand-gray'}`}>{pushLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEnablePush}
            disabled={!ready || pushBusy || pushActive || !push.supported}
            className="h-9 px-4 rounded-lg text-xs font-bold text-white bg-brand-orange hover:bg-orange-600 disabled:bg-brand-bg disabled:text-brand-gray disabled:cursor-not-allowed transition-all"
          >
            {pushActive ? 'Activadas' : pushBusy ? 'Solicitando…' : 'Activar'}
          </button>
        </div>
        {pushMessage && <p className="text-xs text-brand-gray -mt-2 px-1">{pushMessage}</p>}
        {!ready && (
          <p className="text-xs text-brand-gray -mt-2 px-1">Braze no está activo en este build o la sesión está cerrada.</p>
        )}

        {/* Email / datos de demostración */}
        <div className="p-4 rounded-xl bg-brand-card border border-brand-border space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-orange border border-brand-border">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Email para comunicaciones</p>
              <p className="text-[11px] text-brand-gray">Usa solo datos ficticios o autorizados para la demo.</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={form.firstName}
              onChange={(e) => setForm({ ...form, firstName: e.target.value })}
              placeholder="Nombre"
              className="h-10 bg-brand-bg border border-brand-border rounded-lg px-3 text-sm text-white focus:border-brand-orange outline-none"
            />
            <input
              value={form.lastName}
              onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              placeholder="Apellido"
              className="h-10 bg-brand-bg border border-brand-border rounded-lg px-3 text-sm text-white focus:border-brand-orange outline-none"
            />
          </div>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="demo@minders.io"
            className="w-full h-10 bg-brand-bg border border-brand-border rounded-lg px-3 text-sm text-white focus:border-brand-orange outline-none"
          />
          <label className="flex items-start gap-2 text-xs text-brand-gray cursor-pointer">
            <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} className="mt-0.5 accent-[#FF5C1A]" />
            Confirmo que son datos de demostración autorizados.
          </label>
          <div className="flex items-center justify-between gap-3">
            <p className={`text-xs ${profileMessage ? (profileMessage.ok ? 'text-emerald-500' : 'text-red-400') : 'text-brand-gray'}`}>
              {profileMessage?.text ?? 'Se envían como atributos estándar (first_name, last_name, email).'}
            </p>
            <button
              type="button"
              onClick={handleSyncProfile}
              disabled={!ready || !authorized}
              className="h-9 px-4 shrink-0 rounded-lg text-xs font-bold text-white bg-brand-orange hover:bg-orange-600 disabled:bg-brand-bg disabled:text-brand-gray disabled:cursor-not-allowed transition-all"
            >
              Guardar
            </button>
          </div>
        </div>

        {/* Integration Console */}
        <button
          type="button"
          onClick={() => navigate('integration_console')}
          className="w-full p-4 rounded-xl bg-brand-card border border-brand-border hover:border-brand-orange/40 flex items-center justify-between transition-all text-left"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-brand-bg flex items-center justify-center text-brand-gray border border-brand-border">
              <TerminalSquare className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Minders Pay | Integration Console</p>
              <p className="text-[11px] text-brand-gray">Estado técnico de Amplitude y Braze</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-brand-gray" />
        </button>
      </div>
    </section>
  );
}
