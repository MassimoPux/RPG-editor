'use strict';
{
// =====================================================================
// Helpers
// =====================================================================
const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clone = o => JSON.parse(JSON.stringify(o));
const sc = o => (typeof structuredClone === 'function' ? structuredClone(o) : o);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function fmtHour(h) {
  const hh = ((Math.floor(h) % 24) + 24) % 24;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:00 ${hh < 12 ? 'AM' : 'PM'}`;
}
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}
function fmtSize(b) {
  if (!b) return '0 KB';
  if (b < 1048576) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
}
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => a[k], o); t[last] = v; }
function reId(o) {
  if (Array.isArray(o)) o.forEach(reId);
  else if (o && typeof o === 'object') { if ('id' in o) o.id = uid(); Object.values(o).forEach(reId); }
  return o;
}

// =====================================================================
// Storage: IndexedDB (memory fallback if unavailable)
// =====================================================================
const KEYS = { games: 'id', saves: 'gameId', media: 'id' };
const mem = { games: new Map(), saves: new Map(), media: new Map() };
let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(res => {
    try {
      const r = indexedDB.open('rpg-editor', 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const [s, k] of Object.entries(KEYS)) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: k });
        const ms = r.transaction.objectStore('media');
        if (!ms.indexNames.contains('gameId')) ms.createIndex('gameId', 'gameId');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  return dbPromise;
}
async function dbReq(store, mode, make, memFn) {
  const d = await openDB();
  if (!d) return memFn(mem[store]);
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const r = make(t.objectStore(store));
    t.oncomplete = () => res(r.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}
const DB = {
  get: (s, k) => dbReq(s, 'readonly', st => st.get(k), m => (m.has(k) ? sc(m.get(k)) : undefined)),
  all: s => dbReq(s, 'readonly', st => st.getAll(), m => [...m.values()].map(sc)),
  put: (s, v) => dbReq(s, 'readwrite', st => st.put(v), m => { m.set(v[KEYS[s]], sc(v)); }),
  del: (s, k) => dbReq(s, 'readwrite', st => st.delete(k), m => { m.delete(k); }),
  mediaFor: gid => dbReq('media', 'readonly', st => st.index('gameId').getAll(gid), m => [...m.values()].filter(x => x.gameId === gid)),
};
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

// =====================================================================
// Game data
// =====================================================================
function defaultGame(name) {
  const f = n => ({ id: uid(), name: `Factor ${n}`, start: 0 });
  return {
    id: uid(), name: name || 'Untitled game', description: '',
    created: Date.now(), updated: Date.now(), version: 2,
    stats: { s1: { name: 'Stat 1', max: 100 }, s2: { name: 'Stat 2', max: 100 } },
    factors: [f(1), f(2), f(3), f(4)],
    time: { dayStart: 6, dayEnd: 22, sleepFrom: 20 },
    rest: { s1: 15, s2: 15 },
    home: { name: 'Home', description: 'Your base. Safe, for now.', media: '' },
    town: { name: 'Town', description: 'Shops and services.', media: '' },
    wilds: [
      { id: uid(), name: 'Wild 1', description: '', owned: true, price: 0, media: '' },
      { id: uid(), name: 'Wild 2', description: '', owned: true, price: 0, media: '' },
    ],
    labels: { explore: 'Explore', town: 'Town', rest: 'Rest', backpack: 'Backpack', handbook: 'Handbook', sleep: 'Sleep', returnHome: 'Return home' },
    backpack: { weapons: 'Weapons', armour: 'Armour', consumables: 'Consumables', misc: 'Miscellaneous' },
    player: { startGold: 0 },
    screens: { explore: '', backpack: '', handbook: '', newDay: '' },
    terms: { factor: 'Factor', factors: 'Factors' },
    openingCutscene: '',
    cutscenes: [],
    events: [],
  };
}
function normalise(g) {
  const d = defaultGame(g.name);
  for (const k of Object.keys(d)) if (g[k] === undefined) g[k] = d[k];
  for (const k of ['stats', 'time', 'rest', 'home', 'town', 'labels', 'backpack', 'player', 'screens', 'terms']) g[k] = Object.assign({}, d[k], g[k]);
  g.stats.s1 = Object.assign({}, d.stats.s1, g.stats.s1);
  g.stats.s2 = Object.assign({}, d.stats.s2, g.stats.s2);
  for (const k of ['factor', 'factors']) if (!String(g.terms[k] || '').trim()) g.terms[k] = d.terms[k];
  g.cutscenes.forEach(c => { c.steps = c.steps || []; });
  g.events.forEach(e => { e.conds = e.conds || { mode: 'all', list: [] }; });
  return g;
}

// ---- Templates for things you can add ----
const grp = () => ({ mode: 'all', list: [] });
const CONDS = {
  stat:   { label: 'Stat',          d: () => ({ stat: 's1', op: '<=', value: 50 }) },
  factor: { get label() { return G.terms.factor; }, d: () => ({ factor: G.factors[0]?.id || '', op: '>=', value: 1 }) },
  gold:   { label: 'Gold',          d: () => ({ op: '>=', value: 10 }) },
  exp:    { label: 'Experience',    d: () => ({ op: '>=', value: 10 }) },
  hour:   { label: 'Time of day',   d: () => ({ op: '>=', value: 18 }) },
  day:    { label: 'Day number',    d: () => ({ op: '>=', value: 2 }) },
  flag:   { label: 'Flag',          d: () => ({ flag: '', is: 'set' }) },
  chance: { label: 'Random chance', d: () => ({ value: 50 }) },
};
const EFFECTS = {
  stat:     { label: 'Change stat',          d: () => ({ stat: 's1', mode: 'add', value: -10 }) },
  factor:   { get label() { return 'Change ' + G.terms.factor.toLowerCase(); }, d: () => ({ factor: G.factors[0]?.id || '', mode: 'add', value: 1 }) },
  gold:     { label: 'Gold',                 d: () => ({ mode: 'add', value: 10 }) },
  exp:      { label: 'Experience',           d: () => ({ mode: 'add', value: 10 }) },
  time:     { label: 'Pass time',            d: () => ({ value: 1 }) },
  flag:     { label: 'Set flag',             d: () => ({ flag: '', value: 'set' }) },
  wild:     { label: 'Unlock wild location', d: () => ({ wild: G.wilds[0]?.id || '' }) },
  cutscene: { label: 'Play cutscene',        d: () => ({ cutscene: '' }) },
};
const STEP_TYPES = [['line', 'Dialogue'], ['choice', 'Choice'], ['effects', 'Effects'], ['branch', 'If… jump'], ['label', 'Label'], ['end', 'End']];
const STEP_NAME = Object.fromEntries(STEP_TYPES);
const option = text => ({ id: uid(), text, conds: grp(), locked: 'show', effects: [], then: 'next' });
function nextLabel(c) {
  const used = new Set(c.steps.filter(s => s.type === 'label').map(s => s.name));
  for (let i = 0; i < 26; i++) { const n = String.fromCharCode(65 + i); if (!used.has(n)) return n; }
  return 'Label ' + uid().slice(0, 3);
}
function stepTpl(t, c) {
  const id = uid();
  if (t === 'line') return { id, type: t, speaker: '', text: '', media: '', sound: '', videoSound: false };
  if (t === 'choice') return { id, type: t, speaker: '', prompt: '', options: [option('Yes'), option('No')] };
  if (t === 'effects') return { id, type: t, effects: [] };
  if (t === 'branch') return { id, type: t, conds: grp(), then: 'next', else: 'next' };
  if (t === 'label') return { id, type: t, name: nextLabel(c) };
  return { id, type: 'end' };
}
function tpl(name) {
  switch (name) {
    case 'cond': return { type: 'stat', ...CONDS.stat.d() };
    case 'eff': return { type: 'stat', ...EFFECTS.stat.d() };
    case 'option': return option('New option');
    case 'factor': return { id: uid(), name: `${G.terms.factor} ${G.factors.length + 1}`, start: 0 };
    case 'wild': return { id: uid(), name: `Wild ${G.wilds.length + 1}`, description: '', owned: false, price: 100, media: '' };
    case 'event': return { id: uid(), name: `Event ${G.events.length + 1}`, where: G.wilds[0] ? 'wild:' + G.wilds[0].id : 'home', cutscene: '', chance: 25, weight: 1, repeat: 'always', conds: grp() };
  }
  return {};
}

// =====================================================================
// State + autosave
// =====================================================================
let G = null, S = null;
let editTab = 'game', editCs = null;
let saveTimer = null;

function setStatus(txt, ok) { const el = document.getElementById('status'); if (el) { el.textContent = txt; el.className = 'status' + (ok ? ' ok' : ''); } }
function scheduleSave() { setStatus('Saving…'); clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 400); }
async function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  if (!G) return;
  G.updated = Date.now();
  try { await DB.put('games', G); setStatus('Saved ✓', true); }
  catch (e) { setStatus('Save failed'); toast('Could not save: ' + (e && e.message || e)); }
}
async function saveRun() { if (S) try { await DB.put('saves', S); } catch (e) { toast('Could not save progress'); } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (saveTimer) flushSave(); if (S && !S.preview) saveRun(); } });

// =====================================================================
// UI primitives
// =====================================================================
let toastTimer = null;
function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  clearTimeout(toastTimer);
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  toastTimer = setTimeout(() => t.remove(), ms);
}
function sheet({ title, html = '', buttons = [], mount }) {
  return new Promise(resolve => {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>${html}<div class="btns">${
      buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    let done = false;
    const close = v => { if (done) return; done = true; scrim.querySelectorAll('video,audio').forEach(m => m.pause()); scrim.remove(); resolve(v); };
    scrim.addEventListener('click', e => {
      if (e.target === scrim) return close(null);
      const v = e.target.closest('[data-val]'); if (v) return close(v.dataset.val);
      const b = e.target.closest('[data-i]');
      if (b) { const btn = buttons[+b.dataset.i]; close(btn.value !== undefined ? btn.value : (btn.fn ? btn.fn(scrim) : btn.label)); }
    });
    document.body.appendChild(scrim);
    if (mount) mount(scrim, close);
    const inp = scrim.querySelector('input.in'); if (inp) setTimeout(() => inp.focus(), 50);
  });
}
const ask = (title, text, ok = 'OK', cls = 'gold') =>
  sheet({ title, html: text ? `<p class="muted">${esc(text)}</p>` : '', buttons: [{ label: ok, cls, value: true }, { label: 'Cancel', value: false }] });
const askText = (title, value = '') =>
  sheet({ title, html: `<input class="in" id="askIn" value="${esc(value)}" maxlength="80">`,
    buttons: [{ label: 'OK', cls: 'gold', fn: s => s.querySelector('#askIn').value.trim() || null }, { label: 'Cancel', value: null }] });

// =====================================================================
// MEDIA: import from camera roll, store as blobs in IndexedDB
// =====================================================================
let MEDIA = new Map();
async function loadMedia(gid) { MEDIA = new Map((await DB.mediaFor(gid)).map(m => [m.id, m])); }
function murl(id) { const m = MEDIA.get(id); if (!m) return ''; return m.url || (m.url = URL.createObjectURL(m.blob)); }
function turl(id) {
  const m = MEDIA.get(id); if (!m) return '';
  if (m.thumb) return m.turl || (m.turl = URL.createObjectURL(m.thumb));
  return m.kind === 'image' ? murl(id) : '';
}
function thumbHTML(id, cls = 'th') {
  const m = MEDIA.get(id);
  if (!m) return `<span class="${cls} ph">?</span>`;
  if (m.kind === 'audio') return `<span class="${cls} ph">♪</span>`;
  const u = turl(id);
  const badge = m.kind === 'video' ? '<span class="vb">▶</span>' : '';
  return u ? `<span class="${cls}"><img src="${esc(u)}" alt="">${badge}</span>` : `<span class="${cls} ph">▶</span>`;
}
function stripRec(m) { const { url, turl, ...rest } = m; return rest; }

function kindOf(f) {
  const t = f.type || '', n = (f.name || '').toLowerCase();
  if (t.startsWith('image') || /\.(jpe?g|png|gif|webp|heic|heif)$/.test(n)) return 'image';
  if (t.startsWith('video') || /\.(mp4|mov|m4v|webm)$/.test(n)) return 'video';
  if (t.startsWith('audio') || /\.(mp3|m4a|wav|aac|ogg|caf)$/.test(n)) return 'audio';
  return null;
}
function loadImg(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), img = new Image();
    img.onload = () => res({ img, u }); img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image could not be read')); };
    img.src = u;
  });
}
function canvasBlob(c, type, q) { return new Promise(res => c.toBlob(b => res(b), type, q)); }
async function resizeImage(file, max, forceJpeg) {
  const { img, u } = await loadImg(file);
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  const s = Math.min(1, max / Math.max(w0, h0));
  const w = Math.round(w0 * s), h = Math.round(h0 * s);
  const jpeg = forceJpeg || /jpe?g|heic|heif/i.test(file.type) || !file.type;
  if (s === 1 && !forceJpeg && /jpe?g|png|webp/i.test(file.type) && file.size < 4e6) { URL.revokeObjectURL(u); return { blob: file, w, h }; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(u);
  const blob = await canvasBlob(c, jpeg ? 'image/jpeg' : 'image/png', 0.86);
  return { blob: blob || file, w, h };
}
function videoInfo(file) {
  return new Promise(resolve => {
    const v = document.createElement('video');
    const u = URL.createObjectURL(file);
    let settled = false;
    const finish = r => { if (settled) return; settled = true; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); resolve(r); };
    setTimeout(() => finish({}), 8000);
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.3, (v.duration || 1) / 2); } catch (e) { finish({}); } };
    v.onseeked = async () => {
      try {
        const w = v.videoWidth, h = v.videoHeight, s = Math.min(1, 320 / Math.max(w, h));
        const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        finish({ thumb: await canvasBlob(c, 'image/jpeg', 0.8), w, h, duration: v.duration });
      } catch (e) { finish({}); }
    };
    v.onerror = () => finish({});
    v.src = u;
    v.play().then(() => v.pause()).catch(() => {});
  });
}
async function processFile(f) {
  const kind = kindOf(f);
  if (!kind) throw new Error('Unsupported file');
  const rec = { id: uid(), gameId: G.id, kind, name: (f.name || kind).replace(/\.[^.]+$/, '').slice(0, 60) || kind, type: f.type, blob: f, thumb: null, w: 0, h: 0, created: Date.now() };
  if (kind === 'image' && !/gif/i.test(f.type)) {
    const r = await resizeImage(f, 2048, false);
    rec.blob = r.blob; rec.type = r.blob.type || f.type; rec.w = r.w; rec.h = r.h;
    rec.thumb = (await resizeImage(rec.blob, 320, true)).blob;
  } else if (kind === 'video') {
    const i = await videoInfo(f);
    Object.assign(rec, { thumb: i.thumb || null, w: i.w || 0, h: i.h || 0, duration: i.duration || 0 });
  }
  rec.size = rec.blob.size;
  return rec;
}
async function importMedia(files) {
  const ids = []; let i = 0, big = false;
  for (const f of files) {
    i++;
    toast(`Importing ${i} of ${files.length}…`, 60000);
    try {
      const rec = await processFile(f);
      if (rec.size > 80 * 1048576) big = true;
      await DB.put('media', rec);
      MEDIA.set(rec.id, rec); ids.push(rec.id);
    } catch (e) { toast(`Couldn't import ${f.name || 'a file'}`); }
  }
  toast(ids.length ? `Imported ${ids.length} file${ids.length > 1 ? 's' : ''}${big ? ' — one is very large, consider a shorter clip' : ''}` : 'Nothing imported', big ? 5000 : 2600);
  return ids;
}
const mediaInUse = id => JSON.stringify(G).includes(id);

// Base64 helpers for export/import
function blobToB64(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(b); }); }
function b64ToBlob(s, type) {
  const bin = atob(s); const n = bin.length; const u8 = new Uint8Array(n);
  for (let i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: type || '' });
}

// =====================================================================
// CONDITIONS + EFFECTS ENGINE (shared by cutscenes, events, and later battles)
// =====================================================================
function cmp(a, op, b) {
  switch (op) { case '<': return a < b; case '<=': return a <= b; case '=': return a === b; case '>': return a > b; case '!=': return a !== b; default: return a >= b; }
}
function condTrue(c, st) {
  switch (c.type) {
    case 'stat': return cmp(num(st[c.stat]), c.op, num(c.value));
    case 'factor': return cmp(num(st.factors[c.factor]), c.op, num(c.value));
    case 'gold': return cmp(num(st.gold), c.op, num(c.value));
    case 'exp': return cmp(num(st.exp), c.op, num(c.value));
    case 'hour': return cmp(num(st.hour), c.op, num(c.value));
    case 'day': return cmp(num(st.day), c.op, num(c.value));
    case 'flag': return !!(st.flags || {})[c.flag] === (c.is !== 'unset');
    case 'chance': return Math.random() * 100 < num(c.value);
  }
  return true;
}
function condsTrue(g, st) {
  const list = (g && g.list) || [];
  if (!list.length) return true;
  return g.mode === 'any' ? list.some(c => condTrue(c, st)) : list.every(c => condTrue(c, st));
}
function applyEffects(list, st) {
  const out = {};
  for (const e of list || []) {
    const v = num(e.value);
    const upd = cur => (e.mode === 'set' ? v : cur + v);
    switch (e.type) {
      case 'stat': if (e.stat === 's1' || e.stat === 's2') st[e.stat] = clamp(upd(num(st[e.stat])), 0, G.stats[e.stat].max); break;
      case 'factor': if (e.factor) st.factors[e.factor] = Math.max(0, upd(num(st.factors[e.factor]))); break;
      case 'gold': st.gold = Math.max(0, upd(num(st.gold))); break;
      case 'exp': st.exp = Math.max(0, upd(num(st.exp))); break;
      case 'time': st.hour = num(st.hour) + v; break;
      case 'flag': if (e.flag) { st.flags = st.flags || {}; if (e.value === 'unset') delete st.flags[e.flag]; else st.flags[e.flag] = true; } break;
      case 'wild': if (e.wild && !st.ownedWilds.includes(e.wild)) st.ownedWilds.push(e.wild); break;
      case 'cutscene': if (e.cutscene) out.cutscene = e.cutscene; break;
    }
  }
  return out;
}
function fillText(t, st) {
  return String(t || '').replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'gold' || k === 'exp' || k === 'day' || k === 's1' || k === 's2') return String(st[k]);
    if (k === 'time') return fmtHour(st.hour);
    return m;
  });
}

// =====================================================================
// CUTSCENE PLAYER
// =====================================================================
const findCs = id => G.cutscenes.find(c => c.id === id);
function playCutscene(id, st, opts = {}) {
  return new Promise(resolve => {
    let cs = findCs(id);
    if (!cs) return resolve();
    const ov = document.createElement('div');
    ov.className = 'cs';
    ov.innerHTML = `<div class="cs-media"></div>
      <div class="cs-top">${opts.preview ? '<span class="cs-tag">Preview</span>' : '<span></span>'}<button class="cs-skip">Skip ⏭</button></div>
      <div class="cs-bottom"><div class="cs-choices"></div>
        <div class="cs-box"><div class="cs-name"></div><div class="cs-text"></div><div class="cs-more">▼</div></div></div>`;
    document.body.appendChild(ov);
    const mediaEl = ov.querySelector('.cs-media'), box = ov.querySelector('.cs-box'),
      nameEl = ov.querySelector('.cs-name'), textEl = ov.querySelector('.cs-text'), choicesEl = ov.querySelector('.cs-choices');
    let cur = null, skipping = false, onTap = null, typing = null, finishType = null;

    function setMedia(m) {
      if (m === '' || m === undefined) return;
      const target = m === 'none' ? null : m;
      if (target === cur) return;
      cur = target;
      mediaEl.querySelectorAll('video').forEach(v => v.pause());
      mediaEl.innerHTML = '';
      const rec = target && MEDIA.get(target);
      if (!rec) return;
      if (rec.kind === 'image') { const img = new Image(); img.src = murl(target); img.alt = ''; mediaEl.appendChild(img); }
      else if (rec.kind === 'video') {
        const v = document.createElement('video');
        v.src = murl(target); v.loop = true; v.muted = true; v.playsInline = true; v.autoplay = true; v.setAttribute('playsinline', '');
        mediaEl.appendChild(v); v.play().catch(() => {});
      }
    }
    function videoSound(on) {
      const v = mediaEl.querySelector('video'); if (!v) return;
      v.muted = !on;
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    }
    function sound(id) {
      if (!id || skipping || !MEDIA.get(id)) return;
      try { new Audio(murl(id)).play().catch(() => {}); } catch (e) {}
    }
    function showText(name, text, withMore = true) {
      return new Promise(res => {
        nameEl.textContent = name || ''; nameEl.hidden = !name;
        box.classList.remove('done'); box.classList.toggle('nomore', !withMore);
        clearInterval(typing); typing = null;
        const done = () => { clearInterval(typing); typing = null; finishType = null; textEl.textContent = text; box.classList.add('done'); res(); };
        if (skipping || !text) return done();
        let i = 0; textEl.textContent = '';
        finishType = done;
        typing = setInterval(() => { i += 2; textEl.textContent = text.slice(0, i); if (i >= text.length) done(); }, 16);
      });
    }
    const waitTap = () => new Promise(r => { onTap = r; });
    ov.addEventListener('click', e => {
      if (e.target.closest('.cs-choices')) return;
      if (e.target.closest('.cs-skip')) { skipping = true; if (finishType) finishType(); if (onTap) { const f = onTap; onTap = null; f(); } return; }
      if (finishType) return finishType();
      if (onTap) { const f = onTap; onTap = null; f(); }
    });
    function choose(step) {
      return new Promise(res => {
        const opts2 = step.options.map(o => ({ o, ok: condsTrue(o.conds, st) })).filter(x => x.ok || x.o.locked !== 'hide');
        choicesEl.innerHTML = opts2.map((x, i) => `<button class="btn${x.ok ? '' : ' locked'}" data-c="${i}" ${x.ok ? '' : 'disabled'}>${x.ok ? '' : '🔒 '}${esc(fillText(x.o.text, st))}</button>`).join('')
          || '<button class="btn" data-c="-1">Continue</button>';
        choicesEl.onclick = e => {
          const b = e.target.closest('[data-c]'); if (!b || b.disabled) return;
          choicesEl.innerHTML = ''; choicesEl.onclick = null;
          res(+b.dataset.c < 0 ? null : opts2[+b.dataset.c].o);
        };
      });
    }

    (async () => {
      let guard = 0, depth = 0;
      while (cs) {
        const steps = cs.steps || [];
        const labels = {}; steps.forEach((s, k) => { if (s.type === 'label') labels[s.name] = k; });
        let i = 0, next = null;
        const jump = t => {
          if (!t || t === 'next') return i + 1;
          if (t === 'end') return steps.length;
          if (t.startsWith('label:')) { const k = labels[t.slice(6)]; return k === undefined ? i + 1 : k + 1; }
          return i + 1;
        };
        while (i < steps.length && guard++ < 10000) {
          const s = steps[i];
          if (s.type === 'line') {
            setMedia(s.media);
            videoSound(!!s.videoSound && !skipping);
            sound(s.sound);
            await showText(fillText(s.speaker, st), fillText(s.text, st));
            if (!skipping) await waitTap();
            i++;
          } else if (s.type === 'choice') {
            skipping = false;
            await showText(fillText(s.speaker, st), fillText(s.prompt, st), false);
            const o = await choose(s);
            if (!o) { i++; continue; }
            const r = applyEffects(o.effects, st);
            if (r.cutscene) { next = r.cutscene; break; }
            i = jump(o.then);
          } else if (s.type === 'effects') {
            const r = applyEffects(s.effects, st);
            if (r.cutscene) { next = r.cutscene; break; }
            i++;
          } else if (s.type === 'branch') {
            i = condsTrue(s.conds, st) ? jump(s.then) : jump(s.else);
          } else if (s.type === 'end') break;
          else i++;
        }
        cs = next && depth++ < 20 ? findCs(next) : null;
      }
      clearInterval(typing);
      ov.querySelectorAll('video').forEach(v => v.pause());
      ov.classList.add('out');
      setTimeout(() => { ov.remove(); resolve(); }, 180);
    })();
  });
}

// =====================================================================
// LAUNCHER
// =====================================================================
async function showLauncher() {
  if (saveTimer) await flushSave();
  G = null; S = null; editCs = null;
  const games = (await DB.all('games')).sort((a, b) => b.updated - a.updated);
  const saves = new Map((await DB.all('saves')).map(s => [s.gameId, s]));
  app.innerHTML = `
    <div class="hero fade"><h1>Your games</h1><p>Everything is stored on this phone and saves as you edit.</p></div>
    <div class="cards fade">
      ${games.length ? games.map(g => {
        const sv = saves.get(g.id);
        return `<div class="card">
          <h3>${esc(g.name)}</h3>
          <div class="muted small">Edited ${esc(ago(g.updated))}${sv ? ` · Run on day ${esc(sv.day)}` : ''}</div>
          <div class="row" style="margin-top:12px">
            <button class="btn gold" data-act="play" data-id="${esc(g.id)}">Play</button>
            <button class="btn" data-act="edit" data-id="${esc(g.id)}">Edit</button>
            <button class="btn small" data-act="more" data-id="${esc(g.id)}" aria-label="More options">•••</button>
          </div>
        </div>`;
      }).join('') : `<div class="empty">No games yet.<br>Create your first one below.</div>`}
      <button class="btn gold" data-act="newGame">+ New game</button>
      <label class="btn">Import a game file<input type="file" accept=".json,application/json" hidden data-gameimport></label>
    </div>`;
}

async function newGame() {
  const name = await askText('Name your game', 'My roguelike');
  if (!name) return;
  const g = defaultGame(name);
  await DB.put('games', g);
  openEditor(g.id);
}

async function moreMenu(id) {
  const g = await DB.get('games', id); if (!g) return;
  const choice = await sheet({ title: g.name, buttons: [
    { label: 'Duplicate', value: 'dup' },
    { label: 'Export backup file', value: 'export' },
    { label: 'Delete game', cls: 'danger', value: 'del' },
    { label: 'Cancel', value: null },
  ]});
  if (choice === 'dup') {
    toast('Duplicating…', 30000);
    const media = await DB.mediaFor(id);
    let txt = JSON.stringify(g);
    const newId = uid(); txt = txt.split(g.id).join(newId);
    const recs = media.map(m => { const n = uid(); txt = txt.split(m.id).join(n); return { ...stripRec(m), id: n, gameId: newId }; });
    const c = JSON.parse(txt); c.name = g.name + ' copy'; c.created = c.updated = Date.now();
    for (const r of recs) await DB.put('media', r);
    await DB.put('games', c); toast('Duplicated'); showLauncher();
  } else if (choice === 'export') {
    exportGame(g);
  } else if (choice === 'del') {
    if (await ask('Delete this game?', `"${g.name}", its media and its play progress will be removed from this phone. This can't be undone.`, 'Delete', 'danger')) {
      for (const m of await DB.mediaFor(id)) await DB.del('media', m.id);
      await DB.del('games', id); await DB.del('saves', id); showLauncher();
    }
  }
}

async function exportGame(g) {
  toast('Preparing backup…', 60000);
  const save = await DB.get('saves', g.id);
  const media = [];
  for (const m of await DB.mediaFor(g.id)) {
    const { blob, thumb, url, turl, ...meta } = m;
    media.push({ ...meta, data: await blobToB64(blob), thumbData: thumb ? await blobToB64(thumb) : null, thumbType: thumb ? thumb.type : null });
  }
  const data = JSON.stringify({ format: 'rpg-editor-game', version: 2, exported: Date.now(), game: g, save: save || null, media });
  const fname = (g.name.replace(/[^\w\- ]+/g, '').trim() || 'game') + '.json';
  const file = new File([data], fname, { type: 'application/json' });
  toast(`Backup ready (${fmtSize(file.size)})`);
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: g.name }); return; } }
  catch (e) { if (e && e.name === 'AbortError') return; }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { toast('Export is not available here'); }
}

async function importGameFile(f) {
  try {
    toast('Importing…', 60000);
    const d = JSON.parse(await f.text());
    if (d.format !== 'rpg-editor-game' || !d.game) throw new Error('Not a game file');
    let txt = JSON.stringify(d.game);
    let saveTxt = d.save ? JSON.stringify(d.save) : null;
    const swap = (a, b) => { txt = txt.split(a).join(b); if (saveTxt) saveTxt = saveTxt.split(a).join(b); };
    const gameExists = await DB.get('games', d.game.id);
    let gid = d.game.id;
    if (gameExists) { gid = uid(); swap(d.game.id, gid); }
    const recs = [];
    for (const m of d.media || []) {
      let id = m.id;
      if (await DB.get('media', id)) { id = uid(); swap(m.id, id); }
      const { data, thumbData, thumbType, ...meta } = m;
      recs.push({ ...meta, id, gameId: gid, blob: b64ToBlob(data, m.type), thumb: thumbData ? b64ToBlob(thumbData, thumbType) : null });
    }
    const g = normalise(JSON.parse(txt));
    if (gameExists) g.name += ' (imported)';
    g.updated = Date.now();
    for (const r of recs) await DB.put('media', r);
    await DB.put('games', g);
    if (saveTxt) { const sv = JSON.parse(saveTxt); sv.gameId = gid; if (sv.dayStart) sv.dayStart.gameId = gid; await DB.put('saves', sv); }
    toast(`Imported "${g.name}"`); showLauncher();
  } catch (e) { toast('That file could not be imported.'); }
}

// =====================================================================
// EDITOR — form builders
// =====================================================================
const TABS = [['game', 'Game'], ['stats', 'Stats & factors'], ['places', 'Places'], ['media', 'Media'], ['cutscenes', 'Cutscenes'], ['events', 'Events'], ['time', 'Time & rest']];

function F(label, path, o = {}) {
  const v = getPath(G, path) ?? '';
  const common = `class="in" data-path="${esc(path)}"${o.num ? ' data-num="1"' : ''}${o.rr ? ' data-rr="1"' : ''}${o.list ? ` list="${o.list}"` : ''}${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}`;
  const ctl = o.area
    ? `<textarea ${common} rows="${o.rows || 3}" maxlength="4000">${esc(v)}</textarea>`
    : `<input ${common} type="${o.num ? 'number' : 'text'}"${o.num ? ' inputmode="decimal"' : ''} value="${esc(v)}" maxlength="120">`;
  return label === null ? ctl : `<label class="f"><span>${esc(label)}</span>${ctl}</label>`;
}
function SEL(label, path, opts, o = {}) {
  let v = String(getPath(G, path) ?? '');
  if (opts.length && !opts.some(([x]) => String(x) === v)) { v = String(opts[0][0]); setPath(G, path, o.num ? num(v) : v); }
  const ctl = `<select class="in" data-path="${esc(path)}"${o.num ? ' data-num="1"' : ''}${o.kind ? ` data-kind="${o.kind}"` : ''} data-rr="1">${
    opts.map(([x, l]) => `<option value="${esc(x)}"${String(x) === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return label === null ? ctl : `<label class="f"><span>${esc(label)}</span>${ctl}</label>`;
}
const CHK = (label, path) => `<label class="tog"><input type="checkbox" data-path="${esc(path)}" data-rr="1" ${getPath(G, path) ? 'checked' : ''}> ${esc(label)}</label>`;
const termFix = () => { for (const k of ['factor', 'factors']) if (!String(G.terms[k] || '').trim()) G.terms[k] = k === 'factor' ? 'Factor' : 'Factors'; };
const statOpts = () => [['s1', G.stats.s1.name], ['s2', G.stats.s2.name]];
const factorOpts = () => G.factors.length ? G.factors.map(f => [f.id, f.name]) : [['', `(no ${G.terms.factors.toLowerCase()})`]];
const OPS = [['>=', 'at least'], ['<=', 'at most'], ['>', 'more than'], ['<', 'less than'], ['=', 'exactly'], ['!=', 'not']];
const MODES = [['add', 'Add'], ['set', 'Set to']];
const csOpts = (none = '— none —') => [['', none], ...G.cutscenes.map(c => [c.id, c.name])];
const wildOpts = () => G.wilds.length ? G.wilds.map(w => [w.id, w.name]) : [['', '(no wild locations)']];
const xBtn = (path, i, confirm) => `<button class="x" data-act="delAt" data-path="${esc(path)}" data-i="${i}"${confirm ? ` data-confirm="${esc(confirm)}"` : ''} aria-label="Remove">✕</button>`;

function condsUI(path, title) {
  let g = getPath(G, path);
  if (!g) { g = grp(); setPath(G, path, g); }
  const rows = g.list.map((c, i) => {
    const p = `${path}.list.${i}`;
    let fields = '';
    if (c.type === 'stat') fields = SEL(null, p + '.stat', statOpts()) + SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 });
    else if (c.type === 'factor') fields = SEL(null, p + '.factor', factorOpts()) + SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 });
    else if (c.type === 'flag') fields = F(null, p + '.flag', { list: 'flagList', ph: 'flag name' }) + SEL(null, p + '.is', [['set', 'is on'], ['unset', 'is off']]);
    else if (c.type === 'chance') fields = F(null, p + '.value', { num: 1 }) + '<span class="unit">% chance</span>';
    else fields = SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 }) + (c.type === 'hour' ? '<span class="unit">(0–24)</span>' : '');
    return `<div class="crow"><div class="ctop">${SEL(null, p + '.type', Object.entries(CONDS).map(([k, v]) => [k, v.label]), { kind: 'cond' })}${xBtn(path + '.list', i)}</div><div class="cf">${fields}</div></div>`;
  }).join('');
  return `<div class="cbox"><div class="chead"><b>${esc(title)}</b>${g.list.length > 1 ? SEL(null, path + '.mode', [['all', 'all are true'], ['any', 'any is true']]) : ''}</div>
    ${rows || '<div class="muted small">No conditions — always.</div>'}
    <button class="btn small" data-act="addTo" data-path="${esc(path)}.list" data-tpl="cond">+ Condition</button></div>`;
}
function effectsUI(path, title = 'Effects') {
  let list = getPath(G, path);
  if (!list) { list = []; setPath(G, path, list); }
  const rows = list.map((e, i) => {
    const p = `${path}.${i}`;
    let fields = '';
    if (e.type === 'stat') fields = SEL(null, p + '.stat', statOpts()) + SEL(null, p + '.mode', MODES) + F(null, p + '.value', { num: 1 });
    else if (e.type === 'factor') fields = SEL(null, p + '.factor', factorOpts()) + SEL(null, p + '.mode', MODES) + F(null, p + '.value', { num: 1 });
    else if (e.type === 'gold' || e.type === 'exp') fields = SEL(null, p + '.mode', MODES) + F(null, p + '.value', { num: 1 });
    else if (e.type === 'time') fields = F(null, p + '.value', { num: 1 }) + '<span class="unit">hours</span>';
    else if (e.type === 'flag') fields = F(null, p + '.flag', { list: 'flagList', ph: 'flag name' }) + SEL(null, p + '.value', [['set', 'turn on'], ['unset', 'turn off']]);
    else if (e.type === 'wild') fields = SEL(null, p + '.wild', wildOpts());
    else if (e.type === 'cutscene') fields = SEL(null, p + '.cutscene', csOpts('— choose —'));
    return `<div class="crow"><div class="ctop">${SEL(null, p + '.type', Object.entries(EFFECTS).map(([k, v]) => [k, v.label]), { kind: 'eff' })}${xBtn(path, i)}</div><div class="cf">${fields}</div></div>`;
  }).join('');
  return `<div class="cbox"><div class="chead"><b>${esc(title)}</b></div>${rows || '<div class="muted small">None.</div>'}
    <button class="btn small" data-act="addTo" data-path="${esc(path)}" data-tpl="eff">+ Effect</button></div>`;
}
function mediaBtn(label, path, kind) {
  const v = getPath(G, path) || '';
  let inner;
  if (!v) inner = kind === 'audio' ? `<span class="th ph">—</span><span>No sound</span>`
    : kind === 'screen' ? `<span class="th ph">∅</span><span>No image</span>`
    : `<span class="th ph">↺</span><span>Keep previous</span>`;
  else if (v === 'none') inner = `<span class="th ph">∅</span><span>None (clear)</span>`;
  else { const m = MEDIA.get(v); inner = m ? `${thumbHTML(v)}<span>${esc(m.name)}</span>` : `<span class="th ph">?</span><span>Missing file</span>`; }
  return `<div class="f"><span class="fl">${esc(label)}</span><button class="mbtn" data-act="pickMedia" data-path="${esc(path)}" data-kind="${kind}">${inner}</button></div>`;
}
// Collapsible sections; open/closed state is remembered on this phone.
const collapsed = (() => { try { return new Set(JSON.parse(localStorage.getItem('rpgCollapsed') || '[]')); } catch (e) { return new Set(); } })();
function SECT(key, title, desc, body, cls = 'sec') {
  return `<details class="${cls}" data-sec="${esc(key)}"${collapsed.has(key) ? '' : ' open'}><summary><h3>${esc(title)}</h3></summary>
    <div class="sbody">${desc ? `<p class="muted">${esc(desc)}</p>` : ''}${body}</div></details>`;
}
const SUB = (title, body) => `<div class="sub"><h4>${esc(title)}</h4>${body}</div>`;
function collect(key) {
  const out = new Set();
  const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) { if (k === key && typeof v === 'string' && v.trim()) out.add(v.trim()); else walk(v); } } };
  walk(G.cutscenes); walk(G.events);
  return [...out].sort();
}
const datalists = () => `<datalist id="flagList">${collect('flag').map(f => `<option value="${esc(f)}">`).join('')}</datalist>
  <datalist id="speakerList">${collect('speaker').map(f => `<option value="${esc(f)}">`).join('')}</datalist>`;

// =====================================================================
// EDITOR — tabs
// =====================================================================
async function openEditor(id) {
  const g = await DB.get('games', id); if (!g) return showLauncher();
  G = normalise(g);
  await loadMedia(G.id);
  renderEditor();
}

function tabGame() {
  return SECT('game', 'Game', 'The basics shown on your launcher.',
      `${F('Game name', 'name')}
      ${F('Description (optional)', 'description', { area: 1 })}
      ${F('Starting gold', 'player.startGold', { num: 1 })}
      ${SEL('Opening cutscene (plays when a new run starts)', 'openingCutscene', csOpts())}`) +
    SECT('game-next', 'Coming next', '', `<p class="muted" style="margin:0">Enemies, battles, items, the shop and the skill tree come in steps 3–5. They'll appear here as new tabs.</p>`);
}
function tabStats() {
  return SECT('s1', G.stats.s1.name, 'Starts full. Enemies reduce it; reaching 0 is bad.',
      `<div class="grid2">${F('Name', 'stats.s1.name', { rr: 1 })}${F('Maximum', 'stats.s1.max', { num: 1 })}</div>`) +
    SECT('s2', G.stats.s2.name, 'Starts at 0. Enemies increase it; reaching max is bad.',
      `<div class="grid2">${F('Name', 'stats.s2.name', { rr: 1 })}${F('Maximum', 'stats.s2.max', { num: 1 })}</div>`) +
    SECT('factors', G.terms.factors, `Each ${G.terms.factor.toLowerCase()} boosts type 2 attacks tagged with it. Values change during play.`,
      `${SUB('What they’re called', `<div class="grid2">${F('Singular', 'terms.factor', { rr: 1, ph: 'Factor' })}${F('Plural', 'terms.factors', { rr: 1, ph: 'Factors' })}</div>`)}
      ${SUB('List', '')}${G.factors.map((f, i) => `<div class="item"><div class="ctop"><b>${esc(f.name)}</b>${xBtn('factors', i, `Remove "${f.name}"? Conditions and effects using it will stop working.`)}</div>
        <div class="grid2">${F('Name', `factors.${i}.name`, { rr: 1 })}${F('Starting value', `factors.${i}.start`, { num: 1 })}</div></div>`).join('') || '<p class="muted">No factors.</p>'}
      <button class="btn" style="margin-top:12px" data-act="addTo" data-path="factors" data-tpl="factor">+ Add ${esc(G.terms.factor.toLowerCase())}</button>`);
}
function tabPlaces() {
  const L = G.labels;
  const home = `${F('Name', 'home.name', { rr: 1 })}${F('Description', 'home.description', { area: 1 })}
      ${mediaBtn('Home screen image / video', 'home.media', 'screen')}
      ${SUB('Menu options', `<p class="muted small">Rename the options shown at your base.</p>
        <div class="grid2">${F('Explore', 'labels.explore', { rr: 1 })}${F('Town', 'labels.town')}${F('Rest', 'labels.rest', { rr: 1 })}${F('Backpack', 'labels.backpack', { rr: 1 })}${F('Handbook', 'labels.handbook', { rr: 1 })}${F('Sleep', 'labels.sleep')}</div>
        ${F('Return home', 'labels.returnHome')}`)}
      ${SUB(L.explore + ' screen', `<p class="muted small">The list of wild locations you pick from.</p>${mediaBtn('Image / video', 'screens.explore', 'screen')}`)}
      ${SUB(L.backpack, `${mediaBtn('Image / video', 'screens.backpack', 'screen')}
        <div class="grid2">${F('Weapons section', 'backpack.weapons')}${F('Armour section', 'backpack.armour')}${F('Consumables section', 'backpack.consumables')}${F('Miscellaneous section', 'backpack.misc')}</div>`)}
      ${SUB(L.handbook, mediaBtn('Image / video', 'screens.handbook', 'screen'))}
      ${SUB('New day screen', `<p class="muted small">Shown behind “Day N” each morning.</p>${mediaBtn('Image / video', 'screens.newDay', 'screen')}`)}`;
  const town = `${F('Name', 'town.name', { rr: 1 })}${F('Description', 'town.description', { area: 1 })}${mediaBtn('Town screen image / video', 'town.media', 'screen')}`;
  const wilds = `${G.wilds.map((w, i) => SECT('wild-' + w.id, w.name, '',
        `<div class="ctop"><span class="muted small">${w.owned ? 'Available from the start' : `Locked · ${esc(w.price)} gold`}</span>${xBtn('wilds', i, `Remove "${w.name}"?`)}</div>
        ${F('Name', `wilds.${i}.name`, { rr: 1 })}
        ${F('Description', `wilds.${i}.description`, { area: 1 })}
        ${mediaBtn('Image / video', `wilds.${i}.media`, 'screen')}
        ${CHK('Available from the start', `wilds.${i}.owned`)}
        ${w.owned ? '' : F('Shop price (gold)', `wilds.${i}.price`, { num: 1, rr: 1 })}`, 'item')).join('') || '<p class="muted">No wild locations.</p>'}
      <button class="btn" style="margin-top:12px" data-act="addTo" data-path="wilds" data-tpl="wild">+ Add wild location</button>`;
  return SECT('home', 'Home base', 'Where every day starts and ends.', home) +
    SECT('town', 'Town', 'The hub for the shop and services.', town) +
    SECT('wilds', 'Wild locations', 'Places to explore. Ones not available from the start can be unlocked by an effect now, or bought in the shop later.', wilds);
}
function tabMedia() {
  const items = [...MEDIA.values()].sort((a, b) => b.created - a.created);
  const total = items.reduce((s, m) => s + (m.size || 0), 0);
  return `<div class="sec"><h3>Media library</h3><p class="muted">Images, looping videos and sounds for this game. Files are copied into the app, so deleting them from your camera roll is fine.</p>
      <div class="grid2">
        <label class="btn gold">+ Photos &amp; videos<input type="file" hidden accept="image/*,video/*" multiple data-mimport></label>
        <label class="btn">+ Sounds<input type="file" hidden accept="audio/*" multiple data-mimport></label>
      </div>
      <p class="muted small">Sounds come from the Files app (e.g. voice memos saved to Files). ${items.length} file${items.length === 1 ? '' : 's'} · ${fmtSize(total)}</p>
      <div class="mgrid">${items.map(m => `<button class="mcell" data-act="mediaInfo" data-id="${esc(m.id)}">${thumbHTML(m.id)}<span>${esc(m.name)}</span></button>`).join('') || '<p class="muted">No media yet.</p>'}</div></div>`;
}
function tabCutscenes() {
  if (editCs) return csDetail();
  const uses = id => G.events.filter(e => e.cutscene === id).length + (G.openingCutscene === id ? 1 : 0);
  return `<div class="sec"><h3>Cutscenes</h3><p class="muted">Dialogue with images or looping videos, choices, and effects. Events, battles and other cutscenes can play them.</p>
    ${G.cutscenes.map(c => `<div class="item"><div class="row sb"><div style="flex:1"><b>${esc(c.name)}</b><div class="muted small">${c.steps.length} step${c.steps.length === 1 ? '' : 's'}${uses(c.id) ? ` · used ${uses(c.id)}×` : ''}</div></div>
      <button class="btn small" data-act="preview" data-id="${esc(c.id)}" aria-label="Preview">▶</button>
      <button class="btn small gold" data-act="openCs" data-id="${esc(c.id)}">Edit</button></div></div>`).join('') || '<p class="muted">No cutscenes yet.</p>'}
    <button class="btn gold" style="margin-top:12px" data-act="newCs">+ New cutscene</button></div>`;
}
function targetOpts(labels) {
  return [['next', 'Continue'], ['end', 'End cutscene'], ...labels.map(l => ['label:' + l, `Go to label “${l}”`])];
}
function stepUI(s, i, base, labels, n) {
  const p = `${base}.steps.${i}`;
  const tools = `<span class="tools">
      <button data-act="move" data-path="${base}.steps" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button data-act="move" data-path="${base}.steps" data-i="${i}" data-dir="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button data-act="dupAt" data-path="${base}.steps" data-i="${i}" aria-label="Duplicate">⧉</button>
      <button data-act="insStep" data-i="${i + 1}" aria-label="Insert step below">＋</button>
      <button data-act="delAt" data-path="${base}.steps" data-i="${i}" aria-label="Delete">✕</button></span>`;
  let body = '';
  if (s.type === 'line') {
    const m = s.media && s.media !== 'none' ? MEDIA.get(s.media) : null;
    body = `${F('Speaker', p + '.speaker', { list: 'speakerList', ph: 'Narrator (leave blank)' })}
      ${F('Text', p + '.text', { area: 1 })}
      <div class="grid2">${mediaBtn('Image / video', p + '.media', 'visual')}${mediaBtn('Sound effect', p + '.sound', 'audio')}</div>
      ${!m || m.kind === 'video' ? CHK('Play video with sound', p + '.videoSound') : ''}`;
  } else if (s.type === 'choice') {
    body = `${F('Speaker', p + '.speaker', { list: 'speakerList', ph: 'optional' })}${F('Prompt', p + '.prompt', { area: 1, rows: 2 })}
      ${s.options.map((o, k) => {
        const op = `${p}.options.${k}`;
        return `<div class="opt"><div class="ctop"><b>Option ${k + 1}</b>${xBtn(p + '.options', k)}</div>
          ${F('Text', op + '.text')}
          ${SEL('Then', op + '.then', targetOpts(labels))}
          ${condsUI(op + '.conds', 'Only available if')}
          ${o.conds.list.length ? SEL('When not available', op + '.locked', [['show', 'Show it greyed out'], ['hide', 'Hide it']]) : ''}
          ${effectsUI(op + '.effects', 'When chosen')}</div>`;
      }).join('')}
      <button class="btn small" data-act="addTo" data-path="${p}.options" data-tpl="option">+ Option</button>`;
  } else if (s.type === 'effects') {
    body = effectsUI(p + '.effects', 'Apply');
  } else if (s.type === 'branch') {
    body = `${condsUI(p + '.conds', 'If')}<div class="grid2">${SEL('Then', p + '.then', targetOpts(labels))}${SEL('Otherwise', p + '.else', targetOpts(labels))}</div>
      ${labels.length ? '' : '<p class="muted small">Add a Label step to have somewhere to jump to.</p>'}`;
  } else if (s.type === 'label') {
    body = `${F('Label name', p + '.name', { rr: 1 })}<p class="muted small">A marker that choices and “If” steps can jump to.</p>`;
  } else body = '<p class="muted small" style="margin:0">The cutscene stops here.</p>';
  return `<div class="step s-${s.type}"><div class="shead"><span class="badge">${esc(STEP_NAME[s.type])}</span><span class="sn">#${i + 1}</span>${tools}</div>${body}</div>`;
}
function csDetail() {
  const ci = G.cutscenes.findIndex(c => c.id === editCs);
  if (ci < 0) { editCs = null; return tabCutscenes(); }
  const c = G.cutscenes[ci], base = `cutscenes.${ci}`;
  const labels = c.steps.filter(s => s.type === 'label').map(s => s.name);
  return `<div class="sec"><div class="row sb"><button class="btn small" data-act="closeCs">‹ All cutscenes</button><button class="btn small gold" data-act="preview" data-id="${esc(c.id)}">▶ Preview</button></div>
      ${F('Cutscene name', base + '.name')}
      <p class="muted small">Tip: write {gold}, {day}, {s1}, {s2} or {time} in text to show live values.</p></div>
    ${c.steps.map((s, i) => stepUI(s, i, base, labels, c.steps.length)).join('')}
    <div class="sec"><h3>Add a step</h3><div class="addgrid">${STEP_TYPES.map(([t, l]) => `<button class="btn small" data-act="addStep" data-t="${t}">${l}</button>`).join('')}</div></div>
    <div class="sec row"><button class="btn small" data-act="dupCs">Duplicate cutscene</button><button class="btn small danger" data-act="delCs">Delete cutscene</button></div>`;
}
function whereOpts() {
  return [...G.wilds.map(w => ['wild:' + w.id, 'Exploring ' + w.name]), ['home', 'Returning home'], ['town', 'Arriving in ' + G.town.name], ['sleep', 'Going to sleep'], ['morning', 'Start of each day']];
}
function tabEvents() {
  return `<div class="sec"><h3>Events</h3><p class="muted">An event plays a cutscene when something happens. When exploring, one event is picked at random (weighted). Elsewhere, each event rolls its chance.</p>
    ${G.events.map((ev, i) => {
      const p = `events.${i}`, wild = String(ev.where).startsWith('wild:');
      return `<div class="item"><div class="ctop"><b>${esc(ev.name)}</b>${xBtn('events', i, `Delete "${ev.name}"?`)}</div>
        ${F('Name', p + '.name', { rr: 1 })}
        ${SEL('Happens when', p + '.where', whereOpts())}
        ${SEL('Cutscene', p + '.cutscene', csOpts())}
        <div class="grid2">${wild ? F('Likelihood weight', p + '.weight', { num: 1 }) : F('Chance %', p + '.chance', { num: 1 })}${SEL('Repeats', p + '.repeat', [['always', 'Every time'], ['daily', 'Once per day'], ['once', 'Once per run']])}</div>
        ${condsUI(p + '.conds', 'Only happens if')}
        <div class="row" style="margin-top:10px">${ev.cutscene ? `<button class="btn small" data-act="preview" data-id="${esc(ev.cutscene)}">▶ Test</button><button class="btn small" data-act="openCs" data-id="${esc(ev.cutscene)}">Edit cutscene</button>` : `<button class="btn small gold" data-act="newCsFor" data-i="${i}">+ New cutscene for this</button>`}</div></div>`;
    }).join('') || '<p class="muted">No events yet.</p>'}
    <button class="btn gold" style="margin-top:12px" data-act="addTo" data-path="events" data-tpl="event">+ Add event</button></div>`;
}
function tabTime() {
  const t = G.time; const bad = [];
  if (!(t.dayStart >= 0 && t.dayStart < t.dayEnd && t.dayEnd <= 24)) bad.push('Day start must be before day end (hours 0–24).');
  if (!(t.sleepFrom >= t.dayStart && t.sleepFrom <= t.dayEnd)) bad.push('Sleep must open between day start and day end.');
  return SECT('clock', 'Daily clock', 'Hours use a 24-hour clock: 6 = 6am, 20 = 8pm, 22 = 10pm.',
      `<div class="grid2">${F('Day starts (hour)', 'time.dayStart', { num: 1, rr: 1 })}${F('Day ends (hour)', 'time.dayEnd', { num: 1, rr: 1 })}</div>
      ${F('Sleep allowed from (hour)', 'time.sleepFrom', { num: 1, rr: 1 })}
      <p class="muted small" style="margin:8px 0 0">At home past the day's end, the player goes to sleep automatically.</p>
      ${bad.map(b => `<p class="warn">${esc(b)}</p>`).join('')}`) +
    SECT('rest', G.labels.rest, 'Resting at home takes 1 hour.',
      `<div class="grid2">${F(`${G.stats.s1.name} recovered`, 'rest.s1', { num: 1 })}${F(`${G.stats.s2.name} reduced`, 'rest.s2', { num: 1 })}</div>`);
}
function editorBody() {
  termFix();
  return ({ game: tabGame, stats: tabStats, places: tabPlaces, media: tabMedia, cutscenes: tabCutscenes, events: tabEvents, time: tabTime }[editTab] || tabGame)();
}
function renderEditor() {
  const scroll = window.scrollY;
  app.innerHTML = `
    <div class="top">
      <button class="btn small" data-act="home" aria-label="Back to games">‹ Games</button>
      <div class="title">${esc(G.name)}</div>
      <span id="status" class="status ok">Saved ✓</span>
    </div>
    <div class="tabs" role="tablist">${TABS.map(([k, l]) => `<button class="tab" role="tab" aria-selected="${k === editTab}" data-act="tab" data-tab="${k}">${esc(k === 'stats' ? 'Stats & ' + G.terms.factors.toLowerCase() : l)}</button>`).join('')}</div>
    <div id="edBody">${editorBody()}</div>${datalists()}
    <div class="foot"><button class="btn gold" data-act="playThis">▶ Play this game</button></div>`;
  window.scrollTo(0, scroll);
  const sel = app.querySelector('.tab[aria-selected=true]'); if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const rerender = () => { if (G && document.getElementById('edBody')) renderEditor(); };

// ---- Editor input binding ----
let pendingRR = false;
function onField(el) {
  const p = el.dataset && el.dataset.path; if (!p || !G) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.num) v = num(v, 0);
  const kind = el.dataset.kind;
  if (kind && p.endsWith('.type')) {
    const T = kind === 'cond' ? CONDS : EFFECTS;
    setPath(G, p.slice(0, -5), { type: v, ...T[v].d() });
  } else setPath(G, p, v);
  if (p === 'name') { const t = app.querySelector('.top .title'); if (t) t.textContent = v; }
  scheduleSave();
  if (el.dataset.rr) { if (el.tagName === 'SELECT' || el.type === 'checkbox') rerender(); else pendingRR = true; }
}
const isTyping = () => { const a = document.activeElement; return a && app.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'checkbox')); };
app.addEventListener('input', e => { const el = e.target; if (el.tagName !== 'SELECT' && el.type !== 'checkbox' && el.type !== 'file') onField(el); });
app.addEventListener('change', async e => {
  const el = e.target;
  if (el.type === 'file') {
    const files = [...el.files]; el.value = '';
    if (!files.length) return;
    if (el.dataset.gameimport !== undefined) return importGameFile(files[0]);
    if (el.dataset.mimport !== undefined) { await importMedia(files); rerender(); }
    return;
  }
  if (el.tagName === 'SELECT' || el.type === 'checkbox') onField(el);
});
app.addEventListener('toggle', e => {
  const d = e.target; if (!d.dataset || !d.dataset.sec) return;
  if (d.open) collapsed.delete(d.dataset.sec); else collapsed.add(d.dataset.sec);
  try { localStorage.setItem('rpgCollapsed', JSON.stringify([...collapsed])); } catch (err) {}
}, true);
app.addEventListener('focusout', () => setTimeout(() => { if (pendingRR && !isTyping()) { pendingRR = false; rerender(); } }, 250));

// ---- Editor actions ----
async function pickMedia(path, kind) {
  const items = [...MEDIA.values()].filter(m => (kind === 'audio' ? m.kind === 'audio' : m.kind !== 'audio')).sort((a, b) => b.created - a.created);
  const base = kind === 'audio' ? [['__keep', 'No sound']] : kind === 'screen' ? [['__keep', 'No image']] : [['__keep', 'Keep previous'], ['none', 'None (clear)']];
  const html = `<div class="row" style="margin-bottom:10px">${base.map(([v, l]) => `<button class="btn small" data-val="${v}">${l}</button>`).join('')}</div>
    <label class="btn gold">Import from phone<input type="file" hidden accept="${kind === 'audio' ? 'audio/*' : 'image/*,video/*'}"></label>
    <div class="mgrid">${items.map(m => `<button class="mcell" data-val="${esc(m.id)}">${thumbHTML(m.id)}<span>${esc(m.name)}</span></button>`).join('') || '<p class="muted">No files yet.</p>'}</div>`;
  const v = await sheet({ title: kind === 'audio' ? 'Choose a sound' : 'Choose an image or video', html, buttons: [{ label: 'Cancel', value: null }],
    mount: (scrim, close) => scrim.querySelector('input[type=file]').addEventListener('change', async e => {
      const files = [...e.target.files]; if (!files.length) return;
      const ids = await importMedia(files); close(ids[0] || null);
    }) });
  if (v === null || v === undefined) return;
  setPath(G, path, v === '__keep' ? '' : v); scheduleSave(); rerender();
}
async function mediaInfo(id) {
  const m = MEDIA.get(id); if (!m) return;
  const u = murl(id);
  const prev = m.kind === 'image' ? `<img class="prev" src="${esc(u)}" alt="">`
    : m.kind === 'video' ? `<video class="prev" src="${esc(u)}" controls playsinline loop muted autoplay></video>`
    : `<audio controls src="${esc(u)}" style="width:100%"></audio>`;
  const used = mediaInUse(id);
  const c = await sheet({ title: m.name, html: `${prev}<p class="muted small">${esc(m.kind)} · ${fmtSize(m.size)}${m.w ? ` · ${m.w}×${m.h}` : ''}${used ? ' · in use' : ''}</p>`,
    buttons: [{ label: 'Rename', value: 'ren' }, { label: 'Delete', cls: 'danger', value: 'del' }, { label: 'Close', value: null }] });
  if (c === 'ren') {
    const n = await askText('Rename', m.name); if (!n) return;
    m.name = n; await DB.put('media', stripRec(m)); rerender();
  } else if (c === 'del') {
    if (!(await ask('Delete this file?', used ? 'It is used in this game. Those places will show nothing.' : 'It will be removed from the app.', 'Delete', 'danger'))) return;
    await DB.del('media', id);
    if (m.url) URL.revokeObjectURL(m.url); if (m.turl) URL.revokeObjectURL(m.turl);
    MEDIA.delete(id); rerender();
  }
}
async function insertStep(at) {
  const c = findCs(editCs); if (!c) return;
  const t = await sheet({ title: 'Add a step', html: `<div class="addgrid">${STEP_TYPES.map(([k, l]) => `<button class="btn" data-val="${k}">${l}</button>`).join('')}</div>`, buttons: [{ label: 'Cancel', value: null }] });
  if (!t) return;
  c.steps.splice(at, 0, stepTpl(t, c)); scheduleSave(); rerender();
}
function newCutscene(name) {
  const c = { id: uid(), name: name || `Cutscene ${G.cutscenes.length + 1}`, steps: [] };
  c.steps.push(stepTpl('line', c));
  G.cutscenes.push(c); scheduleSave();
  return c;
}
async function preview(id) {
  if (!findCs(id)) return toast('Choose a cutscene first');
  if (saveTimer) await flushSave();
  const existing = await DB.get('saves', G.id);
  const st = existing ? existing : makeRun();
  st.preview = true;
  const before = JSON.stringify({ ...st, dayStart: 0 });
  await playCutscene(id, st, { preview: true });
  const changed = before !== JSON.stringify({ ...st, dayStart: 0 });
  toast(changed ? 'Preview ended — its effects were not saved' : 'Preview ended');
}

// =====================================================================
// PLAY
// =====================================================================
function makeRun() {
  const factors = {}; G.factors.forEach(f => (factors[f.id] = num(f.start)));
  return {
    gameId: G.id, day: 1, hour: G.time.dayStart, place: 'home',
    s1: G.stats.s1.max, s2: 0, factors,
    gold: num(G.player.startGold), exp: 0,
    ownedWilds: G.wilds.filter(w => w.owned).map(w => w.id),
    inventory: [], flags: {}, seen: {}, started: Date.now(),
  };
}
function snapshotDay() { const c = clone(S); delete c.dayStart; S.dayStart = c; }
function reconcile() {
  S.s1 = clamp(num(S.s1), 0, G.stats.s1.max);
  S.s2 = clamp(num(S.s2), 0, G.stats.s2.max);
  S.flags = S.flags || {}; S.seen = S.seen || {};
  for (const f of G.factors) if (S.factors[f.id] === undefined) S.factors[f.id] = num(f.start);
  const ids = new Set(G.wilds.map(w => w.id));
  S.ownedWilds = S.ownedWilds.filter(id => ids.has(id));
  for (const w of G.wilds) if (w.owned && !S.ownedWilds.includes(w.id)) S.ownedWilds.push(w.id);
  if (!['home', 'town'].includes(S.place)) S.place = 'home';
}

// ---- Events ----
function eligible(ev, where) {
  if (ev.where !== where || !findCs(ev.cutscene)) return false;
  if (ev.repeat === 'once' && S.seen[ev.id] !== undefined) return false;
  if (ev.repeat === 'daily' && S.seen[ev.id] === S.day) return false;
  return condsTrue(ev.conds, S);
}
function pickEvent(where) {
  const list = G.events.filter(ev => eligible(ev, where));
  if (!list.length) return null;
  if (where.startsWith('wild:')) {
    const total = list.reduce((s, e) => s + Math.max(0, num(e.weight, 1)), 0);
    if (total <= 0) return null;
    let r = Math.random() * total;
    for (const e of list) { r -= Math.max(0, num(e.weight, 1)); if (r < 0) return e; }
    return list[list.length - 1];
  }
  for (const e of list) if (Math.random() * 100 < num(e.chance, 0)) return e;
  return null;
}
async function runEvent(where) {
  const ev = pickEvent(where);
  if (!ev) return false;
  S.seen[ev.id] = S.day;
  await playCutscene(ev.cutscene, S);
  await saveRun();
  return true;
}

async function openPlay(id) {
  if (saveTimer) await flushSave();
  const g = await DB.get('games', id); if (!g) return showLauncher();
  G = normalise(g);
  await loadMedia(G.id);
  const existing = await DB.get('saves', id);
  if (existing) {
    const c = await sheet({ title: G.name, html: `<p class="muted">You have a run in progress: day ${esc(existing.day)}, ${esc(fmtHour(existing.hour))}.</p>`,
      buttons: [{ label: 'Continue', cls: 'gold', value: 'c' }, { label: 'Start a new run', value: 'n' }, { label: 'Cancel', value: null }] });
    if (!c) return;
    if (c === 'c') { S = existing; reconcile(); await saveRun(); return renderPlay(); }
    if (!(await ask('Start over?', 'Your current run will be replaced.', 'Start new run', 'danger'))) return;
  }
  startNewRun();
}
async function startNewRun() {
  S = makeRun(); snapshotDay(); await saveRun();
  app.innerHTML = '';
  if (G.openingCutscene && findCs(G.openingCutscene)) { await playCutscene(G.openingCutscene, S); snapshotDay(); await saveRun(); }
  dayIntro(startDay);
}
async function startDay() { renderPlay(); await runEvent('morning'); renderPlay(); }

function hud() {
  const t = G.time, span = Math.max(1, t.dayEnd - t.dayStart);
  const prog = clamp((S.hour - t.dayStart) / span, 0, 1) * 100;
  const s1p = (S.s1 / G.stats.s1.max) * 100, s2p = (S.s2 / G.stats.s2.max) * 100;
  return `<div class="hud">
    <div class="clock"><b>Day ${esc(S.day)} · ${esc(fmtHour(S.hour))}</b><span class="gold">${esc(S.gold)} gold</span></div>
    <div class="daybar" aria-label="Time of day"><i style="width:${prog}%"></i></div>
    <div class="meter"><div class="lbl"><span>${esc(G.stats.s1.name)}</span><span>${esc(S.s1)} / ${esc(G.stats.s1.max)}</span></div><div class="bar"><i style="width:${s1p}%;background:var(--s1)"></i></div></div>
    <div class="meter"><div class="lbl"><span>${esc(G.stats.s2.name)}</span><span>${esc(S.s2)} / ${esc(G.stats.s2.max)}</span></div><div class="bar"><i style="width:${s2p}%;background:var(--s2)"></i></div></div>
  </div>`;
}
// An image or looping (muted) video for a screen; empty string if none is set.
function screenMedia(id, cls = 'pmedia') {
  const m = id && MEDIA.get(id);
  if (!m || m.kind === 'audio') return '';
  const u = esc(murl(id));
  return `<div class="${cls}">${m.kind === 'video' ? `<video src="${u}" autoplay loop muted playsinline></video>` : `<img src="${u}" alt="">`}</div>`;
}
function renderPlay(view) {
  if (!S) return;
  const L = G.labels;
  let place = '', menu = '', media = '';
  if (view === 'explore') {
    const owned = G.wilds.filter(w => S.ownedWilds.includes(w.id));
    media = G.screens.explore;
    place = `<h2>${esc(L.explore)}</h2><p class="muted">Where will you go? Exploring takes 1 hour.</p>`;
    menu = owned.map(w => `<button class="btn" data-act="goWild" data-id="${esc(w.id)}">${MEDIA.get(w.media) && MEDIA.get(w.media).kind !== 'audio' ? thumbHTML(w.media) : ''}${esc(w.name)}</button>`).join('') || '<p class="muted">You have no wild locations yet.</p>';
    menu += `<button class="btn" data-act="pv" data-v="">${esc(L.returnHome)}</button>`;
  } else if (S.place === 'town') {
    media = G.town.media;
    place = `<h2>${esc(G.town.name)}</h2>${G.town.description ? `<p class="muted">${esc(G.town.description)}</p>` : ''}`;
    menu = `<button class="btn" disabled>Shop <span class="k">step 4</span></button>
            <button class="btn" disabled>${esc(G.terms.factor)} reduction <span class="k">step 3</span></button>
            <button class="btn" data-act="leaveTown">${esc(L.returnHome)} <span class="k">+1 h</span></button>`;
  } else {
    media = G.home.media;
    place = `<h2>${esc(G.home.name)}</h2>${G.home.description ? `<p class="muted">${esc(G.home.description)}</p>` : ''}`;
    menu = `<button class="btn" data-act="pv" data-v="explore">${esc(L.explore)}</button>
            <button class="btn" data-act="goTown">${esc(L.town)}</button>
            <button class="btn" data-act="rest">${esc(L.rest)} <span class="k">+1 h</span></button>
            <button class="btn" data-act="backpack">${esc(L.backpack)}</button>
            <button class="btn" data-act="handbook">${esc(L.handbook)}</button>
            ${S.hour >= G.time.sleepFrom ? `<button class="btn gold" data-act="sleep">${esc(L.sleep)}</button>` : ''}`;
  }
  app.innerHTML = `${hud()}<div class="place fade${screenMedia(media) ? ' hasm' : ''}">${screenMedia(media)}<div class="ptext">${place}</div></div><div class="menu fade">${menu}</div>
    <div class="foot"><button class="btn small" data-act="pause">☰ Menu</button></div>`;
}

let busy = false;
async function guarded(fn) { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } }
async function passHours(h) { S.hour += h; await saveRun(); }
async function arriveHome(msg) {
  S.place = 'home';
  renderPlay();
  if (msg) toast(msg);
  if (S.hour < G.time.dayEnd) await runEvent('home');
  if (S.hour >= G.time.dayEnd) { await saveRun(); return sleep(true); }
  await saveRun(); renderPlay();
}
async function sleep(auto) {
  await runEvent('sleep');
  S.day += 1; S.hour = G.time.dayStart; S.place = 'home';
  S.s1 = G.stats.s1.max; S.s2 = 0;
  snapshotDay(); await saveRun();
  dayIntro(startDay, auto ? `It's late — you head to bed.` : 'You sleep soundly.');
}
function dayIntro(then, sub) {
  const d = document.createElement('div');
  d.className = 'dayin';
  d.innerHTML = `${screenMedia(G.screens.newDay, 'dmedia')}${sub ? `<p>${esc(sub)}</p>` : ''}<h1>Day ${esc(S.day)}</h1><p>${esc(fmtHour(S.hour))} · ${esc(G.home.name)}</p><p class="small" style="margin-top:28px">Tap to continue</p>`;
  d.addEventListener('click', () => { d.querySelectorAll('video').forEach(v => v.pause()); d.remove(); then(); }, { once: true });
  document.body.appendChild(d);
}
async function explore(id) {
  const w = G.wilds.find(x => x.id === id); if (!w) return;
  const happened = await runEvent('wild:' + id);
  if (!happened) {
    await sheet({ title: w.name, html: `${screenMedia(w.media, 'smedia')}${w.description ? `<p>${esc(w.description)}</p>` : ''}<p class="muted">You explore for a while, but nothing happens. (Add events for this place in the editor's Events tab. Enemies come in step 3.)</p>`,
      buttons: [{ label: G.labels.returnHome, cls: 'gold', value: 1 }] });
  }
  await passHours(1); await arriveHome();
}
async function rest() {
  const b1 = S.s1, b2 = S.s2;
  S.s1 = clamp(S.s1 + num(G.rest.s1), 0, G.stats.s1.max);
  S.s2 = clamp(S.s2 - num(G.rest.s2), 0, G.stats.s2.max);
  await passHours(1);
  await arriveHome(`You rest for an hour. ${G.stats.s1.name} +${S.s1 - b1}, ${G.stats.s2.name} −${b2 - S.s2}.`);
}
async function goTown() { S.place = 'town'; await saveRun(); renderPlay(); await runEvent('town'); renderPlay(); }
function backpack() {
  const B = G.backpack;
  sheet({ title: G.labels.backpack, html: screenMedia(G.screens.backpack, 'smedia') + [B.weapons, B.armour, B.consumables, B.misc].map(c =>
    `<div class="item"><h3>${esc(c)}</h3><p class="muted small" style="margin:4px 0 0">Empty.</p></div>`).join('') +
    `<p class="muted small">Items arrive in step 4.</p>`, buttons: [{ label: 'Close', value: 1 }] });
}
function handbook() {
  sheet({ title: G.labels.handbook, html: `${screenMedia(G.screens.handbook, 'smedia')}
    <div class="item"><h3>${esc(G.terms.factors)}</h3>${G.factors.map(f => `<div class="row sb" style="margin-top:6px"><span>${esc(f.name)}</span><b>${esc(S.factors[f.id] ?? 0)}</b></div>`).join('') || '<p class="muted small">None.</p>'}</div>
    <div class="item"><h3>Progress</h3><div class="row sb" style="margin-top:6px"><span>Experience</span><b>${esc(S.exp)}</b></div></div>
    <div class="item"><h3>Skill tree</h3><p class="muted small" style="margin:4px 0 0">Coming in step 5.</p></div>
    <div class="item"><h3>Enemies</h3><p class="muted small" style="margin:4px 0 0">None encountered yet.</p></div>`,
    buttons: [{ label: 'Close', value: 1 }] });
}
async function pause() {
  const c = await sheet({ title: 'Menu', buttons: [
    { label: 'Resume', cls: 'gold', value: null },
    { label: `Restart day ${S.day}`, value: 'day' },
    { label: 'Restart from Day 1', value: 'one' },
    { label: 'Edit this game', value: 'edit' },
    { label: 'Quit to games', value: 'quit' },
  ]});
  if (c === 'day') { const snap = S.dayStart; S = clone(snap); S.dayStart = snap; await saveRun(); dayIntro(startDay); }
  else if (c === 'one') { if (await ask('Restart from Day 1?', 'All progress in this run will be lost.', 'Restart', 'danger')) startNewRun(); }
  else if (c === 'edit') { await saveRun(); const id = G.id; S = null; openEditor(id); }
  else if (c === 'quit') { await saveRun(); showLauncher(); }
}

// =====================================================================
// Click routing
// =====================================================================
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act, id = b.dataset.id, path = b.dataset.path, i = +b.dataset.i;
  switch (a) {
    // launcher
    case 'home': return showLauncher();
    case 'newGame': return newGame();
    case 'edit': return openEditor(id);
    case 'play': return openPlay(id);
    case 'more': return moreMenu(id);
    // editor
    case 'tab': editTab = b.dataset.tab; editCs = null; window.scrollTo(0, 0); return renderEditor();
    case 'playThis': await flushSave(); return openPlay(G.id);
    case 'addTo': getPath(G, path).push(tpl(b.dataset.tpl)); scheduleSave(); return rerender();
    case 'delAt': {
      if (b.dataset.confirm && !(await ask(b.dataset.confirm, '', 'Remove', 'danger'))) return;
      getPath(G, path).splice(i, 1); scheduleSave(); return rerender();
    }
    case 'move': {
      const arr = getPath(G, path), j = i + +b.dataset.dir;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]]; scheduleSave(); return rerender();
    }
    case 'dupAt': { const arr = getPath(G, path); arr.splice(i + 1, 0, reId(clone(arr[i]))); scheduleSave(); return rerender(); }
    case 'pickMedia': return pickMedia(path, b.dataset.kind);
    case 'mediaInfo': return mediaInfo(id);
    case 'newCs': { const c = newCutscene(); editCs = c.id; window.scrollTo(0, 0); return rerender(); }
    case 'newCsFor': { const ev = G.events[i]; const c = newCutscene(ev.name); ev.cutscene = c.id; editTab = 'cutscenes'; editCs = c.id; window.scrollTo(0, 0); return rerender(); }
    case 'openCs': editTab = 'cutscenes'; editCs = id; window.scrollTo(0, 0); return rerender();
    case 'closeCs': editCs = null; window.scrollTo(0, 0); return rerender();
    case 'addStep': { const c = findCs(editCs); c.steps.push(stepTpl(b.dataset.t, c)); scheduleSave(); return rerender(); }
    case 'insStep': return insertStep(i);
    case 'dupCs': { const c = reId(clone(findCs(editCs))); c.name += ' copy'; G.cutscenes.push(c); editCs = c.id; scheduleSave(); window.scrollTo(0, 0); return rerender(); }
    case 'delCs': {
      const c = findCs(editCs);
      if (!(await ask(`Delete "${c.name}"?`, 'Events using it will stop playing anything.', 'Delete', 'danger'))) return;
      G.cutscenes = G.cutscenes.filter(x => x.id !== c.id); editCs = null; scheduleSave(); return rerender();
    }
    case 'preview': return preview(id);
    // play
    case 'pv': return renderPlay(b.dataset.v || undefined);
    case 'goWild': return guarded(() => explore(id));
    case 'goTown': return guarded(goTown);
    case 'leaveTown': return guarded(async () => { await passHours(1); await arriveHome(); });
    case 'rest': return guarded(rest);
    case 'backpack': return backpack();
    case 'handbook': return handbook();
    case 'sleep': return guarded(() => sleep(false));
    case 'pause': return pause();
  }
});

try { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
showLauncher();
}
