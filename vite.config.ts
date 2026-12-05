import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function productionCsp(): Plugin {
  return {
    name: 'watermark-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const meta = `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />\n`;
      return html.replace('</head>', `${meta}  </head>`);
    },
  };
}

const isGitHubActions = Boolean(
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.GITHUB_ACTIONS,
);

export default defineConfig({
  // GitHub project Pages live under /watermark/; local builds stay at root.
  base: isGitHubActions ? '/watermark/' : '/',
  plugins: [react(), productionCsp()],
  server: {
    port: 42069,
    strictPort: false
  },
  optimizeDeps: {
    include: ['wink-nlp', 'wink-eng-lite-web-model']
  },
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.tmp/**'],
  }
});
