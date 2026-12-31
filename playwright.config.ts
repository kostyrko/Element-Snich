import { defineConfig } from "@playwright/test";

export default defineConfig({
  reporter: "list",
  fullyParallel: true,
  workers: 4,
  projects: [
    { name: "unit", testDir: "./tests/unit" },
    { name: "browser", testDir: "./tests/browser" },
  ],
  use: { trace: "off" },
});
