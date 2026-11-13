// Closes every shopper browser before the process stops, so no Daytona sandbox is left running. It
// covers being stopped (Ctrl+C, or `pnpm dev` reloading on save, which sends SIGTERM) and crashing on
// an error nothing caught. A crash still ends the process: what it left half done cannot be trusted,
// and startup marks those visits as interrupted. Killing the process outright (SIGKILL) skips this;
// startup deletes what that leaves (`deleteLeftoverSandboxes`).

type ShutdownOptions = {
  closeAll: () => Promise<number>;
  // How long closing may take before the process stops anyway.
  timeoutMs?: number;
  exit?: (code: number) => void;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
};

export function closeBrowsersOnExit({
  closeAll,
  timeoutMs = 15_000,
  exit = (code) => process.exit(code),
  on = (event, listener) => process.on(event, listener),
}: ShutdownOptions) {
  let stopping = false;

  const stop = async (code: number) => {
    if (stopping) return;
    stopping = true;
    const timeout = new Promise<'timeout'>((resolve) =>
      setTimeout(() => resolve('timeout'), timeoutMs).unref(),
    );
    const closed = await Promise.race([closeAll().catch(() => 0), timeout]);
    if (closed === 'timeout') console.error('Gave up closing shopper browsers');
    else if (closed) console.warn(`Closed ${closed} shopper browsers`);
    exit(code);
  };

  for (const signal of ['SIGINT', 'SIGTERM']) on(signal, () => void stop(0));
  for (const event of ['uncaughtException', 'unhandledRejection']) {
    on(event, (error) => {
      console.error('Stopping after an error nothing caught', error);
      void stop(1);
    });
  }
}
