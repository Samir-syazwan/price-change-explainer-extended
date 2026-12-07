// Nuxt settings. Security headers and the content security policy come from nuxt-security (PR-11).
export default defineNuxtConfig({
  modules: ['nuxt-security', '@nuxt/eslint'],
  devtools: { enabled: false },
  compatibilityDate: '2026-11-01',
  css: ['~/assets/css/main.css'],

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Supplier prices',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: 'Supplier price submissions and price-change explanations' },
      ],
    },
  },

  // Settings are read on the server at run time (server/lib/settings.ts), never baked into the build,
  // and nothing secret is ever sent to the browser.
  runtimeConfig: {},

  typescript: {
    strict: true,
    tsConfig: { compilerOptions: { allowImportingTsExtensions: true } },
  },

  nitro: {
    preset: 'node-server',
    // server/lib uses Node's built-in SQLite; keep it as a plain Node import.
    externals: { external: ['node:sqlite'] },
    typescript: { tsConfig: { compilerOptions: { allowImportingTsExtensions: true } } },
  },

  security: {
    nonce: true,
    headers: {
      contentSecurityPolicy: {
        'default-src': ['\'self\''],
        'script-src': ['\'self\'', '\'nonce-{{nonce}}\'', '\'strict-dynamic\''],
        'style-src': ['\'self\'', '\'unsafe-inline\''],
        'img-src': ['\'self\'', 'data:'],
        'font-src': ['\'self\''],
        'connect-src': ['\'self\''],
        'object-src': ['\'none\''],
        'base-uri': ['\'none\''],
        'form-action': ['\'self\''],
        'frame-ancestors': ['\'none\''],
        'upgrade-insecure-requests': false,
      },
      crossOriginEmbedderPolicy: 'require-corp',
      referrerPolicy: 'no-referrer',
      strictTransportSecurity: { maxAge: 31536000, includeSubdomains: true },
      xFrameOptions: 'DENY',
      permissionsPolicy: { camera: [], microphone: [], geolocation: [] },
    },
    requestSizeLimiter: { maxRequestSizeInBytes: 64 * 1024, maxUploadFileRequestInBytes: 64 * 1024 },
    // Sign-in and AI have their own, strict limits (server/lib/ratelimit.ts). This one is per IP address for
    // everything; a whole office can share one address, so it is set high and only stops floods (50 a second).
    rateLimiter: { tokensPerInterval: 3000, interval: 60_000, headers: false },
    xssValidator: false,
    corsHandler: false,
    hidePoweredBy: true,
  },
})
