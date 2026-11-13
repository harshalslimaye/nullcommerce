import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

// The root .env holds DAYTONA_API_KEY, used only by the opt-in Daytona test. Variables already set in
// the shell win over the file.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const env = Object.fromEntries(
  Object.entries(fileEnv).filter(([name]) => process.env[name] === undefined),
) as Record<string, string>;

export default defineConfig({
  test: {
    // Tests live in tests/, beside src/, never inside it.
    include: ['tests/**/*.test.ts'],
    env,
    // Browser tests start Chromium, which is slower than the default timeouts allow.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
