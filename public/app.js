// DUOVEL Telegram Mini App — vanilla JS SPA
const tg = window.Telegram?.WebApp;
const inTelegram = !!(tg && tg.initData);
const $view = document.getElementById('view');
const $tabbar = document.getElementById('tabbar');

const state = { me: null, categories: [], botUsername: '', loc: null, filters: { sort: 'rating', open: false, parking: false, free: false } };

// ---------------- utils ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const catOf = (id) => state.categories.find((c) => c.id === id) || { name: id, icon: '📍' };
const stars = (r) => { const n = Math.round(r); return `<span class="stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`; };
const hours = (p) => (p.is_24h ? '24/7' : `${p.open_time} / ${p.close_time}`);
const telHref = (p) => 'tel:' + String(p).replace(/[^\d+]/g, '');
const haptic = (t = 'light') => { try { tg?.HapticFeedback?.impactOccurred(t); } catch {} };
const fmtDate = (s) => { const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric' }); };

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (inTelegram) headers['X-Telegram-Init-Data'] = tg.initData;
  const res = await fetch('/api' + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Xato (${res.status})`);
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}
const alertBox = (msg) => new Promise((r) => (tg?.showAlert && inTelegram ? tg.showAlert(msg, r) : (alert(msg), r())));
const confirmBox = (msg) => new Promise((r) => (tg?.showConfirm && inTelegram ? tg.showConfirm(msg, r) : r(confirm(msg))));
const go = (hash) => { location.hash = hash; };

function sheet(html, onMount) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `<div class="sheet-bg"><div class="sheet"><div class="grab"></div>${html}</div></div>`;
  const bg = root.firstElementChild;
  const close = () => { root.innerHTML = ''; };
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  onMount?.(bg.firstElementChild, close);
  return close;
}

function getLocation() {
  return new Promise((resolve) => {
    if (state.loc) return resolve(state.loc);
    const done = (lat, lng) => { state.loc = { lat, lng }; resolve(state.loc); };
    const lm = tg?.LocationManager;
    if (inTelegram && lm && tg.isVersionAtLeast?.('8.0')) {
      lm.init(() => {
        if (!lm.isLocationAvailable) return browserGeo();
        lm.getLocation((l) => (l ? done(l.latitude, l.longitude) : resolve(null)));
      });
    } else browserGeo();
    function browserGeo() {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition((p) => done(p.coords.latitude, p.coords.longitude), () => resolve(null), { timeout: 8000, enableHighAccuracy: true });
    }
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

function mapTiles(map) {
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
}
const DEFAULT_CENTER = [41.3111, 69.2797];

// ---------------- Neon Realtime: jonli bronlar ----------------
// Server muhrlangan so'rovni beradi (/api/live/bookings), brauzer unga obuna bo'ladi.
// Har bir o'zgarishda ekran ma'lumotini qayta yuklaymiz. Muhr ~60 s amal qiladi — 10 s oldin yangilaymiz.
let live = null;
function stopLive() {
  if (!live) return;
  clearTimeout(live.timer);
  try { live.sub.unsubscribe(); live.client.close(); } catch {}
  live = null;
}
function setLiveBadge(status) {
  const el = document.getElementById('live'); if (!el) return;
  el.textContent = status === 'live' ? '🟢 Jonli' : status === 'error' ? '⚪ Oflayn' : '🟡 Ulanmoqda';
  el.title = status;
}
async function startLive(kind, onChanged) {
  stopLive();
  if (!state.features?.realtime) return;
  try {
    const [{ createRealtimeClient }, first] = await Promise.all([import('/vendor/realtime.js'), api(`/live/bookings?kind=${kind}`)]);
    const client = createRealtimeClient({ url: first.url, logLevel: 'warn' });
    const sub = client.subscribe(first.sealed);
    const me = { client, sub, timer: null };
    live = me;
    let sig = null;
    sub.onChange((snap) => {
      setLiveBadge(snap.status);
      if (!snap.data) return;
      const next = JSON.stringify(snap.data.map((r) => [r.id, r.status]).sort());
      if (sig !== null && next !== sig) { haptic(); onChanged(); }
      sig = next;
    });
    const schedule = (expiresAt) => { me.timer = setTimeout(renew, Math.max(0, expiresAt - Date.now() - 10000)); };
    async function renew() {
      if (live !== me) return;
      try { const n = await api(`/live/bookings?kind=${kind}`); schedule(n.sealed.expiresAt); sub.renew(n.sealed).catch(() => setLiveBadge('error')); }
      catch { me.timer = setTimeout(renew, 1000); }
    }
    schedule(first.sealed.expiresAt);
  } catch (e) { console.warn('Realtime:', e); setLiveBadge('error'); }
}

// ---------------- components ----------------
function placeCard(p) {
  const img = p.images?.[0];
  return `<a class="pcard" href="#/place/${p.id}">
    <div class="thumb">${img ? `<img src="${esc(img)}" loading="lazy" alt="">` : catOf(p.category).icon}</div>
    <div class="body">
      <div class="name">${esc(p.name)}</div>
      <div class="meta">${stars(p.rating)} <b>${p.rating || '—'}</b> · ${p.reviews_count} izoh${p.distance_km != null ? ` · ${p.distance_km} km` : ''}</div>
      <div class="meta">🕒 ${hours(p)}${p.address ? ` · ${esc(p.address)}` : ''}</div>
      <div class="badges">
        <span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Ochiq' : 'Yopiq'}</span>
        ${p.parking ? '<span class="badge">🅿️ Parkovka</span>' : ''}
        ${p.free_seats != null ? `<span class="badge ${p.free_seats > 0 ? 'blue' : 'closed'}">${p.free_seats > 0 ? `Bo'sh joy: ${p.free_seats}` : "Bo'sh joy yo'q"}</span>` : ''}
        ${p.bookable ? '<span class="badge blue">Bron</span>' : ''}
      </div>
    </div>
    ${p.is_favorite ? '<span class="fav">❤️</span>' : ''}
  </a>`;
}
const emptyBox = (icon, text, extra = '') => `<div class="empty"><div class="big">${icon}</div><div>${text}</div>${extra}</div>`;
const topbar = (title, right = '') => `<div class="topbar">${inTelegram ? '' : '<button class="icon-btn" onclick="history.back()">←</button>'}<h1>${esc(title)}</h1>${right}</div>`;

function bindCarousel(root) {
  const track = root.querySelector('.car-track'); const dots = root.querySelectorAll('.dots i');
  if (!track || !dots.length) return;
  const upd = () => { const i = Math.round(track.scrollLeft / (track.firstElementChild.offsetWidth + 10)); dots.forEach((d, k) => d.classList.toggle('on', k === Math.min(i, dots.length - 1))); };
  track.addEventListener('scroll', () => requestAnimationFrame(upd), { passive: true });
  return track;
}

// ---------------- screens ----------------
async function screenHome() {
  const [featured, recommended] = await Promise.all([api('/featured'), api('/recommended')]);
  const name = state.me.full_name || state.me.first_name || '';
  $view.innerHTML = `
    <div class="home-head">
      <div class="brand"><img src="/img/logo.png" alt="DUOVEL"><div class="hello">Salom,<br><b>${esc(name.split(' ')[0])}</b> 👋</div></div>
      <form class="search" id="sf"><span>🔍</span><input id="q" placeholder="Joy nomini qidirish" enterkeyhint="search" autocomplete="off"><button type="button" class="clear hidden" id="qc">✕</button></form>
    </div>
    ${featured.length ? `<div class="carousel" id="car"><div class="car-track">${featured.map((p) => `
      <a class="slide" href="#/place/${p.id}">${p.images[0] ? `<img src="${esc(p.images[0])}" alt="">` : `<div class="noimg">${catOf(p.category).icon}</div>`}
      <div class="cap"><b>${esc(p.name)}</b>${catOf(p.category).name} ish vaqti: ${hours(p)}${p.phone ? `<br>Tel: ${esc(p.phone)}` : ''}</div></a>`).join('')}
    </div><div class="dots">${featured.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div></div>` : ''}
    <div class="section">
      <div class="cats">${state.categories.map((c) => `<a class="cat" href="#/category/${c.id}"><span class="circle">${c.icon}</span>${esc(c.name)}</a>`).join('')}</div>
      <a class="map-cta" href="#/map"><span class="big">🗺️</span><div><b>Interaktiv xarita</b><span>Barcha manzillarni xaritada ko'ring</span></div></a>
      <div class="section-title"><h2>🎯 Tavsiya etiladi</h2><a href="#/search">Barchasi</a></div>
      <div class="list">${recommended.map(placeCard).join('')}</div>
    </div>`;
  const q = $view.querySelector('#q');
  $view.querySelector('#sf').addEventListener('submit', (e) => { e.preventDefault(); q.blur(); go(`#/search?q=${encodeURIComponent(q.value.trim())}`); });
  q.addEventListener('input', () => $view.querySelector('#qc').classList.toggle('hidden', !q.value));
  $view.querySelector('#qc').onclick = () => { q.value = ''; q.dispatchEvent(new Event('input')); };
  const car = $view.querySelector('#car');
  if (car) {
    const track = bindCarousel(car);
    clearInterval(screenHome._t);
    screenHome._t = setInterval(() => {
      if (!document.body.contains(track)) return clearInterval(screenHome._t);
      const w = track.firstElementChild.offsetWidth + 10;
      track.scrollTo({ left: track.scrollLeft + w >= track.scrollWidth - 5 ? 0 : track.scrollLeft + w, behavior: 'smooth' });
    }, 4000);
  }
}

async function screenList({ category, q = '' }) {
  const cat = category ? catOf(category) : null;
  const f = state.filters;
  $view.innerHTML = `
    ${topbar(cat ? `${cat.icon} ${cat.name}` : 'Qidiruv', `<a class="icon-btn" href="#/map${category ? '?c=' + category : ''}">🗺️</a>`)}
    <div style="padding:10px 14px 0"><form class="search" id="sf"><span>🔍</span><input id="q" value="${esc(q)}" placeholder="Joy nomini qidirish" enterkeyhint="search"></form></div>
    <div class="filters">
      <span class="chip"><select id="sort">
        <option value="rating">⭐ Reyting</option><option value="distance">📍 Yaqinlik</option><option value="name">🔤 Nomi</option><option value="new">🆕 Yangi</option>
      </select></span>
      <button class="chip ${f.open ? 'on' : ''}" data-f="open">🟢 Hozir ochiq</button>
      <button class="chip ${f.parking ? 'on' : ''}" data-f="parking">🅿️ Parkovka</button>
      <button class="chip ${f.free ? 'on' : ''}" data-f="free">🪑 Bo'sh joy bor</button>
    </div>
    ${cat ? '' : `<div class="filters">${state.categories.map((c) => `<a class="chip" href="#/category/${c.id}">${c.icon} ${esc(c.name)}</a>`).join('')}</div>`}
    <div class="section"><div class="list" id="list"><div class="loading">Yuklanmoqda…</div></div></div>`;
  const sortSel = $view.querySelector('#sort'); sortSel.value = f.sort;
  const load = async () => {
    const params = new URLSearchParams({ sort: f.sort });
    if (category) params.set('category', category);
    const qv = $view.querySelector('#q').value.trim(); if (qv) params.set('q', qv);
    if (f.open) params.set('open', '1'); if (f.parking) params.set('parking', '1'); if (f.free) params.set('free', '1');
    if (f.sort === 'distance' || state.loc) {
      const loc = await getLocation();
      if (loc) { params.set('lat', loc.lat); params.set('lng', loc.lng); } else if (f.sort === 'distance') toast('Joylashuvni aniqlab bo\'lmadi');
    }
    const rows = await api('/places?' + params);
    const list = $view.querySelector('#list'); if (!list) return;
    list.innerHTML = rows.length ? rows.map(placeCard).join('') : emptyBox('🔍', 'Hech narsa topilmadi. Filtrlarni o\'zgartirib ko\'ring.');
  };
  sortSel.onchange = () => { f.sort = sortSel.value; load(); };
  $view.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { f[b.dataset.f] = !f[b.dataset.f]; b.classList.toggle('on'); haptic(); load(); });
  $view.querySelector('#sf').addEventListener('submit', (e) => { e.preventDefault(); $view.querySelector('#q').blur(); load(); });
  let t; $view.querySelector('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 350); });
  await load();
}

async function screenPlace(id) {
  const p = await api(`/places/${id}`);
  const share = state.botUsername ? `https://t.me/${state.botUsername}?start=place_${p.id}` : location.href;
  const extraRows = [
    ['🕒', 'Ish vaqti:', hours(p) + (p.open_now ? ' <span class="badge open">Ochiq</span>' : ' <span class="badge closed">Yopiq</span>')],
    p.price && ['💰', 'Narxi:', esc(p.price)],
    ['🅿️', 'Parkovka:', p.parking ? 'Bor' : "Yo'q"],
    p.free_seats != null && ['🪑', "Bo'sh joy:", p.free_seats > 0 ? `Bor (${p.free_seats})` : "Yo'q"],
    p.extra && ['ℹ️', "Qo'shimcha ma'lumotlar:", esc(p.extra)],
  ].filter(Boolean);
  $view.innerHTML = `
    ${inTelegram ? '' : `<div class="topbar"><button class="icon-btn" onclick="history.back()">←</button><h1>${esc(p.name)}</h1></div>`}
    ${p.images.length ? `<div class="gallery" id="gal"><div class="car-track">${p.images.map((u) => `<div class="slide"><img src="${esc(u)}" alt=""></div>`).join('')}</div>
      ${p.images.length > 1 ? `<div class="dots">${p.images.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}</div>`
      : `<div class="noimg">${catOf(p.category).icon}</div>`}
    <div class="detail">
      <h1>${esc(p.name)}</h1>
      <div class="addr">${catOf(p.category).icon} ${esc(catOf(p.category).name)}${p.address ? ` · Manzil: ${esc(p.address)}` : ''}</div>
      <div class="rating-row">${stars(p.rating)} <b>${p.rating || '—'}</b> <span style="color:var(--muted)">(${p.reviews_count})</span></div>
      <div class="actions">
        <button class="act ${p.is_favorite ? 'on' : ''}" id="fav"><span class="ic">${p.is_favorite ? '❤️' : '🤍'}</span>Sevimli</button>
        <button class="act" id="route"><span class="ic">🧭</span>Yo'nalish</button>
        <button class="act" id="share"><span class="ic">📤</span>Ulashish</button>
      </div>
      ${p.description ? `<p style="margin:6px 2px 10px">${esc(p.description)}</p>` : ''}
      ${p.lat != null ? '<div class="minimap" id="mm"></div>' : ''}
      <div class="info">${extraRows.map(([ic, k, v]) => `<div class="info-row"><span class="ic">${ic}</span><div><span class="k">${k}</span> ${v}</div></div>`).join('')}</div>
      ${p.can_edit ? `<a class="btn ghost block" href="#/biz/place/${p.id}/edit">✏️ Tahrirlash</a>` : ''}
      <div class="reviews-box">
        <h3>Izohlar :</h3>
        <form class="review-form" id="rf">
          <div class="star-pick" id="sp">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}">★</button>`).join('')}</div>
          <textarea id="rt" rows="2" placeholder="Izoh qoldirish..." maxlength="1000"></textarea>
          <button class="btn blue small block" style="margin-top:8px">Yuborish</button>
        </form>
        <div id="revs">${p.reviews.length ? p.reviews.map((r) => `
          <div class="review"><span class="face">${r.rating >= 4 ? '😃' : r.rating === 3 ? '😐' : '😠'}</span>
          <div class="bubble"><div class="who">${esc(r.author)} <span class="when">${'★'.repeat(r.rating)} · ${fmtDate(r.created_at)}</span></div>${esc(r.text) || '<i>—</i>'}
          ${r.user_id === state.me.id || state.me.is_admin ? `<div style="text-align:right"><button class="when" data-del="${r.id}">o'chirish</button></div>` : ''}</div></div>`).join('')
          : '<div style="text-align:center;color:var(--muted);padding:10px">Hali izoh yo\'q. Birinchi bo\'ling!</div>'}</div>
      </div>
    </div>
    <div class="sticky-actions" style="${p.bookable ? '' : 'grid-template-columns:1fr'}">
      ${p.phone ? `<a class="btn green" href="${telHref(p.phone)}">📞 ${esc(p.phone)}</a>` : ''}
      ${p.bookable ? '<button class="btn blue" id="book">🗓 Bron qilish</button>' : ''}
    </div>`;

  if (p.images.length > 1) bindCarousel($view.querySelector('#gal'));
  if (p.lat != null && window.L) {
    const m = L.map('mm', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false }).setView([p.lat, p.lng], 15);
    mapTiles(m); L.marker([p.lat, p.lng]).addTo(m);
    m.on('click', () => go(`#/map?focus=${p.id}`));
  }
  $view.querySelector('#fav').onclick = async (e) => {
    const r = await api(`/places/${p.id}/favorite`, { method: 'POST' }); haptic('medium');
    const b = e.currentTarget; b.classList.toggle('on', r.is_favorite); b.querySelector('.ic').textContent = r.is_favorite ? '❤️' : '🤍';
    toast(r.is_favorite ? "Sevimlilarga qo'shildi" : "Sevimlilardan olib tashlandi");
  };
  $view.querySelector('#route').onclick = () => {
    const url = p.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' ' + p.address)}`;
    inTelegram ? tg.openLink(url) : window.open(url, '_blank');
  };
  $view.querySelector('#share').onclick = () => {
    const url = `https://t.me/share/url?url=${encodeURIComponent(share)}&text=${encodeURIComponent('📍 ' + p.name + ' — DUOVEL')}`;
    inTelegram ? tg.openTelegramLink(url) : (navigator.clipboard?.writeText(share), toast('Havola nusxalandi'));
  };
  let rating = 0;
  const sp = $view.querySelectorAll('#sp button');
  sp.forEach((b) => b.onclick = () => { rating = +b.dataset.n; sp.forEach((x) => x.classList.toggle('on', +x.dataset.n <= rating)); haptic(); });
  $view.querySelector('#rf').onsubmit = async (e) => {
    e.preventDefault();
    if (!rating) return toast('Avval yulduzcha bilan baholang');
    try { await api(`/places/${p.id}/reviews`, { method: 'POST', body: { rating, text: $view.querySelector('#rt').value } }); toast('Izohingiz uchun rahmat!'); screenPlace(id); }
    catch (err) { toast(err.message); }
  };
  $view.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!(await confirmBox("Izohni o'chirasizmi?"))) return;
    await api(`/reviews/${b.dataset.del}`, { method: 'DELETE' }); screenPlace(id);
  });
  $view.querySelector('#book')?.addEventListener('click', () => openBooking(p));
}

function openBooking(p) {
  // Toshkent vaqti (UTC+5) bo'yicha: keyingi to'liq soat
  const tash = new Date(Date.now() + 5 * 3600e3);
  const today = tash.toISOString().slice(0, 10);
  const next = new Date(tash.getTime() + 3600e3);
  const defDate = next.toISOString().slice(0, 10);
  const t = `${String(next.getUTCHours()).padStart(2, '0')}:00`;
  sheet(`<h3>🗓 Bron qilish — ${esc(p.name)}</h3>
    <form class="form" id="bf">
      <div class="row2">
        <div class="field"><label>Sana</label><input type="date" name="date" min="${today}" value="${defDate}" required></div>
        <div class="field"><label>Vaqt</label><input type="time" name="time" value="${t}" required></div>
      </div>
      <div class="field"><label>${p.category === 'hotel' ? 'Mehmonlar soni' : 'Kishilar soni'}</label><input type="number" name="people" min="1" max="100" value="2" required></div>
      <div class="field"><label>Telefon raqam</label><input type="tel" name="phone" value="${esc(state.me.phone || '')}" placeholder="+998 __ ___ __ __" required></div>
      <div class="field"><label>Izoh (ixtiyoriy)</label><textarea name="note" rows="2" placeholder="Masalan: deraza yonidagi stol"></textarea></div>
      <div class="err" id="be"></div>
      <button class="btn blue block">Tasdiqlash</button>
    </form>`, (el, close) => {
    el.querySelector('#bf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        const r = await api(`/places/${p.id}/bookings`, { method: 'POST', body });
        close(); haptic('heavy'); try { tg?.HapticFeedback?.notificationOccurred('success'); } catch {}
        await alertBox(`Bron #${r.id} yuborildi! Joy egasi tasdiqlagach, bot orqali xabar olasiz.`);
        go('#/bookings');
      } catch (err) { el.querySelector('#be').textContent = err.message; btn.disabled = false; }
    };
  });
}

async function screenMap(params) {
  const cat = params.get('c') || ''; const focus = Number(params.get('focus')) || null;
  $view.innerHTML = `<div class="map-filters"><div class="filters" style="padding-top:0">
      <button class="chip ${cat ? '' : 'on'}" data-c="">Barchasi</button>
      ${state.categories.map((c) => `<button class="chip ${cat === c.id ? 'on' : ''}" data-c="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}
    </div></div><div class="fullmap" id="fm"></div>`;
  if (!window.L) { $view.innerHTML = emptyBox('🗺️', "Xarita yuklanmadi. Internetni tekshiring."); return; }
  const map = L.map('fm', { zoomControl: false }).setView(DEFAULT_CENTER, 13); mapTiles(map);
  const layer = L.layerGroup().addTo(map);
  const icon = (c) => L.divIcon({ className: '', html: `<div style="width:38px;height:38px;border-radius:50%;background:#2fcf3f;display:grid;place-items:center;font-size:20px;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)">${catOf(c).icon}</div>`, iconSize: [38, 38], iconAnchor: [19, 19] });
  const load = async (c) => {
    const rows = (await api('/places' + (c ? `?category=${c}` : ''))).filter((p) => p.lat != null);
    layer.clearLayers(); const pts = [];
    rows.forEach((p) => {
      const mk = L.marker([p.lat, p.lng], { icon: icon(p.category) }).addTo(layer)
        .bindPopup(`<div class="mpop"><b>${esc(p.name)}</b>${stars(p.rating)} ${p.rating || ''}<br>🕒 ${hours(p)} ${p.open_now ? '🟢' : '🔴'}<br><a href="#/place/${p.id}">Batafsil →</a></div>`);
      pts.push([p.lat, p.lng]);
      if (p.id === focus) setTimeout(() => { map.setView([p.lat, p.lng], 16); mk.openPopup(); }, 50);
    });
    if (pts.length && !focus) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
  };
  $view.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { $view.querySelectorAll('[data-c]').forEach((x) => x.classList.remove('on')); b.classList.add('on'); load(b.dataset.c); });
  const locBtn = L.control({ position: 'bottomright' });
  locBtn.onAdd = () => { const d = L.DomUtil.create('button', 'icon-btn'); d.style.background = '#fff'; d.style.boxShadow = 'var(--shadow)'; d.textContent = '📍';
    d.onclick = async (e) => { e.stopPropagation(); const l = await getLocation(); if (!l) return toast("Joylashuvni aniqlab bo'lmadi");
      map.setView([l.lat, l.lng], 15); L.circleMarker([l.lat, l.lng], { radius: 8, color: '#1b8fdc', fillOpacity: .9 }).addTo(map); }; return d; };
  locBtn.addTo(map);
  await load(cat);
}

async function screenFavorites() {
  const rows = await api('/favorites');
  $view.innerHTML = `${topbar('🔖 Sevimlilar')}<div class="section"><div class="list">${rows.length ? rows.map(placeCard).join('')
    : emptyBox('🤍', "Sevimli joylaringiz shu yerda saqlanadi.<br>Joy sahifasida ❤️ tugmasini bosing.", '<a class="btn blue" style="margin:16px auto 0;width:max-content" href="#/">Joylarni ko\'rish</a>')}</div></div>`;
}

function bookingCard(b, owner = false) {
  return `<div class="bcard">
    <div class="top"><b>${esc(b.place_name)}</b><span class="st ${b.status}">${b.status_text}</span></div>
    <div class="meta">#${b.id} · 📅 ${b.date} ⏰ ${b.time} · 👥 ${b.people} kishi</div>
    ${owner ? `<div class="meta">👤 ${esc(b.user_name || '')}${b.username ? ` (@${esc(b.username)})` : ''} · 📞 ${b.phone ? `<a href="${telHref(b.phone)}">${esc(b.phone)}</a>` : '—'}</div>` : ''}
    ${b.note ? `<div class="meta">📝 ${esc(b.note)}</div>` : ''}
    <div class="btns">
      ${owner && b.status === 'pending' ? `<button class="btn green small" data-st="confirmed" data-id="${b.id}">✅ Tasdiqlash</button><button class="btn danger small" data-st="rejected" data-id="${b.id}">❌ Rad etish</button>` : ''}
      ${!owner && ['pending', 'confirmed'].includes(b.status) ? `<button class="btn danger small" data-cancel="${b.id}">Bekor qilish</button>` : ''}
      ${!owner ? `<a class="btn ghost small" href="#/place/${b.place_id}">Joyni ko'rish</a>` : ''}
      ${!owner && b.place_phone ? `<a class="btn ghost small" href="${telHref(b.place_phone)}">📞</a>` : ''}
    </div></div>`;
}

const liveBadge = () => (state.features?.realtime ? '<span class="badge" id="live">🟡 Ulanmoqda</span>' : '');

async function screenBookings() {
  $view.innerHTML = `${topbar('🛒 Buyurtmalarim', liveBadge())}<div class="section"><div class="list" id="blist"><div class="loading">Yuklanmoqda…</div></div></div>`;
  const load = async () => {
    const rows = await api('/bookings');
    const list = $view.querySelector('#blist'); if (!list) return;
    list.innerHTML = rows.length ? rows.map((b) => bookingCard(b)).join('')
      : emptyBox('🗓', "Hali bronlar yo'q.<br>Mehmonxona, restoran yoki game clubni bron qilib ko'ring!", '<a class="btn blue" style="margin:16px auto 0;width:max-content" href="#/">Joy tanlash</a>');
    list.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = async () => {
      if (!(await confirmBox('Bronni bekor qilasizmi?'))) return;
      try { await api(`/bookings/${b.dataset.cancel}/cancel`, { method: 'POST' }); toast('Bron bekor qilindi'); load(); } catch (e) { toast(e.message); }
    });
  };
  await load();
  startLive('mine', () => { toast('Bron holati yangilandi'); load(); });
}

async function screenProfile() {
  const me = state.me; const biz = me.type === 'business' || me.is_admin;
  const photo = tg?.initDataUnsafe?.user?.photo_url;
  const [favs, books] = await Promise.all([api('/favorites'), api('/bookings')]);
  let bizStats = '';
  if (biz) {
    const [places, incoming] = await Promise.all([api('/my/places'), api('/my/bookings')]);
    const pend = incoming.filter((b) => b.status === 'pending').length;
    bizStats = `<div class="menu">
      <div style="padding:12px 14px 4px;font-weight:800;color:var(--muted);font-size:12px">🏢 BIZNES KABINET${me.business_name ? ' — ' + esc(me.business_name) : ''}</div>
      <a href="#/biz/places"><span class="ic">🏪</span>Mening joylarim <span class="badge">${places.length}</span><span class="arrow">›</span></a>
      <a href="#/biz/place/new"><span class="ic">➕</span>Yangi joy qo'shish<span class="arrow">›</span></a>
      <a href="#/biz/bookings"><span class="ic">📥</span>Kelgan bronlar ${pend ? `<span class="badge closed">${pend} yangi</span>` : ''}<span class="arrow">›</span></a>
    </div>`;
  }
  $view.innerHTML = `
    <div class="profile-head"><div class="avatar">${photo ? `<img src="${esc(photo)}" alt="">` : esc((me.full_name || me.first_name || '?')[0])}</div>
      <div><h2>${esc(me.full_name || me.first_name)}</h2><div class="sub">${me.type === 'business' ? '🏢 Biznes akkaunt' : '👤 Shaxsiy akkaunt'}${me.username ? ' · @' + esc(me.username) : ''}</div><div class="sub">📞 ${esc(me.phone || '—')}</div></div></div>
    <div class="stat-row"><div class="stat"><b>${favs.length}</b><span>Sevimli</span></div><div class="stat"><b>${books.length}</b><span>Bronlar</span></div><div class="stat"><b>${books.filter((b) => b.status === 'confirmed').length}</b><span>Tasdiqlangan</span></div></div>
    ${bizStats}
    <div class="menu">
      <a href="#/favorites"><span class="ic">🔖</span>Sevimlilar<span class="arrow">›</span></a>
      <a href="#/bookings"><span class="ic">🛒</span>Buyurtmalarim<span class="arrow">›</span></a>
      <a href="#/register"><span class="ic">✏️</span>Ma'lumotlarni tahrirlash${me.type === 'personal' ? ' / Biznesga o\'tish' : ''}<span class="arrow">›</span></a>
      <a href="#/map"><span class="ic">🗺️</span>Xarita<span class="arrow">›</span></a>
      <a href="#/about"><span class="ic">ℹ️</span>DUOVEL haqida<span class="arrow">›</span></a>
    </div>`;
}

function screenAbout() {
  $view.innerHTML = `${topbar('DUOVEL haqida')}
    <div class="section" style="text-align:center"><img src="/img/logo.png" style="width:200px;margin:10px auto"><img src="/img/hero.jpg" style="border-radius:16px;margin:8px auto"></div>
    <div class="section"><div class="menu" style="margin:0;padding:14px;line-height:1.55">
      <b>Yagona platforma</b> — barcha manzillarni toping, sayohat paketlari, mehmonxonalarga buyurtma bering, manzillar haqida to'liq ma'lumotga ega bo'ling.<br><br>
      🌍 <b>Chet ellik sayohatchilar</b> — eng qiziqarli joylarni toping, sayohat rejangizni tuzing, xizmatlarni oldindan bron qiling.<br>
      🏠 <b>Mahalliy sayohatchilar</b> — sayohat maskanlarini ulashing va qiziqishlaringizga mos joylarni toping.<br>
      🏨 <b>Turizm sohasidagi bizneslar</b> — xizmatlaringizni joylashtiring, mehmonxona, restoran va ekskursiyalarni ro'yxatdan o'tkazing.
    </div></div>`;
}

// ---------------- registration ----------------
function screenRegister() {
  const me = state.me; let type = me.type || 'personal';
  const editing = !!me.registered;
  $tabbar.classList.toggle('hidden', !editing);
  const render = () => {
    $view.innerHTML = `<div class="auth"><form class="auth-card" id="rf">
      <img class="logo" src="/img/logo.png" alt="DUOVEL">
      <h1>${editing ? "Ma'lumotlarim" : "Ro'yxatdan o'tish"}</h1>
      <div class="seg"><label><input type="radio" name="type" value="personal" ${type === 'personal' ? 'checked' : ''}>Shaxsiy</label>
        <label><input type="radio" name="type" value="business" ${type === 'business' ? 'checked' : ''}>Biznes</label></div>
      ${type === 'business' ? `
        <div class="ifield"><span class="ic">🪪</span><input name="business_id" inputmode="numeric" placeholder="Shaxsiy raqam (STIR)" value="${esc(me.business_id || '')}" required></div>
        <div class="ifield"><span class="ic">🏢</span><input name="business_name" placeholder="Biznes nomi" value="${esc(me.business_name || '')}" required></div>` : ''}
      <div class="ifield"><span class="ic">📞</span><input name="phone" type="tel" placeholder="Telefon raqam" value="${esc(me.phone || '')}" required>${inTelegram ? '<button type="button" class="side" id="share">Telegram</button>' : ''}</div>
      <div class="ifield"><span class="ic">👤</span><input name="full_name" placeholder="F.I.SH" value="${esc(me.full_name || [me.first_name, me.last_name].filter(Boolean).join(' '))}" ${type === 'personal' ? 'required' : ''}></div>
      <div class="err" id="re"></div>
      <button class="btn blue">${type === 'business' ? (editing ? 'Saqlash' : 'Keyingisi →') : editing ? 'Saqlash' : "Ro'yxatdan o'tish"}</button>
      <div class="note">🔐 Parol shart emas — kirish Telegram akkauntingiz orqali xavfsiz amalga oshiriladi.</div>
    </form></div>`;
    $view.querySelectorAll('input[name=type]').forEach((r) => r.onchange = () => { type = r.value; render(); });
    $view.querySelector('#share')?.addEventListener('click', () => {
      tg.requestContact(async (ok, resp) => {
        if (!ok) return;
        const ph = resp?.responseUnsafe?.contact?.phone_number;
        if (ph) $view.querySelector('[name=phone]').value = ph.startsWith('+') ? ph : '+' + ph;
        else setTimeout(async () => { const r = await api('/me'); if (r.user.phone) $view.querySelector('[name=phone]').value = r.user.phone; }, 1200);
      });
    });
    $view.querySelector('#rf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      try {
        const r = await api('/register', { method: 'POST', body });
        state.me = { ...state.me, ...r.user };
        haptic('medium');
        if (!editing && body.type === 'business') { toast("Biznes akkaunt yaratildi! Endi joyingizni qo'shing."); go('#/biz/place/new'); }
        else { toast(editing ? 'Saqlandi' : 'Xush kelibsiz!'); go(editing ? '#/profile' : '#/'); }
        route();
      } catch (err) { $view.querySelector('#re').textContent = err.message; }
    };
  };
  render();
}

// ---------------- business ----------------
async function screenBizPlaces() {
  const rows = await api('/my/places' + (state.me.is_admin ? '?all=1' : ''));
  $view.innerHTML = `${topbar('🏪 Mening joylarim', '<a class="icon-btn" href="#/biz/place/new">➕</a>')}
    <div class="section"><div class="list">${rows.length ? rows.map((p) => `
      <div class="bcard"><div class="top"><b>${catOf(p.category).icon} ${esc(p.name)}</b><span class="badge ${p.open_now ? 'open' : 'closed'}">${p.open_now ? 'Ochiq' : 'Yopiq'}</span></div>
      <div class="meta">${stars(p.rating)} ${p.rating || '—'} · ${p.reviews_count} izoh · 🕒 ${hours(p)}</div>
      <div class="top"><span class="meta">🪑 Bo'sh joylar:</span><div class="seats"><button data-s="-1" data-id="${p.id}">−</button><b id="s${p.id}">${p.free_seats ?? '—'}</b><button data-s="1" data-id="${p.id}">+</button></div></div>
      <div class="btns"><a class="btn ghost small" href="#/place/${p.id}">Ko'rish</a><a class="btn blue small" href="#/biz/place/${p.id}/edit">✏️ Tahrirlash</a><button class="btn danger small" data-del="${p.id}">🗑</button></div></div>`).join('')
      : emptyBox('🏪', "Hali joy qo'shmagansiz.", '<a class="btn blue" style="margin:16px auto 0;width:max-content" href="#/biz/place/new">➕ Joy qo\'shish</a>')}</div></div>`;
  $view.querySelectorAll('[data-s]').forEach((b) => b.onclick = async () => {
    const el = $view.querySelector('#s' + b.dataset.id); const cur = Number(el.textContent) || 0;
    const r = await api(`/my/places/${b.dataset.id}/seats`, { method: 'PATCH', body: { free_seats: Math.max(0, cur + Number(b.dataset.s)) } });
    el.textContent = r.free_seats; haptic();
  });
  $view.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!(await confirmBox("Joyni butunlay o'chirasizmi? Izohlar va bronlar ham o'chadi."))) return;
    await api(`/my/places/${b.dataset.del}`, { method: 'DELETE' }); toast("O'chirildi"); screenBizPlaces();
  });
}

async function screenBizBookings() {
  $view.innerHTML = `${topbar('📥 Kelgan bronlar', liveBadge())}<div class="section"><div class="list" id="blist"><div class="loading">Yuklanmoqda…</div></div></div>`;
  const load = async () => {
    const rows = await api('/my/bookings');
    const list = $view.querySelector('#blist'); if (!list) return;
    list.innerHTML = rows.length ? rows.map((b) => bookingCard(b, true)).join('') : emptyBox('📭', "Hozircha bronlar yo'q.");
    list.querySelectorAll('[data-st]').forEach((b) => b.onclick = async () => {
      try { await api(`/my/bookings/${b.dataset.id}/status`, { method: 'POST', body: { status: b.dataset.st } }); haptic('medium'); toast('Mijozga xabar yuborildi'); load(); }
      catch (e) { toast(e.message); }
    });
  };
  await load();
  startLive('owner', () => { toast('Bronlar yangilandi'); load(); });
}

async function screenBizEdit(id) {
  const p = id ? await api(`/places/${id}`) : { category: 'restaurant', name: '', description: '', address: '', lat: null, lng: null, phone: state.me.phone || '', open_time: '09:00', close_time: '22:00', is_24h: false, price: '', parking: false, free_seats: null, extra: '', images: [], bookable: true };
  let images = [...(p.images || [])];
  $view.innerHTML = `${topbar(id ? 'Joyni tahrirlash' : "Yangi joy qo'shish")}
    <form class="form" id="pf">
      <div class="field"><label>Kategoriya</label><select name="category">${state.categories.map((c) => `<option value="${c.id}" ${p.category === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Joy nomi *</label><input name="name" value="${esc(p.name)}" required maxlength="120"></div>
      <div class="field"><label>Rasmlar va videolar (rasm)</label><div class="img-grid" id="ig"></div><input type="file" id="file" accept="image/*" multiple hidden></div>
      <div class="field"><label style="display:flex;justify-content:space-between;align-items:center">Joy tavsifi
        ${state.features?.ai ? '<button type="button" class="btn ghost small" id="aidesc" style="height:28px">✨ AI bilan yozish</button>' : ''}</label>
        <textarea name="description" rows="3" maxlength="2000">${esc(p.description)}</textarea></div>
      <div class="field"><label>Manzil</label><input name="address" value="${esc(p.address)}" maxlength="300"></div>
      <div class="field"><label>Joylashuv (xaritaga bosing)</label><div class="pickmap" id="pm"></div>
        <div class="row2" style="margin-top:6px"><input class="input" name="lat" placeholder="Kenglik" value="${p.lat ?? ''}" inputmode="decimal"><input class="input" name="lng" placeholder="Uzunlik" value="${p.lng ?? ''}" inputmode="decimal"></div>
        <button type="button" class="btn ghost small block" id="myloc" style="margin-top:6px">📍 Hozirgi joylashuvim</button></div>
      <div class="field"><label>Telefon raqami</label><input name="phone" type="tel" value="${esc(p.phone)}" placeholder="+998 __ ___ __ __"></div>
      <label class="check"><input type="checkbox" name="is_24h" ${p.is_24h ? 'checked' : ''}> 24/7 ishlaydi</label>
      <div class="row2" id="hrs"><div class="field"><label>Ochilish</label><input type="time" name="open_time" value="${p.open_time}"></div><div class="field"><label>Yopilish</label><input type="time" name="close_time" value="${p.close_time}"></div></div>
      <div class="field"><label>Narxi</label><input name="price" value="${esc(p.price)}" placeholder="Masalan: o'rtacha chek 80 000 so'm" maxlength="200"></div>
      <label class="check"><input type="checkbox" name="parking" ${p.parking ? 'checked' : ''}> 🅿️ Parkovka bor</label>
      <div class="field"><label>Bo'sh joylar soni (bo'sh qoldirsangiz ko'rsatilmaydi)</label><input type="number" min="0" name="free_seats" value="${p.free_seats ?? ''}"></div>
      <label class="check"><input type="checkbox" name="bookable" ${p.bookable ? 'checked' : ''}> 🗓 Bron qilish imkoniyati</label>
      <div class="field"><label>Qo'shimcha ma'lumotlar</label><textarea name="extra" rows="2" maxlength="1000">${esc(p.extra)}</textarea></div>
      <div class="err" id="pe"></div>
      <button class="btn blue block">${id ? 'Saqlash' : "Qo'shish"}</button>
    </form>`;
  const form = $view.querySelector('#pf');
  const ig = $view.querySelector('#ig'); const file = $view.querySelector('#file');
  const drawImgs = () => {
    ig.innerHTML = images.map((u, i) => `<div class="im"><img src="${esc(u)}"><button type="button" data-rm="${i}">✕</button></div>`).join('') + (images.length < 10 ? '<button type="button" class="add" id="addimg">＋</button>' : '');
    ig.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { images.splice(+b.dataset.rm, 1); drawImgs(); });
    ig.querySelector('#addimg')?.addEventListener('click', () => file.click());
  };
  drawImgs();
  file.onchange = async () => {
    for (const f of [...file.files].slice(0, 10 - images.length)) {
      try { toast('Rasm yuklanmoqda…'); const data = await resizeImage(f); const r = await api('/upload', { method: 'POST', body: { data } }); images.push(r.url); drawImgs(); }
      catch (e) { toast(e.message || 'Rasmni yuklab bo\'lmadi'); }
    }
    file.value = '';
  };
  $view.querySelector('#aidesc')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = '✨ Yozilmoqda…';
    try {
      const r = await api('/my/ai-describe', { method: 'POST', body: { name: form.name.value, category: form.category.value, address: form.address.value, price: form.price.value, extra: form.extra.value } });
      form.description.value = r.text; haptic('medium');
    } catch (err) { toast(err.message); }
    finally { btn.disabled = false; btn.textContent = '✨ AI bilan yozish'; }
  });
  const hrs = $view.querySelector('#hrs'); const h24 = form.is_24h;
  const updH = () => hrs.classList.toggle('hidden', h24.checked); h24.onchange = updH; updH();
  if (window.L) {
    const start = p.lat != null ? [p.lat, p.lng] : DEFAULT_CENTER;
    const m = L.map('pm', { attributionControl: false }).setView(start, p.lat != null ? 16 : 12); mapTiles(m);
    let mk = p.lat != null ? L.marker(start).addTo(m) : null;
    const setPt = (lat, lng) => { form.lat.value = lat.toFixed(6); form.lng.value = lng.toFixed(6); mk ? mk.setLatLng([lat, lng]) : (mk = L.marker([lat, lng]).addTo(m)); };
    m.on('click', (e) => setPt(e.latlng.lat, e.latlng.lng));
    $view.querySelector('#myloc').onclick = async () => { const l = await getLocation(); if (!l) return toast("Joylashuvni aniqlab bo'lmadi"); setPt(l.lat, l.lng); m.setView([l.lat, l.lng], 16); };
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const body = { ...fd, is_24h: form.is_24h.checked, parking: form.parking.checked, bookable: form.bookable.checked, images };
    const btn = form.querySelector('button.btn.blue'); btn.disabled = true;
    try {
      const r = await api(id ? `/my/places/${id}` : '/my/places', { method: id ? 'PUT' : 'POST', body });
      toast('Saqlandi ✅'); haptic('medium'); go(`#/place/${r.id}`);
    } catch (err) { $view.querySelector('#pe').textContent = err.message; btn.disabled = false; }
  };
}

// ---------------- router ----------------
const ROOT_TABS = { '/': 'home', '/favorites': 'favorites', '/bookings': 'bookings', '/profile': 'profile' };

async function route() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const params = new URLSearchParams(qs || '');
  window.scrollTo(0, 0);
  document.getElementById('sheet-root').innerHTML = '';
  stopLive();

  if (!state.me.registered && path !== '/register') return go('#/register');

  const tab = ROOT_TABS[path];
  $tabbar.classList.toggle('hidden', path === '/register' && !state.me.registered);
  $tabbar.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (tab || (path.startsWith('/biz') ? 'profile' : ''))));
  $view.classList.toggle('no-tabbar', $tabbar.classList.contains('hidden'));
  if (inTelegram) { tab || (path === '/register' && !state.me.registered) ? tg.BackButton.hide() : tg.BackButton.show(); }

  let m;
  try {
    if (path === '/') await screenHome();
    else if (path === '/register') screenRegister();
    else if (path === '/search') await screenList({ q: params.get('q') || '' });
    else if ((m = path.match(/^\/category\/(\w+)$/))) await screenList({ category: m[1] });
    else if ((m = path.match(/^\/place\/(\d+)$/))) await screenPlace(m[1]);
    else if (path === '/map') await screenMap(params);
    else if (path === '/favorites') await screenFavorites();
    else if (path === '/bookings') await screenBookings();
    else if (path === '/profile') await screenProfile();
    else if (path === '/about') screenAbout();
    else if (path === '/biz/places') await screenBizPlaces();
    else if (path === '/biz/bookings') await screenBizBookings();
    else if (path === '/biz/place/new') await screenBizEdit(null);
    else if ((m = path.match(/^\/biz\/place\/(\d+)\/edit$/))) await screenBizEdit(m[1]);
    else go('#/');
  } catch (e) {
    console.error(e);
    $view.innerHTML = `${topbar('Xato')}${emptyBox('⚠️', esc(e.message), '<a class="btn blue" style="margin:16px auto 0;width:max-content" href="#/">Bosh sahifa</a>')}`;
  }
}

async function boot() {
  if (tg) {
    tg.ready(); tg.expand();
    try { tg.setHeaderColor('#ffffff'); tg.setBackgroundColor('#f4f6f9'); tg.disableVerticalSwipes?.(); } catch {}
    tg.BackButton.onClick(() => history.length > 1 ? history.back() : go('#/'));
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
