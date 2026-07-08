import { defineConfig } from "vitest/config";

// Scoped to this package's own tests only — web/ is a separate npm package
// with its own vitest config and must not bleed into this suite (or vice versa).
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
});
