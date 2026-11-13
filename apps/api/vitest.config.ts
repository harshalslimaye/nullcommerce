import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';

// The root .env holds TEST_DATABASE_URL. Variables already set in the shell win over the file.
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
    // Every test file empties the shared test database between tests, so files run one at a time.
    fileParallelism: false,
  },
});
