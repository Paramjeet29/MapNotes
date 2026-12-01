import { defineConfig } from "vitest/config";

// Unit tests for the pure parts (search, projection, GeoJSON reading).
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
