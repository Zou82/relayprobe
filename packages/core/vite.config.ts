import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        'relayprobe-core': 'src/index.ts',
        fingerprint: 'src/fingerprint/index.ts',
        'pelican-extract': 'src/pelican/extract.ts',
        'pelican-preview': 'src/pelican/sanitize-preview.ts',
        'billing-usage': 'src/billing/usage.ts',
        'billing-price': 'src/billing/price.ts',
        'billing-probes': 'src/billing/probes.ts',
        'billing-charges': 'src/billing/charges.ts',
      },
      formats: ['es'],
    },
  },
});
