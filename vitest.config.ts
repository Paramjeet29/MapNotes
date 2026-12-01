import { defineConfig } from "vitest/config";

// Worker/API tests. They run on PGlite (Postgres in memory), so no Neon is needed.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
