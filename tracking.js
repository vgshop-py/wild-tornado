(function initStoreTracking() {
  'use strict';
  const cfg = window.WILD_TORNADO_CONFIG;
  if (!cfg) return;

  const params = new URLSearchParams(location.search);
  const trackingKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid'];
  const attribution = {};

  trackingKeys.forEach((key) => {
    const current = params.get(key);
    const storageKey = `wt_${key}`;
    if (current) sessionStorage.setItem(storageKey, current);
    attribution[key] = current || sessionStorage.getItem(storageKey) || '';
  });

  function eventId(name) {
    const uuid = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    return `${cfg.sku}_${name}_${uuid}`;
  }

  function initMeta() {
    if (!cfg.metaPixelId || window.fbq) return;
    const fbq = function () { fbq.callMethod ? fbq.callMethod.apply(fbq, arguments) : fbq.queue.push(arguments); };
    window.fbq = fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
    fbq('init', cfg.metaPixelId);
    fbq('track', 'PageView');
  }

  function initGa4() {
    if (!cfg.ga4Id || window.gtag) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cfg.ga4Id)}`;
    document.head.appendChild(script);
    window.gtag('js', new Date());
    window.gtag('config', cfg.ga4Id, { send_page_view: true });
  }

  function productPayload(extra) {
    return Object.assign({
      content_name: cfg.productName,
      content_ids: [cfg.sku],
      content_type: 'product',
      value: cfg.price,
      currency: cfg.currency,
      num_items: cfg.quantity,
    }, extra || {});
  }

  function track(name, extra) {
    const id = extra?.event_id || eventId(name);
    const payload = productPayload(Object.assign({}, extra, { event_id: id }));
    if (window.fbq) window.fbq('track', name, payload, { eventID: id });
    if (window.gtag) {
      const gaNames = {
        ViewContent: 'view_item', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout',
        Lead: 'generate_lead', Purchase: 'purchase', Contact: 'contact',
      };
      window.gtag('event', gaNames[name] || name.toLowerCase(), Object.assign({}, payload, {
        transaction_id: payload.order_id || undefined,
        items: [{ item_id: cfg.sku, item_name: cfg.productName, price: cfg.price, quantity: cfg.quantity }],
      }));
    }
    window.VisitorTracker?.track?.(name, payload);
    return id;
  }

  initMeta();
  initGa4();
  window.StoreTracking = { attribution, eventId, track };
  window.addEventListener('load', () => track('ViewContent'));
})();
