/** @jest-environment jsdom */
import { prepareOffline } from './contentStore';
import { startOffline } from './startOffline';

jest.mock('./contentStore', () => ({ prepareOffline: jest.fn() }));

const prepare = prepareOffline as jest.Mock;
const env = process.env as Record<string, string>;
const MINUTE = 60_000;

describe('startOffline', () => {
  const register = jest.fn();
  const update = jest.fn(async () => undefined);
  const postMessage = jest.fn();
  const persist = jest.fn(async () => true);
  const getRegistration = jest.fn();
  let stop: () => void;

  const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    env.NODE_ENV = 'production';
    getRegistration.mockResolvedValue(undefined);
    register.mockResolvedValue({ active: {} });
    prepare.mockResolvedValue('ready');
    Object.assign(navigator, {
      serviceWorker: { getRegistration, register },
      storage: { persisted: async () => false, persist },
    });
  });

  afterEach(() => {
    stop();
    env.NODE_ENV = 'test';
    jest.useRealTimers();
  });

  test('does nothing in development', async () => {
    env.NODE_ENV = 'development';
    stop = startOffline();
    await wait(MINUTE);
    expect(register).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  test('registers, prepares after the page is idle, then persists', async () => {
    stop = startOffline();
    expect(prepare).not.toHaveBeenCalled();
    await wait(1_000);
    expect(register).toHaveBeenCalledWith('/sw.js');
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  test('updates and repairs an existing worker', async () => {
    getRegistration.mockResolvedValue({ update, active: { postMessage } });
    stop = startOffline();
    await wait(1_000);
    expect(register).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'REPAIR' });
  });

  test('retries with growing pauses, and at once when back online', async () => {
    prepare.mockResolvedValue('partial');
    stop = startOffline();
    await wait(1_000);
    expect(persist).not.toHaveBeenCalled();
    await wait(MINUTE / 2);
    expect(prepare).toHaveBeenCalledTimes(2);
    await wait(MINUTE / 2);
    expect(prepare).toHaveBeenCalledTimes(2);

    prepare.mockResolvedValue('ready');
    window.dispatchEvent(new Event('online'));
    await wait(0);
    expect(prepare).toHaveBeenCalledTimes(3);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  test('looks for updates hourly, or when back online', async () => {
    stop = startOffline();
    await wait(1_000);
    const show = () => document.dispatchEvent(new Event('visibilitychange'));
    show();
    await wait(59 * MINUTE);
    show();
    expect(prepare).toHaveBeenCalledTimes(1);
    await wait(MINUTE);
    show();
    expect(prepare).toHaveBeenCalledTimes(2);

    await wait(1_000);
    window.dispatchEvent(new Event('online'));
    await wait(0);
    expect(prepare).toHaveBeenCalledTimes(3);
  });

  describe('when the worker does not install', () => {
    /** A worker that is installing and then changes to `state`. */
    const installing = (state: string) => {
      const worker = Object.assign(new EventTarget(), { state: 'installing' });
      const registration: Record<string, unknown> = { installing: worker };
      setTimeout(() => {
        worker.state = state;
        registration.installing = null;
        if (state === 'installed') registration.waiting = worker;
        worker.dispatchEvent(new Event('statechange'));
      }, 100);
      return registration;
    };

    test('tries again after a pause, and at once when back online', async () => {
      register.mockImplementation(async () => installing('redundant'));
      stop = startOffline();
      await wait(1_000);
      expect(register).toHaveBeenCalledTimes(1);
      await wait(MINUTE / 2);
      expect(register).toHaveBeenCalledTimes(2);
      window.dispatchEvent(new Event('online'));
      await wait(200);
      expect(register).toHaveBeenCalledTimes(3);
    });

    test('tries a failed update again', async () => {
      getRegistration.mockImplementation(async () => ({
        ...installing('redundant'),
        active: { postMessage },
        update,
      }));
      stop = startOffline();
      await wait(MINUTE);
      expect(update).toHaveBeenCalledTimes(2);
    });

    test('is content with a worker waiting for the old one', async () => {
      register.mockImplementation(async () => installing('installed'));
      stop = startOffline();
      await wait(30 * MINUTE);
      expect(register).toHaveBeenCalledTimes(1);
    });

    test('does not insist where registration is refused', async () => {
      register.mockRejectedValue(new Error('SecurityError'));
      stop = startOffline();
      await wait(180 * MINUTE);
      expect(register.mock.calls.length).toBeGreaterThan(2);
      expect(register.mock.calls.length).toBeLessThan(15);
    });

    test('does not repeat anything without worker support', async () => {
      Object.assign(navigator, { serviceWorker: undefined });
      stop = startOffline();
      await wait(180 * MINUTE);
      expect(prepare).toHaveBeenCalledTimes(1);
    });
  });
});
