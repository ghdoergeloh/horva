import { defineConfig, mergeConfig } from "vitest/config";

import { viteConfig } from "@horva/vitest/config";

// Tests of the main process, in Node.js. The renderer is the React app of
// apps/react with its own tests; the Playwright tests start the whole app.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      coverage: {
        exclude: [
          // Wiring of Electron itself (window, IPC, preload, renderer
          // entry); the Playwright tests start it.
          "src/main/index.ts",
          "src/main/db.ts",
          "src/main/orpc/handler.ts",
          "src/preload/**",
          "src/renderer/**",
        ],
        // Fixed floors below the measured values. Raise them by hand.
        thresholds: {
          statements: 50,
          branches: 84,
          functions: 14,
          lines: 50,
        },
      },
    },
  }),
);
