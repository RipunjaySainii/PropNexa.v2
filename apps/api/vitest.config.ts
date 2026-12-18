import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ tsconfigFile: './tsconfig.json' })],
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    exclude: ['test/**'],
  },
});
