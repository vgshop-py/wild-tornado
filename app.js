(function initWildTornadoLanding() {
  'use strict';
  const cfg = window.WILD_TORNADO_CONFIG;
  if (!cfg) throw new Error('Falta WILD_TORNADO_CONFIG.');

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const checkout = $('#checkout');
  const confirmation = $('#confirmation');
  const form = $('#orderForm');
  const department = $('#department');
  const city = $('#city');
  const formError = $('#formError');
  const submitButton = $('.submit-order', form);
  const consentLabel = $('.consent', form);
  const consentCheckbox = form.elements.acepta_contacto;
  const offerSelect = $('#offerSelect');
  const draftKey = 'wild_tornado_order_draft';
  let map = null;
  let marker = null;
  let leafletPromise = null;
  let lastFocused = null;
  let formStarted = false;
  let selectedOffer = cfg.offers?.[0] || { quantity: cfg.quantity, price: cfg.price };

  function formatGs(value) {
    return `Gs. ${Number(value).toLocaleString('es-PY')}`;
  }

  function updateOffer() {
    selectedOffer = (cfg.offers || []).find((offer) => String(offer.quantity) === String(offerSelect?.value)) || selectedOffer;
    const product = $('.checkout-product');
    if (product) {
      product.querySelector('span').textContent = `${selectedOffer.quantity} ${selectedOffer.quantity === 1 ? 'unidad' : 'unidades'}`;
      product.querySelector('b').textContent = formatGs(selectedOffer.price);
    }
    ['#productSummary', '#totalSummary', '#submitTotal'].forEach((selector) => {
      const element = $(selector);
      if (element) element.textContent = formatGs(selectedOffer.price);
    });
  }

  function deliveryDay(baseDate = new Date()) {
    const weekday = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: 'America/Asuncion',
    }).format(baseDate);
    return {
      Mon: 'Martes',
      Tue: 'Miércoles',
      Wed: 'Jueves',
      Thu: 'Viernes',
      Fri: 'Sábado',
      Sat: 'Lunes',
      Sun: 'Lunes',
    }[weekday] || 'A coordinar';
  }

  function isFastArea(departmentName = department?.value || '', cityName = city?.value || '') {
    return cfg.fastDelivery.departments.includes(departmentName) || cfg.fastDelivery.cities.includes(cityName);
  }

  function deliveryLabel(departmentName, cityName, baseDate) {
    return isFastArea(departmentName, cityName) ? deliveryDay(baseDate) : 'A coordinar por WhatsApp';
  }

  function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = `595${digits.slice(1)}`;
    if (!digits.startsWith('595') && digits.length === 9) digits = `595${digits}`;
    return digits;
  }

  function generateOrderId() {
    const now = new Date();
    const date = now.toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `WT-${date}-${suffix}`;
  }

  function whatsappText(extra = '') {
    const text = `Hola, quiero consultar por *${cfg.productName}* a ${formatGs(cfg.price)}.${extra ? `\n${extra}` : ''}`;
    return `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(text)}`;
  }

  function refreshWhatsappLinks() {
    $$('[data-whatsapp]').forEach((link) => {
      link.href = whatsappText();
      link.addEventListener('click', () => {
        window.StoreTracking?.track('Contact', { method: 'whatsapp', placement: link.dataset.whatsapp });
        window.VisitorTracker?.track('whatsapp_click', { placement: link.dataset.whatsapp });
      });
    });
  }

  function updateStaticDeliveryDay() {
    const text = `Entrega el ${deliveryDay().toLowerCase()}`;
    ['#heroDeliveryDay', '#offerDeliveryDay', '#checkoutDelivery'].forEach((selector) => {
      const element = $(selector);
      if (element) element.textContent = text;
    });
  }

  function populateDepartments() {
    const priorityDepartments = ['Asunción', 'Central'];
    const availableDepartments = Object.keys(cfg.departments);
    const orderedDepartments = [
      ...priorityDepartments.filter((name) => availableDepartments.includes(name)),
      ...availableDepartments
        .filter((name) => !priorityDepartments.includes(name))
        .sort((a, b) => a.localeCompare(b, 'es')),
    ];

    orderedDepartments.forEach((name) => {
      department.add(new Option(name, name));
    });
  }

  function populateCities() {
    const selected = department.value;
    city.innerHTML = `<option value="">${selected ? 'Seleccionar ciudad' : 'Primero elegí departamento'}</option>`;
    (cfg.departments[selected] || []).forEach((name) => city.add(new Option(name, name)));
    city.disabled = !selected;
    updateDeliveryConditions();
  }

  function updateDeliveryConditions() {
    const fast = isFastArea();
    const hasLocation = Boolean(department.value);
    const requiresContactConsent = hasLocation && !fast;
    const notice = $('#deliveryNotice');
    const shipping = $('#shippingSummary');
    const delivery = $('#deliverySummary');

    consentLabel.classList.toggle('hidden', !requiresContactConsent);
    consentCheckbox.required = requiresContactConsent;

    notice.classList.toggle('interior', hasLocation && !fast);
    if (!hasLocation) {
      notice.textContent = 'Asunción y Central: delivery gratis y pago al recibir. Para otras zonas coordinamos por WhatsApp.';
      shipping.textContent = 'Según ubicación';
      delivery.textContent = 'Según ubicación';
      $('#checkoutDelivery').textContent = `Asunción y Central: entrega el ${deliveryDay().toLowerCase()}`;
      return;
    }

    if (fast) {
      notice.textContent = `Delivery gratis y pago al recibir. Entrega el ${deliveryDay().toLowerCase()}.`;
      shipping.textContent = 'Gratis';
      delivery.textContent = deliveryDay();
      $('#checkoutDelivery').textContent = `Entrega el ${deliveryDay().toLowerCase()}`;
    } else {
      notice.textContent = 'Para esta zona confirmaremos disponibilidad, plazo, costo y forma de pago por WhatsApp antes del despacho.';
      shipping.textContent = 'A coordinar';
      delivery.textContent = 'A coordinar por WhatsApp';
      $('#checkoutDelivery').textContent = 'Plazo a coordinar por WhatsApp';
    }
  }

  function saveDraft() {
    const data = Object.fromEntries(new FormData(form));
    delete data.website;
    delete data.acepta_contacto;
    sessionStorage.setItem(draftKey, JSON.stringify(data));
  }

  function restoreDraft() {
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) || '{}');
      Object.entries(draft).forEach(([name, value]) => {
        const field = form.elements[name];
        if (!field) return;
        if (name === 'departamento') {
          field.value = value;
          populateCities();
        } else field.value = value;
      });
      if (draft.ciudad) city.value = draft.ciudad;
      updateDeliveryConditions();
    } catch (_) { /* Borrador inválido: se ignora. */ }
  }

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  function openCheckout(source) {
    lastFocused = document.activeElement;
    checkout.classList.remove('hidden');
    document.body.classList.add('modal-open');
    formError.textContent = '';
    updateDeliveryConditions();
    setTimeout(() => {
      department.focus();
      initMap().then(() => map?.invalidateSize()).catch(() => {
        setMapFeedback('error', 'No pudimos cargar el mapa', 'Revisá tu conexión. Igual podés completar el pedido con tu dirección escrita.', '!');
      });
    }, 50);
    window.StoreTracking?.track('AddToCart', { source });
    window.StoreTracking?.track('InitiateCheckout', { source });
    window.VisitorTracker?.track('begin_checkout', { source, revenue: cfg.price });
  }

  function closeCheckout() {
    checkout.classList.add('hidden');
    document.body.classList.remove('modal-open');
    lastFocused?.focus?.();
  }

  function closeConfirmation() {
    confirmation.classList.add('hidden');
    document.body.classList.remove('modal-open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function ensureLeaflet() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-leaflet-fallback]')) {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        css.dataset.leafletFallback = 'true';
        document.head.appendChild(css);
      }
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.onload = () => resolve(window.L);
      script.onerror = () => reject(new Error('No se pudo cargar Leaflet.'));
      document.head.appendChild(script);
    });
    return leafletPromise;
  }

  async function initMap() {
    if (map) return map;
    await ensureLeaflet();
    if (!window.L) throw new Error('Leaflet no está disponible.');
    map = L.map('map', { scrollWheelZoom: false }).setView([-25.2867, -57.3333], 9);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    map.on('click', (event) => setMapPoint(event.latlng.lat, event.latlng.lng, { source: 'mapa' }));
    const savedPoint = parseMapUrl($('#mapInput').value);
    if (savedPoint) setMapPoint(savedPoint.lat, savedPoint.lng, { source: 'guardada' });
    return map;
  }

  function setMapPoint(lat, lng, options = {}) {
    if (!map || !window.L) {
      setMapFeedback('error', 'No pudimos cargar el mapa', 'Revisá tu conexión e intentá nuevamente.', '!');
      return;
    }
    const point = [lat, lng];
    if (!marker) {
      marker = L.marker(point, { draggable: true }).addTo(map);
      marker.on('dragend', () => {
        const moved = marker.getLatLng();
        setMapPoint(moved.lat, moved.lng, { recenter: false, source: 'pin ajustado' });
      });
    } else marker.setLatLng(point);
    if (options.recenter !== false) map.setView(point, Math.max(map.getZoom(), options.zoom || 16));
    setMapValue(lat, lng, options.source || 'mapa');
  }

  function parseMapUrl(value) {
    const match = String(value || '').match(/(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)/);
    if (!match) return null;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }

  function setMapFeedback(state, title, help, icon) {
    const feedback = $('#mapFeedback');
    feedback.dataset.state = state;
    $('.map-feedback-icon', feedback).textContent = icon;
    $('#mapStatus').textContent = title;
    $('#mapHelp').textContent = help;
  }

  function setMapValue(lat, lng, source = 'mapa') {
    const url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
    $('#mapInput').value = url;
    $('#mapPreview').href = url;
    $('#mapCoordinates').textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    $('#mapResultCard').classList.remove('hidden');
    $('#mapOverlayHint').classList.add('hidden');
    setMapFeedback('success', 'Ubicación marcada correctamente', `La tomamos desde ${source}. Si hace falta, arrastrá el pin hasta tu casa.`, '✓');
    saveDraft();
    window.VisitorTracker?.track('share_location', { method: source });
  }

  function clearMapPoint() {
    if (map && marker) map.removeLayer(marker);
    marker = null;
    $('#mapInput').value = '';
    $('#mapResultCard').classList.add('hidden');
    $('#mapOverlayHint').classList.remove('hidden');
    setMapFeedback('empty', 'Todavía no marcaste la ubicación', 'Podés usar el GPS, buscar la dirección o tocar directamente el mapa.', 'i');
    saveDraft();
  }

  function useGeolocation() {
    const button = $('#geoButton');
    if (!navigator.geolocation) {
      setMapFeedback('error', 'Este navegador no permite usar el GPS', 'Buscá la dirección escrita o tocá directamente el mapa.', '!');
      return;
    }
    button.disabled = true;
    button.innerHTML = '<span aria-hidden="true">◎</span> Buscando tu ubicación…';
    setMapFeedback('searching', 'Buscando tu ubicación actual…', 'Aceptá el permiso del navegador para colocar el pin automáticamente.', '…');
    navigator.geolocation.getCurrentPosition((position) => {
      initMap().then(() => {
        setMapPoint(position.coords.latitude, position.coords.longitude, { source: 'GPS', zoom: 17 });
        button.disabled = false;
        button.innerHTML = '<span aria-hidden="true">✓</span> Ubicación encontrada';
      }).catch(() => {
        button.disabled = false;
        button.innerHTML = '<span aria-hidden="true">◎</span> Usar mi ubicación actual';
        setMapFeedback('error', 'No pudimos cargar el mapa', 'Revisá tu conexión o continuá con la dirección escrita.', '!');
      });
    }, (error) => {
      button.disabled = false;
      button.innerHTML = '<span aria-hidden="true">◎</span> Usar mi ubicación actual';
      const denied = error?.code === 1;
      setMapFeedback('error', denied ? 'No diste permiso para usar el GPS' : 'No pudimos obtener tu ubicación', 'Podés buscar la dirección escrita o tocar directamente el mapa.', '!');
    }, { enableHighAccuracy: true, timeout: 10000 });
  }

  async function searchWrittenAddress() {
    const button = $('#addressMapButton');
    const address = $('#addressInput').value.trim();
    if (address.length < 5) {
      setMapFeedback('error', 'Primero escribí una dirección más completa', 'Incluí calle, número de casa y zona antes de buscar.', '!');
      $('#addressInput').focus();
      return;
    }

    const parts = [address, city.value, department.value, 'Paraguay'].filter(Boolean);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=py&accept-language=es&q=${encodeURIComponent(parts.join(', '))}`;
    button.disabled = true;
    button.innerHTML = '<span aria-hidden="true">⌕</span> Buscando…';
    setMapFeedback('searching', 'Buscando la dirección en el mapa…', parts.join(', '), '…');
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'es' } });
      if (!response.ok) throw new Error(`Geocoding ${response.status}`);
      const results = await response.json();
      if (!results?.length) {
        setMapFeedback('error', 'No encontramos esa dirección', 'Probá agregando el barrio o marcá tu casa tocando el mapa.', '!');
        return;
      }
      const result = results[0];
      await initMap();
      setMapPoint(Number(result.lat), Number(result.lon), { source: 'dirección escrita', zoom: 17 });
      $('#mapHelp').textContent = `Encontramos: ${String(result.display_name || '').slice(0, 120)}. Ajustá el pin si hace falta.`;
    } catch (error) {
      console.warn('No se pudo buscar la dirección:', error);
      setMapFeedback('error', 'La búsqueda no está disponible ahora', 'Usá el GPS o tocá directamente el mapa para colocar el pin.', '!');
    } finally {
      button.disabled = false;
      button.innerHTML = '<span aria-hidden="true">⌕</span> Buscar dirección escrita';
    }
  }

  function fieldError(field, message) {
    field.classList.toggle('invalid', Boolean(message));
    const error = field.closest('label')?.querySelector('.field-error');
    if (error) error.textContent = message;
    return !message;
  }

  function validateForm() {
    let valid = true;
    const name = form.elements.nombre;
    const phone = form.elements.telefono;
    const address = form.elements.direccion;
    const neighborhood = form.elements.barrio;
    valid = fieldError(name, name.value.trim().length >= 3 ? '' : 'Ingresá tu nombre completo.') && valid;
    valid = fieldError(phone, /^595\d{8,9}$/.test(normalizePhone(phone.value)) ? '' : 'Ingresá un WhatsApp válido.') && valid;
    valid = fieldError(department, department.value ? '' : 'Elegí tu departamento.') && valid;
    valid = fieldError(city, city.value ? '' : 'Elegí tu ciudad.') && valid;
    valid = fieldError(address, address.value.trim().length >= 5 ? '' : 'Ingresá una dirección más completa.') && valid;
    valid = fieldError(neighborhood, neighborhood.value.trim().length >= 2 ? '' : 'Ingresá tu barrio.') && valid;
    const requiresContactConsent = Boolean(department.value) && !isFastArea();
    if (requiresContactConsent && !consentCheckbox.checked) {
      formError.textContent = 'Necesitamos tu autorización para contactarte y entregar el pedido.';
      valid = false;
    } else formError.textContent = '';
    return valid;
  }

  function orderFromForm() {
    const data = new FormData(form);
    const fast = isFastArea(data.get('departamento'), data.get('ciudad'));
    const orderId = generateOrderId();
    const eventId = window.StoreTracking?.eventId('Purchase') || `${orderId}_${Date.now()}`;
    return {
      id: orderId,
      producto: cfg.productName,
      sku: cfg.sku,
      precio: selectedOffer.price,
      cantidad: selectedOffer.quantity,
      subtotal: selectedOffer.price,
      nombre: String(data.get('nombre') || '').trim(),
      telefono: normalizePhone(data.get('telefono')),
      correo: 'No informado',
      ci: 'No informado',
      departamento: String(data.get('departamento') || ''),
      ciudad: String(data.get('ciudad') || ''),
      direccion: String(data.get('direccion') || '').trim(),
      barrio: String(data.get('barrio') || '').trim(),
      referencia: String(data.get('referencia') || '').trim(),
      ubicacion_maps: String(data.get('ubicacion_maps') || ''),
      metodo_pago: fast ? 'Pago al recibir' : 'A coordinar antes del despacho',
      entrega_estimada: fast ? deliveryDay() : 'A coordinar por WhatsApp',
      envio: fast ? 'Gratis' : 'A coordinar',
      estado: 'Pendiente de confirmación',
      origen: cfg.origin,
      landing_id: cfg.landingId,
      ganancia: 0,
      event_id: eventId,
      session_id: window.VisitorTracker?.getSessionId?.() || '',
      user_agent: navigator.userAgent,
      page_url: location.href,
      referrer: document.referrer,
      ...window.StoreTracking?.attribution,
      created_at: new Date().toISOString(),
    };
  }

  async function submitOrder(order) {
    const endpoint = `${cfg.supabaseUrl.replace(/\/$/, '')}/functions/v1/${cfg.submitOrderFunction}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.supabasePublishableKey,
        Authorization: `Bearer ${cfg.supabasePublishableKey}`,
      },
      body: JSON.stringify(order),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) throw new Error(payload.error || 'No pudimos registrar el pedido.');
    return payload;
  }

  function detailedWhatsapp(order) {
    let message = `Hola, quiero confirmar mi compra:\n\n` +
      `*PEDIDO ${order.id}*\n` +
      `Cliente: ${order.nombre}\n` +
      `WhatsApp: +${order.telefono}\n` +
      `Producto: ${order.producto}\n` +
      `Cantidad: ${order.cantidad} unidad\n` +
      `Total: ${formatGs(order.subtotal)}\n` +
      `Envío: ${order.envio}\n` +
      `Entrega: ${order.entrega_estimada}\n` +
      `Pago: ${order.metodo_pago}\n` +
      `Dirección: ${order.direccion}\n` +
      `Ciudad: ${order.ciudad} (${order.departamento})`;
    if (order.barrio) message += `\nBarrio: ${order.barrio}`;
    if (order.referencia) message += `\nReferencia: ${order.referencia}`;
    if (order.ubicacion_maps) message += `\nUbicación: ${order.ubicacion_maps}`;
    return `https://wa.me/${cfg.whatsapp}?text=${encodeURIComponent(message)}`;
  }

  function showConfirmation(order) {
    $('#confirmationId').textContent = order.id;
    $('#confirmationName').textContent = order.nombre;
    $('#confirmationDestination').textContent = `${order.ciudad} (${order.departamento})`;
    $('#confirmationDelivery').textContent = order.entrega_estimada;
    $('#confirmationAddress').textContent = order.direccion + (order.barrio ? ` · ${order.barrio}` : '');
    $('#confirmationTotal').textContent = formatGs(order.subtotal);
    $('#confirmationWhatsapp').href = detailedWhatsapp(order);
    checkout.classList.add('hidden');
    confirmation.classList.remove('hidden');
    $('#confirmationWhatsapp').focus();
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (form.elements.website.value) return;
    if (!validateForm()) {
      window.VisitorTracker?.track('form_error', { reason: 'validation' });
      form.querySelector('.invalid')?.focus();
      return;
    }

    const order = orderFromForm();
    submitButton.disabled = true;
    submitButton.innerHTML = '<span>Registrando pedido…</span><strong>Por favor esperá</strong>';
    formError.textContent = '';

    try {
      const result = await submitOrder(order);
      if (result.order) Object.assign(order, result.order);
      else if (result.orderId) order.id = result.orderId;
      sessionStorage.removeItem(draftKey);
      window.StoreTracking?.track('Lead', { order_id: order.id, event_id: order.event_id });
      window.StoreTracking?.track('Purchase', { order_id: order.id, event_id: order.event_id });
    window.VisitorTracker?.track('purchase', { orderId: order.id, revenue: selectedOffer.price, purchased: true });
      showConfirmation(order);
      form.reset();
      if (offerSelect) offerSelect.value = '1';
      updateOffer();
      populateCities();
    } catch (error) {
      console.error('Pedido no registrado:', error);
      formError.textContent = `${error.message} Tus datos siguen en el formulario; intentá nuevamente o escribinos por WhatsApp.`;
      window.VisitorTracker?.track('form_error', { reason: 'submit_failed' });
    } finally {
      submitButton.disabled = false;
    submitButton.innerHTML = `<span>Confirmar pedido</span><strong>${formatGs(selectedOffer.price)}</strong>`;
    }
  }

  function initReveal() {
    if (!('IntersectionObserver' in window)) return $$('.reveal').forEach((el) => el.classList.add('visible'));
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    }), { threshold: .09 });
    $$('.reveal').forEach((el) => observer.observe(el));
  }

  function initFaq() {
    $$('.faq details').forEach((detail) => detail.addEventListener('toggle', () => {
      if (!detail.open) return;
      $$('.faq details').forEach((other) => { if (other !== detail) other.open = false; });
    }));
  }

  function initGallery() {
    const main = $('#galleryMain');
    const purchase = $('.gallery-purchase');
    const thumbs = $$('[data-gallery-index]');
    const count = $('.gallery-count');
    if (!main || !purchase || !thumbs.length) return;

    const slides = [
      { src: 'assets/Hero1.webp', alt: 'Wild Tornado: destapá tus cañerías sin complicarte' },
      { src: 'assets/Hero2.webp', alt: 'Wild Tornado: comparación del flujo antes y después' },
      { src: 'assets/Hero3.webp', alt: 'Wild Tornado para los desagües del hogar' },
    ];
    let current = 0;
    let pointerStart = null;
    let suppressPurchase = false;

    function showSlide(index, source = 'control') {
      current = (index + slides.length) % slides.length;
      const slide = slides[current];
      purchase.classList.add('is-changing');
      main.src = slide.src;
      main.alt = slide.alt;
      count.textContent = `${current + 1} / ${slides.length}`;
      thumbs.forEach((thumb, thumbIndex) => {
        const active = thumbIndex === current;
        thumb.classList.toggle('active', active);
        thumb.setAttribute('aria-selected', String(active));
      });
      setTimeout(() => purchase.classList.remove('is-changing'), 120);
      window.VisitorTracker?.track('gallery_view', { slide: current + 1, source });
    }

    thumbs.forEach((thumb) => thumb.addEventListener('click', () => {
      showSlide(Number(thumb.dataset.galleryIndex), 'thumbnail');
    }));
    $('.gallery-prev')?.addEventListener('click', () => showSlide(current - 1, 'previous'));
    $('.gallery-next')?.addEventListener('click', () => showSlide(current + 1, 'next'));

    purchase.addEventListener('pointerdown', (event) => { pointerStart = event.clientX; });
    purchase.addEventListener('pointerup', (event) => {
      if (pointerStart === null) return;
      const distance = event.clientX - pointerStart;
      pointerStart = null;
      if (Math.abs(distance) < 45) return;
      suppressPurchase = true;
      showSlide(current + (distance < 0 ? 1 : -1), 'swipe');
      setTimeout(() => { suppressPurchase = false; }, 250);
    });
    purchase.addEventListener('pointercancel', () => { pointerStart = null; });
    purchase.addEventListener('click', (event) => {
      if (!suppressPurchase) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    });
  }

  function updateMetadata() {
    if (!cfg.canonicalUrl) return;
    const link = document.createElement('link');
    link.rel = 'canonical';
    link.href = cfg.canonicalUrl;
    document.head.appendChild(link);
    const schema = JSON.parse($('#productSchema').textContent);
    schema.url = cfg.canonicalUrl;
    schema.offers.url = cfg.canonicalUrl;
    $('#productSchema').textContent = JSON.stringify(schema);
  }

  initGallery();
  offerSelect?.addEventListener('change', updateOffer);
  updateOffer();
  $$('[data-open-checkout]').forEach((button, index) => button.addEventListener('click', () => openCheckout(`cta_${index + 1}`)));
  $$('[data-close-checkout]').forEach((button) => button.addEventListener('click', closeCheckout));
  $('[data-close-confirmation]').addEventListener('click', closeConfirmation);
  $('#confirmationWhatsapp').addEventListener('click', () => window.StoreTracking?.track('Contact', { method: 'whatsapp', placement: 'confirmation' }));
  department.addEventListener('change', () => {
    populateCities();
    if ($('#mapInput').value) clearMapPoint();
    saveDraft();
  });
  city.addEventListener('change', () => {
    updateDeliveryConditions();
    if ($('#mapInput').value) clearMapPoint();
    saveDraft();
  });
  $('#geoButton').addEventListener('click', useGeolocation);
  $('#addressMapButton').addEventListener('click', searchWrittenAddress);
  $('#clearMapButton').addEventListener('click', clearMapPoint);
  form.addEventListener('input', () => {
    saveDraft();
    if (!formStarted) {
      formStarted = true;
      window.VisitorTracker?.track('form_start');
    }
  });
  form.addEventListener('submit', onSubmit);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!confirmation.classList.contains('hidden')) closeConfirmation();
    else if (!checkout.classList.contains('hidden')) closeCheckout();
  });

  populateDepartments();
  restoreDraft();
  refreshWhatsappLinks();
  updateStaticDeliveryDay();
  updateDeliveryConditions();
  initReveal();
  initFaq();
  updateMetadata();
})();
