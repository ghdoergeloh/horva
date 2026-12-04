import { defineConfig, mergeConfig } from "vitest/config";

import { viteConfig } from "@horva/vitest/config";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // The first createTestDatabase() of a file migrates PGlite, which
      // takes seconds on a busy CI runner.
      hookTimeout: 30_000,
      coverage: {
        // Fixed floors below the measured values. Raise them by hand.
        thresholds: {
          statements: 13,
          branches: 8,
          functions: 18,
          lines: 13,
        },
      },
    },
  }),
);
