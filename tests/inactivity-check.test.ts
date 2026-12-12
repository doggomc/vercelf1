import { afterEach, describe, expect, it, vi } from 'vitest';

class FakeNode {
  tagName: string;
  id = '';
  className = '';
  textContent = '';
  innerHTML = '';
  type = '';
  tabIndex = 0;
  open = false;
  style: Record<string, string> = {};
  children: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  listeners = new Map<string, Array<(event: any) => void>>();

  constructor(tagName: string) { this.tagName = tagName.toUpperCase(); }
  get isConnected() { return this.parentNode !== null; }
  append(...nodes: FakeNode[]) {
    for (const node of nodes) { node.parentNode = this; this.children.push(node); }
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }
  setAttribute(name: string, value: string) { if (name === 'id') this.id = value; }
  addEventListener(type: string, listener: (event: any) => void) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener); this.listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: (event: any) => void) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== listener));
  }
  dispatchEvent(event: any) {
    for (const listener of this.listeners.get(event.type) || []) listener(event);
    return true;
  }
  focus() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent({ type: 'close' }); }
  querySelector(selector: string): FakeNode | null {
    for (const child of this.children) {
      const matches = selector.startsWith('.')
        ? child.className.split(/\s+/).includes(selector.slice(1))
        : selector.startsWith('#') ? child.id === selector.slice(1) : child.tagName === selector.toUpperCase();
      if (matches) return child;
      const nested = child.querySelector(selector);
      if (nested) return nested;
    }
    return null;
  }
}

class FakeDocument extends FakeNode {
  body = new FakeNode('body');
  activeElement: FakeNode | null = null;
  visibilityState = 'visible';
  constructor() { super('#document'); this.body.parentNode = this; }
  createElement(tagName: string) { return new FakeNode(tagName); }
}

function setup(hostname = 'www.freef1.online') {
  const document = new FakeDocument();
  const location = { hostname, replace: vi.fn() };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', { location });
  vi.stubGlobal('location', location);
  return { document, location };
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.(); cleanup = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('inactivity confirmation', () => {
  it('opens after eight hours, counts down, continues, and redirects on expiry', async () => {
    vi.useFakeTimers();
    const { document, location } = setup();
    const { initInactivityCheck, INACTIVITY_LIMIT_MS } = await import('../src/features/inactivity-check');
    cleanup = initInactivityCheck();

    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS);
    let dialog = document.body.children.find(child => child.id === 'inactivityCheck');
    expect(dialog).toBeTruthy();
    expect(dialog?.querySelector('#inactivityTitle')?.textContent).toBe('Still active');
    expect(dialog?.querySelector('.inactivity-continue')?.children[0]?.textContent).toBe('Continue');

    vi.advanceTimersByTime(1000);
    expect(dialog?.querySelector('.notice-close-countdown')?.textContent).toBe('19s');
    dialog?.querySelector('.inactivity-continue')?.dispatchEvent({ type: 'click' });
    expect(document.body.children.some(child => child.id === 'inactivityCheck')).toBe(false);

    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS);
    dialog = document.body.children.find(child => child.id === 'inactivityCheck');
    expect(dialog).toBeTruthy();
    vi.advanceTimersByTime(20000);
    expect(location.replace).toHaveBeenCalledWith('https://google.com');
  });

  it('resets the eight-hour timer on real interaction', async () => {
    vi.useFakeTimers();
    const { document } = setup();
    const { initInactivityCheck, INACTIVITY_LIMIT_MS } = await import('../src/features/inactivity-check');
    cleanup = initInactivityCheck();

    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS - 1000);
    document.dispatchEvent({ type: 'pointerdown' });
    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS - 1000);
    expect(document.body.children.some(child => child.id === 'inactivityCheck')).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(document.body.children.some(child => child.id === 'inactivityCheck')).toBe(true);
  });

  it('checks elapsed inactivity when a background tab becomes visible', async () => {
    vi.useFakeTimers();
    const { document } = setup();
    const { initInactivityCheck, INACTIVITY_LIMIT_MS } = await import('../src/features/inactivity-check');
    cleanup = initInactivityCheck();

    document.visibilityState = 'hidden';
    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS);
    document.visibilityState = 'visible';
    document.dispatchEvent({ type: 'visibilitychange' });
    expect(document.body.children.some(child => child.id === 'inactivityCheck')).toBe(true);
  });

  it('does not run on the backup hostname', async () => {
    vi.useFakeTimers();
    const { document } = setup('backup.freef1.online');
    const { initInactivityCheck, INACTIVITY_LIMIT_MS } = await import('../src/features/inactivity-check');
    cleanup = initInactivityCheck();
    vi.advanceTimersByTime(INACTIVITY_LIMIT_MS);
    expect(document.body.children.some(child => child.id === 'inactivityCheck')).toBe(false);
  });
});
