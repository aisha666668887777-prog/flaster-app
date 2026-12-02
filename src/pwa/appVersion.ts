// Single source of truth for the client build version & build ID.
// Injected at Vite build time from package.json + build timestamp so every deploy
// produces a unique buildId for reliable PWA update detection.
declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_ID__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__
    : '1.5.0';

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__
    : APP_VERSION;
