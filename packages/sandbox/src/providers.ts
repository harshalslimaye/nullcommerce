// Where a shopper's browser runs. In production each shopper gets its own Daytona sandbox that runs
// only Chromium; our process connects to it and keeps the guard, emulation and screenshots on our
// side, so no secret ever goes into the sandbox. Locally (tests, development) Chromium runs here.
import { Daytona, Image } from '@daytona/sdk';
import { type Browser, chromium } from 'playwright-core';

// Must match `playwright-core` in package.json exactly: the browser server and our client speak the
// same protocol version only when the versions are equal.
export const playwrightVersion = '1.65.0';

export type BrowserHandle = {
  browser: Browser;
  // Closes the browser and deletes its sandbox. Safe to call more than once.
  close: () => Promise<void>;
};

// Starts a fresh browser for one shopper.
export type BrowserProvider = () => Promise<BrowserHandle>;

const ignore = () => undefined;

// Chromium on this machine. Needs `pnpm --filter @nullcommerce/sandbox install-browser` once.
export const createLocalBrowserProvider = (): BrowserProvider => async () => {
  const browser = await chromium.launch({ headless: true });
  return { browser, close: () => browser.close().catch(ignore) };
};

export type DaytonaProviderOptions = {
  apiKey: string;
  // How long a visit may keep its sandbox. The signed address the browser is reached on lasts this
  // long, and Daytona stops (and so deletes) a sandbox left idle for it.
  maxVisitMinutes?: number;
  // Waits for the image build on first use (about 40 s), then for a sandbox to start (1–5 s).
  startTimeoutSeconds?: number;
};

const browserPort = 3000;
const serverReadyAttempts = 60;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Built once by Daytona from the official Playwright image, then reused for every sandbox.
const browserImage = () =>
  Image.base(`mcr.microsoft.com/playwright:v${playwrightVersion}-noble`).runCommands(
    `mkdir -p /opt/pw && cd /opt/pw && npm init -y >/dev/null && npm i playwright@${playwrightVersion}`,
  );

export function createDaytonaBrowserProvider({
  apiKey,
  maxVisitMinutes = 60,
  startTimeoutSeconds = 900,
}: DaytonaProviderOptions): BrowserProvider {
  const daytona = new Daytona({ apiKey });

  return async () => {
    const sandbox = await daytona.create(
      {
        image: browserImage(),
        ephemeral: true,
        autoStopInterval: maxVisitMinutes,
        resources: { cpu: 2, memory: 4 },
      },
      { timeout: startTimeoutSeconds },
    );

    try {
      // Daytona runs a session's commands one after another, so the long-running browser server
      // gets a session of its own.
      await sandbox.process.createSession('browser');
      await sandbox.process.executeSessionCommand('browser', {
        command: `cd /opt/pw && npx playwright run-server --port ${browserPort} --host 0.0.0.0 > /tmp/browser.log 2>&1`,
        runAsync: true,
      });

      let ready = false;
      for (let attempt = 0; attempt < serverReadyAttempts && !ready; attempt += 1) {
        const check = await sandbox.process.executeCommand(
          `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${browserPort}/ || true`,
        );
        ready = /^[1-5]\d\d$/.test(check.result.trim());
        if (!ready) await sleep(1000);
      }
      if (!ready) throw new Error('The browser server in the sandbox did not start');

      // The token is in the address, so the sandbox is never made public and no header is needed.
      const preview = await sandbox.getSignedPreviewUrl(browserPort, maxVisitMinutes * 60);
      const address = new URL(preview.url);
      address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
      address.searchParams.set('launch-options', JSON.stringify({ headless: true }));

      const browser = await chromium.connect(address.href, { timeout: 60_000 });

      let closed = false;
      return {
        browser,
        close: async () => {
          if (closed) return;
          closed = true;
          await browser.close().catch(ignore);
          await sandbox.delete().catch(ignore);
        },
      };
    } catch (error) {
      await sandbox.delete().catch(ignore);
      throw error;
    }
  };
}
