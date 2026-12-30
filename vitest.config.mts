import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Next.js knows this one by itself; it only matters when a build sorts server and browser code.
      "server-only": fileURLToPath(new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    env: loadEnv(mode, process.cwd(), ""),
    globalSetup: ["tests/setup/global-setup.ts"],
    // Database tests share one local database, so files run one at a time.
    fileParallelism: false,
    // Tests of two people acting at the same moment wait on purpose, and GitHub's computers are slower.
    testTimeout: 30_000,
  },
}));
