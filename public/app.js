// DUOVEL Telegram Mini App — vanilla JS SPA
const tg = window.Telegram?.WebApp;
const inTelegram = !!(tg && tg.initData);
const $view = document.getElementById('view');
const $tabbar = document.getElementById('tabbar');
const DEFAULT_CENTER = [41.3111, 69.2797];

const state = { me: null, categories: [], botUsername: '', features: {}, loc: null, locSent: false, googleFailed: false,
  filters: { sort: 'rating', open: false, parking: false, free: false } };

// Ekrandan chiqilganda tozalanadigan narsalar (taymerlar va h.k.)
let cleanups = [];
const onLeave = (fn) => cleanups.push(fn);
const every = (ms, fn) => { const t = setInterval(fn, ms); onLeave(() => clearInterval(t)); };

// ---------------- utils ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CAT_COLORS = { taxi: '#f5b700', restaurant: '#f97316', hotel: '#6366f1', game: '#a855f7', hospital: '#ef4444', market: '#14b8a6', park: '#22c55e', bank: '#2563eb' };
const catOf = (id) => state.categories.find((c) => c.id === id) || { id, name: id, icon: '📍' };
const catStyle = (id) => { const c = CAT_COLORS[id] || '#12b76a'; return `--c:${c};--c-soft:color-mix(in srgb, ${c} 16%, var(--card))`; };
const stars = (r) => { const n = Math.round(r); return `<span class="stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`; };
const hours = (p) => (p.is_24h ? '24/7' : `${p.open_time} – ${p.close_time}`);
const telHref = (p) => 'tel:' + String(p).replace(/[^\d+]/g, '');
const haptic = (t = 'light') => { try { tg?.HapticFeedback?.impactOccurred(t); } catch {} };
const fmtDate = (s) => { const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
const fmtKm = (km) => (km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`);
const initial = (s) => esc((String(s || '?').trim()[0] || '?').toUpperCase());
function distKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const placeKm = (p) => (state.loc && p.lat != null ? distKm(state.loc.lat, state.loc.lng, p.lat, p.lng) : null);

const I = {
  back: '<path d="M15 18l-6-6 6-6"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>', route: '<path d="M3 11 21 3l-8 18-2-8z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  map: '<path d="M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7z"/><path d="M9 4v13M15 7v13"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
const icon = (n, s = 22) => `<svg class="i" viewBox="0 0 24 24" style="width:${s}px;height:${s}px">${I[n]}</svg>`;

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (inTelegram) headers['X-Telegram-Init-Data'] = tg.initData;
  else if (localStorage.devUser) headers['X-Dev-User'] = localStorage.devUser;
  const res = await fetch('/api' + path, { ...opts, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Xato (${res.status})`);
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2400);
}
const alertBox = (msg) => new Promise((r) => (tg?.showAlert && inTelegram ? tg.showAlert(msg, r) : (alert(msg), r())));
const confirmBox = (msg) => new Promise((r) => (tg?.showConfirm && inTelegram ? tg.showConfirm(msg, r) : r(confirm(msg))));
const go = (hash) => { location.hash = hash; };
const openLink = (url) => (inTelegram ? tg.openLink(url) : window.open(url, '_blank'));

function sheet(html, onMount) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-bg"><div class="sheet"><div class="grab"></div><button class="sheet-close" id="shclose">${icon('x', 20)}</button>${html}</div></div>`;
  const bg = root.firstElementChild;
  const close = () => { root.innerHTML = ''; };
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  bg.querySelector('#shclose').onclick = close;
  onMount?.(bg.firstElementChild, close);
  return close;
}

// ---------------- joylashuv ----------------
function rememberLoc(lat, lng) {
  state.loc = { lat, lng };
  if (!state.locSent) { state.locSent = true; api('/me/location', { method: 'POST', body: state.loc }).catch(() => { state.locSent = false; }); }
  return state.loc;
}
function getLocation() {
  return new Promise((resolve) => {
    if (state.loc) return resolve(state.loc);
    const lm = tg?.LocationManager;
    const browserGeo = () => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition((p) => resolve(rememberLoc(p.coords.latitude, p.coords.longitude)), () => resolve(null), { timeout: 9000, enableHighAccuracy: true });
    };
    if (inTelegram && lm && tg.isVersionAtLeast?.('8.0')) {
      lm.init(() => {
        if (!lm.isLocationAvailable) return browserGeo();
        lm.getLocation((l) => resolve(l ? rememberLoc(l.latitude, l.longitude) : null));
      });
    } else browserGeo();
  });
}
/** Ruxsat avval berilganmi (so'ramasdan) */
function locGranted() {
  return new Promise((resolve) => {
    const lm = tg?.LocationManager;
    if (inTelegram && lm && tg.isVersionAtLeast?.('8.0')) return lm.init(() => resolve(!!lm.isAccessGranted));
    if (navigator.permissions) navigator.permissions.query({ name: 'geolocation' }).then((p) => resolve(p.state === 'granted'), () => resolve(false));
    else resolve(false);
  });
}

function resizeImage(file, max = 1280, q = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', q));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------- xarita: Google Maps (kalit bo'lsa) yoki OpenStreetMap (Leaflet) ----------------
const Maps = { provider: null, ready: null };
const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
const loadCss = (href) => { if (!document.querySelector(`link[href="${href}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); } };

const fail = (name) => { state[name] = true; Maps.ready = null; Maps.provider = null; };
function mapsReady() {
  if (Maps.ready) return Maps.ready;
  const g = state.features.maps;
  if (g?.yandex_key && !state.yandexFailed) {
    Maps.provider = 'yandex';
    Maps.ready = loadScript(`https://api-maps.yandex.ru/2.1/?apikey=${encodeURIComponent(g.yandex_key)}&lang=ru_RU`)
      .then(() => new Promise((res, rej) => { ymaps.ready(res, rej); setTimeout(() => rej(new Error('timeout')), 12000); }))
      .catch(() => { fail('yandexFailed'); return mapsReady(); });
  } else if (g?.google_key && !state.googleFailed) {
    Maps.provider = 'google';
    Maps.ready = new Promise((res, rej) => {
      window.__gmReady = res;
      window.gm_authFailure = () => { fail('googleFailed'); toast("Google xarita kaliti ishlamadi — OpenStreetMap ko'rsatilmoqda"); route(); };
      loadScript(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(g.google_key)}&v=weekly&libraries=marker&loading=async&callback=__gmReady&language=uz&region=UZ`).catch(rej);
      setTimeout(() => rej(new Error('timeout')), 12000);
    }).catch(() => { fail('googleFailed'); return mapsReady(); });
  } else {
    Maps.provider = 'leaflet';
    loadCss('https://unpkg.com/leaflet@1.9.4/dist/leaflet.css');
    Maps.ready = window.L ? Promise.resolve() : loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
  }
  return Maps.ready;
}
const providerName = () => ({ yandex: 'Yandex Maps', google: 'Google Maps' }[Maps.provider] || 'OpenStreetMap');

/** Manzil qidiruvi (OpenStreetMap Nominatim) — xarita kalitida geokoder yoqilmagan bo'lsa ham ishlaydi */
async function nominatim(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=uz&accept-language=uz&q=${encodeURIComponent(q)}`).then((x) => x.json()).catch(() => []);
  return r[0] ? { lat: Number(r[0].lat), lng: Number(r[0].lon), name: r[0].display_name } : null;
}

function pinEl(category, sel = false) {
  const w = document.createElement('div');
  w.style.cssText = 'width:40px;height:50px;display:flex;justify-content:center';
  w.innerHTML = `<div class="pin${sel ? ' sel' : ''}" style="--c:${CAT_COLORS[category] || '#12b76a'}"><span>${catOf(category).icon}</span></div>`;
  return w;
}
function meEl() { const d = document.createElement('div'); d.className = 'me-dot'; return d; }

/** Ikki provayder uchun bir xil interfeys */
async function createMap(el, o = {}) {
  await mapsReady();
  const center = o.center || DEFAULT_CENTER, zoom = o.zoom ?? 13, interactive = o.interactive !== false;
  const make = { yandex: yandexMap, google: googleMap }[Maps.provider] || leafletMap;
  return make(el, center, zoom, interactive, o);
}

function googleMap(el, [lat, lng], zoom, interactive, o) {
  const g = google.maps;
  const dark = document.documentElement.dataset.theme === 'dark';
  const map = new g.Map(el, {
    center: { lat, lng }, zoom, mapId: state.features.maps.map_id || 'DEMO_MAP_ID', disableDefaultUI: true, clickableIcons: false,
    gestureHandling: interactive ? 'greedy' : 'none', keyboardShortcuts: false,
    ...(g.ColorScheme ? { colorScheme: dark ? g.ColorScheme.DARK : g.ColorScheme.LIGHT } : {}),
  });
  const mk = (pos, content, onClick) => { const m = new g.marker.AdvancedMarkerElement({ map, position: pos, content }); if (onClick) m.addListener('click', onClick); return m; };
  let markers = [], me = null, pick = null;
  if (o.onClick) map.addListener('click', (e) => o.onClick(e.latLng.lat(), e.latLng.lng()));
  return {
    setPlaces(list, onSelect) {
      markers.forEach((m) => { m.map = null; });
      markers = list.filter((p) => p.lat != null).map((p) => { const c = pinEl(p.category); const m = mk({ lat: p.lat, lng: p.lng }, c, () => onSelect?.(p)); m.__id = p.id; m.__el = c; return m; });
    },
    select(id) { markers.forEach((m) => { m.__el.firstElementChild.classList.toggle('sel', m.__id === id); m.zIndex = m.__id === id ? 999 : null; }); },
    fit(list) {
      const pts = list.filter((p) => p.lat != null); if (!pts.length) return;
      if (pts.length === 1) { map.setCenter({ lat: pts[0].lat, lng: pts[0].lng }); map.setZoom(15); return; }
      const b = new g.LatLngBounds(); pts.forEach((p) => b.extend({ lat: p.lat, lng: p.lng })); map.fitBounds(b, 70);
    },
    go(la, ln, z = 16) { map.panTo({ lat: la, lng: ln }); map.setZoom(z); },
    me(la, ln) { if (me) me.map = null; me = mk({ lat: la, lng: ln }, meEl()); },
    pin(la, ln, cat) { if (pick) pick.map = null; pick = mk({ lat: la, lng: ln }, pinEl(cat || 'restaurant')); },
    async geocode(q) {
      const r = await new g.Geocoder().geocode({ address: q, region: 'UZ' });
      const x = r.results?.[0];
      return x ? { lat: x.geometry.location.lat(), lng: x.geometry.location.lng(), name: x.formatted_address } : null;
    },
  };
}

function yandexMap(el, [lat, lng], zoom, interactive, o) {
  const map = new ymaps.Map(el, { center: [lat, lng], zoom, controls: [] }, { suppressMapOpenBlock: true, yandexMapDisablePoiInteractivity: true });
  if (!interactive) map.behaviors.disable(['drag', 'scrollZoom', 'dblClickZoom', 'multiTouch', 'rightMouseButtonMagnifier']);
  // Markerlar — o'zimizning HTML pin (nuqta pinning uchida)
  const PinLayout = ymaps.templateLayoutFactory.createClass('<div style="position:absolute;left:-20px;top:-48px">{{ properties.html|raw }}</div>');
  const MeLayout = ymaps.templateLayoutFactory.createClass('<div style="position:absolute;left:-9px;top:-9px"><div class="me-dot"></div></div>');
  const pinOpts = { iconLayout: PinLayout, iconShape: { type: 'Rectangle', coordinates: [[-20, -48], [20, 0]] } };
  const coll = new ymaps.GeoObjectCollection();
  map.geoObjects.add(coll);
  let marks = [], me = null, pick = null;
  if (o.onClick) map.events.add('click', (e) => { const c = e.get('coords'); o.onClick(c[0], c[1]); });
  return {
    setPlaces(list, onSelect) {
      coll.removeAll();
      marks = list.filter((p) => p.lat != null).map((p) => {
        const pm = new ymaps.Placemark([p.lat, p.lng], { html: pinEl(p.category).outerHTML }, pinOpts);
        pm.events.add('click', () => onSelect?.(p)); pm.__p = p; coll.add(pm); return pm;
      });
    },
    select(id) { marks.forEach((pm) => { pm.properties.set('html', pinEl(pm.__p.category, pm.__p.id === id).outerHTML); pm.options.set('zIndex', pm.__p.id === id ? 1000 : 0); }); },
    fit(list) {
      const pts = list.filter((p) => p.lat != null); if (!pts.length) return;
      if (pts.length === 1) { map.setCenter([pts[0].lat, pts[0].lng], 15); return; }
      const la = pts.map((p) => p.lat), ln = pts.map((p) => p.lng);
      map.setBounds([[Math.min(...la), Math.min(...ln)], [Math.max(...la), Math.max(...ln)]], { checkZoomRange: true, zoomMargin: 60 });
    },
    go(la, ln, z = 16) { map.setCenter([la, ln], z, { duration: 250 }); },
    me(la, ln) { if (me) map.geoObjects.remove(me); me = new ymaps.Placemark([la, ln], {}, { iconLayout: MeLayout }); map.geoObjects.add(me); },
    pin(la, ln, cat) {
      if (pick) map.geoObjects.remove(pick);
      pick = new ymaps.Placemark([la, ln], { html: pinEl(cat || 'restaurant').outerHTML }, pinOpts); map.geoObjects.add(pick);
    },
    async geocode(q) {
      try {
        const r = await ymaps.geocode(q, { results: 1 }); const g = r.geoObjects.get(0);
        if (g) { const [a, b] = g.geometry.getCoordinates(); return { lat: a, lng: b, name: g.getAddressLine() }; }
      } catch {}
      return nominatim(q);
    },
  };
}

function leafletMap(el, [lat, lng], zoom, interactive, o) {
  const map = L.map(el, { zoomControl: false, dragging: interactive, scrollWheelZoom: interactive, touchZoom: interactive, doubleClickZoom: interactive, boxZoom: false, keyboard: false })
    .setView([lat, lng], zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  setTimeout(() => map.invalidateSize(), 150);
  const pinIcon = (cat) => L.divIcon({ html: pinEl(cat), className: '', iconSize: [40, 50], iconAnchor: [20, 48] });
  const layer = L.layerGroup().addTo(map);
  let markers = [], me = null, pick = null;
  if (o.onClick) map.on('click', (e) => o.onClick(e.latlng.lat, e.latlng.lng));
  return {
    setPlaces(list, onSelect) {
      layer.clearLayers();
      markers = list.filter((p) => p.lat != null).map((p) => { const m = L.marker([p.lat, p.lng], { icon: pinIcon(p.category) }).addTo(layer); m.on('click', () => onSelect?.(p)); m.__id = p.id; return m; });
    },
    select(id) { markers.forEach((m) => { m.getElement()?.querySelector('.pin')?.classList.toggle('sel', m.__id === id); m.setZIndexOffset(m.__id === id ? 1000 : 0); }); },
    fit(list) {
      const pts = list.filter((p) => p.lat != null).map((p) => [p.lat, p.lng]); if (!pts.length) return;
      pts.length === 1 ? map.setView(pts[0], 15) : map.fitBounds(pts, { padding: [60, 60], maxZoom: 15 });
    },
    go(la, ln, z = 16) { map.setView([la, ln], z); },
    me(la, ln) { me?.remove(); me = L.marker([la, ln], { icon: L.divIcon({ html: meEl(), className: '', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map); },
    pin(la, ln, cat) { pick?.remove(); pick = L.marker([la, ln], { icon: pinIcon(cat || 'restaurant') }).addTo(map); },
    geocode: nominatim,
  };
}

// ---------------- komponentlar ----------------
function placeCard(p) {
  const img = p.images?.[0]; const km = p.distance_km ?? placeKm(p);
  return `<a class="pcard" href="#/place/${p.id}">
    <div class="thumb" style="${catStyle(p.category)};background:var(--c-soft)">${img ? `<img src="${esc(img)}" loading="lazy" alt="">` : catOf(p.category).icon}</div>
    <div class="body">
      <div class="name">${esc(p.name)}</div>
      <div class="meta"><span class="rate">${p.rating || '—'}</span> · ${p.reviews_count} izoh${km != null ? ` · ${fmtKm(km)}` : ''}</div>
      <div class="meta">${catOf(p.category).icon} ${esc(catOf(p.category).name)} · 🕒 ${hours(p)}</div>
      <div class="badges">
        <span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Ochiq' : 'Yopiq'}</span>
        ${p.parking ? '<span class="badge">🅿️ Parkovka</span>' : ''}
        ${p.free_seats != null ? `<span class="badge ${p.free_seats > 0 ? 'blue' : 'closed'}">${p.free_seats > 0 ? `Bo'sh: ${p.free_seats}` : "Bo'sh joy yo'q"}</span>` : ''}
        ${p.bookable ? '<span class="badge blue">Bron</span>' : ''}
      </div>
    </div></a>`;
}
function tileCard(p, cls = '') {
  const img = p.images?.[0]; const km = p.distance_km ?? placeKm(p);
  return `<a class="tcard ${cls}" href="#/place/${p.id}">
    <div class="ph" style="${catStyle(p.category)};background:var(--c-soft)">${img ? `<img src="${esc(img)}" loading="lazy" alt="">` : catOf(p.category).icon}
      <span class="tag badge dark">${km != null ? '📍 ' + fmtKm(km) : catOf(p.category).icon + ' ' + esc(catOf(p.category).name)}</span></div>
    <div class="bd"><div class="nm">${esc(p.name)}</div>
      <div class="mt"><span class="rate">${p.rating || '—'}</span> · <span style="color:${p.open_now ? 'var(--brand)' : 'var(--danger)'};font-weight:800">${p.open_now ? 'Ochiq' : 'Yopiq'}</span> · ${hours(p)}</div></div></a>`;
}
const emptyBox = (big, text, extra = '') => `<div class="empty"><div class="big">${big}</div><div>${text}</div>${extra}</div>`;
const backBtn = () => (inTelegram ? '' : `<button class="icon-btn" onclick="history.length>1?history.back():location.hash='#/'">${icon('back', 20)}</button>`);
const topbar = (title, right = '') => `<div class="topbar">${backBtn()}<h1>${esc(title)}</h1>${right}</div>`;

// ---------------- Asosiy ----------------
async function screenHome() {
  const [featured, rec] = await Promise.all([api('/featured'), api('/recommended')]);
  const first = esc((state.me.first_name || state.me.full_name || '').split(' ')[0]);
  $view.innerHTML = `<div class="fade-in">
    <section class="hero">
      <div class="hero-top"><div class="logo-chip"><img src="/img/logo.png" alt="DUOVEL"></div><button class="loc-chip" id="locchip">📍 <span>Joylashuv</span></button></div>
      <h1>Salom, ${first}! 👋</h1><p>Bugun qayerga boramiz?</p>
    </section>
    <a class="search-pill" href="#/map?s=1">${icon('search')} Joy, toifa yoki manzil qidiring<span class="go">${icon('map', 20)}</span></a>
    <div class="section"><div class="cats">${state.categories.map((c) => `<a class="cat" href="#/category/${c.id}" style="${catStyle(c.id)}"><span class="ico">${c.icon}</span>${esc(c.name)}</a>`).join('')}</div></div>
    <div class="section" id="near"></div>
    ${featured.length ? `<div class="section"><div class="section-title"><h2>🔥 Mashhur joylar</h2><a href="#/search">Barchasi</a></div>
      <div class="hscroll">${featured.map((p) => tileCard(p)).join('')}</div></div>` : ''}
    <div class="section"><a class="map-cta" href="#/map"><span class="big">🗺️</span><div><b>Xaritada qidirish</b><span>Barcha joylar xaritada — yaqinini toping</span></div></a></div>
    <div class="section"><div class="section-title"><h2>⭐ Tavsiya etiladi</h2><a href="#/search">Barchasi</a></div>
      <div class="list">${rec.map(placeCard).join('')}</div></div></div>`;

  const near = $view.querySelector('#near');
  const showNear = async () => {
    const loc = await getLocation();
    if (!loc) { near.innerHTML = ''; toast("Joylashuvni aniqlab bo'lmadi"); return; }
    $view.querySelector('#locchip span').textContent = 'Yaqin atrofda';
    const rows = (await api(`/places?sort=distance&lat=${loc.lat}&lng=${loc.lng}`)).filter((p) => p.distance_km != null).slice(0, 8);
    if (!document.body.contains(near)) return;
    near.innerHTML = rows.length ? `<div class="section-title"><h2>📍 Sizga yaqin</h2><a href="#/search?sort=distance">Barchasi</a></div>
      <div class="hscroll">${rows.map((p) => tileCard(p, 'mini')).join('')}</div>` : '';
  };
  const ask = () => {
    near.innerHTML = `<div class="near-empty"><span style="font-size:30px">📍</span><div class="t"><b>Yaqin joylarni ko'rish</b>Joylashuvingizni yoqing — yaqinida yangi joy ochilsa xabar beramiz.</div>
      <button class="btn primary small" id="locbtn">Yoqish</button></div>`;
    near.querySelector('#locbtn').onclick = () => { haptic(); showNear(); };
  };
  $view.querySelector('#locchip').onclick = () => { haptic(); showNear(); };
  if (state.loc || (await locGranted())) showNear(); else ask();
}

// ---------------- ro'yxat (toifa / qidiruv) ----------------
async function screenList({ category, q = '', sort }) {
  const cat = category ? catOf(category) : null;
  const f = state.filters; if (sort) f.sort = sort;
  $view.innerHTML = `
    ${topbar(cat ? `${cat.icon} ${cat.name}` : 'Barcha joylar', `<a class="icon-btn" href="#/map${category ? '?c=' + category : ''}">${icon('map', 20)}</a>`)}
    <div style="padding:0 16px 6px"><form class="search" id="sf">${icon('search', 20)}<input id="q" value="${esc(q)}" placeholder="Joy nomini qidirish" enterkeyhint="search"></form></div>
    <div class="chips">
      <span class="chip"><select id="sort"><option value="rating">⭐ Reyting</option><option value="distance">📍 Yaqinlik</option><option value="name">🔤 Nomi</option><option value="new">🆕 Yangi</option></select></span>
      <button class="chip ${f.open ? 'on' : ''}" data-f="open">🟢 Hozir ochiq</button>
      <button class="chip ${f.parking ? 'on' : ''}" data-f="parking">🅿️ Parkovka</button>
      <button class="chip ${f.free ? 'on' : ''}" data-f="free">🪑 Bo'sh joy</button>
    </div>
    ${cat ? '' : `<div class="chips">${state.categories.map((c) => `<a class="chip" href="#/category/${c.id}">${c.icon} ${esc(c.name)}</a>`).join('')}</div>`}
    <div class="section" style="margin-top:12px"><div class="list" id="list"><div class="skel" style="height:116px"></div><div class="skel" style="height:116px"></div></div></div>`;
  const sortSel = $view.querySelector('#sort'); sortSel.value = f.sort;
  const load = async () => {
    const params = new URLSearchParams({ sort: f.sort });
    if (category) params.set('category', category);
    const qv = $view.querySelector('#q').value.trim(); if (qv) params.set('q', qv);
    if (f.open) params.set('open', '1'); if (f.parking) params.set('parking', '1'); if (f.free) params.set('free', '1');
    if (f.sort === 'distance' || state.loc) {
      const loc = await getLocation();
      if (loc) { params.set('lat', loc.lat); params.set('lng', loc.lng); } else if (f.sort === 'distance') toast("Joylashuvni aniqlab bo'lmadi");
    }
    const rows = await api('/places?' + params);
    const list = $view.querySelector('#list'); if (!list) return;
    list.innerHTML = rows.length ? rows.map(placeCard).join('') : emptyBox('🔍', "Hech narsa topilmadi. Filtrlarni o'zgartirib ko'ring.");
  };
  sortSel.onchange = () => { f.sort = sortSel.value; load(); };
  $view.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { f[b.dataset.f] = !f[b.dataset.f]; b.classList.toggle('on'); haptic(); load(); }; });
  $view.querySelector('#sf').addEventListener('submit', (e) => { e.preventDefault(); $view.querySelector('#q').blur(); load(); });
  let t; $view.querySelector('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 350); });
  await load();
}

// ---------------- Xarita + qidiruv ----------------
async function screenMap(params) {
  let cat = params.get('c') || '';
  const focus = Number(params.get('focus')) || null;
  $view.innerHTML = `<div class="mapwrap"><div class="map" id="map"></div></div>
    <div class="map-top">
      <form class="search" id="sf">${icon('search', 20)}<input id="q" placeholder="Joy, toifa yoki manzil…" autocomplete="off" enterkeyhint="search"><button type="button" class="clear hidden" id="qc">${icon('x', 18)}</button></form>
      <div class="results hidden" id="res"></div>
      <div class="chips" id="chips"><button class="chip ${cat ? '' : 'on'}" data-c="">Barchasi</button>${state.categories.map((c) => `<button class="chip ${cat === c.id ? 'on' : ''}" data-c="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div>
    </div>
    <div class="map-fabs" id="fabs"><button class="fab" id="listbtn" title="Ro'yxat">${icon('list')}</button><button class="fab" id="mebtn" title="Mening joylashuvim">${icon('locate')}</button></div>
    <div id="mcard"></div>`;
  const [all, m] = await Promise.all([api('/places'), createMap($view.querySelector('#map'))]);
  if (!document.body.contains($view.querySelector('#map'))) return;
  const $q = $view.querySelector('#q'), $res = $view.querySelector('#res'), $card = $view.querySelector('#mcard'), $fabs = $view.querySelector('#fabs');
  const visible = () => all.filter((p) => !cat || p.category === cat);
  const draw = (fit = true) => { const v = visible(); m.setPlaces(v, select); if (fit) m.fit(v); };

  function closeCard() { $card.innerHTML = ''; $fabs.classList.remove('up'); m.select(null); }
  function select(p, pan = false) {
    haptic(); m.select(p.id); if (pan) m.go(p.lat, p.lng, 16);
    const km = placeKm(p); const img = p.images?.[0];
    $card.innerHTML = `<div class="map-card">
      <button class="x" id="cx">${icon('x', 18)}</button>
      <a class="thumb" href="#/place/${p.id}" style="${catStyle(p.category)};background:var(--c-soft)">${img ? `<img src="${esc(img)}" alt="">` : catOf(p.category).icon}</a>
      <div class="body"><a class="name" href="#/place/${p.id}">${esc(p.name)}</a>
        <div class="meta"><span class="rate">${p.rating || '—'}</span> · <span style="color:${p.open_now ? 'var(--brand)' : 'var(--danger)'};font-weight:800">${p.open_now ? 'Ochiq' : 'Yopiq'}</span> · ${hours(p)}</div>
        <div class="meta">${catOf(p.category).icon} ${esc(catOf(p.category).name)}${km != null ? ' · ' + fmtKm(km) : ''}</div>
        <div class="row"><a class="btn primary small" href="#/place/${p.id}" style="flex:1">Batafsil</a><button class="btn ghost small" id="cr">${icon('route', 18)}</button></div></div></div>`;
    $fabs.classList.add('up');
    $card.querySelector('#cx').onclick = closeCard;
    $card.querySelector('#cr').onclick = () => openLink(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`);
  }

  // qidiruv: joylar bo'yicha darhol, manzil bo'yicha — geokoder (Google / OpenStreetMap)
  const norm = (s) => String(s || '').toLowerCase();
  const renderResults = () => {
    const q = norm($q.value.trim());
    $view.querySelector('#qc').classList.toggle('hidden', !q);
    if (!q) { $res.classList.add('hidden'); return; }
    const hits = all.filter((p) => [p.name, p.address, p.description, catOf(p.category).name].some((x) => norm(x).includes(q)))
      .map((p) => ({ p, km: placeKm(p) })).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9)).slice(0, 8);
    $res.innerHTML = hits.map(({ p, km }) => `<button data-id="${p.id}"><span class="ic" style="${catStyle(p.category)};background:var(--c-soft)">${catOf(p.category).icon}</span>
        <span class="tx"><b>${esc(p.name)}</b><span class="meta">${esc(catOf(p.category).name)}${p.address ? ' · ' + esc(p.address) : ''}</span></span>${km != null ? `<span class="meta">${fmtKm(km)}</span>` : ''}</button>`).join('')
      + (q.length >= 3 ? `<button data-geo="1"><span class="ic">🔎</span><span class="tx"><b>«${esc($q.value.trim())}» manzilini topish</b><span class="meta">${providerName()} orqali</span></span></button>` : '')
      || '<div class="note">Hech narsa topilmadi</div>';
    $res.classList.remove('hidden');
    $res.querySelectorAll('[data-id]').forEach((b) => { b.onclick = () => { const p = all.find((x) => x.id === Number(b.dataset.id)); $res.classList.add('hidden'); $q.blur();
      if (cat && p.category !== cat) { cat = ''; setChip(''); draw(false); } select(p, true); }; });
    $res.querySelector('[data-geo]')?.addEventListener('click', geo);
  };
  async function geo() {
    const q = $q.value.trim(); if (!q) return;
    $res.innerHTML = '<div class="note">Qidirilmoqda…</div>';
    try {
      const r = await m.geocode(q.match(/toshkent|tashkent|uzbek/i) ? q : `${q}, Toshkent`);
      if (!r) { $res.innerHTML = '<div class="note">Manzil topilmadi</div>'; return; }
      $res.classList.add('hidden'); $q.blur(); closeCard();
      m.pin(r.lat, r.lng, 'restaurant'); m.go(r.lat, r.lng, 15);
      toast(r.name.split(',').slice(0, 2).join(','));
    } catch { $res.innerHTML = '<div class="note">Manzilni qidirib bo\'lmadi</div>'; }
  }
  let t; $q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(renderResults, 120); });
  $q.addEventListener('focus', () => { if ($q.value) renderResults(); });
  $view.querySelector('#qc').onclick = () => { $q.value = ''; renderResults(); $q.focus(); };
  $view.querySelector('#sf').onsubmit = (e) => { e.preventDefault(); const first = $res.querySelector('[data-id]'); first ? first.click() : geo(); };
  $view.querySelector('#map').addEventListener('pointerdown', () => { $res.classList.add('hidden'); $q.blur(); });

  const setChip = (c) => $view.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x.dataset.c === c));
  $view.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { cat = b.dataset.c; setChip(cat); haptic(); closeCard(); draw(); }; });

  $view.querySelector('#mebtn').onclick = async () => {
    state.loc = null; // har doim yangi GPS so'rovini yuborish
    const l = await getLocation(); if (!l) return toast("Joylashuvni aniqlab bo'lmadi");
    m.me(l.lat, l.lng); m.go(l.lat, l.lng, 15);
  };
  $view.querySelector('#listbtn').onclick = () => {
    const v = visible().map((p) => ({ ...p, distance_km: placeKm(p) })).sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9) || b.rating - a.rating);
    sheet(`<h3>${cat ? catOf(cat).icon + ' ' + esc(catOf(cat).name) : 'Barcha joylar'} <span class="meta">(${v.length})</span></h3>
      <div class="section" style="margin-top:8px"><div class="list">${v.map(placeCard).join('') || emptyBox('📭', "Bu toifada joy yo'q")}</div></div>`, (el, close) => el.querySelectorAll('a').forEach((a) => a.addEventListener('click', close)));
  };

  draw(!focus);
  if (state.loc) m.me(state.loc.lat, state.loc.lng);
  if (focus) { const p = all.find((x) => x.id === focus); if (p) select(p, true); }
  if (params.get('s')) setTimeout(() => $q.focus(), 300);
}

// ---------------- Joy sahifasi ----------------
async function screenPlace(id) {
  const p = await api(`/places/${id}`);
  const km = placeKm(p);
  const share = state.botUsername ? `https://t.me/${state.botUsername}?start=place_${p.id}` : location.href;
  const rows = [
    ['🕒', 'Ish vaqti', `${hours(p)} <span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Ochiq' : 'Yopiq'}</span>`],
    p.address && ['📌', 'Manzil', esc(p.address) + (km != null ? ` <span class="meta">· ${fmtKm(km)}</span>` : '')],
    p.phone && ['📞', 'Telefon', `<a href="${telHref(p.phone)}" style="color:var(--accent)">${esc(p.phone)}</a>`],
    p.price && ['💰', 'Narxi', esc(p.price)],
    ['🅿️', 'Parkovka', p.parking ? 'Bor' : "Yo'q"],
    p.free_seats != null && ['🪑', "Bo'sh joylar", p.free_seats > 0 ? `${p.free_seats} ta bo'sh` : "Bo'sh joy yo'q"],
    p.extra && ['ℹ️', "Qo'shimcha", esc(p.extra)],
  ].filter(Boolean);
  $view.innerHTML = `<div class="fade-in">
    <div style="position:relative">
      ${p.images.length ? `<div class="gallery" id="gal"><div class="track">${p.images.map((u) => `<img src="${esc(u)}" alt="">`).join('')}</div><div class="shade"></div>
        ${p.images.length > 1 ? `<div class="dots">${p.images.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}</div>`
        : `<div class="noimg" style="${catStyle(p.category)}">${catOf(p.category).icon}</div>`}
      <div class="float-top">${inTelegram ? '<span></span>' : `<button class="icon-btn" onclick="history.length>1?history.back():location.hash='#/'">${icon('back', 20)}</button>`}<button class="icon-btn" id="share2">${icon('share', 19)}</button></div>
    </div>
    <div class="detail">
      <div class="catline">${catOf(p.category).icon} ${esc(catOf(p.category).name)}</div>
      <h1>${esc(p.name)}</h1>
      <div class="sub"><span class="rate">${p.rating || '—'}</span><span>(${p.reviews_count} izoh)</span><span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Hozir ochiq' : 'Yopiq'}</span>${km != null ? `<span>📍 ${fmtKm(km)}</span>` : ''}</div>
      <div class="actions">
        ${p.phone ? `<a class="act" href="${telHref(p.phone)}">${icon('phone')}Qo'ng'iroq</a>` : `<span class="act" style="opacity:.45">${icon('phone')}Qo'ng'iroq</span>`}
        <button class="act" id="route">${icon('route')}Yo'nalish</button>
        <a class="act" href="#/map?focus=${p.id}">${icon('map')}Xaritada</a>
        <button class="act" id="share">${icon('share')}Ulashish</button>
      </div>
      ${p.description ? `<div class="card"><h3>Joy haqida</h3><p class="desc">${esc(p.description)}</p></div>` : ''}
      <div class="card">${rows.map(([ic, k, v]) => `<div class="info-row"><span class="ic">${ic}</span><div><span class="k">${k}</span><span class="v">${v}</span></div></div>`).join('')}
        ${p.lat != null ? '<div class="minimap" id="mm"></div>' : ''}</div>
      ${p.can_edit ? `<a class="btn ghost block" style="margin-top:12px" href="#/admin/place/${p.id}/edit">✏️ Tahrirlash</a>` : ''}
      <div class="card">
        <div class="rv-head"><div class="big">${p.rating || '—'}</div><div>${stars(p.rating)}<div class="meta">${p.reviews_count} ta izoh</div></div></div>
        <form class="review-form" id="rf">
          <div class="star-pick" id="sp">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}">★</button>`).join('')}</div>
          <textarea id="rt" rows="2" placeholder="Taassurotingiz bilan bo'lishing…" maxlength="1000"></textarea>
          <button class="btn soft small block" style="margin-top:8px">Izoh qoldirish</button>
        </form>
        <div style="margin-top:6px">${p.reviews.map((r) => `
          <div class="review"><span class="av">${initial(r.author)}</span><div style="flex:1;min-width:0">
            <div class="who">${esc(r.author)} <span class="when">${fmtDate(r.created_at)}</span></div>
            <div class="stars" style="font-size:12px">${'★'.repeat(r.rating)}<span class="off">${'★'.repeat(5 - r.rating)}</span></div>
            <div class="tx">${esc(r.text) || ''}</div>
            ${r.user_id === state.me.id || state.me.is_admin ? `<button class="when" data-del="${r.id}" style="margin-top:4px">O'chirish</button>` : ''}</div></div>`).join('')
          || '<div class="meta" style="text-align:center;padding:10px">Hali izoh yo\'q. Birinchi bo\'ling!</div>'}</div>
      </div>
    </div>
    <div class="sticky-actions">
      ${p.bookable ? '<button class="btn primary" id="book">🗓 Bron qilish</button>' : ''}
      ${!p.bookable && p.phone ? `<a class="btn primary" href="${telHref(p.phone)}">${icon('phone', 20)} Qo'ng'iroq qilish</a>` : ''}
    </div></div>`;

  const gal = $view.querySelector('#gal .track');
  if (gal && p.images.length > 1) {
    const dots = $view.querySelectorAll('#gal .dots i');
    gal.addEventListener('scroll', () => { const i = Math.round(gal.scrollLeft / gal.clientWidth); dots.forEach((d, k) => d.classList.toggle('on', k === i)); }, { passive: true });
  }
  if (p.lat != null) {
    createMap($view.querySelector('#mm'), { center: [p.lat, p.lng], zoom: 15, interactive: false }).then((mm) => {
      mm.setPlaces([p]); $view.querySelector('#mm')?.addEventListener('click', () => go(`#/map?focus=${p.id}`));
    }).catch(() => {});
  }
  $view.querySelector('#route').onclick = () => openLink(p.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' ' + p.address)}`);
  const doShare = () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(share)}&text=${encodeURIComponent('📍 ' + p.name + ' — DUOVEL')}`;
    inTelegram ? tg.openTelegramLink(url) : (navigator.clipboard?.writeText(share), toast('Havola nusxalandi'));
  };
  $view.querySelector('#share').onclick = doShare; $view.querySelector('#share2').onclick = doShare;
  let rating = 0;
  const sp = $view.querySelectorAll('#sp button');
  sp.forEach((b) => { b.onclick = () => { rating = +b.dataset.n; sp.forEach((x) => x.classList.toggle('on', +x.dataset.n <= rating)); haptic(); }; });
  $view.querySelector('#rf').onsubmit = async (e) => {
    e.preventDefault();
    if (!rating) return toast('Avval yulduzcha bilan baholang');
    try { await api(`/places/${p.id}/reviews`, { method: 'POST', body: { rating, text: $view.querySelector('#rt').value } }); toast('Izohingiz uchun rahmat!'); screenPlace(id); }
    catch (err) { toast(err.message); }
  };
  $view.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => {
    if (!(await confirmBox("Izohni o'chirasizmi?"))) return;
    await api(`/reviews/${b.dataset.del}`, { method: 'DELETE' }); screenPlace(id);
  }; });
  $view.querySelector('#book')?.addEventListener('click', () => openBooking(p));
}

function requestPhone() {
  return new Promise((resolve) => {
    if (!inTelegram || !tg.requestContact) return resolve(null);
    tg.requestContact((ok, resp) => {
      if (!ok) return resolve(null);
      const ph = resp?.responseUnsafe?.contact?.phone_number;
      if (ph) return resolve(ph.startsWith('+') ? ph : '+' + ph);
      setTimeout(async () => { const r = await api('/me').catch(() => null); resolve(r?.user?.phone || null); }, 1500);
    });
  });
}

function openBooking(p) {
  const tash = new Date(Date.now() + 5 * 3600e3);
  const today = tash.toISOString().slice(0, 10);
  const next = new Date(tash.getTime() + 3600e3);
  const t = `${String(next.getUTCHours()).padStart(2, '0')}:00`;
  sheet(`<h3>🗓 Bron qilish</h3><div class="meta" style="padding:0 16px 10px">${esc(p.name)}</div>
    <form class="form" id="bf">
      <div class="row2">
        <div class="field"><label>Sana</label><input type="date" name="date" min="${today}" value="${next.toISOString().slice(0, 10)}" required></div>
        <div class="field"><label>Vaqt</label><input type="time" name="time" value="${t}" required></div>
      </div>
      <div class="field"><label>${p.category === 'hotel' ? 'Mehmonlar soni' : 'Kishilar soni'}</label><input type="number" name="people" min="1" max="100" value="2" required></div>
      <div class="field"><label>Telefon raqam</label><div style="display:flex;gap:8px"><input type="tel" name="phone" value="${esc(state.me.phone || '')}" placeholder="+998 __ ___ __ __" required>
        ${inTelegram ? '<button type="button" class="btn soft small" id="myph" style="height:48px">📱 Telegram</button>' : ''}</div></div>
      <div class="field"><label>Izoh (ixtiyoriy)</label><textarea name="note" rows="2" placeholder="Masalan: deraza yonidagi stol"></textarea></div>
      <div class="err" id="be"></div>
      <button class="btn primary block">Tasdiqlash</button>
    </form>`, (el, close) => {
    el.querySelector('#myph')?.addEventListener('click', async () => { const ph = await requestPhone(); if (ph) { el.querySelector('[name=phone]').value = ph; state.me.phone = ph; } });
    el.querySelector('#bf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('button.primary'); btn.disabled = true;
      try {
        const r = await api(`/places/${p.id}/bookings`, { method: 'POST', body });
        state.me.phone = state.me.phone || body.phone;
        close(); try { tg?.HapticFeedback?.notificationOccurred('success'); } catch {}
        await alertBox(`Bron #${r.id} yuborildi! Joy egasi tasdiqlagach, bot orqali xabar olasiz.`);
        go('#/bookings');
      } catch (err) { el.querySelector('#be').textContent = err.message; btn.disabled = false; }
    };
  });
}

// ---------------- Bronlar ----------------
function bookingCard(b, owner = false) {
  return `<div class="bcard">
    <div class="top"><b>${esc(b.place_name)}</b><span class="st ${b.status}">${b.status_text}</span></div>
    <div class="meta">#${b.id} · 📅 ${b.date} · ⏰ ${b.time} · 👥 ${b.people} kishi</div>
    ${owner ? `<div class="meta">👤 ${esc(b.user_name || '')}${b.username ? ` (@${esc(b.username)})` : ''} · 📞 ${b.phone ? `<a href="${telHref(b.phone)}" style="color:var(--accent)">${esc(b.phone)}</a>` : '—'}</div>` : ''}
    ${b.note ? `<div class="meta">📝 ${esc(b.note)}</div>` : ''}
    <div class="btns">
      ${owner && b.status === 'pending' ? `<button class="btn primary small" data-st="confirmed" data-id="${b.id}">✅ Tasdiqlash</button><button class="btn danger small" data-st="rejected" data-id="${b.id}">Rad etish</button>` : ''}
      ${!owner && ['pending', 'confirmed'].includes(b.status) ? `<button class="btn danger small" data-cancel="${b.id}">Bekor qilish</button>` : ''}
      ${!owner ? `<a class="btn ghost small" href="#/place/${b.place_id}">Joyni ko'rish</a>` : ''}
      ${!owner && b.place_phone ? `<a class="btn ghost small" href="${telHref(b.place_phone)}">${icon('phone', 16)}</a>` : ''}
    </div></div>`;
}

/** Ro'yxatni har 10 soniyada yangilaydi; o'zgarsa qayta chizadi */
function autoRefresh(fetcher, render, onChange) {
  let sig = null;
  const load = async (first = false) => {
    const rows = await fetcher().catch(() => null); if (!rows) return;
    const next = JSON.stringify(rows.map((r) => [r.id, r.status]));
    if (next === sig) return;
    if (!first && sig !== null) { haptic(); onChange?.(); }
    sig = next; render(rows);
  };
  every(10000, () => { if (document.visibilityState === 'visible') load(); });
  return load(true);
}

async function screenBookings() {
  $view.innerHTML = `${topbar('🗓 Bronlarim', '<span class="refresh-note">avto</span>')}<div class="section" style="margin-top:4px"><div class="list" id="blist"><div class="skel" style="height:110px"></div></div></div>`;
  const render = (rows) => {
    const list = $view.querySelector('#blist'); if (!list) return;
    list.innerHTML = rows.length ? rows.map((b) => bookingCard(b)).join('')
      : emptyBox('🗓', "Hali bronlar yo'q.<br>Mehmonxona, restoran yoki game clubni bron qilib ko'ring!", '<a class="btn primary" href="#/">Joy tanlash</a>');
    list.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = async () => {
      if (!(await confirmBox('Bronni bekor qilasizmi?'))) return;
      try { await api(`/bookings/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('Bron bekor qilindi'); render(await api('/bookings')); } catch (e) { toast(e.message); }
    }; });
  };
  await autoRefresh(() => api('/bookings'), render, () => toast('Bron holati yangilandi'));
}

// ---------------- Profil ----------------
async function screenProfile() {
  const me = state.me;
  const photo = tg?.initDataUnsafe?.user?.photo_url;
  const books = await api('/bookings');
  const name = me.full_name || [me.first_name, me.last_name].filter(Boolean).join(' ');
  $view.innerHTML = `<div class="fade-in">
    <div class="profile-head"><div class="avatar">${photo ? `<img src="${esc(photo)}" alt="">` : initial(name)}</div>
      <div style="min-width:0"><h2>${esc(name)}</h2><div class="sub">${me.username ? '@' + esc(me.username) + ' · ' : ''}${me.is_admin ? '🛡 Admin' : '👤 Foydalanuvchi'}</div>
      <div class="sub">📞 ${esc(me.phone || 'Raqam ulanmagan')}</div></div></div>
    <div class="stat-row"><div class="stat"><b>${books.length}</b><span>Bronlar</span></div><div class="stat"><b>${books.filter((b) => b.status === 'confirmed').length}</b><span>Tasdiqlangan</span></div><div class="stat"><b>${books.filter((b) => b.status === 'pending').length}</b><span>Kutilmoqda</span></div></div>
    ${me.is_admin ? `<div class="menu"><div class="mh">🛠 Admin</div>
      <a href="#/admin"><span class="ic">📊</span>Admin panel va statistika<span class="arrow">›</span></a>
      <a href="#/admin/place/new"><span class="ic">➕</span>Yangi joy qo'shish<span class="arrow">›</span></a>
      <a href="#/admin/bookings"><span class="ic">📥</span>Kelgan bronlar<span class="arrow">›</span></a></div>`
      : me.is_staff ? `<div class="menu"><div class="mh">🏢 Mening joylarim</div>
      <a href="#/admin/places"><span class="ic">🏪</span>Joylarim<span class="arrow">›</span></a>
      <a href="#/admin/bookings"><span class="ic">📥</span>Kelgan bronlar<span class="arrow">›</span></a></div>` : ''}
    <div class="menu">
      <a href="#/bookings"><span class="ic">🗓</span>Bronlarim<span class="arrow">›</span></a>
      <a href="#/map"><span class="ic">🗺️</span>Xaritada qidirish<span class="arrow">›</span></a>
      ${inTelegram ? `<button id="phone"><span class="ic">📱</span>${me.phone ? 'Telefon raqamni yangilash' : 'Telefon raqamni ulashish'}<span class="arrow">›</span></button>` : ''}
      <a href="#/about"><span class="ic">ℹ️</span>DUOVEL haqida<span class="arrow">›</span></a>
    </div></div>`;
  $view.querySelector('#phone')?.addEventListener('click', async () => { const ph = await requestPhone(); if (ph) { state.me.phone = ph; toast('Raqam saqlandi'); screenProfile(); } });
}

function screenAbout() {
  $view.innerHTML = `${topbar('DUOVEL haqida')}
    <div class="section" style="margin-top:4px"><div class="card" style="text-align:center"><img src="/img/logo.png" style="width:180px;margin:6px auto 12px"><img src="/img/hero.jpg" style="border-radius:14px"></div>
    <div class="card" style="line-height:1.6">
      <b>Yagona platforma</b> — barcha manzillarni toping, mehmonxona va restoranlarga buyurtma bering, joylar haqida to'liq ma'lumot oling.<br><br>
      🌍 <b>Sayohatchilar</b> — eng qiziqarli joylarni toping va xizmatlarni oldindan bron qiling.<br>
      🏠 <b>Mahalliy aholi</b> — yaqin atrofdagi joylarni xaritada toping.<br>
      🏨 <b>Bizneslar</b> — joyingizni joylashtiring va mijozlardan bronlarni qabul qiling.
    </div></div>`;
}

// ======================= ADMIN =======================
const MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyun', 'Iyul', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];
const dLabel = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const mLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

/** Bitta seriyali ustunli grafik (kichik ko'paytmalar: har o'lchov o'z grafigida, o'z o'qida) */
function barChart(title, rows, key, xLabel, unit) {
  const vals = rows.map((r) => r[key]); const max = Math.max(...vals); const total = vals.reduce((a, b) => a + b, 0);
  return `<div class="viz" data-key="${key}" data-unit="${unit}">
    <div class="vt"><b>${title}</b><span>Jami: ${total}</span></div>
    <div class="bars" role="img" aria-label="${esc(title)}: jami ${total}">${max ? `<div class="gl"><span>${max}</span></div>` : ''}
      ${rows.map((r, i) => `<div class="b ${r[key] ? '' : 'zero'}" data-i="${i}"><i style="height:${max ? (r[key] / max) * 100 : 0}%"></i></div>`).join('')}</div>
    <div class="bars-x"><span>${xLabel(rows[0])}</span><span>${xLabel(rows[Math.floor(rows.length / 2)])}</span><span>${xLabel(rows.at(-1))}</span></div></div>`;
}
function bindCharts(root, rows, xFull) {
  root.querySelectorAll('.viz').forEach((viz) => {
    const bars = viz.querySelector('.bars'); const key = viz.dataset.key; const unit = viz.dataset.unit;
    let tip = null, hideT;
    const show = (e) => {
      const r = bars.getBoundingClientRect(); const n = rows.length;
      const i = Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
      bars.querySelectorAll('.b').forEach((b, k) => b.classList.toggle('hl', k === i));
      tip ||= viz.appendChild(Object.assign(document.createElement('div'), { className: 'vtip' }));
      tip.textContent = `${xFull(rows[i])}: ${rows[i][key]} ${unit}`;
      const bar = bars.children[i + (bars.querySelector('.gl') ? 1 : 0)].getBoundingClientRect(); const vr = viz.getBoundingClientRect();
      tip.style.left = `${Math.max(60, Math.min(vr.width - 60, bar.left - vr.left + bar.width / 2))}px`;
      tip.style.top = `${bars.offsetTop - 4}px`;
      clearTimeout(hideT); hideT = setTimeout(hide, 2500);
    };
    const hide = () => { tip?.remove(); tip = null; bars.querySelectorAll('.b.hl').forEach((b) => b.classList.remove('hl')); };
    bars.addEventListener('pointermove', show); bars.addEventListener('pointerdown', show); bars.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  });
}

async function screenAdmin() {
  if (!state.me.is_admin) return go('#/profile');
  const s = await api('/admin/stats'); const t = s.totals;
  let mode = 'daily', table = false;
  $view.innerHTML = `${topbar('📊 Admin panel', `<button class="icon-btn" id="rl">🔄</button>`)}<div class="fade-in">
    <div class="section" style="margin-top:4px"><div class="kpis">
      <div class="kpi"><div class="l">👥 Foydalanuvchilar</div><div class="n">${t.users}</div><div class="d">bugun <b>+${t.users_today}</b> · oy +${t.users_month}</div></div>
      <div class="kpi"><div class="l">🔥 Bugun faol</div><div class="n">${t.active_today}</div><div class="d">bu oy: ${t.active_month}</div></div>
      <div class="kpi"><div class="l">🗓 Bugungi bronlar</div><div class="n">${t.bookings_today}</div><div class="d">oy: ${t.bookings_month} · kutilmoqda <b>${t.bookings_pending}</b></div></div>
      <div class="kpi"><div class="l">📍 Joylar</div><div class="n">${t.places}</div><div class="d">bu oy <b>+${t.places_month}</b> · 💬 ${t.reviews}</div></div>
    </div></div>
    <div class="section"><div class="card">
      <div class="section-title" style="margin-bottom:14px"><h2 style="font-size:16px">Dinamika</h2>
        <div style="display:flex;gap:6px"><div class="seg" id="mode"><button class="on" data-m="daily">30 kun</button><button data-m="monthly">12 oy</button></div><div class="seg"><button id="tbl">Jadval</button></div></div></div>
      <div id="charts"></div></div></div>
    ${s.top_places.length ? `<div class="section"><div class="card"><h3>🏆 Bu oy eng ko'p bron qilingan</h3>
      ${s.top_places.map((p, i) => `<a class="urow" href="#/place/${p.id}"><span class="av">${i + 1}</span><span class="tx"><b>${esc(p.name)}</b></span><b>${p.bookings}</b></a>`).join('')}</div></div>` : ''}
    <div class="section"><div class="tiles">
      <a class="tile" href="#/admin/place/new" style="--c-soft:var(--brand-soft)"><span class="ic">➕</span>Yangi joy<small>Qo'shilganda barchaga xabar boradi</small></a>
      <a class="tile" href="#/admin/places"><span class="ic">🏪</span>Joylar<small>${t.places} ta joy</small></a>
      <a class="tile" href="#/admin/bookings"><span class="ic">📥</span>Kelgan bronlar<small>${t.bookings_pending} ta kutilmoqda</small></a>
      <a class="tile" href="#/admin/users"><span class="ic">👥</span>Foydalanuvchilar<small>Oxirgi qo'shilganlar</small></a>
      <a class="tile" href="#/admin/admins"><span class="ic">🛡</span>Adminlar<small>${state.me.is_super ? "Qo'shish / o'chirish" : "Ro'yxat"}</small></a>
      <button class="tile" id="bc" style="text-align:left"><span class="ic">📢</span>Xabar yuborish<small>Botda: /admin → Xabar yuborish</small></button>
    </div></div></div>`;
  const draw = () => {
    const rows = mode === 'daily' ? s.daily : s.monthly;
    const x = mode === 'daily' ? (r) => dLabel(r.day) : (r) => mLabel(r.month);
    const el = $view.querySelector('#charts');
    el.innerHTML = table
      ? `<table class="vtable"><thead><tr><th>${mode === 'daily' ? 'Kun' : 'Oy'}</th><th>Yangi</th><th>Faol</th><th>Bron</th></tr></thead><tbody>
          ${[...rows].reverse().map((r) => `<tr><td>${x(r)}</td><td>${r.users}</td><td>${r.active}</td><td>${r.bookings}</td></tr>`).join('')}</tbody></table>`
      : barChart('Yangi foydalanuvchilar', rows, 'users', x, 'ta yangi') + barChart('Faol foydalanuvchilar', rows, 'active', x, 'ta faol') + barChart('Bronlar', rows, 'bookings', x, 'ta bron');
    if (!table) bindCharts(el, rows, x);
  };
  draw();
  $view.querySelectorAll('#mode button').forEach((b) => { b.onclick = () => { mode = b.dataset.m; $view.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  $view.querySelector('#tbl').onclick = (e) => { table = !table; e.currentTarget.classList.toggle('on', table); draw(); };
  $view.querySelector('#rl').onclick = () => { haptic(); screenAdmin(); };
  $view.querySelector('#bc').onclick = () => {
    if (inTelegram && state.botUsername) { tg.openTelegramLink(`https://t.me/${state.botUsername}`); tg.close?.(); }
    else toast('Botda /admin → «Xabar yuborish» tugmasini bosing');
  };
}

async function screenAdminPlaces() {
  const rows = await api('/my/places');
  $view.innerHTML = `${topbar('🏪 Joylar', state.me.is_admin ? `<a class="icon-btn" href="#/admin/place/new">${icon('plus', 20)}</a>` : '')}
    <div class="section" style="margin-top:4px"><div class="list">${rows.length ? rows.map((p) => `
      <div class="bcard"><div class="top"><b>${catOf(p.category).icon} ${esc(p.name)}</b><span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Ochiq' : 'Yopiq'}</span></div>
      <div class="meta"><span class="rate">${p.rating || '—'}</span> · ${p.reviews_count} izoh · 🕒 ${hours(p)}</div>
      <div class="top"><span class="meta">🪑 Bo'sh joylar</span><div class="seats"><button data-s="-1" data-id="${p.id}">−</button><b id="s${p.id}">${p.free_seats ?? '—'}</b><button data-s="1" data-id="${p.id}">+</button></div></div>
      <div class="btns"><a class="btn ghost small" href="#/place/${p.id}">Ko'rish</a><a class="btn soft small" href="#/admin/place/${p.id}/edit">✏️ Tahrirlash</a><button class="btn danger small" data-del="${p.id}">🗑</button></div></div>`).join('')
      : emptyBox('🏪', "Hali joy yo'q.", state.me.is_admin ? '<a class="btn primary" href="#/admin/place/new">➕ Joy qo\'shish</a>' : '')}</div></div>`;
  $view.querySelectorAll('[data-s]').forEach((b) => { b.onclick = async () => {
    const el = $view.querySelector('#s' + b.dataset.id); const cur = Number(el.textContent) || 0;
    const r = await api(`/my/places/${b.dataset.id}/seats`, { method: 'PATCH', body: { free_seats: Math.max(0, cur + Number(b.dataset.s)) } });
    el.textContent = r.free_seats; haptic();
  }; });
  $view.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => {
    if (!(await confirmBox("Joyni butunlay o'chirasizmi? Izohlar va bronlar ham o'chadi."))) return;
    await api(`/my/places/${b.dataset.del}`, { method: 'DELETE' }); toast("O'chirildi"); screenAdminPlaces();
  }; });
}

async function screenAdminBookings() {
  $view.innerHTML = `${topbar('📥 Kelgan bronlar', '<span class="refresh-note">avto</span>')}<div class="section" style="margin-top:4px"><div class="list" id="blist"><div class="skel" style="height:120px"></div></div></div>`;
  const render = (rows) => {
    const list = $view.querySelector('#blist'); if (!list) return;
    list.innerHTML = rows.length ? rows.map((b) => bookingCard(b, true)).join('') : emptyBox('📭', "Hozircha bronlar yo'q.");
    list.querySelectorAll('[data-st]').forEach((b) => { b.onclick = async () => {
      try { await api(`/my/bookings/${b.dataset.id}/status`, { method: 'POST', body: { status: b.dataset.st } }); haptic('medium'); toast('Mijozga xabar yuborildi'); render(await api('/my/bookings')); }
      catch (e) { toast(e.message); }
    }; });
  };
  await autoRefresh(() => api('/my/bookings'), render, () => toast('Yangi bron keldi'));
}

async function screenAdminUsers() {
  if (!state.me.is_admin) return go('#/profile');
  const rows = await api('/admin/users?limit=50');
  $view.innerHTML = `${topbar('👥 Foydalanuvchilar')}<div class="section" style="margin-top:4px"><div class="card">
    ${rows.map((u) => { const n = [u.first_name, u.last_name].filter(Boolean).join(' ') || '—'; return `<div class="urow"><span class="av">${initial(n)}</span>
      <span class="tx"><b>${esc(n)} ${u.is_admin ? '🛡' : ''}${u.blocked ? ' 🚫' : ''}</b><span class="meta">${u.username ? '@' + esc(u.username) + ' · ' : ''}ID ${u.id}</span></span>
      <span class="meta" style="text-align:right">${fmtDate(u.created_at)}<br>${u.last_seen ? 'faol: ' + fmtDate(u.last_seen) : ''}</span></div>`; }).join('') || emptyBox('👥', "Hali foydalanuvchi yo'q")}
    </div><div class="meta" style="text-align:center;margin-top:10px">🚫 — botni bloklagan · 🛡 — admin</div></div>`;
}

async function screenAdminAdmins() {
  if (!state.me.is_admin) return go('#/profile');
  const draw = (list) => {
    $view.innerHTML = `${topbar('🛡 Adminlar')}<div class="section" style="margin-top:4px">
      ${state.me.is_super ? `<div class="card"><h3>➕ Yangi admin</h3><form id="af" style="display:flex;gap:8px"><input class="input" id="aq" placeholder="Telegram ID yoki @username" required><button class="btn primary small" style="height:48px">Qo'shish</button></form>
        <div class="meta" style="white-space:normal;margin-top:8px">U avval botga /start yozgan bo'lishi kerak. ID ni bilish uchun: @userinfobot</div><div class="err" id="ae"></div></div>` : ''}
      <div class="card">${list.map((a) => `<div class="urow"><span class="av">${a.super ? '👑' : '🛡'}</span><span class="tx"><b>${esc(a.name)}</b><span class="meta">${a.username ? '@' + esc(a.username) + ' · ' : ''}ID ${a.id}${a.super ? ' · bosh admin' : ''}</span></span>
        ${state.me.is_super && !a.super ? `<button class="btn danger small" data-rm="${a.id}">O'chirish</button>` : ''}</div>`).join('')}</div></div>`;
    $view.querySelector('#af')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { draw(await api('/admin/admins', { method: 'POST', body: { query: $view.querySelector('#aq').value } })); toast("Admin qo'shildi ✅"); haptic('medium'); }
      catch (err) { $view.querySelector('#ae').textContent = err.message; }
    });
    $view.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = async () => {
      if (!(await confirmBox('Adminlikdan olinsinmi?'))) return;
      try { draw(await api(`/admin/admins/${b.dataset.rm}`, { method: 'DELETE' })); toast('Olib tashlandi'); } catch (err) { toast(err.message); }
    }; });
  };
  draw(await api('/admin/admins'));
}

async function screenPlaceEdit(id) {
  if (!id && !state.me.is_admin) return go('#/profile');
  const p = id ? await api(`/places/${id}`) : { category: 'restaurant', name: '', description: '', address: '', lat: null, lng: null, phone: '', open_time: '09:00', close_time: '22:00', is_24h: false, price: '', parking: false, free_seats: null, extra: '', images: [], bookable: true };
  let images = [...(p.images || [])];
  $view.innerHTML = `${topbar(id ? 'Joyni tahrirlash' : "Yangi joy qo'shish")}
    <form class="form" id="pf">
      <div class="field"><label>Kategoriya</label><select name="category">${state.categories.map((c) => `<option value="${c.id}" ${p.category === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Joy nomi *</label><input name="name" value="${esc(p.name)}" required maxlength="120"></div>
      <div class="field"><label>Rasmlar</label><div class="img-grid" id="ig"></div><input type="file" id="file" accept="image/*" multiple hidden></div>
      <div class="field"><label style="display:flex;justify-content:space-between;align-items:center">Joy tavsifi
        ${state.features?.ai ? '<button type="button" class="btn ghost small" id="aidesc" style="height:30px">✨ AI bilan yozish</button>' : ''}</label>
        <textarea name="description" rows="3" maxlength="2000">${esc(p.description)}</textarea></div>
      <div class="field"><label>Manzil</label><div style="display:flex;gap:8px"><input name="address" value="${esc(p.address)}" maxlength="300"><button type="button" class="btn soft small" id="geo" style="height:48px">${icon('search', 18)}</button></div></div>
      <div class="field"><label>Joylashuv — xaritaga bosing</label><div class="pickmap" id="pm"></div>
        <div class="row2" style="margin-top:8px"><input class="input" name="lat" placeholder="Kenglik" value="${p.lat ?? ''}" inputmode="decimal"><input class="input" name="lng" placeholder="Uzunlik" value="${p.lng ?? ''}" inputmode="decimal"></div>
        <button type="button" class="btn ghost small block" id="myloc" style="margin-top:8px">📍 Hozirgi joylashuvim</button></div>
      <div class="field"><label>Telefon raqami</label><input name="phone" type="tel" value="${esc(p.phone)}" placeholder="+998 __ ___ __ __"></div>
      <label class="check"><input type="checkbox" name="is_24h" ${p.is_24h ? 'checked' : ''}> 24/7 ishlaydi</label>
      <div class="row2" id="hrs"><div class="field"><label>Ochilish</label><input type="time" name="open_time" value="${p.open_time}"></div><div class="field"><label>Yopilish</label><input type="time" name="close_time" value="${p.close_time}"></div></div>
      <div class="field"><label>Narxi</label><input name="price" value="${esc(p.price)}" placeholder="Masalan: o'rtacha chek 80 000 so'm" maxlength="200"></div>
      <label class="check"><input type="checkbox" name="parking" ${p.parking ? 'checked' : ''}> 🅿️ Parkovka bor</label>
      <div class="field"><label>Bo'sh joylar soni (bo'sh qoldirsangiz ko'rsatilmaydi)</label><input type="number" min="0" name="free_seats" value="${p.free_seats ?? ''}"></div>
      <label class="check"><input type="checkbox" name="bookable" ${p.bookable ? 'checked' : ''}> 🗓 Bron qilish imkoniyati</label>
      <div class="field"><label>Qo'shimcha ma'lumotlar</label><textarea name="extra" rows="2" maxlength="1000">${esc(p.extra)}</textarea></div>
      ${id ? '' : `<label class="check" style="border-color:var(--brand)"><input type="checkbox" name="notify" checked><span>📢 Foydalanuvchilarga xabar yuborish<small>«Sizga yaqin joyda yangi … qo'shildi» — joylashuvi ma'lum bo'lganlarga masofa bilan</small></span></label>`}
      <div class="err" id="pe"></div>
      <button class="btn primary block" id="save">${id ? 'Saqlash' : "Qo'shish"}</button>
    </form>`;
  const form = $view.querySelector('#pf');
  const ig = $view.querySelector('#ig'), file = $view.querySelector('#file');
  const drawImgs = () => {
    ig.innerHTML = images.map((u, i) => `<div class="im"><img src="${esc(u)}"><button type="button" data-rm="${i}">✕</button></div>`).join('') + (images.length < 10 ? '<button type="button" class="add" id="addimg">＋</button>' : '');
    ig.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { images.splice(+b.dataset.rm, 1); drawImgs(); }; });
    ig.querySelector('#addimg')?.addEventListener('click', () => file.click());
  };
  drawImgs();
  file.onchange = async () => {
    for (const f of [...file.files].slice(0, 10 - images.length)) {
      try { toast('Rasm yuklanmoqda…'); const data = await resizeImage(f); const r = await api('/upload', { method: 'POST', body: { data } }); images.push(r.url); drawImgs(); }
      catch (e) { toast(e.message || "Rasmni yuklab bo'lmadi"); }
    }
    file.value = '';
  };
  $view.querySelector('#aidesc')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = '✨ Yozilmoqda…';
    try { const r = await api('/my/ai-describe', { method: 'POST', body: { name: form.name.value, category: form.category.value, address: form.address.value, price: form.price.value, extra: form.extra.value } }); form.description.value = r.text; haptic('medium'); }
    catch (err) { toast(err.message); } finally { btn.disabled = false; btn.textContent = '✨ AI bilan yozish'; }
  });
  const hrs = $view.querySelector('#hrs'); const updH = () => hrs.classList.toggle('hidden', form.is_24h.checked); form.is_24h.onchange = updH; updH();

  const start = p.lat != null ? [p.lat, p.lng] : state.loc ? [state.loc.lat, state.loc.lng] : DEFAULT_CENTER;
  let m = null;
  const setPt = (la, ln, pan = false) => { form.lat.value = la.toFixed(6); form.lng.value = ln.toFixed(6); m?.pin(la, ln, form.category.value); if (pan) m?.go(la, ln, 16); };
  createMap($view.querySelector('#pm'), { center: start, zoom: p.lat != null ? 16 : 13, onClick: (la, ln) => setPt(la, ln) }).then((mm) => { m = mm; if (p.lat != null) m.pin(p.lat, p.lng, p.category); });
  $view.querySelector('#myloc').onclick = async () => { const l = await getLocation(); if (!l) return toast("Joylashuvni aniqlab bo'lmadi"); setPt(l.lat, l.lng, true); };
  $view.querySelector('#geo').onclick = async () => {
    const q = form.address.value.trim(); if (!q || !m) return toast('Avval manzilni yozing');
    const r = await m.geocode(/toshkent|tashkent/i.test(q) ? q : `${q}, Toshkent`).catch(() => null);
    r ? (setPt(r.lat, r.lng, true), toast('Topildi — kerak bo\'lsa xaritada aniqlashtiring')) : toast('Manzil topilmadi');
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const body = { ...fd, is_24h: form.is_24h.checked, parking: form.parking.checked, bookable: form.bookable.checked, notify: !!form.notify?.checked, images };
    const btn = $view.querySelector('#save'); btn.disabled = true;
    try {
      const r = await api(id ? `/my/places/${id}` : '/my/places', { method: id ? 'PUT' : 'POST', body });
      haptic('medium');
      toast(r.announced ? 'Joy qo\'shildi ✅ Foydalanuvchilarga xabar yuborilmoqda…' : 'Saqlandi ✅');
      go(`#/place/${r.id}`);
    } catch (err) { $view.querySelector('#pe').textContent = err.message; btn.disabled = false; }
  };
}

// ---------------- router ----------------
const ROOT_TABS = { '/': 'home', '/map': 'map', '/bookings': 'bookings', '/profile': 'profile' };

function headerColor(path) {
  if (!inTelegram) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  const green = path === '/' || path === '/profile';
  try { tg.setHeaderColor(green ? '#0a9456' : dark ? '#0e1116' : '#f2f4f7'); tg.setBackgroundColor(dark ? '#0e1116' : '#f2f4f7'); } catch {}
}

async function route() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const params = new URLSearchParams(qs || '');
  cleanups.forEach((fn) => { try { fn(); } catch {} }); cleanups = [];
  window.scrollTo(0, 0);
  document.getElementById('sheet-root').innerHTML = '';

  const tab = ROOT_TABS[path] || (path.startsWith('/admin') ? 'profile' : '');
  $tabbar.classList.remove('hidden');
  $tabbar.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  if (inTelegram) (ROOT_TABS[path] ? tg.BackButton.hide() : tg.BackButton.show());
  headerColor(path);

  let m;
  try {
    if (path === '/') await screenHome();
    else if (path === '/search') await screenList({ q: params.get('q') || '', sort: params.get('sort') });
    else if ((m = path.match(/^\/category\/(\w+)$/))) await screenList({ category: m[1] });
    else if ((m = path.match(/^\/place\/(\d+)$/))) await screenPlace(m[1]);
    else if (path === '/map') await screenMap(params);
    else if (path === '/bookings') await screenBookings();
    else if (path === '/profile') await screenProfile();
    else if (path === '/about') screenAbout();
    else if (path === '/admin') await screenAdmin();
    else if (path === '/admin/places') await screenAdminPlaces();
    else if (path === '/admin/bookings') await screenAdminBookings();
    else if (path === '/admin/users') await screenAdminUsers();
    else if (path === '/admin/admins') await screenAdminAdmins();
    else if (path === '/admin/place/new') await screenPlaceEdit(null);
    else if ((m = path.match(/^\/admin\/place\/(\d+)\/edit$/))) await screenPlaceEdit(m[1]);
    else go('#/');
  } catch (e) {
    console.error(e);
    $view.innerHTML = `${topbar('Xato')}${emptyBox('⚠️', esc(e.message), '<a class="btn primary" href="#/">Bosh sahifa</a>')}`;
  }
}

function applyTheme() {
  const dark = tg?.colorScheme ? tg.colorScheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

async function boot() {
  applyTheme();
  if (tg) {
    tg.ready(); tg.expand();
    try { tg.disableVerticalSwipes?.(); } catch {}
    tg.BackButton.onClick(() => (history.length > 1 ? history.back() : go('#/')));
    tg.onEvent?.('themeChanged', () => { applyTheme(); headerColor((location.hash.slice(1) || '/').split('?')[0]); });
  }
  try {
    const r = await api('/me');
    state.me = r.user; state.botUsername = r.bot_username; state.categories = r.categories; state.features = r.features || {};
  } catch (e) {
    $view.innerHTML = emptyBox('🔒', esc(e.message) + (inTelegram ? '' : '<br><br>Ilovani Telegram bot orqali oching.'));
    return;
  }
  const sp = tg?.initDataUnsafe?.start_param;
  if (sp && /^place_\d+$/.test(sp) && !location.hash) location.hash = `#/place/${sp.split('_')[1]}`;
  window.addEventListener('hashchange', route);
  route();
}
boot();
