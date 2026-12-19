'use strict';
// Packr on the web, for a partner without an iPhone.
// Everything lives on the iPhone of the person who sent the link. That phone copies it to a private space
// online that only this link opens, and takes back anything changed here.

const API = 'https://dgncznswtxudxndubxrd.supabase.co/rest/v1/rpc/';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRnbmN6bnN3dHh1ZHhuZHVieHJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2NDEwNDksImV4cCI6MjExMDIxNzA0OX0.zu8Ig8iLS_BRjAel_v2Kbe738wu67dkLXS8cDdNQWag';
const REF = 978307200; // Apple's dates count seconds from 1 January 2001.
const DAY = 86400000;

const KINDS = {
  activity: ['🎟️', '#34C759', 'Activity'], food: ['🍴', '#FF9500', 'Food'], flight: ['✈️', '#0A7AFF', 'Flight'],
  stay: ['🛏️', '#AF52DE', 'Stay'], train: ['🚆', '#00C7BE', 'Train'], car: ['🚗', '#5856D6', 'Car'], other: ['📍', '#8E8E93', 'Other'],
};
const STYLES = { beach: '#32ADE6', city: '#5856D6', ski: '#0A7AFF', outdoors: '#34C759', roadTrip: '#FF9500', family: '#FF2D55' };
const STYLE_NAMES = { beach: 'Beach', city: 'City', ski: 'Snow', outdoors: 'Outdoors', roadTrip: 'Road trip', family: 'Visiting' };
const CURRENCIES = ['GBP', 'EUR', 'USD', 'ZAR', 'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'THB', 'IDR', 'MXN', 'AED', 'SEK', 'NOK', 'DKK', 'SGD', 'HKD', 'INR', 'TRY', 'MAD', 'KES'];
const PERSON_COLORS = { a: '#0A7AFF', b: '#FF2D55' };

// MARK: Saved state

let token = location.hash.length > 20 ? location.hash.slice(1) : localStorage.getItem('packr.token');
if (location.hash.length > 20) { localStorage.setItem('packr.token', token); history.replaceState(null, '', location.pathname); }
const saveKey = 'packr.data.' + (token || '').slice(0, 8);
let db = JSON.parse(localStorage.getItem(saveKey) || 'null') || { since: 0, items: {}, pending: {} };
let ui = { tab: localStorage.getItem('packr.tab') || 'trip', trip: localStorage.getItem('packr.trip'), packOwner: null };
let online = true;

function persist() { try { localStorage.setItem(saveKey, JSON.stringify(db)); } catch (e) { /* full: keep going */ } }

// MARK: Talking to the server

async function call(fn, body = {}) {
  const res = await fetch(API + fn, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token, ...body }),
  });
  if (!res.ok) { const t = await res.text(); throw new Error(t.includes('unknown link') ? 'unknown link' : t); }
  return res.json();
}

let pulling = false;
async function pull() {
  if (pulling || !token) return;
  pulling = true;
  try {
    await push();
    let more = true;
    while (more) {
      const rows = await call('packr_pull', { p_since: db.since });
      for (const r of rows) {
        db.since = Math.max(db.since, r.seq);
        if (db.pending[r.name]) continue; // ours is newer and still on its way
        if (r.deleted) delete db.items[r.name]; else db.items[r.name] = r.payload;
      }
      more = rows.length >= 5000;
    }
    online = true;
    persist();
    render();
  } catch (e) {
    online = false;
    if (String(e.message).includes('unknown link')) { db = { since: 0, items: {}, pending: {} }; showGone(); }
  } finally { pulling = false; }
}

let pushTimer;
function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(() => push().then(render), 400); }
async function push() {
  const rows = Object.values(db.pending);
  if (!rows.length) return;
  try {
    await call('packr_push', { p_source: 'web', p_rows: rows });
    for (const r of rows) if (db.pending[r.name] === r) delete db.pending[r.name];
    persist();
    online = true;
  } catch (e) { online = false; }
}

// MARK: Records

const now2001 = () => Date.now() / 1000 - REF;
const uuid = () => crypto.randomUUID().toUpperCase();
const bridge = () => db.items._bridge || null;
const me = () => bridge()?.web || 'b';
const them = () => bridge()?.phone || 'a';
const other = p => (p === 'a' ? 'b' : 'a');

function all(kind) {
  const out = [];
  for (const [name, v] of Object.entries(db.items)) if (v && name.startsWith(kind + '_')) out.push(v);
  return out;
}
function save(kind, value) {
  const name = kind + '_' + value.id;
  if (!db.items[name]) value.addedBy = me();
  value.editedBy = me();
  value.editedAt = now2001();
  db.items[name] = value;
  db.pending[name] = { name, payload: value, deleted: false };
  persist(); render(); schedulePush();
}
function remove(kind, id) {
  const name = kind + '_' + id;
  delete db.items[name];
  db.pending[name] = { name, payload: null, deleted: true };
  persist(); render(); schedulePush();
}
const fresh = trip => ({ id: uuid(), trip, addedBy: me(), editedBy: me(), editedAt: now2001() });

// MARK: Days and times

const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY);
const dayDate = n => new Date(n * DAY);
const fmtDay = (n, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => dayDate(n).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
const dayInput = n => dayDate(n).toISOString().slice(0, 10);
const inputDay = s => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
const toDate = s => new Date((s + REF) * 1000);
const fromDate = d => d.getTime() / 1000 - REF;
const localDay = s => { const d = toDate(s); return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / DAY); };
const fmtTime = s => toDate(s).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const timeInput = s => { const d = toDate(s); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const at = (day, time) => { const [h, m] = (time || '12:00').split(':').map(Number); const d = dayDate(day); return fromDate(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m)); };

// MARK: People

function profile(p) { return db.items['profile_00000000-0000-0000-0000-00000000000' + p.toUpperCase()]; }
function nameOf(key) {
  if (key === me()) return 'You';
  if (key === 'a' || key === 'b') return profile(key)?.name || bridge()?.name || 'Partner';
  return all('guest').find(g => g.id === key)?.name || 'Someone';
}
function avatar(key, size) {
  const p = (key === 'a' || key === 'b') ? profile(key) : all('guest').find(g => g.id === key);
  const color = PERSON_COLORS[key] || '#FF9500';
  const label = key === me() ? (profile(me())?.name || 'Y') : nameOf(key);
  const style = size ? `width:${size}px;height:${size}px;font-size:${size * .42}px;` : '';
  if (p?.photo) return `<div class="avatar" style="${style}background-image:url(data:image/jpeg;base64,${p.photo})"></div>`;
  return `<div class="avatar" style="${style}background:${color}">${esc(label.slice(0, 1).toUpperCase())}</div>`;
}
function guestsOn(trip) { return all('guest').filter(g => g.trip === trip && g.gone !== true && g.coming !== false && g.fromHost !== true); }
function peopleOn(trip) { return [me(), them(), ...guestsOn(trip).map(g => g.id)]; }

// MARK: Trips

function trips() { return all('trip').sort((x, y) => x.start - y.start); }
function currentTrip() {
  const list = trips();
  const picked = list.find(t => t.id === ui.trip);
  if (picked) return picked;
  const t = today();
  return list.find(x => x.start <= t && t <= x.end) || list.find(x => x.start > t) || list[list.length - 1] || null;
}
const tripColor = t => '#' + (t.color || (STYLES[t.style] || '#0A7AFF').slice(1));
function countdown(t) {
  const n = today();
  if (n < t.start) { const d = t.start - n; return d === 1 ? 'Tomorrow' : `${d} days to go`; }
  if (n <= t.end) return `Day ${n - t.start + 1} of ${t.end - t.start + 1}`;
  return 'Done';
}

// MARK: Money

const homeCurrency = () => all('home')[0]?.currency || 'GBP';
const homeValue = e => (e.amount || 0) * (e.rate || 0);
const money = (v, c = homeCurrency()) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v); } catch (x) { return c + ' ' + v.toFixed(2); } };
const payerKey = e => e.payer || e.paidBy;
function uneven(e) { if (!e.parts) return null; const p = Object.fromEntries(Object.entries(e.parts).filter(([, v]) => v > 0 && isFinite(v))); return Object.keys(p).length ? p : null; }
function keysOf(e) {
  const u = uneven(e); if (u) return Object.keys(u).sort();
  if (e.among && e.among.length) return e.among;
  if (e.split === 'mine') return [e.paidBy];
  if (e.split === 'theirs') return [other(e.paidBy)];
  return ['a', 'b'];
}
function shares(e) {
  const u = uneven(e), home = homeValue(e);
  if (u) { const total = Object.values(u).reduce((a, b) => a + b, 0); return Object.fromEntries(Object.entries(u).map(([k, v]) => [k, home * v / total])); }
  const keys = keysOf(e), each = home / keys.length, out = {};
  for (const k of keys) out[k] = (out[k] || 0) + each;
  return out;
}
function cost(e) {
  if (e.isSettlement) return 0;
  if (!e.among && !uneven(e)) return homeValue(e);
  return Object.entries(shares(e)).reduce((s, [k, v]) => (k === 'a' || k === 'b') ? s + v : s, 0);
}
function debts(trip) {
  const net = {};
  for (const e of all('expense').filter(x => x.trip === trip)) {
    const p = payerKey(e);
    for (const [k, s] of Object.entries(shares(e))) {
      if (k === p) continue;
      if (k < p) net[k + '|' + p] = (net[k + '|' + p] || 0) + s; else net[p + '|' + k] = (net[p + '|' + k] || 0) - s;
    }
  }
  const out = [];
  for (const [pair, v] of Object.entries(net)) {
    const [a, b] = pair.split('|'), amount = Math.round(v * 100) / 100;
    if (amount) out.push(amount > 0 ? { from: a, to: b, amount } : { from: b, to: a, amount: -amount });
  }
  const rank = d => [d.from, d.to].includes(me()) ? 0 : [d.from, d.to].includes(them()) ? 1 : 2;
  return out.sort((x, y) => rank(x) - rank(y) || y.amount - x.amount);
}
function setSplit(e, payer, keys) {
  const people = keys.filter(k => k === 'a' || k === 'b'), isPerson = payer === 'a' || payer === 'b';
  delete e.parts;
  if (isPerson) { e.paidBy = payer; delete e.payer; } else { e.payer = payer; e.paidBy = e.paidBy || me(); }
  if (!isPerson || people.length !== keys.length || !keys.length) { e.among = keys; e.split = 'half'; return; }
  delete e.among;
  e.split = new Set(people).size > 1 ? 'half' : people[0] === payer ? 'mine' : 'theirs';
}
const rates = JSON.parse(localStorage.getItem('packr.rates') || '{}');
async function rate(from, to) {
  if (from === to) return 1;
  const k = from + to, saved = rates[k];
  if (saved && Date.now() - saved.t < 43200000) return saved.v;
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`).then(x => x.json());
    const v = r.rates[to]; rates[k] = { v, t: Date.now() }; localStorage.setItem('packr.rates', JSON.stringify(rates)); return v;
  } catch (x) { return saved?.v || 0; }
}

// MARK: Photos

const photoCache = {};
async function loadPhotos() {
  for (const img of document.querySelectorAll('img[data-photo]')) {
    const name = img.dataset.photo;
    if (photoCache[name]) { img.src = photoCache[name]; continue; }
    try {
      const cache = await caches.open('packr-photos');
      const hit = await cache.match('/p/' + name);
      if (hit) { photoCache[name] = URL.createObjectURL(await hit.blob()); img.src = photoCache[name]; continue; }
      const data = await call('packr_file_get', { p_name: name });
      if (!data) continue;
      const blob = await (await fetch('data:image/jpeg;base64,' + data)).blob();
      await cache.put('/p/' + name, new Response(blob));
      photoCache[name] = URL.createObjectURL(blob);
      img.src = photoCache[name];
    } catch (x) { /* try again next time */ }
  }
}
function shrink(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', .75).split(',')[1]);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// MARK: Drawing

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => document.querySelector(s);
function toast(text) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), 2200); }

function render() {
  if (!token) return showNoLink();
  if (bridge()?.off) return showGone();
  if (!bridge()) return showLoading();
  if (!profile(me())) return showWelcome();
  const trip = currentTrip();
  const tabs = [['trip', '🧳', 'Trip'], ['plan', '🗓️', 'Plan'], ['pack', '✅', 'Pack'], ['money', '💷', 'Money'], ['feed', '📸', 'Feed']];
  const body = !trip && ui.tab !== 'feed' ? noTrips() : ({ trip: tripTab, plan: planTab, pack: packTab, money: moneyTab, feed: feedTab }[ui.tab] || tripTab)(trip);
  const y = window.scrollY, focused = document.activeElement?.id;
  const typed = [...document.querySelectorAll('#app input[id]')].filter(i => i.value).map(i => [i.id, i.value]);
  $('#app').dataset.screen = '';
  $('#app').innerHTML = `<main>${body}${online ? '' : '<p class="empty">Offline. Changes will send when you\'re back online.</p>'}</main>
    <nav>${tabs.map(([k, i, l]) => `<button data-tab="${k}" class="${ui.tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</nav>`;
  window.scrollTo(0, y);
  for (const [k, v] of typed) { const i = document.getElementById(k); if (i) i.value = v; }
  if (focused) document.getElementById(focused)?.focus();
  loadPhotos();
}

function head(title, sub, button) {
  return `<header><div style="flex:1;min-width:0"><h1>${esc(title)}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${button || ''}</header>`;
}
function tripPicker(trip) {
  return trips().length > 1 ? `<button class="pill" data-act="pickTrip">${esc(trip.name || 'Trip')} ▾</button>` : '';
}
function noTrips() {
  return head('Packr', '') + `<div class="card"><div class="empty">No trips yet.<br><br><button class="btn" data-act="newTrip">New trip</button></div></div>`;
}

function tripTab(trip) {
  const n = today();
  const stops = all('stop').filter(s => s.trip === trip.id).sort((x, y) => x.start - y.start);
  const jobs = all('job').filter(j => j.trip === trip.id).sort((x, y) => (x.done - y.done) || ((x.due ?? 1e9) - (y.due ?? 1e9)));
  const nextPlans = all('plan').filter(p => p.trip === trip.id && p.start && toDate(p.end || p.start) >= new Date()).sort((x, y) => x.start - y.start).slice(0, 3);
  const pack = all('pack').filter(p => p.trip === trip.id && (p.owner === me() || p.owner === 'shared'));
  const packed = pack.filter(p => p.packed).length;
  return head(profile(me())?.name ? `Hi ${profile(me()).name.split(' ')[0]}` : 'Packr', '', `<button class="round" data-act="profile">${avatar(me(), 40)}</button>`)
    + `<div class="hero" style="background:${tripColor(trip)}" data-act="editTrip">
        <div class="big">${esc(trip.name || 'Trip')}</div>
        <div class="count">${fmtDay(trip.start, { day: 'numeric', month: 'short' })} – ${fmtDay(trip.end, { day: 'numeric', month: 'short', year: 'numeric' })} · ${countdown(trip)}</div>
        ${trip.spot ? `<div class="count">📍 ${esc(trip.spot.name)}</div>` : ''}
      </div>`
    + (nextPlans.length ? `<h2>Coming up <button data-tab="plan">See all</button></h2><div class="card">${nextPlans.map(planRow).join('')}</div>` : '')
    + (stops.length ? `<h2>Places</h2><div class="card">${stops.map(s => `<div class="row"><div class="tile" style="background:${STYLES[s.style] || '#5856D6'}">📍</div><div class="grow"><div class="title">${esc(s.name || 'Somewhere')}</div><div class="meta">${fmtDay(s.start)} – ${fmtDay(s.end)}</div></div>${s.start <= n && n <= s.end ? '<span class="pill">Now</span>' : ''}</div>`).join('')}</div>` : '')
    + `<h2>Packing</h2><div class="card"><button class="row" data-tab="pack"><div class="tile" style="background:#34C759">✓</div><div class="grow"><div class="title">${pack.length ? `${packed} of ${pack.length} packed` : 'Start your list'}</div></div><span class="meta">›</span></button></div>`
    + `<h2>To do</h2><div class="card">${jobs.map(j => `<div class="row ${j.done ? 'done' : ''}"><button class="check ${j.done ? 'on' : ''}" data-act="toggleJob" data-id="${j.id}">${j.done ? '✓' : ''}</button><div class="grow" data-act="editJob" data-id="${j.id}"><div class="title">${esc(j.title)}</div>${j.due != null || j.who ? `<div class="meta">${[j.who ? nameOf(j.who) : '', j.due != null ? fmtDay(j.due) : ''].filter(Boolean).join(' · ')}</div>` : ''}</div></div>`).join('')}
      <form class="add" data-form="job"><input id="newJob" placeholder="Add something to do" autocomplete="off"><button>Add</button></form></div>`
    + `<h2>All trips <button data-act="newTrip">New trip</button></h2><div class="card">${trips().map(t => `<button class="row" data-act="openTrip" data-id="${t.id}"><div class="dot" style="background:${tripColor(t)};margin:0 11px"></div><div class="grow"><div class="title">${esc(t.name || 'Trip')}</div><div class="meta">${fmtDay(t.start, { day: 'numeric', month: 'short' })} – ${fmtDay(t.end, { day: 'numeric', month: 'short', year: 'numeric' })}</div></div>${t.id === trip.id ? '<span class="pill">Open</span>' : ''}</button>`).join('')}</div>`;
}

function planRow(p) {
  const [icon, color] = KINDS[p.kind] || KINDS.other;
  const across = p.start && p.end && localDay(p.end) !== localDay(p.start);
  const time = p.start && !p.allDay ? fmtTime(p.start) + (p.end && p.end !== p.start ? ' – ' + (across ? fmtDay(localDay(p.end), { weekday: 'short' }) + ' ' : '') + fmtTime(p.end) : '') : p.start ? 'All day' : '';
  const keen = (p.likes || []).includes(me());
  return `<div class="row"><div class="tile" style="background:${color}" data-act="editPlan" data-id="${p.id}">${icon}</div>
    <div class="grow" data-act="editPlan" data-id="${p.id}"><div class="title">${esc(p.title || KINDS[p.kind]?.[2] || 'Plan')}</div><div class="meta">${[time, p.spot?.name].filter(Boolean).map(esc).join(' · ')}</div></div>
    <button data-act="like" data-id="${p.id}" style="font-size:20px" aria-label="Keen">${keen ? '❤️' : '🤍'}</button></div>`;
}
function planTab(trip) {
  const plans = all('plan').filter(p => p.trip === trip.id);
  const days = {};
  for (const p of plans) { const d = p.start ? localDay(p.start) : 'any'; (days[d] = days[d] || []).push(p); }
  const order = Object.keys(days).filter(k => k !== 'any').map(Number).sort((a, b) => a - b);
  const n = today();
  return head('Plan', '', `${tripPicker(trip)}<button class="round" data-act="newPlan">+</button>`)
    + (plans.length ? '' : `<div class="card"><div class="empty">Nothing planned yet.<br><br><button class="btn" data-act="newPlan">Add an activity</button></div></div>`)
    + order.map(d => `<h2>${d === n ? 'Today' : d === n + 1 ? 'Tomorrow' : fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><div class="card">${days[d].sort((x, y) => (y.allDay - x.allDay) || x.start - y.start).map(planRow).join('')}</div>`).join('')
    + (days.any ? `<h2>Any time</h2><div class="card">${days.any.map(planRow).join('')}</div>` : '');
}

function packTab(trip) {
  const owner = ui.packOwner || me();
  const items = all('pack').filter(p => p.trip === trip.id && p.owner === owner).sort((x, y) => (x.packed - y.packed) || (x.order - y.order));
  const done = items.filter(i => i.packed).length;
  const tabs = [[me(), 'Mine'], ['shared', 'Shared'], [them(), nameOf(them())]];
  return head('Pack', items.length ? `${done} of ${items.length} packed` : '', tripPicker(trip))
    + `<div class="seg">${tabs.map(([k, l]) => `<button data-act="packOwner" data-id="${k}" class="${owner === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`
    + `<div class="card">${items.map(i => `<div class="row ${i.packed ? 'done' : ''}"><button class="check ${i.packed ? 'on' : ''}" data-act="togglePack" data-id="${i.id}">${i.packed ? '✓' : ''}</button><div class="grow"><div class="title">${esc(i.title)}${i.quantity > 1 ? ` <span class="meta">×${i.quantity}</span>` : ''}</div></div><button class="meta" data-act="delPack" data-id="${i.id}" aria-label="Remove">✕</button></div>`).join('') || '<div class="empty">Nothing on this list yet.</div>'}
      <form class="add" data-form="pack"><input id="newPack" placeholder="Add an item" autocomplete="off"><button>Add</button></form></div>`;
}

function moneyTab(trip) {
  const list = all('expense').filter(e => e.trip === trip.id).sort((x, y) => (y.day - x.day) || (y.editedAt - x.editedAt));
  const spent = list.reduce((s, e) => s + cost(e), 0);
  const owed = debts(trip.id);
  const budget = trip.budget;
  return head('Money', '', `${tripPicker(trip)}<button class="round" data-act="newExpense">+</button>`)
    + `<div class="card pad"><div class="sub">Spent so far</div><div class="money">${money(spent)}</div>${budget ? `<div class="sub">${money(Math.max(0, budget - spent))} left of ${money(budget)}</div>` : ''}</div>`
    + (owed.length ? `<h2>Who owes who</h2><div class="card">${owed.map((d, i) => `<div class="row">${avatar(d.from)}<div class="grow"><div class="title">${esc(nameOf(d.from))} ${d.from === me() ? 'owe' : 'owes'} ${esc(nameOf(d.to) === 'You' ? 'you' : nameOf(d.to))}</div><div class="meta">${money(d.amount)}</div></div><button class="pill" data-act="settle" data-id="${i}">Settle</button></div>`).join('')}</div>` : '')
    + `<h2>Spending</h2><div class="card">${list.map(e => `<button class="row" data-act="editExpense" data-id="${e.id}"><div class="tile" style="background:${e.isSettlement ? '#34C759' : '#FF9500'}">${e.isSettlement ? '🤝' : '💳'}</div><div class="grow"><div class="title">${esc(e.title || (e.isSettlement ? 'Settled up' : 'Spending'))}</div><div class="meta">${esc(nameOf(payerKey(e)))} paid · ${fmtDay(e.day)}</div></div><div style="text-align:right"><div>${money(e.amount, e.currency)}</div>${e.currency !== homeCurrency() ? `<div class="meta">${money(homeValue(e))}</div>` : ''}</div></button>`).join('') || '<div class="empty">Add what you spend, and Packr works out who owes who.</div>'}</div>`;
}

function feedTab() {
  const posts = all('checkin').filter(c => c.isPrivate !== true || c.addedBy === me()).sort((x, y) => y.at - x.at).slice(0, 60);
  const photos = Object.fromEntries(all('photo').map(p => [p.id, p]));
  const tripNames = Object.fromEntries(trips().map(t => [t.id, t.name]));
  return head('Feed', '', `<button class="round" data-act="newPost">+</button>`)
    + (posts.map(c => `<div class="post"><div class="who">${avatar(c.addedBy)}<div class="grow"><b>${esc(nameOf(c.addedBy))}</b><div class="meta">${[c.title || tripNames[c.trip], toDate(c.at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })].filter(Boolean).map(esc).join(' · ')}</div></div>${c.addedBy === me() ? `<button class="meta" data-act="delPost" data-id="${c.id}">✕</button>` : ''}</div>
      ${c.photo && photos[c.photo] ? `<img data-photo="photo_${c.photo}" alt="">` : ''}
      ${c.text || c.answering?.length ? `<div class="words">${c.answering?.length ? `<div class="asked">${esc(asked(c.answering))}</div>` : ''}${esc(c.text)}</div>` : ''}</div>`).join('')
      || `<div class="card"><div class="empty">No posts yet.<br><br><button class="btn" data-act="newPost">Post a check-in</button></div></div>`);
}
const asked = names => names.length === 1 ? `${names[0]} asked if you're OK` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} asked if you're OK`;

// MARK: Screens before the app

function center(html) { if ($('#app').dataset.screen === html) return; $('#app').dataset.screen = html; $('#app').innerHTML = `<div class="center"><img class="logo" src="icon-192.png" alt="">${html}</div>`; }
function showNoLink() { center(`<h1>Packr</h1><p>Open the link your partner sent you from their iPhone.</p>`); }
function showGone() { center(`<h1>Link turned off</h1><p>This link was turned off on their iPhone. Ask them to send a new one.</p>`); }
function showLoading() { center(`<h1>Packr</h1><p>${online ? 'Getting your trips…' : 'Couldn\'t connect. Check your internet.'}</p>`); }
function showWelcome() {
  center(`<h1>Welcome to Packr</h1><p>You're joining ${esc(bridge().name || 'your partner')}. Every trip, plan and packing list is shared between you.</p>
    <form data-form="welcome"><input id="myName" placeholder="Your name" autocomplete="given-name" required><button class="btn full">Start</button></form>
    <p style="font-size:14px;margin-top:22px">Tip: in Chrome, tap ⋮ then <b>Add to Home screen</b>.</p>`);
}

// MARK: Sheets

function sheet(title, html, onSave, saveLabel = 'Save') {
  const s = $('#sheet');
  s.innerHTML = `<div><div class="sheethead"><button data-close>Cancel</button><b>${esc(title)}</b><button data-save style="font-weight:600">${saveLabel}</button></div>${html}</div>`;
  s.hidden = false;
  s.onclick = e => { if (e.target === s || e.target.closest('[data-close]')) close(); };
  s.querySelector('[data-save]').onclick = async () => { if ((await onSave(s)) !== false) close(); };
  function close() { s.hidden = true; s.innerHTML = ''; }
  return s;
}
const closeSheet = () => { $('#sheet').hidden = true; $('#sheet').innerHTML = ''; };

function pickTrip() {
  sheet('Trips', `<div class="card">${trips().map(t => `<button class="row" data-pick="${t.id}"><div class="dot" style="background:${tripColor(t)};margin:0 11px"></div><div class="grow"><div class="title">${esc(t.name)}</div><div class="meta">${fmtDay(t.start)} – ${fmtDay(t.end)}</div></div></button>`).join('')}</div>`, () => {}, '');
  $('#sheet').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) { ui.trip = b.dataset.pick; localStorage.setItem('packr.trip', ui.trip); closeSheet(); render(); } });
}

function editTrip(trip) {
  const t = trip ? { ...trip } : { ...fresh(), name: '', start: today() + 14, end: today() + 21, style: 'beach' };
  delete t.trip;
  sheet(trip ? 'Trip' : 'New trip', `<div class="card">
    <div class="field"><label>Name</label><input id="tName" value="${esc(t.name)}" placeholder="Cape Town"></div>
    <div class="field"><label>From</label><input id="tStart" type="date" value="${dayInput(t.start)}"></div>
    <div class="field"><label>To</label><input id="tEnd" type="date" value="${dayInput(t.end)}"></div>
    <div class="field"><label>Kind</label><select id="tStyle">${Object.entries(STYLE_NAMES).map(([k, v]) => `<option value="${k}" ${t.style === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Currency</label><select id="tCur"><option value="">${homeCurrency()}</option>${CURRENCIES.map(c => `<option ${t.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
  </div>${trip ? `<button class="btn red full" data-del>Delete trip</button>` : ''}`, s => {
    t.name = s.querySelector('#tName').value.trim() || 'Trip';
    t.start = inputDay(s.querySelector('#tStart').value); t.end = Math.max(t.start, inputDay(s.querySelector('#tEnd').value));
    t.style = s.querySelector('#tStyle').value;
    const cur = s.querySelector('#tCur').value; if (cur) t.currency = cur; else delete t.currency;
    save('trip', t); ui.trip = t.id; localStorage.setItem('packr.trip', t.id);
  });
  $('#sheet [data-del]')?.addEventListener('click', () => {
    if (!confirm(`Delete ${t.name} and everything in it, for both of you?`)) return;
    for (const k of ['stop', 'pack', 'job', 'plan', 'note', 'expense', 'photo', 'checkin', 'ticket', 'guest']) for (const v of all(k).filter(x => x.trip === t.id)) remove(k, v.id);
    remove('trip', t.id); ui.trip = null; closeSheet();
  });
}

function editPlan(trip, plan) {
  const p = plan ? { ...plan } : { ...fresh(trip.id), title: '', kind: 'activity', allDay: false, confirmation: '', detail: '', link: '', likes: [], inCalendar: true, leaveReminder: false };
  const day = p.start ? localDay(p.start) : Math.min(Math.max(today(), trip.start), trip.end);
  sheet(plan ? 'Activity' : 'New activity', `<div class="card">
    <div class="field"><input id="pTitle" value="${esc(p.title)}" placeholder="What is it?" style="text-align:left;font-size:20px;font-weight:600"></div></div>
    <div class="chips" style="padding:0 0 14px">${Object.entries(KINDS).map(([k, [i, , l]]) => `<button class="chip ${p.kind === k ? 'on' : ''}" data-kind="${k}">${i} ${l}</button>`).join('')}</div>
    <div class="card">
    <div class="field"><label>Day</label><input id="pDay" type="date" value="${dayInput(day)}"></div>
    <div class="field"><label>All day</label><span style="flex:1"></span><input id="pAll" type="checkbox" ${p.allDay ? 'checked' : ''}></div>
    <div class="field"><label>Starts</label><input id="pStart" type="time" value="${p.start ? timeInput(p.start) : '10:00'}"></div>
    <div class="field"><label>Ends</label><input id="pEnd" type="time" value="${p.end ? timeInput(p.end) : '11:00'}"></div>
    ${p.spot ? `<div class="field"><label>Where</label><span class="meta" style="flex:1;text-align:right">${esc(p.spot.name)}</span></div>` : ''}
    <div class="field"><textarea id="pDetail" placeholder="Notes">${esc(p.detail)}</textarea></div>
  </div>${plan ? `<button class="btn red full" data-del>Delete</button>` : ''}`, s => {
    p.title = s.querySelector('#pTitle').value.trim();
    p.kind = s.querySelector('.chip.on')?.dataset.kind || 'activity';
    const d = inputDay(s.querySelector('#pDay').value);
    p.allDay = s.querySelector('#pAll').checked;
    p.start = at(d, p.allDay ? '00:00' : s.querySelector('#pStart').value);
    p.end = p.allDay ? p.start : Math.max(p.start, at(d, s.querySelector('#pEnd').value));
    p.detail = s.querySelector('#pDetail').value;
    save('plan', p);
  });
  $('#sheet').addEventListener('click', e => { const c = e.target.closest('[data-kind]'); if (c) { $('#sheet .chip.on')?.classList.remove('on'); c.classList.add('on'); } });
  $('#sheet [data-del]')?.addEventListener('click', () => { remove('plan', p.id); closeSheet(); });
}

function editJob(job) {
  const j = { ...job };
  sheet('To do', `<div class="card">
    <div class="field"><input id="jTitle" value="${esc(j.title)}" style="text-align:left"></div>
    <div class="field"><label>Who</label><select id="jWho"><option value="">Either of us</option><option value="${me()}" ${j.who === me() ? 'selected' : ''}>Me</option><option value="${them()}" ${j.who === them() ? 'selected' : ''}>${esc(nameOf(them()))}</option></select></div>
    <div class="field"><label>By</label><input id="jDue" type="date" value="${j.due != null ? dayInput(j.due) : ''}"></div>
  </div><button class="btn red full" data-del>Delete</button>`, s => {
    j.title = s.querySelector('#jTitle').value.trim() || j.title;
    const who = s.querySelector('#jWho').value; if (who) j.who = who; else delete j.who;
    const due = s.querySelector('#jDue').value; if (due) j.due = inputDay(due); else delete j.due;
    save('job', j);
  });
  $('#sheet [data-del]').addEventListener('click', () => { remove('job', j.id); closeSheet(); });
}

function editExpense(trip, expense) {
  const e = expense ? { ...expense } : { ...fresh(trip.id), title: '', amount: 0, currency: trip.currency || homeCurrency(), rate: 1, paidBy: me(), split: 'half', day: Math.min(Math.max(today(), trip.start), trip.end), isSettlement: false };
  const people = [...new Set([...peopleOn(trip.id), ...(e.among || []), ...(e.payer ? [e.payer] : [])])];
  let payer = payerKey(e), among = expense ? keysOf(e) : peopleOn(trip.id);
  const draw = () => {
    $('#who').innerHTML = people.map(k => `<button class="person ${payer === k ? 'on' : ''}" data-payer="${k}">${avatar(k)}${esc(nameOf(k))}</button>`).join('');
    $('#for').innerHTML = people.map(k => `<button class="person ${among.includes(k) ? 'on' : ''}" data-for="${k}">${avatar(k)}${esc(nameOf(k))}</button>`).join('');
  };
  const curs = [...new Set([trip.currency, homeCurrency(), e.currency, ...CURRENCIES].filter(Boolean))];
  sheet(expense ? 'Spending' : 'Add spending', `<div class="card">
    <div class="amount"><input id="eAmount" type="number" inputmode="decimal" step="any" value="${e.amount || ''}" placeholder="0"><select id="eCur">${curs.map(c => `<option ${e.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
    <div class="field"><input id="eTitle" value="${esc(e.title)}" placeholder="What was it?" style="text-align:left"></div></div>
    <h2>Who paid?</h2><div class="card"><div class="people" id="who"></div></div>
    <h2>Who's it for?</h2><div class="card"><div class="people" id="for"></div></div>
    <div class="card"><div class="field"><label>Day</label><input id="eDay" type="date" value="${dayInput(e.day)}"></div></div>
    ${expense ? `<button class="btn red full" data-del>Delete</button>` : ''}`, async s => {
    const amount = parseFloat(s.querySelector('#eAmount').value);
    if (!(amount > 0)) { toast('Add an amount'); return false; }
    if (!among.length) { toast("Pick who it's for"); return false; }
    e.amount = amount; e.title = s.querySelector('#eTitle').value.trim();
    const cur = s.querySelector('#eCur').value;
    if (cur !== e.currency || !expense || !e.rate) { e.rate = await rate(cur, homeCurrency()); }
    e.currency = cur;
    e.day = inputDay(s.querySelector('#eDay').value);
    setSplit(e, payer, among);
    save('expense', e);
  });
  draw();
  $('#sheet').addEventListener('click', ev => {
    const p = ev.target.closest('[data-payer]'), f = ev.target.closest('[data-for]');
    if (p) { payer = p.dataset.payer; draw(); }
    if (f) { const k = f.dataset.for; among = among.includes(k) ? among.filter(x => x !== k) : [...among, k]; draw(); }
  });
  $('#sheet [data-del]')?.addEventListener('click', () => { remove('expense', e.id); closeSheet(); });
  if (!expense) setTimeout(() => $('#eAmount')?.focus(), 250);
}

function newPost(trip) {
  let picked = null;
  sheet('New post', `<div class="card"><label class="photo-pick" id="pick"><input type="file" accept="image/*" hidden id="file">📷 Add a photo</label></div>
    <div class="card"><div class="field"><textarea id="words" placeholder="What's happening?"></textarea></div></div>
    ${trips().length > 1 ? `<div class="card"><div class="field"><label>Trip</label><select id="postTrip">${trips().map(t => `<option value="${t.id}" ${trip && t.id === trip.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div></div>` : ''}`, async s => {
    const text = s.querySelector('#words').value.trim();
    const tripId = s.querySelector('#postTrip')?.value || trip?.id;
    if (!tripId) { toast('Make a trip first'); return false; }
    if (!text && !picked) { toast('Add a photo or some words'); return false; }
    const post = { ...fresh(tripId), at: now2001(), text };
    if (picked) {
      const photo = { ...fresh(tripId), taken: now2001(), caption: '' };
      try { await call('packr_file_put', { p_source: 'web', p_name: 'photo_' + photo.id, p_data: picked }); }
      catch (x) { toast("Couldn't upload the photo"); return false; }
      save('photo', photo);
      post.photo = photo.id;
    }
    save('checkin', post);
    ui.tab = 'feed';
  }, 'Post');
  const chose = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    picked = await shrink(f, 1400);
    $('#pick').innerHTML = `<img src="data:image/jpeg;base64,${picked}" alt="">Change photo<input type="file" accept="image/*" hidden id="file">`;
    $('#file').addEventListener('change', chose);
  };
  $('#file').addEventListener('change', chose);
}

function editProfile() {
  const p = { ...profile(me()) };
  let photo = p.photo;
  sheet('You', `<div style="display:flex;justify-content:center;margin-bottom:12px"><label id="face" style="cursor:pointer">${avatar(me(), 96)}<input type="file" accept="image/*" hidden id="faceFile"></label></div>
    <div class="card"><div class="field"><label>Name</label><input id="pname" value="${esc(p.name)}"></div></div>
    <p class="sub" style="text-align:center">Tap the circle to add a photo.<br>${online ? 'Connected' : 'Offline'} · shared with ${esc(nameOf(them()))}</p>`, s => {
    p.name = s.querySelector('#pname').value.trim() || p.name;
    if (photo) p.photo = photo;
    save('profile', p);
  });
  $('#faceFile').addEventListener('change', async ev => {
    const f = ev.target.files[0]; if (!f) return;
    photo = await shrink(f, 300);
    $('#face').firstElementChild.outerHTML = `<div class="avatar" style="width:96px;height:96px;background-image:url(data:image/jpeg;base64,${photo})"></div>`;
  });
}

// MARK: Taps

document.addEventListener('click', ev => {
  const tab = ev.target.closest('[data-tab]');
  if (tab && !ev.target.closest('#sheet')) { ui.tab = tab.dataset.tab; localStorage.setItem('packr.tab', ui.tab); render(); window.scrollTo(0, 0); return; }
  const el = ev.target.closest('[data-act]');
  if (!el || ev.target.closest('#sheet')) return;
  const trip = currentTrip(), id = el.dataset.id;
  const find = (kind) => all(kind).find(x => x.id === id);
  switch (el.dataset.act) {
    case 'pickTrip': return pickTrip();
    case 'openTrip': ui.trip = id; localStorage.setItem('packr.trip', id); render(); window.scrollTo(0, 0); return;
    case 'newTrip': return editTrip(null);
    case 'editTrip': return editTrip(trip);
    case 'profile': return editProfile();
    case 'newPlan': return editPlan(trip, null);
    case 'editPlan': return editPlan(trip, find('plan'));
    case 'like': { const p = { ...find('plan') }; const l = new Set(p.likes || []); l.has(me()) ? l.delete(me()) : l.add(me()); p.likes = [...l]; return save('plan', p); }
    case 'toggleJob': { const j = { ...find('job') }; j.done = !j.done; return save('job', j); }
    case 'editJob': return editJob(find('job'));
    case 'packOwner': ui.packOwner = id; return render();
    case 'togglePack': { const i = { ...find('pack') }; i.packed = !i.packed; return save('pack', i); }
    case 'delPack': return remove('pack', id);
    case 'newExpense': return editExpense(trip, null);
    case 'editExpense': return editExpense(trip, find('expense'));
    case 'settle': {
      const d = debts(trip.id)[Number(id)]; if (!d) return;
      if (!confirm(`${nameOf(d.from)} paid ${nameOf(d.to) === 'You' ? 'you' : nameOf(d.to)} ${money(d.amount)}?`)) return;
      const e = { ...fresh(trip.id), title: 'Settled up', amount: d.amount, currency: homeCurrency(), rate: 1, paidBy: ['a', 'b'].includes(d.from) ? d.from : me(), split: 'theirs', day: today(), isSettlement: true };
      if (!['a', 'b'].includes(d.from) || !['a', 'b'].includes(d.to)) { if (!['a', 'b'].includes(d.from)) e.payer = d.from; e.among = [d.to]; }
      return save('expense', e);
    }
    case 'newPost': return newPost(trip);
    case 'delPost': if (confirm('Delete this post?')) remove('checkin', id); return;
  }
});

document.addEventListener('submit', ev => {
  ev.preventDefault();
  const form = ev.target.dataset.form, trip = currentTrip();
  if (form === 'welcome') {
    const name = $('#myName').value.trim(); if (!name) return;
    const p = { id: '00000000-0000-0000-0000-00000000000' + me().toUpperCase(), name, person: me() };
    return save('profile', p);
  }
  if (form === 'job') {
    const title = $('#newJob').value.trim(); if (!title) return;
    save('job', { ...fresh(trip.id), title, done: false });
    setTimeout(() => $('#newJob')?.focus());
  }
  if (form === 'pack') {
    const title = $('#newPack').value.trim(); if (!title) return;
    save('pack', { ...fresh(trip.id), title, quantity: 1, owner: ui.packOwner || me(), packed: false, repacked: false, bag: 'none', lastMinute: false, order: now2001() });
    setTimeout(() => $('#newPack')?.focus());
  }
});

// MARK: Start

render();
pull();
setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 8000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
window.addEventListener('online', pull);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
