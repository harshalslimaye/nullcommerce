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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// One more try after a short wait, for a delete that failed on a passing network error. A failure
// after that is given up on: startup deletes what is left (`deleteLeftoverSandboxes`).
const retryOnce = async (action: () => Promise<unknown>) => {
  await action().catch(async () => {
    await sleep(2000);
    await action().catch(ignore);
  });
};

// Every browser that is open, or still starting, in this process, so all of them can be closed when
// the process stops (`closeAllBrowsers`).
const openBrowsers = new Set<() => Promise<void>>();

// Wraps a browser's cleanup so it runs once, however often it is called, and is forgotten once done.
function track(cleanUp: () => Promise<void>): () => Promise<void> {
  let closing: Promise<void> | undefined;
  const close = () => {
    closing ??= cleanUp().finally(() => openBrowsers.delete(close));
    return closing;
  };
  openBrowsers.add(close);
  return close;
}

// Closes every shopper browser this process has open and deletes their sandboxes. Call it when the
// process is stopping, on a signal or a crash: a sandbox left behind keeps the account's CPU and
// memory until it idles out, and can stop any new visit from starting. Returns how many it closed.
export async function closeAllBrowsers(): Promise<number> {
  const closing = [...openBrowsers];
  await Promise.all(closing.map((close) => close()));
  return closing.length;
}

// Chromium on this machine. Needs `pnpm --filter @nullcommerce/sandbox install-browser` once.
export const createLocalBrowserProvider = (): BrowserProvider => async () => {
  const browser = await chromium.launch({ headless: true });
  return { browser, close: track(() => browser.close().catch(ignore)) };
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

// Built once by Daytona from the official Playwright image, then reused for every sandbox.
const browserImage = () =>
  Image.base(`mcr.microsoft.com/playwright:v${playwrightVersion}-noble`).runCommands(
    `mkdir -p /opt/pw && cd /opt/pw && npm init -y >/dev/null && npm i playwright@${playwrightVersion}`,
  );

// Every shopper's sandbox carries this label, so the ones a stopped API left behind can be found.
const sandboxLabels = { nullcommerce: 'shopper-browser' };

// Deletes every shopper sandbox on the account. A sandbox left behind when the API stopped mid-visit
// keeps its CPU and memory until it idles out (`autoStopInterval`), and can use up the account's
// limit so that no new visit can start. Call once at startup, before any visit runs. Like the rest
// of startup recovery it assumes one API process per Daytona account. Returns how many it deleted.
export async function deleteLeftoverSandboxes({ apiKey }: { apiKey: string }): Promise<number> {
  const daytona = new Daytona({ apiKey });
  let deleted = 0;
  for await (const sandbox of daytona.list({ labels: sandboxLabels })) {
    await sandbox.delete().then(() => {
      deleted += 1;
    }, ignore);
  }
  return deleted;
}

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
        labels: sandboxLabels,
        autoStopInterval: maxVisitMinutes,
        resources: { cpu: 2, memory: 4 },
      },
      { timeout: startTimeoutSeconds },
    );

    // Tracked from the moment it exists, so `closeAllBrowsers` deletes it even if the API stops
    // while the browser is still starting.
    let browser: Browser | undefined;
    const close = track(async () => {
      await browser?.close().catch(ignore);
      await retryOnce(() => sandbox.delete());
    });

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

      browser = await chromium.connect(address.href, { timeout: 60_000 });
      return { browser, close };
    } catch (error) {
      await close();
      throw error;
    }
  };
}
