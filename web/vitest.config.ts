import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "happy-dom",
    include: ["tests/unit/**/*.{test,spec}.{ts,tsx}"],
    setupFiles: ["tests/unit/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**"],
      exclude: [
        "src/shared/api/schema.d.ts",
        // Thin Next.js route files + layout: covered by Playwright e2e.
        "src/app/**",
        // MapLibre/WebGL components: covered by Playwright e2e.
        "src/shared/components/map/**",
        // Vendored shadcn primitives.
        "src/shared/components/ui/**",
        "src/shared/components/system/**",
        "src/shared/i18n/**",
        "**/*.d.ts",
      ],
      // Reached numbers rounded down to the nearest 5; raise as coverage grows.
      thresholds: { statements: 95, branches: 95, functions: 100, lines: 95 },
    },
  },
  resolve: {
    alias: { "@": new URL("./src", import.meta.url).pathname },
  },
});
