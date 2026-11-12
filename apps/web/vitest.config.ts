import { defineConfig } from 'vitest/config';

// Tests live in tests/, beside src/, never inside it.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
