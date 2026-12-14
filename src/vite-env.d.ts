/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** SDK API Key de la app Web de Braze (identificador público, NO es una REST API Key). */
  readonly VITE_BRAZE_API_KEY?: string;
  /** SDK Endpoint del cluster de Braze, ej. sdk.iad-0X.braze.com (sin https://). */
  readonly VITE_BRAZE_SDK_ENDPOINT?: string;
  /** 'true' habilita Braze en el build. Cualquier otro valor lo deshabilita. */
  readonly VITE_BRAZE_ENABLED?: string;
  /**
   * 'true' (por defecto) permite HTML In-App Messages y Banners.
   * Ambos ejecutan HTML/JS escrito en el dashboard de Braze.
   */
  readonly VITE_BRAZE_ALLOW_USER_JS?: string;
  /** 'true' activa el logging del SDK de Braze en la consola del navegador. */
  readonly VITE_BRAZE_LOGGING?: string;
  /** Versión del build enviada como app_version (por defecto, package.json). */
  readonly VITE_APP_VERSION?: string;
}

/** Inyectado por vite.config.ts (define). */
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
