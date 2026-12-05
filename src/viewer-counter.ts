(() => {
  'use strict';

  const endpointMeta = document.querySelector<HTMLMetaElement>('meta[name="freef1-viewer-counter-ws"]');
  const counter = document.getElementById('viewerCounter');
  const countNode = document.getElementById('viewerCount');
  if (!endpointMeta || !counter || !countNode || typeof WebSocket !== 'function') return;

  let endpoint: URL;
  try { endpoint = new URL(endpointMeta.content.trim(), window.location.href); }
  catch { return; }
  const expectedOrigin = 'wss://freef1-viewer-counter.calvinbotha1julie.workers.dev';
  const expectedProtocol = 'wss:';
  if (endpoint.protocol !== expectedProtocol || endpoint.origin !== expectedOrigin || endpoint.pathname !== '/ws' || endpoint.search || endpoint.hash) return;

  const numberFormat = new Intl.NumberFormat('en-US');
  let socket = null;
  let retryTimer = null;
  let retryAttempt = 0;
  let pageActive = true;

  function setStatus(state, count = null) {
    counter.dataset.state = state;
    if (Number.isSafeInteger(count) && count >= 0) {
      const formatted = numberFormat.format(count);
      countNode.textContent = formatted;
      counter.setAttribute('aria-label', `${formatted} open FreeF1 page connections`);
      counter.title = `Approximate count of open FreeF1 pages (${formatted}); not a count of unique people or active video viewers.`;
      return;
    }

    countNode.textContent = '—';
    counter.setAttribute('aria-label', state === 'connecting'
      ? 'Connecting to the live FreeF1 page count'
      : 'Live FreeF1 page count unavailable');
    counter.title = state === 'offline'
      ? 'The live count is temporarily unavailable. The site works without it.'
      : 'Connecting to the live count of open FreeF1 pages.';
  }

  function clearRetry() {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleReconnect() {
    if (!pageActive || retryTimer !== null) return;
    retryAttempt = Math.min(retryAttempt + 1, 6);
    const delay = Math.min(30000, 1000 * (2 ** (retryAttempt - 1))) + Math.floor(Math.random() * 750);
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (!pageActive) return;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;

    clearRetry();
    setStatus('connecting');

    let candidate;
    try {
      candidate = new WebSocket(endpoint.href);
    } catch (_) {
      setStatus('offline');
      scheduleReconnect();
      return;
    }

    socket = candidate;
    candidate.addEventListener('message', event => {
      if (socket !== candidate || typeof event.data !== 'string' || event.data.length > 128) return;
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      if (payload?.type === 'capabilities' && payload.pages === true) {
        const body = document.body;
        const page = body?.classList?.contains('replay-page') ? 'replay-cockpit' : body?.dataset?.page;
        if (page && /^[a-z-]{1,32}$/.test(page) && candidate.readyState === WebSocket.OPEN) {
          candidate.send(JSON.stringify({ type: 'page', page }));
        }
      }
      if (payload?.type === 'capabilities' && payload.events === true) {
        // Only after the counter says it takes them: an older counter never gets
        // a message it does not understand. The page's anonymous counters
        // (features/audience.ts) ride on this socket.
        window.dispatchEvent(new CustomEvent('freef1:events', { detail: candidate }));
      }
      if (payload?.type === 'capabilities' && payload.contexts === true && ['cockpit', 'private-cockpit'].includes(document.body?.dataset?.page || '')) {
        void import('./features/counter-context').then(m => { if (socket === candidate) m.attachCounterSocket(candidate); });
        return;
      }
      if (!payload || payload.type !== 'count' || !Number.isSafeInteger(payload.count) || payload.count < 0) return;

      retryAttempt = 0;
      setStatus('live', payload.count);
    });

    candidate.addEventListener('close', () => {
      if (socket !== candidate) return;
      socket = null;
      setStatus('offline');
      scheduleReconnect();
    });

    candidate.addEventListener('error', () => {
      if (socket !== candidate || candidate.readyState >= WebSocket.CLOSING) return;
      try {
        candidate.close();
      } catch (_) {
        // The browser may already be closing this connection.
      }
    });
  }

  window.addEventListener('online', () => {
    if (!pageActive || (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN))) return;
    clearRetry();
    connect();
  });

  window.addEventListener('pagehide', () => {
    pageActive = false;
    clearRetry();
    window.dispatchEvent(new Event('freef1:flush'));
    const current = socket;
    socket = null;
    if (current && current.readyState < WebSocket.CLOSING) {
      try {
        current.close(1000, 'Page navigation');
      } catch (_) {
        // The browser may already be closing this connection.
      }
    }
  });

  window.addEventListener('pageshow', () => {
    if (pageActive) return;
    pageActive = true;
    connect();
  });

  // Cockpit pages use an aria-hidden source node and display the count elsewhere.
  if (counter.getAttribute('aria-hidden') !== 'true') counter.hidden = false;
  setStatus('connecting');
  connect();
})();


export {};
