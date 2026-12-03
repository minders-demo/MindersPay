// Minders Pay — Service Worker de Braze Web Push.
// Debe coincidir con la versión mayor.menor de @braze/web-sdk instalada (7.1).
// Se publica en /MindersPay/service-worker.js, por lo que su scope es /MindersPay/.
//
// Ajuste de destino al hacer clic:
// el service worker oficial de Braze abre "/" cuando la notificación no trae
// URL (o la trae vacía). En GitHub Pages "/" es la raíz de minders-demo.github.io
// (landing de entornos), no Minders Pay. Antes de cargar el código de Braze se
// envuelve su listener de 'notificationclick' para que esas URL vacías o "/"
// apunten al scope de la app. Braze sigue registrando el clic normalmente.

const MINDERS_APP_URL = new URL('./', self.location.href).href; // https://…/MindersPay/
const MINDERS_DEFAULT_TARGET = `${MINDERS_APP_URL}?utm_source=braze&utm_medium=push#/dashboard`;

function resolveMindersUrl(url) {
  if (url === undefined || url === null) return MINDERS_DEFAULT_TARGET;
  const raw = String(url).trim();
  if (raw === '' || raw === '/') return MINDERS_DEFAULT_TARGET;
  // Solo un hash (#/transfer) o una ruta relativa: se resuelven dentro de la app.
  if (raw.startsWith('#')) return `${MINDERS_APP_URL}${raw}`;
  try {
    const target = new URL(raw, MINDERS_APP_URL);
    // La raíz del origen (sin ruta de app) también se redirige a Minders Pay.
    if (target.origin === self.location.origin && (target.pathname === '/' || target.pathname === '')) {
      return `${MINDERS_APP_URL}${target.search}${target.hash || '#/dashboard'}`;
    }
    return target.href;
  } catch (error) {
    return MINDERS_DEFAULT_TARGET;
  }
}

function withMindersTarget(event) {
  const original = event.notification;
  let data;
  try {
    data = original && original.data ? { ...original.data } : null;
  } catch (error) {
    data = null;
  }
  if (!data || !data.ab_ids) return event; // No es una notificación de Braze.

  data.url = resolveMindersUrl(data.url);
  if (data.actionTargets && typeof data.actionTargets === 'object') {
    const targets = {};
    Object.keys(data.actionTargets).forEach((key) => {
      targets[key] = resolveMindersUrl(data.actionTargets[key]);
    });
    data.actionTargets = targets;
  }

  const notification = new Proxy(original, {
    get(target, prop) {
      if (prop === 'data') return data;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  return new Proxy(event, {
    get(target, prop) {
      if (prop === 'notification') return notification;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

const mindersAddEventListener = self.addEventListener.bind(self);
self.addEventListener = function (type, listener, options) {
  if (type === 'notificationclick' && typeof listener === 'function') {
    return mindersAddEventListener(type, (event) => listener.call(self, withMindersTarget(event)), options);
  }
  return mindersAddEventListener(type, listener, options);
};

// Activa de inmediato las nuevas versiones de este service worker.
mindersAddEventListener('install', () => self.skipWaiting());
mindersAddEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.importScripts('https://js.appboycdn.com/web-sdk/7.1/service-worker.js');
