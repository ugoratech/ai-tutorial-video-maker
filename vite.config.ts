import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'dev-csp',
      apply: 'serve',
      transformIndexHtml: (html) =>
        html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
    },
  ],
  base: './',
  build: {
    outDir: 'dist/renderer',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'remotion', test: /node_modules\/(?:@remotion|remotion)\// },
            { name: 'react', test: /node_modules\/(?:react|react-dom|scheduler)\// },
          ],
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});
