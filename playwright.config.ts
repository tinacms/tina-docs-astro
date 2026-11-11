import { defineConfig, devices } from '@playwright/test';

const target = process.env.E2E_TARGET;
const wants = (name: string) => !target || target === name;

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  expect: { timeout: 20000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list']],
  use: { trace: 'on-first-retry', screenshot: 'only-on-failure' },
  projects: [
    { name: 'guards', testMatch: /guards\.spec\.ts/ },
    {
      name: 'public',
      testMatch: /public\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4415' },
    },
    {
      name: 'edit',
      testMatch: /edit\.spec\.ts/,
      // Some tests change fixture files for a moment, so one test runs at a time.
      fullyParallel: false,
      // The tests ask Tina's GraphQL server (the `--port` below) what it has indexed.
      metadata: { tinaUrl: 'http://localhost:4412' },
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4413' },
    },
  ],
  webServer: [
    wants('public') && {
      name: 'public',
      command: 'node dist/server/entry.mjs',
      env: { HOST: '127.0.0.1', PORT: '4415' },
      url: 'http://127.0.0.1:4415/docs',
      reuseExistingServer: !process.env.CI,
    },
    wants('edit') && {
      name: 'edit',
      command:
        'GITHUB_TOKEN= E2E_CONTENT_ROOT=e2e/fixtures/site tinacms dev --datalayer-port 9412 --port 4412 -c "astro dev --port 4413"',
      url: 'http://localhost:4413/docs',
      // On CI, put the dev-server and Tina output (reindex, restart, optimise)
      // in the log so a failed run can be explained.
      stdout: process.env.CI ? ('pipe' as const) : ('ignore' as const),
      stderr: 'pipe' as const,
      reuseExistingServer: !process.env.CI,
      timeout: 180000,
    },
  ].filter((server) => server !== false),
});
