import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // @jswork/next 的 ESM 产物尾部带一段 CJS interop 兜底代码，
    // 在 Vite 转换后的 module 命名空间上会抛 `Cannot set property default`。
    // 别名到 CJS 产物即可绕过，行为与运行时一致。
    alias: {
      '@jswork/next': new URL('./node_modules/@jswork/next/dist/index.js', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['__tests__/**/*.{test,spec}.{ts,tsx}'],
  },
});
