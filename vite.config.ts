import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('.', 'package.json'), 'utf8')) as {
      version?: string;
    };
    if (pkg.version && pkg.version !== '0.0.0') {
      return pkg.version;
    }
  } catch {
    // fallback
  }
  return '1.4.0';
}

export default defineConfig(({ command }) => {
  const appVersion = readPackageVersion();
  const buildId =
    command === 'build' ? `${appVersion}-${Date.now().toString(36)}` : appVersion;

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'emit-build-version-json',
        apply: 'build',
        writeBundle(outputOptions) {
          const outDir = outputOptions.dir || path.resolve('.', 'dist');
          try {
            fs.mkdirSync(outDir, { recursive: true });
            fs.writeFileSync(
              path.join(outDir, 'version.json'),
              JSON.stringify(
                {
                  version: appVersion,
                  buildId,
                  builtAt: new Date().toISOString(),
                },
                null,
                2
              ),
              'utf8'
            );
          } catch (err) {
            console.warn('[Build] Could not write dist/version.json:', err);
          }
        },
      },
      {
        name: 'disable-hmr-ws-client',
        apply: 'serve',
        enforce: 'post',
        transform(code, id) {
          if (id.includes('vite/dist/client/client.mjs') || id.includes('vite/dist/client/bundledDevClient.mjs')) {
            return {
              code: code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in cloud preview */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return;'
                ),
              map: null,
            };
          }
        },
      },
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        // Prompt mode: new SW waits until user taps Update in the banner (never interrupts checkout/forms)
        registerType: 'prompt',
        injectRegister: null,
        manifestFilename: 'manifest.json',
        includeAssets: ['flaster-app-icon.jpg', 'apple-touch-icon.png', 'icon.svg'],
        manifest: {
          id: '/',
          name: 'Flaster • فلاستر - استمتع بالأفضل ووفر الأكثر',
          short_name: 'Flaster',
          description: 'فلاستر (Flaster): استمتع بالأفضل ووفر الأكثر — احصل على أشهى وجبات ومخبوزات أفضل مطاعم وكافيهات رأس الخيمة طازجة يومياً بخصم يصل إلى 70%.',
          lang: 'ar',
          dir: 'rtl',
          orientation: 'portrait',
          theme_color: '#9E1B28',
          background_color: '#FAF8F2',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          categories: ['food', 'shopping', 'lifestyle'],
          icons: [
            {
              src: '/pwa-192x192.png?v=3',
              sizes: '192x192',
              type: 'image/jpeg',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/jpeg',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/jpeg',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          // Cache only hashed JS/CSS bundles and static icons/fonts — NEVER precache index.html, manifest, or version.json
          globPatterns: ['assets/**/*.{js,css}', '*.{ico,png,svg,woff,woff2}'],
          globIgnores: [
            '**/*.html',
            '**/manifest.json',
            '**/manifest.webmanifest',
            '**/version.json',
            '**/service-worker.js',
            '**/sw.js',
            '**/google*.html',
            '**/assets/aistudio/**',
          ],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    build: {
      sourcemap: false,
      emptyOutDir: true,
      chunkSizeWarningLimit: 2000,
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true as const,
      // HMR is disabled in AI Studio cloud environment
      hmr: false,
      ws: false,
      watch: null,
    },
  };
});
