import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { injectCsp } from './src/security/csp';

/**
 * Replace the public-site placeholder in index.html. A production build must set
 * VITE_PUBLIC_SITE_URL to the canonical HTTPS origin; the localhost fallback keeps `vite dev`
 * deterministic without pretending to know a production domain.
 */
function publicSiteUrlPlugin(siteUrl: string, isProduction: boolean): Plugin {
  return {
    name: 'ledgervault-public-site-url',
    transformIndexHtml(html) {
      return html.replaceAll('__SITE_URL__', siteUrl);
    },
    buildStart() {
      if (isProduction && siteUrl.startsWith('http://localhost')) {
        this.warn(
          'VITE_PUBLIC_SITE_URL is not set. Canonical, Open Graph and structured-data URLs will point at localhost in this build.',
        );
      }
    },
  };
}

/**
 * Pin the intentional inline scripts (theme bootstrap and JSON-LD) by hash in a production CSP.
 * The development server is left alone so Vite's HMR client is not broken by the policy.
 */
function contentSecurityPolicyPlugin(siteUrl: string, apiBaseUrl: string, isProduction: boolean): Plugin {
  return {
    name: 'ledgervault-content-security-policy',
    apply: 'build',
    enforce: 'post',
    async transformIndexHtml(html) {
      if (!isProduction) return html;
      return injectCsp(html, { siteUrl, apiBaseUrl });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = (env.VITE_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const apiBaseUrl = env.VITE_API_BASE_URL || '/api/v1';

  return {
    // A development NODE_ENV in the API's shared .env must not select jsxDEV
    // when this build uses the production React runtime.
    esbuild: mode === 'production' ? { jsxDev: false } : {},
    define:
      mode === 'production'
        ? { 'process.env.NODE_ENV': JSON.stringify('production') }
        : undefined,
    plugins: [
      react(),
      publicSiteUrlPlugin(siteUrl, mode === 'production'),
      contentSecurityPolicyPlugin(siteUrl, apiBaseUrl, mode === 'production'),
    ],
    server: {
      host: '0.0.0.0',
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: false,
        },
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: false,
        },
      },
    },
    build: {
      target: 'es2022',
      // Keep small font subsets as same-origin files under font-src 'self'.
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 1600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/framer-motion/') || id.includes('node_modules/motion-')) {
              return 'motion-vendor';
            }
            if (id.endsWith('/src/shell/navigation.ts')) {
              return 'navigation';
            }
            if (id.includes('node_modules/@tanstack/')) {
              return 'tanstack-vendor';
            }
            if (id.includes('node_modules/@radix-ui/')) {
              return 'radix-vendor';
            }
            if (id.includes('node_modules/pdfjs-dist/build/pdf.mjs')) {
              return 'pdf-renderer';
            }
            return undefined;
          },
        },
      },
    },
  };
});
