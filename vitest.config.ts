import { fileURLToPath } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const react19 = (name: string) =>
  fileURLToPath(new URL(`./node_modules/${name}-19`, import.meta.url));

export default defineConfig({
  test: {
    include: ["test/**/*.test.tsx"],
    testTimeout: 60_000,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      viewport: { width: 800, height: 600 },
      screenshotFailures: false,
      instances: [{ browser: "chromium" }],
    },
    projects: [
      {
        extends: true,
        test: { name: "react18", provide: { reactMajor: 18 } },
      },
      {
        extends: true,
        test: { name: "react19", provide: { reactMajor: 19 } },
        resolve: {
          alias: [
            { find: /^react-dom(\/.*)?$/, replacement: `${react19("react-dom")}$1` },
            { find: /^react(\/.*)?$/, replacement: `${react19("react")}$1` },
          ],
        },
      },
    ],
  },
});
