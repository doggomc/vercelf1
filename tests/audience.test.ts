import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

type Listener = (event?: any) => void;
type Listeners = Record<string, Listener[]>;

/** A fresh module with a minimal page around it. */
async function loadPage(overrides: Record<string, unknown> = {}) {
  vi.resetModules();
  const listeners: Listeners = {};
  const listen = (type: string, fn: Listener) => { (listeners[type] ||= []).push(fn); };
  (globalThis as any).document = {
    body: { dataset: { page: 'cockpit' } },
    visibilityState: 'visible',
    addEventListener: listen,
    ...overrides
  };
  (globalThis as any).window = { innerWidth: 1400, location: { hostname: 'freef1-live.vercel.app' }, addEventListener: listen };
  (globalThis as any).navigator = { language: 'en-GB' };
  const module = await import('../src/features/audience');
  return { ...module, listeners };
}

function fakeSocket() {
  return { readyState: 1, sent: [] as string[], send(data: string) { this.sent.push(data); } };
}

/** The counter script hands over its socket. */
function handOver(listeners: Listeners, socket: unknown): void {
  for (const fn of listeners['freef1:events'] || []) fn({ detail: socket });
}

/** The counter script asks for a last hand-over before it closes the socket. */
function flush(listeners: Listeners): void {
  for (const fn of listeners['freef1:flush'] || []) fn({});
}

const decode = (value: string) => JSON.parse(Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

afterEach(() => {
  delete (globalThis as any).document;
  delete (globalThis as any).window;
  delete (globalThis as any).navigator;
  vi.restoreAllMocks();
});

describe('audience summary', () => {
  it('groups screens by width', async () => {
    const { screenClass } = await loadPage();
    expect(screenClass(360)).toBe('mobile');
    expect(screenClass(900)).toBe('tablet');
    expect(screenClass(1400)).toBe('desktop');
  });

  it('encodes a summary as url-safe base64', async () => {
    const { encodeSummary } = await loadPage();
    const encoded = encodeSummary({ v: 1, p: 'cockpit', s: 'mobile', l: 'en' });
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decode(encoded)).toEqual({ v: 1, p: 'cockpit', s: 'mobile', l: 'en' });
  });

  it('adds the page summary to the stream the page already opens', async () => {
    const { withSummary } = await loadPage();
    const url = withSummary('https://f1admin.onrender.com/api/site/updates');
    const [base, query] = url.split('?');
    expect(base).toBe('https://f1admin.onrender.com/api/site/updates');
    expect(decode(query.slice(2))).toEqual({ v: 1, p: 'cockpit', s: 'desktop', l: 'en' });
    expect(withSummary('https://f1admin.onrender.com/api/site/updates?v=abc')).toContain('?v=abc&a=');
    expect(url.length - 'https://f1admin.onrender.com/api/site/updates'.length).toBeLessThan(100);
  });

  it('falls back to safe classes for odd pages', async () => {
    const { withSummary } = await loadPage({ body: { dataset: { page: '../../etc/passwd' } } });
    const query = withSummary('https://f1admin.onrender.com/api/site/updates').split('?')[1];
    expect(decode(query.slice(2))).toEqual({ v: 1, p: 'other', s: 'desktop', l: 'en' });
  });

  it('leaves the url alone where there is no page', async () => {
    vi.resetModules();
    const { withSummary } = await import('../src/features/audience');
    expect(withSummary('https://f1admin.onrender.com/api/site/updates')).toBe('https://f1admin.onrender.com/api/site/updates');
  });
});

describe('in-page events', () => {
  it('counts locally and hands the counter one batched message', async () => {
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    track('chip', 'BinTV|Sky Sports F1');
    track('play', 'BinTV|Sky Sports F1');
    track('fail', 'PPV|Apple TV');
    expect(socket.sent).toEqual([]); // counted in the page; nothing is sent until the gap passes or the page ends
    flush(listeners);
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0])).toEqual({ type: 'events', e: { 'chip:BinTV|Sky Sports F1': 1, 'play:BinTV|Sky Sports F1': 1, 'fail:PPV|Apple TV': 1 } });
  });

  it('keeps a feed name readable and safe for the counter', async () => {
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    track('chip', 'Canal+: F1 (French) <script>');
    track('fallback');
    track('Bad Type', 'x');
    flush(listeners);
    expect(JSON.parse(socket.sent[0]).e).toEqual({ 'chip:Canal F1 French script': 1, fallback: 1, 'Bad Type': 1 });
  });

  it('never opens a request of its own', async () => {
    const fetchSpy = vi.fn();
    (globalThis as any).fetch = fetchSpy;
    const { track, withSummary, listeners } = await loadPage();
    handOver(listeners, fakeSocket());
    track('chip', 'BinTV|Sky Sports F1');
    flush(listeners);
    withSummary('https://f1admin.onrender.com/api/site/updates');
    expect(fetchSpy).not.toHaveBeenCalled();
    delete (globalThis as any).fetch;
  });

  it('sends nothing before the counter has handed over its socket', async () => {
    const { track, listeners } = await loadPage();
    track('chip', 'BinTV|Sky Sports F1');
    expect(() => flush(listeners)).not.toThrow();
  });

  it('stops after a handful of messages per page, keeping one for the end', async () => {
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    for (let i = 0; i < 20; i += 1) { track('chip', `BinTV|Feed ${i}`); flush(listeners); }
    expect(socket.sent).toHaveLength(6);
  });

  it('keeps every message small', async () => {
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    for (let i = 0; i < 40; i += 1) track('chip', `BinTV|${'x'.repeat(90)} ${i}`);
    flush(listeners);
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0].length).toBeLessThanOrEqual(900);
    expect(Object.keys(JSON.parse(socket.sent[0]).e).length).toBeLessThan(40);
    expect(Object.keys(JSON.parse(socket.sent[0]).e).length).toBeGreaterThan(0);
  });

  it('reports visible time when the tab is hidden', async () => {
    vi.useFakeTimers();
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    track('chip', 'BinTV|Sky Sports F1');
    vi.advanceTimersByTime(90_000);
    (globalThis as any).document.visibilityState = 'hidden';
    for (const fn of listeners.visibilitychange) fn();
    expect(socket.sent).toHaveLength(1);
    expect(JSON.parse(socket.sent[0]).t).toBe(90);
    vi.useRealTimers();
  });

  it('reports a short visit once, when the page ends', async () => {
    vi.useFakeTimers();
    const { listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    vi.advanceTimersByTime(20_000);
    (globalThis as any).document.visibilityState = 'hidden';
    for (const fn of listeners.visibilitychange) fn();
    expect(socket.sent).toEqual([]); // hiding the tab for a moment is not a message
    flush(listeners);
    expect(socket.sent).toEqual(['{"type":"events","t":20}']);
    vi.useRealTimers();
  });

  it('says nothing for a visit with nothing to report', async () => {
    const { listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    flush(listeners);
    expect(socket.sent).toEqual([]);
  });

  it('caps a page left open for a day at twelve hours', async () => {
    vi.useFakeTimers();
    const { track, listeners } = await loadPage();
    const socket = fakeSocket();
    handOver(listeners, socket);
    vi.advanceTimersByTime(24 * 60 * 60_000);
    track('chip', 'BinTV|Sky Sports F1');
    flush(listeners);
    expect(JSON.parse(socket.sent[0]).t).toBe(43_200);
    vi.useRealTimers();
  });

  it('follows the counter to a new socket after a reconnect', async () => {
    const { track, listeners } = await loadPage();
    const first = fakeSocket();
    handOver(listeners, first);
    track('chip', 'BinTV|Sky Sports F1');
    const second = fakeSocket();
    handOver(listeners, second);
    expect(first.sent).toEqual([]);
    expect(second.sent).toHaveLength(1);
  });
});

describe('wiring', () => {
  it('counts chips, plays, failures, slow starts and fallbacks in the cockpit', () => {
    const app = read('../src/app.ts');
    expect(app).toContain("audience.track('chip', `${display.provider}|${display.title}`)");
    expect(app).toContain("audience.track('play', `${shown.provider}|${shown.title}`)");
    expect(app).toContain("audience.track('fail', `${failed.provider}|${failed.title}`)");
    expect(app).toContain("audience.track('slow', `${slow.provider}|${slow.title}`)");
    expect(app).toContain("audience.track('fallback')");
  });

  it('hands over the socket only when the counter accepts events, and asks for a last flush', () => {
    const counter = read('../src/viewer-counter.ts');
    expect(counter).toContain("payload?.type === 'capabilities' && payload.events === true");
    expect(counter).toContain("window.dispatchEvent(new CustomEvent('freef1:events', { detail: candidate }));");
    expect(counter).toContain("window.dispatchEvent(new Event('freef1:flush'));");
    expect(counter).toContain("candidate.send(JSON.stringify({ type: 'page', page }));");
    expect(counter.indexOf("new Event('freef1:flush')")).toBeLessThan(counter.indexOf("current.close(1000, 'Page navigation')"));
    expect(counter).not.toMatch(/import[^;]*audience/);
  });

  it('travels with the page gate every page already loads, on the streams those pages already open', () => {
    expect(read('../src/features/page-gate.ts')).toContain('new EventSource(withSummary(');
    expect(read('../src/features/audience.ts')).not.toContain('referrer');
    expect(read('../src/app.ts')).toContain('new window.EventSource(audience.withSummary(');
    // One chunk: the counters are imported by the page gate alone and re-exported from it.
    expect(read('../src/features/page-gate.ts')).toContain("export const audience = { track, withSummary };");
    expect(read('../src/app.ts')).toContain("import { audience } from './features/page-gate';");
    expect(read('../src/app.ts')).not.toContain("from './features/audience'");
    expect(read('../src/ui/shell.ts')).not.toContain("features/audience");
    expect(read('../vite.config.ts')).not.toContain('audience');
  });

  it('has no request, timer or storage of its own', () => {
    const source = read('../src/features/audience.ts');
    for (const forbidden of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'setInterval', 'setTimeout', 'localStorage', 'sessionStorage', 'document.cookie', 'import.meta.env']) {
      expect(source).not.toContain(forbidden);
    }
  });
});
