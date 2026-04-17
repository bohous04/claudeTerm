import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/main/**/*.test.ts', 'src/main/**/__tests__/**/*.test.ts'],
    globals: false,
    clearMocks: true,
    testTimeout: 10_000
  }
})
