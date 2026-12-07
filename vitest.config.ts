import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/api/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',              // each test file in its own process, with its own database
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
