// Playwright configuration for the end-to-end tests in tests/.
// Run with: npx playwright test
const { defineConfig, devices } = require('@playwright/test');

const PORT = 8123;

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} -d docs`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
  },
});
