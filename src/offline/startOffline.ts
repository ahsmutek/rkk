import { prepareOffline } from './contentStore';

const MINUTE = 60_000;
const FIRST_RETRY_MS = MINUTE / 2;
const MAX_RETRY_MS = 30 * MINUTE;
/** How often a complete installation looks for new content and a new worker. */
const UPDATE_CHECK_MS = 60 * MINUTE;

const whenIdle = (callback: () => void) => {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(callback, { timeout: 5_000 });
  } else {
    setTimeout(callback, 500);
  }
};

const whenLoaded = (callback: () => void) => {
  if (document.readyState === 'complete') {
    callback();
  } else {
    window.addEventListener('load', callback, { once: true });
  }
};

async function requestPersistence() {
  try {
    if (!(await navigator.storage?.persisted?.())) {
      await navigator.storage?.persist?.();
    }
  } catch {
    // Optional: browsers may refuse.
  }
}

/** Whether a worker is in place. One that waits for the old one counts. */
async function isInstalled(registration: ServiceWorkerRegistration) {
  const { installing } = registration;
  if (installing) {
    await new Promise<void>(resolve => {
      const check = () => {
        if (installing.state !== 'installing') resolve();
      };
      installing.addEventListener('statechange', check);
      check();
    });
    if (installing.state === 'redundant') return false;
  }
  return Boolean(registration.waiting || registration.active);
}

/**
 * Registers the worker, or asks an existing registration to look for updates.
 * False when the browser supports workers but the installation is incomplete.
 */
async function updateServiceWorker(): Promise<boolean> {
  const workers = navigator.serviceWorker;
  if (!workers) {
    return true;
  }
  try {
    const current = await workers.getRegistration();
    if (!current) {
      return await isInstalled(await workers.register('/sw.js'));
    }
    await current.update().catch(() => undefined); // offline
    current.active?.postMessage({ type: 'REPAIR' });
    return await isInstalled(current);
  } catch {
    return false;
  }
}

async function prepareContent(): Promise<boolean> {
  const result = await prepareOffline();
  if (result === 'ready') {
    await requestPersistence();
  }
  return result !== 'partial';
}

function createScheduler() {
  let running = false;
  let retryMs = FIRST_RETRY_MS;
  let nextRunAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    if (running || Date.now() < nextRunAt) {
      return;
    }
    running = true;
    clearTimeout(timer);
    const results = await Promise.all([
      updateServiceWorker(),
      prepareContent(),
    ]);
    running = false;

    if (results.every(Boolean)) {
      retryMs = FIRST_RETRY_MS;
      nextRunAt = Date.now() + UPDATE_CHECK_MS;
    } else {
      nextRunAt = Date.now() + retryMs;
      timer = setTimeout(run, retryMs);
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
    }
  };

  return {
    run,
    runNow: () => {
      nextRunAt = 0;
      return run();
    },
  };
}

/** Call once per page load, in the browser. Returns a cleanup function. */
export function startOffline(): () => void {
  if (process.env.NODE_ENV !== 'production') {
    return () => undefined;
  }

  const { run, runNow } = createScheduler();
  let active = true;
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      run();
    }
  };

  whenLoaded(() =>
    whenIdle(() => {
      if (active) {
        run();
        window.addEventListener('online', runNow);
        document.addEventListener('visibilitychange', onVisible);
      }
    }),
  );

  return () => {
    active = false;
    window.removeEventListener('online', runNow);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
