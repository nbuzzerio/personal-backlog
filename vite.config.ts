import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { appConfig } from './config/app.ts';

export default defineConfig({
  base: appConfig.basePath,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      scope: appConfig.basePath,
      manifest: {
        id: appConfig.basePath,
        name: appConfig.displayName,
        short_name: appConfig.displayName,
        start_url: appConfig.basePath,
        scope: appConfig.basePath,
        display: 'standalone',
        background_color: '#f6f5ef',
        theme_color: '#174b3b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        cacheId: appConfig.id,
        cleanupOutdatedCaches: true,
        navigateFallback: `${appConfig.basePath}index.html`,
        navigateFallbackAllowlist: [new RegExp(`^${appConfig.basePath}`)],
        navigateFallbackDenylist: [/\/[^/?]+\.[^/]+$/],
        globPatterns: ['**/*.{js,css,html,png,webmanifest}'],
        runtimeCaching: [],
      },
      devOptions: { enabled: false },
    }),
  ],
});
