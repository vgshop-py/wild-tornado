(function initVisitorTracker() {
  'use strict';
  const cfg = window.WILD_TORNADO_CONFIG;
  if (!cfg?.supabaseUrl || !cfg?.supabasePublishableKey) return;

  const endpoint = `${cfg.supabaseUrl.replace(/\/$/, '')}/functions/v1/${cfg.visitorFunction}`;
  const sessionId = sessionStorage.getItem('lp_session_id') || `sess_${Math.random().toString(36).slice(2, 15)}_${Date.now().toString(36)}`;
  sessionStorage.setItem('lp_session_id', sessionId);
  let heartbeat = null;
  let sentScrollHalf = false;

  function send(event, extra) {
    const attribution = window.StoreTracking?.attribution || {};
    const body = Object.assign({
      event,
      sessionId,
      pageUrl: location.href,
      pageTitle: document.title,
      referrer: document.referrer,
      userAgent: navigator.userAgent,
      screenResolution: `${screen.width}x${screen.height}`,
      viewport: `${innerWidth}x${innerHeight}`,
      landingPage: cfg.landingId,
      productName: cfg.productName,
      productPrice: cfg.price,
      timestamp: new Date().toISOString(),
      utmSource: attribution.utm_source || '',
      utmMedium: attribution.utm_medium || '',
      utmCampaign: attribution.utm_campaign || '',
      utmContent: attribution.utm_content || '',
      utmTerm: attribution.utm_term || '',
    }, extra || {});

    try {
      fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabasePublishableKey,
          Authorization: `Bearer ${cfg.supabasePublishableKey}`,
        },
        body: JSON.stringify(body),
        keepalive: event === 'page_hide',
      }).catch(() => {});
    } catch (_) { /* El seguimiento nunca bloquea la compra. */ }
  }

  function startHeartbeat() {
    if (!heartbeat) heartbeat = setInterval(() => {
      if (document.visibilityState === 'visible') send('heartbeat');
    }, 30000);
  }

  function stopHeartbeat() {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { send('page_hide'); stopHeartbeat(); }
    else { send('page_view'); startHeartbeat(); }
  });
  window.addEventListener('pagehide', () => send('page_hide'));
  window.addEventListener('scroll', () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (!sentScrollHalf && max > 0 && scrollY / max >= .5) {
      sentScrollHalf = true;
      send('scroll_50');
    }
  }, { passive: true });

  window.VisitorTracker = {
    track: send,
    trackEvent: send,
    trackEcommerce(event, data) { send(event, data || {}); },
    getSessionId() { return sessionId; },
  };

  send('page_view');
  startHeartbeat();
})();
