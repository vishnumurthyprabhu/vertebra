import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@vertebra/core": path.resolve(__dirname, "packages/core/src/index.ts"),
      "@vertebra/integrations": path.resolve(
        __dirname,
        "packages/integrations/src/index.ts",
      ),
    },
  },
  test: {
    globals: true,
    include: ["packages/*/src/**/*.test.ts", "packages/*/src/**/*.test.tsx"],
  },
});
