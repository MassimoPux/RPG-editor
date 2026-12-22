'use strict';
{
const APP_VERSION = '2026-12-22 · 38';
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
// Give every "id" inside a copied object a fresh value, and update any references to those ids within it.
function reId(o) {
  let txt = JSON.stringify(o);
  const ids = [...new Set([...txt.matchAll(/"id":"([^"]+)"/g)].map(m => m[1]))];
  for (const id of ids) txt = txt.split('"' + id + '"').join('"' + uid() + '"');
  return JSON.parse(txt);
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
    town: { name: 'Town', description: 'Shops and services.', media: '', reduce: { enabled: true, name: 'Cleansing', price: 20 } },
    wilds: [
      { id: uid(), name: 'Wild 1', description: '', owned: true, price: 0, media: '' },
      { id: uid(), name: 'Wild 2', description: '', owned: true, price: 0, media: '' },
    ],
    labels: { explore: 'Explore', town: 'Town', rest: 'Rest', backpack: 'Backpack', handbook: 'Handbook', sleep: 'Sleep', returnHome: 'Return home' },
    backpack: { weapons: 'Weapons', armour: 'Armour', consumables: 'Consumables', materials: 'Materials', misc: 'Miscellaneous' },
    player: { startGold: 0, startItems: [], startWeapon: '', startArmour: '' },
    items: [],
    shop: { name: 'Shop', media: '', sellRate: 50, listings: [] },
    workshop: { name: 'Workshop', media: '', listings: [], recipes: [] },
    screens: { explore: '', backpack: '', handbook: '', newDay: '' },
    terms: { factor: 'Factor', factors: 'Factors', trophy: 'Boss trophy', trophies: 'Boss trophies' },
    battle: { playerAttack: 10, factorScale: 10, defeatTitle: 'Defeat', defeatMedia: '', hitSounds: [], hitSoundsLater: [], hitDelay: 0.4 },
    enemies: [],
    openingCutscene: '',
    folders: [],
    cutscenes: [],
    events: [],
  };
}
// ---- Interactive Story games ----
// A story game is split into hubs; each hub has levels (step lists like scenes). Finishing a level gives
// that hub's keys; enough keys open the gate to the next hub. Shares media, sounds and the scene player.
const allLevels = () => (G.hubs || []).flatMap(h => h.levels);
const STORY_CONDS = ['lastRoll', 'keysHere', 'levelDone', 'flag', 'chance'];
const STORY_EFFECTS = ['flag'];
const isStory = () => !!G && G.type === 'story';
function levelTpl(name) { return { id: uid(), name: name || 'New level', description: '', media: '', keys: 1, steps: [] }; }
function hubTpl(name) { return { id: uid(), name: name || 'New hub', description: '', media: '', keysNeeded: 3, gateText: '', introSteps: [], levels: [] }; }
function normStory(g) {
  g.story = Object.assign({ terms: { key: 'Key', keys: 'Keys', hub: 'Hub', level: 'Level' }, dice: { seconds: 3, speeds: [0.25, 0.5, 1, 1.5, 2] } }, g.story);
  g.story.terms = Object.assign({ key: 'Key', keys: 'Keys', hub: 'Hub', level: 'Level' }, g.story.terms);
  for (const k of Object.keys(g.story.terms)) if (!String(g.story.terms[k] || '').trim()) g.story.terms[k] = { key: 'Key', keys: 'Keys', hub: 'Hub', level: 'Level' }[k];
  g.story.dice = Object.assign({ seconds: 3, speeds: [0.25, 0.5, 1, 1.5, 2] }, g.story.dice);
  g.hubs = g.hubs || [];
  g.hubs.forEach(h => { h.levels = h.levels || []; h.introSteps = h.introSteps || []; h.levels.forEach(l => { l.steps = l.steps || []; }); });
  return g;
}
function defaultStory(name) {
  const g = defaultGame(name); g.type = 'story';
  normStory(g);
  const h = hubTpl('Hub 1');
  const l = levelTpl('Level 1'); l.steps.push({ id: uid(), type: 'line', speaker: '', text: 'Your story begins here.', media: '', sound: '', videoSound: false });
  h.levels.push(l); g.hubs.push(h);
  return g;
}
function normalise(g) {
  const d = defaultGame(g.name);
  for (const k of Object.keys(d)) if (g[k] === undefined) g[k] = d[k];
  for (const k of ['stats', 'time', 'rest', 'home', 'town', 'labels', 'backpack', 'player', 'screens', 'terms', 'battle', 'shop', 'workshop']) g[k] = Object.assign({}, d[k], g[k]);
  g.stats.s1 = Object.assign({}, d.stats.s1, g.stats.s1);
  g.stats.s2 = Object.assign({}, d.stats.s2, g.stats.s2);
  for (const k of Object.keys(d.terms)) if (!String(g.terms[k] || '').trim()) g.terms[k] = d.terms[k];
  g.town.reduce = Object.assign({}, d.town.reduce, g.town.reduce);
  g.battle.hitSounds = (g.battle.hitSounds || []).map(x => (typeof x === 'string' ? { sound: x, chance: 100 } : x));
  g.wilds.forEach(w => { w.encounters = w.encounters || []; w.boss = Object.assign({ enemy: '', chance: 15, prompt: '', repeat: false, conds: grp() }, w.boss); });
  g.enemies.forEach(normEnemy);
  if (!Array.isArray(g.attackTemplates)) g.attackTemplates = starterTemplates(g);
  g.items.forEach(normItem);
  g.player.startItems = g.player.startItems || [];
  g.shop.listings = g.shop.listings || []; g.workshop.listings = g.workshop.listings || []; g.workshop.recipes = g.workshop.recipes || [];
  g.cutscenes.forEach(c => { c.steps = c.steps || []; });
  g.events.forEach(e => { e.conds = e.conds || { mode: 'all', list: [] }; });
  if (g.type === 'story') normStory(g);
  return g;
}

// ---- Templates for things you can add ----
const grp = () => ({ mode: 'all', list: [] });
const CONDS = {
  stat:   { label: 'Stat',          d: () => ({ stat: 's1', op: '<=', value: 50 }) },
  statPct: { label: 'Stat (% of max)', d: () => ({ stat: 's1', op: '<=', value: 50 }) },
  factor: { get label() { return G.terms.factor; }, d: () => ({ factor: G.factors[0]?.id || '', op: '>=', value: 1 }) },
  gold:   { label: 'Gold',          d: () => ({ op: '>=', value: 10 }) },
  exp:    { label: 'Experience',    d: () => ({ op: '>=', value: 10 }) },
  hour:   { label: 'Time of day',   d: () => ({ op: '>=', value: 18 }) },
  day:    { label: 'Day number',    d: () => ({ op: '>=', value: 2 }) },
  flag:   { label: 'Flag',          d: () => ({ flag: '', is: 'set' }) },
  chance: { label: 'Random chance', d: () => ({ value: 50 }) },
  lastRoll:  { label: 'Last dice roll',       d: () => ({ op: '>=', value: 4 }) },
  keysHere:  { get label() { return (G && G.story ? G.story.terms.keys : 'Keys') + ' in this hub'; }, d: () => ({ op: '>=', value: 1 }) },
  levelDone: { get label() { return (G && G.story ? G.story.terms.level : 'Level') + ' completed'; }, d: () => ({ level: '' }) },
  hasItem:  { label: 'Has item',             d: () => ({ item: G.items[0]?.id || '', op: '>=', value: 1 }) },
  equipped: { label: 'Has item equipped',    d: () => ({ item: G.items[0]?.id || '' }) },
  trophies: { get label() { return G.terms.trophies + ' owned'; }, d: () => ({ op: '>=', value: 1 }) },
  enemyHp: { label: 'Battle: enemy HP %',     d: () => ({ op: '<=', value: 50 }) },
  turn:    { label: 'Battle: turn number',    d: () => ({ op: '>=', value: 3 }) },
  phaseTurn: { label: 'Battle: turns done in this phase', d: () => ({ op: '>=', value: 1 }) },
  phase:   { label: 'Battle: phase number',   d: () => ({ op: '=', value: 1 }) },
  lastAttack: { label: 'Battle: enemy just used', d: () => ({ name: '' }) },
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
  enemyHp:  { label: 'Battle: enemy HP',     d: () => ({ mode: 'add', value: -10 }) },
  giveItem: { label: 'Give item',            d: () => ({ item: G.items[0]?.id || '', value: 1 }) },
  takeItem: { label: 'Take item',            d: () => ({ item: G.items[0]?.id || '', value: 1 }) },
};
const STEP_TYPES = [['line', 'Dialogue'], ['choice', 'Choice'], ['effects', 'Effects'], ['branch', 'If… jump'], ['label', 'Label'], ['end', 'End']];
const STORY_STEP_TYPES = [['line', 'Dialogue'], ['choice', 'Choice'], ['video', 'Video'], ['dice', 'Dice roll'], ['wait', 'Wait'], ['effects', 'Set flag'], ['branch', 'If… jump'], ['label', 'Label'], ['end', 'End level']];
const stepTypes = () => (isStory() ? STORY_STEP_TYPES : STEP_TYPES);
const STEP_NAME = Object.fromEntries([...STEP_TYPES, ...STORY_STEP_TYPES.filter(([k]) => !['effects', 'end'].includes(k))]);
const outcome = (from, to) => ({ id: uid(), from, to, steps: [], then: 'next' });
const option = text => ({ id: uid(), text, conds: grp(), locked: 'show', effects: [], steps: [], then: 'next' });
// Every label in a cutscene, including ones inside option paths.
function allLabels(steps, out = new Set()) {
  for (const st of steps || []) {
    if (st.type === 'label') out.add(st.name);
    if (st.type === 'choice') st.options.forEach(o => allLabels(o.steps, out));
    if (st.type === 'dice') (st.outcomes || []).forEach(o => allLabels(o.steps, out));
  }
  return out;
}
function nextLabel(c) {
  const used = allLabels(c.steps);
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
  if (t === 'video') return { id, type: t, media: '', text: '', twister: true, seconds: '' };
  if (t === 'dice') return { id, type: t, prompt: 'Roll the dice!', outcomes: [outcome(1, 3), outcome(4, 6)] };
  if (t === 'wait') return { id, type: t, seconds: 10, text: '', auto: false };
  return { id, type: 'end' };
}
function tpl(name) {
  switch (name) {
    case 'cond': return isStory() ? { type: 'lastRoll', ...CONDS.lastRoll.d() } : { type: 'stat', ...CONDS.stat.d() };
    case 'eff': return isStory() ? { type: 'flag', ...EFFECTS.flag.d() } : { type: 'stat', ...EFFECTS.stat.d() };
    case 'outcome': return outcome(1, 6);
    case 'level': return levelTpl();
    case 'option': return option('New option');
    case 'factor': return { id: uid(), name: `${G.terms.factor} ${G.factors.length + 1}`, start: 0 };
    case 'wild': return { id: uid(), name: `Wild ${G.wilds.length + 1}`, description: '', owned: false, price: 100, media: '' };
    case 'drop': return { id: uid(), item: G.items[0]?.id || '', chance: 50, min: 1, max: 1 };
    case 'stack': return { id: uid(), item: G.items[0]?.id || '', count: 1 };
    case 'listing': return { id: uid(), item: G.items[0]?.id || '', price: '', stock: '', conds: grp() };
    case 'recipe': return { id: uid(), item: G.items[0]?.id || '', count: 1, ingredients: [], gold: 0, conds: grp() };
    case 'enemy': return normEnemy({ id: uid(), name: `Enemy ${G.enemies.length + 1}` });
    case 'phase': return phaseTpl('New phase');
    case 'attack': return attackTpl('New attack');
    case 'xhitS2': return { id: uid(), on: 's2', which: 'any', value: Math.round(G.stats.s2.max * 0.7), chance: 30, text: '', media: '', sound: '', effects: [], steps: [], cutscene: '' };
    case 'sound': return { sound: '', chance: 100 };
    case 'xhitF': return { id: uid(), on: 'factor', which: 'any', value: 5, chance: 30, text: '', media: '', sound: '', effects: [], steps: [], cutscene: '' };
    case 'transition': return { id: uid(), to: '', conds: grp() };
    case 'trigger': return { id: uid(), name: 'New line', text: '', conds: grp(), once: true, effects: [], cutscene: '' };
    case 'encounter': return { id: uid(), enemy: G.enemies[0]?.id || '', weight: 1, conds: grp() };
    case 'event': return { id: uid(), name: `Event ${G.events.length + 1}`, where: G.wilds[0] ? 'wild:' + G.wilds[0].id : 'home', cutscene: '', chance: 25, weight: 1, repeat: 'always', conds: grp() };
  }
  return {};
}

// =====================================================================
// State + autosave
// =====================================================================
function attackTpl(name, type = '1') {
  return { id: uid(), name, type, power: 10, factors: G && G.factors[0] ? [G.factors[0].id] : [], weight: 1, conds: grp(), text: '', media: '', sound: '', effects: [], steps: [], cutscene: '', extraHits: [] };
}
function phaseTpl(name) {
  return { id: uid(), name, media: '', introCutscene: '', attacks: [attackTpl('Strike', '1'), attackTpl('Taunt', '2')], transitions: [],
    s1Zero: { action: 'loss', to: '' }, s2Max: { action: 'loss', to: '', resetTo: 0, effects: [] } };
}
// ---- Items ----
const ITEM_CATS = ['weapons', 'armour', 'consumables', 'materials', 'misc'];
function normItem(it) {
  const d = { name: 'Item', cat: 'misc', description: '', media: '', price: 10, sellPrice: '', noSell: false,
    damage: 10, critChance: 0, critMult: 1.5, hitEffects: [], hitSounds: [],
    defT1: 0, defT2: 0, attackBonus: 0, turnEffects: [],
    useEffects: [], useText: '', useSound: '', inBattle: true, outside: true, useSteps: [] };
  for (const k of Object.keys(d)) if (it[k] === undefined) it[k] = d[k];
  return it;
}
// Active times: hours when an enemy is MORE likely to be met (it can still turn up at other times).
// Windows can wrap past midnight, e.g. 20 → 6.
function inActiveTime(e, hour) {
  if (e.activeFrom === '' || e.activeTo === '' || e.activeFrom == null || e.activeTo == null) return false;
  const f = num(e.activeFrom), t = num(e.activeTo), h = ((num(hour) % 24) + 24) % 24;
  if (f === t) return false;
  return f < t ? h >= f && h < t : h >= f || h < t;
}
const activeLabel = e => (String(e.active || '').trim() ? e.active
  : e.activeFrom !== '' && e.activeTo !== '' && e.activeFrom != null && e.activeTo != null ? `${fmtHour(e.activeFrom)} – ${fmtHour(e.activeTo)}` : 'Any time');
// ---- Attack templates (per game) ----
// Starter templates are added once to every game; after that the list is the user's to edit.
function starterTemplates(g) {
  const f0 = g.factors[0] ? [g.factors[0].id] : [];
  const C = (type, extra) => ({ mode: 'all', list: [{ type, ...extra }] });
  const atk = (name, o) => Object.assign({ id: uid(), name, type: '1', power: 10, factors: [], weight: 1, conds: grp(), text: '', media: '', sound: '', effects: [], steps: [], cutscene: '', extraHits: [] }, o);
  const mk = (name, desc, o) => ({ id: uid(), name, desc, starter: true, attack: atk(name, o) });
  return [
    mk('Quick strike', 'Weak but common type 1 hit.', { power: 6, weight: 2, text: '{enemy} lashes out quickly!' }),
    mk('Heavy blow', 'Big, rarer type 1 hit.', { power: 18, weight: 0.6, text: '{enemy} winds up a heavy blow!' }),
    mk('Desperate strike', 'Only used when the enemy is below 30% HP.', { power: 22, weight: 2, text: '{enemy} fights desperately!', conds: C('enemyHp', { op: '<=', value: 30 }) }),
    mk('Draining touch', 'Type 1 hit that heals the enemy a little.', { power: 8, text: '{enemy} drains your strength!', effects: [{ type: 'enemyHp', mode: 'add', value: 6 }] }),
    mk('Taunt', 'Basic type 2 attack, tagged with the first ' + g.terms.factor.toLowerCase() + '.', { type: '2', power: 8, factors: f0.slice(), text: '{enemy} taunts you.' }),
    mk('Wearing down', 'Type 2 attack that also raises the tagged ' + g.terms.factor.toLowerCase() + ' by 1.', { type: '2', power: 5, factors: f0.slice(), text: '{enemy} keeps wearing you down…',
      effects: f0.length ? [{ type: 'factor', factor: f0[0], mode: 'add', value: 1 }] : [] }),
    mk('Relentless pressure', 'Type 2 attack with a 35% chance to hit twice once ' + g.stats.s2.name + ' is high.', { type: '2', power: 8, factors: f0.slice(), text: '{enemy} presses in.',
      extraHits: [{ id: uid(), on: 's2', which: 'any', value: Math.round(num(g.stats.s2.max, 100) * 0.7), chance: 35, text: '{enemy} doesn’t let up!', media: '', sound: '', effects: [], steps: [], cutscene: '' }] }),
  ];
}
function normEnemy(e) {
  const d = { name: 'Enemy', description: '', active: '', activeFrom: '', activeTo: '', activeBoost: 3, hp: 50, fleeChance: 50, media: '', hurtMedia: '', introCutscene: '', victoryCutscene: '',
    expMin: 5, expMax: 10, goldMin: 5, goldMax: 10, victoryEffects: [], drops: [], triggers: [], hurtSounds: [], hurtSoundsLater: [], hurtDelay: 0.4,
    loss: { cutscene: '', defeat: 'never', defeatConds: grp(), defeatCutscene: '', effects: [] } };
  for (const k of Object.keys(d)) if (e[k] === undefined) e[k] = d[k];
  e.loss = Object.assign({}, d.loss, e.loss);
  e.hurtSounds = (e.hurtSounds || []).map(x => (typeof x === 'string' ? { sound: x, chance: 100 } : x));
  if (!e.phases || !e.phases.length) e.phases = [phaseTpl('Phase 1')];
  e.phases.forEach(p => {
    p.attacks = p.attacks || []; p.transitions = p.transitions || [];
    p.attacks.forEach(a => { if (!Array.isArray(a.factors)) { a.factors = a.factor ? [a.factor] : []; delete a.factor; } a.extraHits = a.extraHits || []; a.steps = a.steps || []; a.extraHits.forEach(x => { x.steps = x.steps || []; }); });
    p.s1Zero = Object.assign({ action: 'loss', to: '' }, p.s1Zero);
    p.s2Max = Object.assign({ action: 'loss', to: '', resetTo: 0, effects: [] }, p.s2Max);
  });
  return e;
}
let G = null, S = null;
let editCs = null, editEnemy = null, editItem = null, mediaFolder = '', mSel = null;
let saveTimer = null;

function setStatus(txt, ok) { const el = document.getElementById('status'); if (el) { el.textContent = ok ? '✓' : txt === 'Saving…' ? '…' : txt; el.title = txt; el.className = 'status' + (ok ? ' ok' : ''); } }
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
// ---- Change bubbles ----
// A watcher compares the active run state a few times a second and pops a bubble in the top-right for every
// drop in Stat 1, rise in Stat 2 and change to a factor — wherever it came from (attacks, effects, items, …).
let WATCH_ST = null;        // the state being watched: battle/preview state, else the current run
let bubbleNote = '';        // optional note for the next Stat bubble, e.g. "halved"
const watchedState = () => (BATTLE && BATTLE.st) || WATCH_ST || S;
let watchSnap = null, watchObj = null;
function snapOf(st) { return { s1: num(st.s1), s2: num(st.s2), f: Object.assign({}, st.factors || {}) }; }
function bubble(text, kind) {
  let box = document.getElementById('bubbles');
  if (!box) { box = document.createElement('div'); box.id = 'bubbles'; document.body.appendChild(box); }
  const b = document.createElement('div'); b.className = 'bub ' + kind; b.textContent = text;
  box.appendChild(b);
  setTimeout(() => b.classList.add('out'), 2200);
  setTimeout(() => b.remove(), 2700);
}
setInterval(() => {
  const st = watchedState();
  if (!st || !G) { watchObj = null; return; }
  if (st !== watchObj) { watchObj = st; watchSnap = snapOf(st); return; }   // new run/battle: start fresh
  const now = snapOf(st), was = watchSnap; watchSnap = now;
  const note = bubbleNote ? ` (${bubbleNote})` : '';
  if (now.s1 < was.s1) { bubble(`−${was.s1 - now.s1} ${G.stats.s1.name}${note}`, 's1'); bubbleNote = ''; }
  if (now.s1 > was.s1) bubble(`+${now.s1 - was.s1} ${G.stats.s1.name}`, 'good');
  if (now.s2 > was.s2) { bubble(`+${now.s2 - was.s2} ${G.stats.s2.name}${note}`, 's2'); bubbleNote = ''; }
  if (now.s2 < was.s2) bubble(`−${was.s2 - now.s2} ${G.stats.s2.name}`, 'good');
  for (const f of G.factors) {
    const d = num(now.f[f.id]) - num(was.f[f.id]);
    if (d > 0) bubble(`+${d} ${f.name}`, 'fac');
    if (d < 0) bubble(`−${-d} ${f.name}`, 'good');
  }
}, 120);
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
async function loadMedia(gid) { MEDIA = new Map((await DB.mediaFor(gid)).map(m => [m.id, m])); SFX.bufs.clear(); fixOldOgg().then(warmSounds); }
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

const AUDIO_EXT = /\.(mp3|m4a|wav|aac|ogg|oga|opus|caf|flac|aif|aiff)$/;
function kindOf(f, hint) {
  const t = f.type || '', n = (f.name || '').toLowerCase();
  if (hint === 'audio' && (AUDIO_EXT.test(n) || t.startsWith('audio') || /ogg/.test(t))) return 'audio';
  if (t.startsWith('image') || /\.(jpe?g|png|gif|webp|heic|heif)$/.test(n)) return 'image';
  if (t.startsWith('video') || /\.(mp4|mov|m4v)$/.test(n)) return 'video';
  if (t.startsWith('audio') || /ogg/.test(t) || AUDIO_EXT.test(n)) return 'audio';
  if (/\.webm$/.test(n)) return hint === 'audio' ? 'audio' : 'video';
  return null;
}
// ---- OGG / Opus → WAV, so sounds play on every iPhone ----
// iPhone Safari's OGG support is patchy (none before iOS 17.4, partial until 18.4), so OGG and Opus sounds are
// converted to WAV when imported. The phone's own decoder is tried first; if it can't read the file, a small
// WebAssembly decoder is downloaded once (and kept by the offline cache).
const isOggish = (type, name) => /ogg|opus/i.test(type || '') || /\.(ogg|oga|opus)$/i.test(name || '');
const DECODERS = {
  vorbis: { global: 'ogg-vorbis-decoder', cls: 'OggVorbisDecoder', urls: [
    'https://cdn.jsdelivr.net/npm/@wasm-audio-decoders/ogg-vorbis@0.1.18/dist/ogg-vorbis-decoder.min.js',
    'https://unpkg.com/@wasm-audio-decoders/ogg-vorbis@0.1.18/dist/ogg-vorbis-decoder.min.js'] },
  opus: { global: 'ogg-opus-decoder', cls: 'OggOpusDecoder', urls: [
    'https://cdn.jsdelivr.net/npm/ogg-opus-decoder@1.7.3/dist/ogg-opus-decoder.min.js',
    'https://unpkg.com/ogg-opus-decoder@1.7.3/dist/ogg-opus-decoder.min.js'] },
};
const loadScript = url => new Promise((res, rej) => {
  const el = document.createElement('script'); el.src = url; el.charset = 'UTF-8'; el.crossOrigin = 'anonymous';
  el.onload = res; el.onerror = () => { el.remove(); rej(new Error('load failed')); };
  document.head.appendChild(el);
});
async function wasmDecode(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const d = DECODERS[head.includes('OpusHead') ? 'opus' : 'vorbis'];
  if (!window[d.global]) for (const u of d.urls) { try { await loadScript(u); if (window[d.global]) break; } catch (e) {} }
  if (!window[d.global]) throw new Error('No decoder available (needs internet the first time)');
  const dec = new window[d.global][d.cls]();
  await dec.ready;
  try {
    const r = await dec.decodeFile(bytes);
    return { channels: r.channelData, rate: r.sampleRate, length: r.samplesDecoded };
  } finally { try { dec.free(); } catch (e) {} }
}
let decodeCtx = null;
function nativeDecode(buf) {
  return new Promise((res, rej) => {
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return rej(new Error('no audio'));
      decodeCtx = decodeCtx || new C();
      const ok = a => res({ channels: Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i)), rate: a.sampleRate, length: a.length });
      const p = decodeCtx.decodeAudioData(buf, ok, rej);
      if (p && p.catch) p.catch(rej);
    } catch (e) { rej(e); }
  });
}
function wavBlob({ channels, rate, length }) {
  const ch = Math.min(2, channels.length), n = Math.min(length, channels[0].length);
  const v = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const x = Math.max(-1, Math.min(1, channels[c][i])); v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2; }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
async function oggToWav(blob) {
  const buf = await blob.arrayBuffer();
  let pcm;
  try { pcm = await nativeDecode(buf.slice(0)); if (!pcm.length) throw new Error('empty'); }
  catch (e) { pcm = await wasmDecode(new Uint8Array(buf)); }
  return wavBlob(pcm);
}
// Convert OGG sounds imported before this existed, once, in the background.
let fixingOgg = false;
async function fixOldOgg() {
  if (fixingOgg) return; fixingOgg = true;
  try {
    const todo = [...MEDIA.values()].filter(m => m.kind === 'audio' && isOggish(m.type) && !m.convertFailed);
    let done = 0, failed = 0;
    for (const m of todo) {
      try {
        const wav = await oggToWav(m.blob);
        if (m.url) { URL.revokeObjectURL(m.url); delete m.url; }
        m.blob = wav; m.type = 'audio/wav'; m.size = wav.size; SFX.bufs.delete(m.id); done++;
      } catch (e) { m.convertFailed = true; failed++; }
      await DB.put('media', stripRec(m));
    }
    if (done) toast(`Converted ${done} OGG sound${done === 1 ? '' : 's'} so ${done === 1 ? 'it plays' : 'they play'} on iPhone`, 3500);
    if (failed) toast(`${failed} sound${failed === 1 ? '' : 's'} couldn't be converted — connect to the internet once and reopen the editor, or use MP3/M4A`, 6000);
  } finally { fixingOgg = false; }
}

// iOS often gives .ogg files no type (or application/ogg); label them properly so they play.
function audioBlob(f) {
  const n = (f.name || '').toLowerCase();
  if (f.type && f.type.startsWith('audio')) return f;
  const type = /\.(ogg|oga)$/.test(n) || /ogg/.test(f.type) ? 'audio/ogg' : /\.opus$/.test(n) ? 'audio/ogg; codecs=opus'
    : /\.wav$/.test(n) ? 'audio/wav' : /\.flac$/.test(n) ? 'audio/flac' : /\.mp3$/.test(n) ? 'audio/mpeg' : /\.(m4a|aac)$/.test(n) ? 'audio/mp4' : f.type;
  return type ? new Blob([f], { type }) : f;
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
async function processFile(f, hint) {
  const kind = kindOf(f, hint);
  if (!kind) throw new Error('Unsupported file');
  const rec = { id: uid(), gameId: G.id, kind, name: (f.name || kind).replace(/\.[^.]+$/, '').slice(0, 60) || kind, type: f.type, blob: f, thumb: null, w: 0, h: 0, created: Date.now() };
  if (kind === 'audio') {
    rec.blob = audioBlob(f); rec.type = rec.blob.type;
    if (isOggish(rec.type, f.name)) {
      try { rec.blob = await oggToWav(rec.blob); rec.type = 'audio/wav'; }
      catch (e) { rec.convertFailed = true; toast(`“${rec.name}” was imported but couldn't be converted — it may not play on iPhone. ${e.message || ''}`, 6000); }
    }
  }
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
async function importMedia(files, folder = '', hint) {
  const ids = []; let i = 0, big = false;
  for (const f of files) {
    i++;
    toast(`Importing ${i} of ${files.length}…`, 60000);
    try {
      const rec = await processFile(f, hint);
      rec.folder = folder || '';
      if (rec.size > 80 * 1048576) big = true;
      await DB.put('media', rec);
      MEDIA.set(rec.id, rec); ids.push(rec.id);
    } catch (e) { toast(`Couldn't import ${f.name || 'a file'}${e && e.message === 'Unsupported file' ? ' — not an image, video or sound' : ''}`); }
  }
  toast(ids.length ? `Imported ${ids.length} file${ids.length > 1 ? 's' : ''}${big ? ' — one is very large, consider a shorter clip' : ''}` : 'Nothing imported', big ? 5000 : 2600);
  return ids;
}
const mediaInUse = id => JSON.stringify(G).includes(id);

// ---- Sound engine ----
// All game sounds go through one Web Audio context. iPhone only lets a page start audio during a tap, and
// separate <audio> elements started after a delay (a message, an attack calculation) were often blocked —
// that was the "sometimes it plays, sometimes it doesn't" problem. The context is unlocked on the first tap
// and resumed on every tap after, and sounds are decoded ahead of time so they start instantly.
const SFX = { ctx: null, bufs: new Map(), unlocked: false, last: '' };
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {} // play even with the silent switch on
function audioCtx() {
  if (!SFX.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { SFX.ctx = new C(); } catch (e) { return null; } }
  return SFX.ctx;
}
function unlockAudio() {
  const c = audioCtx(); if (!c) return;
  if (c.state !== 'running') c.resume().catch(() => {});
  if (!SFX.unlocked) {
    try { const src = c.createBufferSource(); src.buffer = c.createBuffer(1, 1, 22050); src.connect(c.destination); src.start(0); SFX.unlocked = true; } catch (e) {}
  }
}
['touchend', 'pointerdown', 'click', 'keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && SFX.ctx && SFX.ctx.state !== 'running') SFX.ctx.resume().catch(() => {}); });
function soundBuffer(id) {
  if (!SFX.bufs.has(id)) {
    const m = MEDIA.get(id), c = audioCtx();
    if (!m || !c) return Promise.reject(new Error('no sound'));
    const p = m.blob.arrayBuffer().then(ab => new Promise((res, rej) => { const r = c.decodeAudioData(ab, res, rej); if (r && r.catch) r.catch(rej); }));
    p.catch(() => SFX.bufs.delete(id));
    SFX.bufs.set(id, p);
  }
  return SFX.bufs.get(id);
}
function warmSounds() { // decode sounds in the background so the first play is instant
  for (const m of MEDIA.values()) if (m.kind === 'audio' && (m.size || 0) < 8e6) soundBuffer(m.id).catch(() => {});
}
// Folder picks never repeat the sound that played last (from anywhere), when there's another option.
function pickSound(v) {
  if (!isFolderRef(v)) return v;
  const list = mediaInFolder(v.slice(7), 'audio');
  if (!list.length) return '';
  const pool = list.length > 1 ? list.filter(m => m.id !== SFX.last) : list;
  return pool[Math.floor(Math.random() * pool.length)].id;
}
// Play a sound (file id or folder reference), with an optional % chance.
async function playSound(v, chance) {
  if (!v) return;
  if (chance !== undefined && chance !== null && chance !== '' && Math.random() * 100 >= num(chance, 100)) return;
  const id = pickSound(v), m = id && MEDIA.get(id);
  if (!m || m.kind !== 'audio') return;
  SFX.last = id;
  const c = audioCtx();
  if (c) {
    try {
      if (c.state !== 'running') await c.resume().catch(() => {});
      const src = c.createBufferSource(); src.buffer = await soundBuffer(id); src.connect(c.destination); src.start(0);
      return;
    } catch (e) {}
  }
  try { new Audio(murl(id)).play().catch(() => {}); } catch (e) {} // fallback
}

// ---- Video sound ----
// Videos start muted (so they can autoplay) and are then unmuted if the file's sound is on. If iPhone
// refuses to unmute (it only allows that right on a tap), the soundtrack is decoded and played through the
// unlocked sound engine instead, looping in step with the video. Sound stops when a video leaves the screen.
const vidBufs = new Map();
function videoTrack(id) {
  if (!vidBufs.has(id)) {
    const m = MEDIA.get(id), c = audioCtx();
    if (!m || !c) return Promise.reject(new Error('no audio'));
    const p = m.blob.arrayBuffer().then(ab => new Promise((res, rej) => { const r = c.decodeAudioData(ab, res, rej); if (r && r.catch) r.catch(rej); }));
    p.catch(() => vidBufs.delete(id));
    vidBufs.set(id, p);
  }
  return vidBufs.get(id);
}
// When the phone blocks a video's own audio, its soundtrack is played through Web Audio instead.
// That backup follows the video: it stops when the video pauses, restarts at the video's position on
// play / seek / speed change, and re-syncs if it drifts. As soon as the video can play its own audio
// (after a tap unmutes it) the backup stops.
const wantsSound = v => { const m = MEDIA.get(v.dataset.mid); return !!(m && m.kind === 'video' && m.sound !== false); };
function stopBackup(v) { if (v._snd) { try { v._snd.stop(); } catch (e) {} v._snd = null; } }
async function syncBackup(v) {
  const gen = v._gen = (v._gen || 0) + 1;
  stopBackup(v);
  if (!v.isConnected || v.paused || v.ended || !v.muted || !wantsSound(v)) return;
  try {
    const c = audioCtx(); if (!c) return;
    if (c.state !== 'running') await c.resume().catch(() => {});
    const buf = await videoTrack(v.dataset.mid);
    if (gen !== v._gen || !v.isConnected || v.paused || !v.muted || !buf) return;
    const rate = v.playbackRate || 1, off = (v.currentTime || 0) % buf.duration;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = loops(v); src.playbackRate.value = rate; src.connect(c.destination);
    src.start(0, off);
    v._snd = src; v._sndAt = { t: c.currentTime, off, rate, dur: buf.duration };
  } catch (e) {}
}
function followVideo(v) {
  if (v._follow) return; v._follow = true;
  ['play', 'pause', 'ratechange', 'volumechange'].forEach(ev => v.addEventListener(ev, () => { if (!(ev === 'pause' && v.ended && loops(v))) syncBackup(v); }));
  const drift = () => {          // drift check (a loop's jump back lands where the looping sound already is)
    const a = v._sndAt, c = SFX.ctx; if (!v._snd || !a || !c) return;
    let d = Math.abs(((a.off + (c.currentTime - a.t) * a.rate) % a.dur) - v.currentTime);
    d = Math.min(d, a.dur - d);
    if (d > 0.25) syncBackup(v);
  };
  v.addEventListener('timeupdate', drift); v.addEventListener('seeked', drift);
  v.addEventListener('playing', () => { if (!v._snd) syncBackup(v); });
}
function backupVideoSound(v) { followVideo(v); syncBackup(v); }
// Called from inside a tap: lets the video play its own audio from now on (iOS allows it after a tap).
function unlockVideo(v) {
  if (!v || !v.muted || !wantsSound(v)) return;
  const hold = v.paused;
  v.muted = false;
  const p = v.play();
  if (hold) { v.pause(); }
  if (p && p.catch) p.catch(e => { if (e && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; if (!hold && !v._hold) v.play().catch(() => {}); syncBackup(v); } });
  syncBackup(v);
}
// Any tap anywhere hands every on-screen video its own audio back.
document.addEventListener('click', () => document.querySelectorAll('video[data-mid]').forEach(unlockVideo), true);
document.addEventListener('touchend', () => document.querySelectorAll('video[data-mid]').forEach(unlockVideo), true);
function startVideoSound(v) {
  const m = MEDIA.get(v.dataset.mid);
  if (!m || m.kind !== 'video' || m.sound === false || v._started) return;
  v._started = true;
  followVideo(v);
  v.muted = false;
  const p = v.play();
  if (p && p.catch) p.catch(e => { if (e && e.name === 'AbortError') return; v.muted = true; if (!v._hold) v.play().catch(() => {}); syncBackup(v); });
}
// Pause a video and its sound (for while a cutscene covers it), and bring it back afterwards.
function quietVideo(v) { v._hold = true; try { v.pause(); } catch (e) {} v._gen = (v._gen || 0) + 1; stopBackup(v); }
function resumeVideo(v) {
  v._hold = false;
  followVideo(v);
  const p = v.play();
  if (p && p.catch) p.catch(() => { v.muted = true; v.play().catch(() => {}).then(() => syncBackup(v)); });
  syncBackup(v);
}
function stopVideo(v) { try { v.pause(); } catch (e) {} v._gen = (v._gen || 0) + 1; stopBackup(v); }
// ---- Seamless video loops ----
// A video's built-in loop stutters at the seam on iPhone (it stalls while it jumps back to the start).
// Instead each stage video gets a hidden twin parked on its first frame. Just before the end the twin
// starts playing on top, the real video jumps back underneath to catch up, and the twin hides again.
const loops = v => (v._loop !== undefined ? v._loop : v.loop);
function setLoop(v, on) { v._loop = !!on; v.loop = false; }
function seamlessLoop(v) {
  if (v._looper || v.dataset.twin) return;
  v._looper = true;
  if (v._loop === undefined) v._loop = v.loop;
  v.loop = false;
  const t = v.cloneNode(false);
  t.removeAttribute('data-mid'); t.removeAttribute('autoplay'); t.dataset.twin = '1';
  t.muted = true; t.loop = false; t.preload = 'auto';
  t.style.position = 'absolute'; t.style.opacity = '0'; t.style.pointerEvents = 'none';
  if (t.classList.contains('cover')) { t.style.inset = '0'; }
  v.after(t);
  const park = () => { try { t.pause(); t.currentTime = 0; } catch (e) {} };
  t.play().then(park).catch(park);                       // warm it up so it starts instantly later
  let handing = 0, shown = false, lastV = -1, moving = 0;
  const finish = () => { handing = 0; shown = false; t.style.opacity = '0'; park(); };
  t.addEventListener('playing', () => { if (handing) { t.style.opacity = '1'; shown = true; } });
  v.addEventListener('pause', () => { if (handing && !v.ended) finish(); });
  const jumpBack = () => {
    if (!handing) return false;
    v.currentTime = Math.max(0, (t.currentTime || 0) + 0.2 * (v.playbackRate || 1));   // land a little ahead; the twin catches up
    v.play().catch(() => {});
    return true;
  };
  v.addEventListener('ended', () => {
    if (!loops(v) || v._hold) return;
    if (!jumpBack()) { v.currentTime = 0; v.play().catch(() => {}); }
  });
  const tick = () => {
    if (!v.isConnected) { t.remove(); return; }
    requestAnimationFrame(tick);
    const d = v.duration, rate = v.playbackRate || 1;
    if (!d || !isFinite(d)) return;
    if (!handing) {
      if (loops(v) && !v.paused && !v._hold && (d - v.currentTime) / rate < 0.18 && d > 0.6) {
        handing = performance.now();
        t.playbackRate = rate; t.currentTime = 0;
        t.play().catch(finish);
      }
      return;
    }
    t.playbackRate = rate;
    moving = v.currentTime > lastV + 0.001 ? moving + 1 : 0; lastV = v.currentTime;
    // Hand back once the real video is running again (not stalled after its jump) and the twin has reached it.
    if (!v.paused && !v.seeking && v.currentTime < d - 0.3 && shown && moving >= 2 && t.currentTime >= v.currentTime - 0.02) finish();
    else if (performance.now() - handing > 1500) { if (v.currentTime > d - 0.3) { v.currentTime = t.currentTime; v.play().catch(() => {}); } finish(); }
  };
  requestAnimationFrame(tick);
}
new MutationObserver(list => {
  for (const r of list) {
    r.addedNodes.forEach(n => { if (n.nodeType !== 1) return; (n.matches('.stg video') ? [n] : n.querySelectorAll('.stg video')).forEach(seamlessLoop); });
    r.addedNodes.forEach(n => { if (n.nodeType !== 1) return; (n.matches('video[data-mid]') ? [n] : n.querySelectorAll('video[data-mid]')).forEach(startVideoSound); });
    r.removedNodes.forEach(n => { if (n.nodeType !== 1) return; (n.tagName === 'VIDEO' ? [n] : n.querySelectorAll('video')).forEach(stopVideo); });
  }
}).observe(document.documentElement, { childList: true, subtree: true });

// ---- Folders + random picks ----
const isFolderRef = v => typeof v === 'string' && v.startsWith('folder:');
const folderById = id => G.folders.find(f => f.id === id);
function folderTree(fid) {
  const out = new Set([fid || '']);
  for (let added = true; added;) { added = false; for (const f of G.folders) if (out.has(f.parent || '') && !out.has(f.id)) { out.add(f.id); added = true; } }
  return out;
}
function folderPath(fid) {
  const names = []; let f = folderById(fid), guard = 0;
  while (f && guard++ < 50) { names.unshift(f.name); f = folderById(f.parent); }
  return names;
}
const kindOk = (m, kind) => (kind === 'audio' ? m.kind === 'audio' : m.kind !== 'audio');
function mediaInFolder(fid, kind, deep = true) {
  const tree = deep ? folderTree(fid) : new Set([fid || '']);
  return [...MEDIA.values()].filter(m => tree.has(m.folder || '') && (!kind || kindOk(m, kind)));
}
// Turn a stored value into an actual media id: folder references pick a random file each time.
// Like pickFrom, but avoids `avoid` (the file showing now) when the folder has another option.
function pickFresh(v, avoid, kind = 'visual') {
  if (!isFolderRef(v)) return v;
  const list = mediaInFolder(v.slice(7), kind);
  if (!list.length) return '';
  const pool = list.length > 1 ? list.filter(m => m.id !== avoid) : list;
  return pool[Math.floor(Math.random() * pool.length)].id;
}
function pickFrom(v, kind = 'visual') {
  if (!isFolderRef(v)) return v;
  const list = mediaInFolder(v.slice(7), kind);
  return list.length ? list[Math.floor(Math.random() * list.length)].id : '';
}
// Same, but stays the same for one visit to a screen (so redraws don't flicker).
const RES = new Map();
function stablePick(v, kind = 'visual') {
  if (!isFolderRef(v)) return v;
  const k = `${v}|${S ? [S.day, S.hour, S.place].join('|') : ''}`;
  if (!RES.has(k)) { if (RES.size > 200) RES.clear(); RES.set(k, pickFrom(v, kind)); }
  return RES.get(k);
}
function refThumb(v, fallback) {
  if (isFolderRef(v)) return '<span class="th ph">🎲</span>';
  return MEDIA.get(v) && MEDIA.get(v).kind !== 'audio' ? thumbHTML(v) : fallback;
}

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
// ---- Inventory: st.inventory is { itemId: count }, st.equipped is { weapon, armour } ----
const itemById = id => G.items.find(i => i.id === id);
function invOf(st) { if (!st.inventory || Array.isArray(st.inventory)) st.inventory = {}; return st.inventory; }
const itemCount = (st, id) => num(invOf(st)[id]);
function giveItem(st, id, n = 1) { if (!itemById(id) || n <= 0) return; const inv = invOf(st); inv[id] = num(inv[id]) + n; }
function takeItem(st, id, n = 1) {
  const inv = invOf(st); inv[id] = Math.max(0, num(inv[id]) - n);
  if (!inv[id]) { delete inv[id]; const eq = st.equipped || {}; if (eq.weapon === id) eq.weapon = ''; if (eq.armour === id) eq.armour = ''; }
}
const weaponOf = st => itemById((st.equipped || {}).weapon);
const armourOf = st => itemById((st.equipped || {}).armour);
const sellPriceOf = it => (it.sellPrice === '' || it.sellPrice === undefined ? Math.round(num(it.price) * num(G.shop.sellRate, 50) / 100) : num(it.sellPrice));
function cmp(a, op, b) {
  switch (op) { case '<': return a < b; case '<=': return a <= b; case '=': return a === b; case '>': return a > b; case '!=': return a !== b; default: return a >= b; }
}
function condTrue(c, st) {
  switch (c.type) {
    case 'stat': return cmp(num(st[c.stat]), c.op, num(c.value));
    case 'statPct': { const mx = Math.max(1, num((G.stats[c.stat] || {}).max, 100)); return cmp(num(st[c.stat]) / mx * 100, c.op, num(c.value)); }
    case 'factor': return cmp(num(st.factors[c.factor]), c.op, num(c.value));
    case 'gold': return cmp(num(st.gold), c.op, num(c.value));
    case 'exp': return cmp(num(st.exp), c.op, num(c.value));
    case 'hour': return cmp(num(st.hour), c.op, num(c.value));
    case 'day': return cmp(num(st.day), c.op, num(c.value));
    case 'flag': return !!(st.flags || {})[c.flag] === (c.is !== 'unset');
    case 'chance': return Math.random() * 100 < num(c.value);
    case 'lastRoll': return cmp(num(st.lastRoll), c.op, num(c.value));
    case 'keysHere': return cmp(num((st.keys || {})[st.hub]), c.op, num(c.value));
    case 'levelDone': return !!(st.done || {})[c.level];
    case 'hasItem': return cmp(itemCount(st, c.item), c.op, num(c.value));
    case 'equipped': { const eq = st.equipped || {}; return !!c.item && (eq.weapon === c.item || eq.armour === c.item); }
    case 'trophies': return cmp((st.trophies || []).length, c.op, num(c.value));
    case 'enemyHp': return !!BATTLE && cmp(Math.round(BATTLE.hp / Math.max(1, num(BATTLE.enemy.hp, 1)) * 100), c.op, num(c.value));
    case 'turn': return !!BATTLE && cmp(BATTLE.turn, c.op, num(c.value));
    case 'phaseTurn': return !!BATTLE && cmp(num(BATTLE.phaseTurns), c.op, num(c.value));
    case 'phase': return !!BATTLE && cmp(BATTLE.pi + 1, c.op, num(c.value));
    case 'lastAttack': return !!BATTLE && String(BATTLE.last).trim().toLowerCase() === String(c.name || '').trim().toLowerCase();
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
      case 'giveItem': if (e.item) giveItem(st, e.item, Math.max(0, Math.round(v))); break;
      case 'takeItem': if (e.item) takeItem(st, e.item, Math.max(0, Math.round(v))); break;
      case 'enemyHp': if (BATTLE) BATTLE.hp = clamp(upd(BATTLE.hp), 0, num(BATTLE.enemy.hp, 1)); break;
      case 'cutscene': if (e.cutscene) out.cutscene = e.cutscene; break;
    }
  }
  return out;
}
function fillText(t, st) {
  return String(t || '').replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'gold' || k === 'exp' || k === 'day' || k === 's1' || k === 's2') return String(st[k]);
    if (k === 'time') return fmtHour(st.hour);
    if (k === 'roll') return String(num(st.lastRoll));
    if (k === 'enemy' && BATTLE) return BATTLE.enemy.name;
    if (k === 'hp' && BATTLE) return String(Math.max(0, BATTLE.hp));
    return m;
  });
}

// =====================================================================
// CUTSCENE PLAYER
// =====================================================================
let BATTLE = null, battleUiHidden = false;
const findCs = id => G.cutscenes.find(c => c.id === id);
function playCutscene(id, st, opts = {}) {
  return new Promise(resolve => {
    let cs = id && typeof id === 'object' ? id : findCs(id);
    if (!cs) return resolve();
    const ov = document.createElement('div');
    ov.className = 'cs';
    ov.innerHTML = `<div class="cs-media stg"></div>
      <div class="cs-top">${opts.preview ? '<button class="cs-exit">✕ Exit preview</button>' : opts.level ? `<button class="cs-hub">⌂ ${esc(T().hub)}</button>` : '<span></span>'}<button class="cs-skip">Skip ⏭</button></div>
      <div class="cs-bottom"><div class="cs-choices"></div>
        <div class="cs-box"><div class="cs-name"></div><div class="cs-text"></div><div class="cs-more">▼</div></div></div>`;
    document.body.appendChild(ov);
    const mediaEl = ov.querySelector('.cs-media'), box = ov.querySelector('.cs-box'),
      nameEl = ov.querySelector('.cs-name'), textEl = ov.querySelector('.cs-text'), choicesEl = ov.querySelector('.cs-choices');
    let cur = null, skipping = false, onTap = null, typing = null, finishType = null;
    // (setMedia is a hoisted function declaration; this runs before the first step so a line's own image wins.)
    if (opts.startMedia) setMedia(opts.startMedia);

    function setMedia(m) {
      if (m === '' || m === undefined) return;
      const target = m === 'none' ? null : pickFrom(m, 'visual') || null;
      if (target === cur) return;
      cur = target;
      mediaEl.querySelectorAll('video').forEach(v => v.pause());
      mediaEl.innerHTML = target ? stageInner(target) : '';
      const v = mediaEl.querySelector('video');
      if (v) v.play().catch(() => {});
    }
    function sound(v, chance) { if (!skipping) playSound(v, chance); }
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
    let aborted = false;
    function exitNow() {                     // leave a preview straight away, wherever it is
      if (aborted) return; aborted = true;
      clearInterval(typing); onTap = null; choicesEl.onclick = null;
      ov.querySelectorAll('video').forEach(v => { quietVideo(v); });
      ov.classList.add('out');
      setTimeout(() => { ov.remove(); resolve({ exited: true }); }, 150);
    }
    ov.addEventListener('click', e => {
      if (e.target.closest('.cs-exit')) { e.stopPropagation(); return exitNow(); }
      if (e.target.closest('.cs-hub')) {
        e.stopPropagation();
        const vids = [...ov.querySelectorAll('video:not([data-twin])')].filter(v => !v.paused);
        vids.forEach(quietVideo); held = true;          // hold the scene while they decide
        ask(`Return to the ${T().hub.toLowerCase()}?`, `You’ll lose all progress in this ${T().level.toLowerCase()} and start it from the beginning next time.`, `Back to ${T().hub.toLowerCase()}`, 'danger')
          .then(ok => { held = false; if (ok) exitNow(); else vids.forEach(resumeVideo); });
        return;
      }
      if (!e.target.isConnected || e.target.closest('.cs-choices')) return;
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
          // Keep this tap from also reaching the dialogue box (which would skip the next line).
          e.stopPropagation();
          const b = e.target.closest('[data-c]'); if (!b || b.disabled) return;
          choicesEl.innerHTML = ''; choicesEl.onclick = null;
          res(+b.dataset.c < 0 ? null : opts2[+b.dataset.c].o);
        };
      });
    }

    // ---- Interactive Story steps: dice, Time Twister video, countdown ----
    const sleepMs = ms => new Promise(r => setTimeout(r, ms));
    const timerEl = document.createElement('div'); timerEl.className = 'cs-timer'; timerEl.hidden = true; ov.appendChild(timerEl);
    const setTimer = t => { timerEl.hidden = t == null; if (t != null) timerEl.textContent = `⏱ ${t}s`; };
    let held = false;                        // true while the "return to hub?" question is open: clocks freeze
    async function runClock(seconds) {
      let left = seconds * 1000;
      while (left > 0 && !aborted) {
        if (held) { await sleepMs(100); continue; }
        setTimer(Math.ceil(left / 1000));
        const step = Math.min(250, left); await sleepMs(step); left -= step;
      }
      setTimer(null);
    }
    function rollDie(label = 'Roll') {
      return new Promise(res => {
        choicesEl.innerHTML = `<button class="btn gold rollbtn" id="rollBtn">${esc(label)}</button>`;
        choicesEl.onclick = e => {
          e.stopPropagation();
          if (!e.target.closest('#rollBtn')) return;
          choicesEl.onclick = null; choicesEl.innerHTML = '';
          res(1 + Math.floor(Math.random() * 6));
        };
      });
    }
    function showInfo(name, text) { nameEl.textContent = name || ''; nameEl.hidden = !name; textEl.textContent = text; box.classList.add('done', 'nomore'); }
    async function timeTwister(s) {
      setMedia(s.media);
      await sleepMs(30);                       // let the video element start, then hold it
      const v = mediaEl.querySelector('video');
      if (!v) { showInfo('', 'Time Twister needs a video.'); await waitTap(); return; }
      setLoop(v, true); quietVideo(v); v.currentTime = 0;
      const D = G.story.dice, secs = Math.max(0.5, num(s.seconds === '' || s.seconds == null ? D.seconds : s.seconds, 3));
      showInfo('', fillText(s.text, st) || 'Time Twister! Roll 1–5 to play the video (higher is faster). Roll a 6 to move on.');
      let streak = 0, prev = 0;
      for (let rolls = 0; rolls < 500 && !aborted; rolls++) {
        const n = await rollDie(rolls ? 'Roll again' : 'Roll');
        st.lastRoll = n;
        if (n === 6) { showInfo('', 'You rolled 6 — moving on!'); await sleepMs(900); break; }
        streak = n === prev ? streak + 1 : 1; prev = n;
        const triple = streak >= 3;            // same number three times in a row: play it out for double time, then move on
        const speed = Math.max(0.0625, num(D.speeds[n - 1], 1));
        showInfo('', triple ? `Three ${n}s in a row! ${speed}× speed for ${secs * 2}s, then you move on.` : `You rolled ${n} — ${speed}× speed${streak === 2 ? ` (one more ${n} moves you on)` : ''}`);
        v.playbackRate = speed;
        resumeVideo(v);
        await runClock(secs * (triple ? 2 : 1));
        setTimer(null);
        quietVideo(v);
        if (triple) { if (!aborted) { showInfo('', 'Moving on!'); await sleepMs(900); } break; }
        showInfo('', streak === 2 ? `You rolled ${n} twice. Roll again — a 6, or a third ${n}, moves on.` : `You rolled ${n}. Roll again — a 6 moves on.`);
      }
      quietVideo(v); v.playbackRate = 1;
    }
    async function plainVideo(s) {
      setMedia(s.media);
      await sleepMs(30);
      const v = mediaEl.querySelector('video');
      showInfo('', fillText(s.text, st) || '');
      if (!v) { await waitTap(); return; }
      setLoop(v, false); v.currentTime = 0; resumeVideo(v);
      await new Promise(r => { v.onended = r; onTap = r; });   // ends by itself, or tap to skip
      onTap = null;
    }
    async function countdown(s) {
      const total = Math.max(1, Math.round(num(s.seconds, 10)));
      showInfo('', fillText(s.text, st) || 'Wait…');
      await runClock(total);
      setTimer(null);
      if (s.auto) return;
      await new Promise(res => {
        choicesEl.innerHTML = '<button class="btn gold" id="goOn">Continue</button>';
        choicesEl.onclick = e => { e.stopPropagation(); if (e.target.closest('#goOn')) { choicesEl.innerHTML = ''; choicesEl.onclick = null; res(); } };
      });
    }

    let guard = 0, prevLine = null;
    // A choice with no speaker and no prompt borrows the dialogue line shown just before it.
    const borrows = x => x && x.type === 'choice' && !String(x.speaker || '').trim() && !String(x.prompt || '').trim();
    // Plays a list of steps (the cutscene itself, or an option's path). Returns null when it reaches its
    // end, or a signal for the list above it: {end}, {next: cutsceneId}, or {jump: label} if the label
    // isn't in this list.
    async function runList(steps) {
      const labels = {}; steps.forEach((x, k) => { if (x.type === 'label') labels[x.name] = k; });
      let i = 0;
      const route = t => {
        if (t && typeof t === 'object') return t.jump !== undefined && labels[t.jump] !== undefined ? { i: labels[t.jump] + 1 } : { sig: t };
        if (!t || t === 'next') return { i: i + 1 };
        if (t === 'end') return { sig: { end: true } };
        if (t.startsWith('label:')) { const n = t.slice(6); return labels[n] !== undefined ? { i: labels[n] + 1 } : { sig: { jump: n } }; }
        return { i: i + 1 };
      };
      while (i < steps.length && guard++ < 10000) {
        if (aborted) return { end: true };
        const s = steps[i];
        let r = { i: i + 1 };
        if (s.type === 'line') {
          setMedia(s.media);
          sound(s.sound, s.soundChance);
          const name = fillText(s.speaker, st), text = fillText(s.text, st);
          await showText(name, text);
          prevLine = { name, text };
          // If the next step is a choice that borrows this line, show its options right away.
          if (!skipping && !borrows(steps[i + 1])) await waitTap();
        } else if (s.type === 'choice') {
          skipping = false;
          if (borrows(s) && prevLine) {
            nameEl.textContent = prevLine.name; nameEl.hidden = !prevLine.name;
            textEl.textContent = prevLine.text; box.classList.add('done', 'nomore');
          } else await showText(fillText(s.speaker, st), fillText(s.prompt, st), false);
          prevLine = null;
          const o = await choose(s);
          if (o) {
            const fx = applyEffects(o.effects, st);
            if (fx.cutscene) return { next: fx.cutscene };
            const sub = o.steps && o.steps.length ? await runList(o.steps) : null;
            r = route(sub || o.then);
          }
        } else if (s.type === 'video') {
          skipping = false;
          if (s.twister) await timeTwister(s); else await plainVideo(s);
        } else if (s.type === 'dice') {
          skipping = false;
          showInfo('', fillText(s.prompt, st) || 'Roll the dice!');
          const n = await rollDie('Roll'); st.lastRoll = n;
          const o = (s.outcomes || []).find(x => n >= num(x.from) && n <= num(x.to));
          showInfo('', `You rolled ${n}.`); box.classList.remove('nomore'); await waitTap();
          if (o) { const sub = o.steps && o.steps.length ? await runList(o.steps) : null; r = route(sub || o.then); }
        } else if (s.type === 'wait') {
          skipping = false;
          await countdown(s);
        } else if (s.type === 'effects') {
          const fx = applyEffects(s.effects, st);
          if (fx.cutscene) return { next: fx.cutscene };
        } else if (s.type === 'branch') {
          r = route(condsTrue(s.conds, st) ? s.then : s.else);
        } else if (s.type === 'end') return { end: true };
        if (r.sig) return r.sig;
        i = r.i;
      }
      return null;
    }
    (async () => {
      let depth = 0;
      while (cs && !aborted) {
        const sig = await runList(cs.steps || []);
        cs = sig && sig.next && depth++ < 20 ? findCs(sig.next) : null;
      }
      if (aborted) return;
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
          <h3>${esc(g.name)} <span class="gtag">${g.type === 'story' ? 'Story' : 'RPG'}</span></h3>
          <div class="muted small">Edited ${esc(ago(g.updated))}${sv ? (sv.type === 'story' ? ' · Story in progress' : ` · Run on day ${esc(sv.day)}`) : ''}</div>
          <div class="row" style="margin-top:12px">
            <button class="btn gold" data-act="play" data-id="${esc(g.id)}">Play</button>
            <button class="btn" data-act="edit" data-id="${esc(g.id)}">Edit</button>
            <button class="btn small" data-act="more" data-id="${esc(g.id)}" aria-label="More options">•••</button>
          </div>
        </div>`;
      }).join('') : `<div class="empty">No games yet.<br>Create your first one below.</div>`}
      <button class="btn gold" data-act="newGame">+ New game</button>
      <label class="btn">Import a game file<input type="file" accept=".json,application/json" hidden data-gameimport></label>
      <p class="muted small" style="text-align:center;margin:8px 0 0">Version ${APP_VERSION}</p>
    </div>`;
}

async function newGame() {
  const type = await sheet({ title: 'New game', html: '<p class="muted">What kind of game?</p>', buttons: [
    { label: '⚔ Classic RPG — days, battles, items', cls: 'gold', value: 'rpg' },
    { label: '📖 Interactive Story — hubs, levels, dice', cls: 'gold', value: 'story' },
    { label: 'Cancel', value: null }] });
  if (!type) return;
  const name = await askText('Name your game', type === 'story' ? 'My story' : 'My roguelike');
  if (!name) return;
  const g = type === 'story' ? defaultStory(name) : defaultGame(name);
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
const TABS = [['game', 'Game'], ['stats', 'Stats & factors'], ['places', 'Places'], ['media', 'Media'], ['cutscenes', 'Cutscenes'], ['events', 'Events'], ['enemies', 'Enemies'], ['items', 'Items'], ['shop', 'Shop & workshop'], ['battle', 'Battle'], ['time', 'Time & rest']];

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
const catName = c => G.backpack[c] || c;
const itemOpts = (cat, none) => {
  const list = G.items.filter(i => !cat || i.cat === cat).map(i => [i.id, cat ? i.name : `${i.name} · ${catName(i.cat)}`]);
  return none ? [['', none], ...list] : (list.length ? list : [['', cat ? `(no ${catName(cat).toLowerCase()} yet)` : '(no items yet)']]);
};
const enemyOpts = () => G.enemies.length ? G.enemies.map(e => [e.id, e.name]) : [['', '(no enemies yet)']];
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
    else if (c.type === 'statPct') fields = SEL(null, p + '.stat', statOpts()) + SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 }) + '<span class="unit">% of max</span>';
    else if (c.type === 'factor') fields = SEL(null, p + '.factor', factorOpts()) + SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 });
    else if (c.type === 'flag') fields = F(null, p + '.flag', { list: 'flagList', ph: 'flag name' }) + SEL(null, p + '.is', [['set', 'is on'], ['unset', 'is off']]);
    else if (c.type === 'hasItem') fields = SEL(null, p + '.item', itemOpts()) + SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 });
    else if (c.type === 'equipped') fields = SEL(null, p + '.item', [...itemOpts('weapons'), ...itemOpts('armour')].filter(o => o[0]));
    else if (c.type === 'levelDone') fields = SEL(null, p + '.level', allLevels().map(l => [l.id, l.name]).concat(allLevels().length ? [] : [['', '(no levels)']]));
    else if (c.type === 'lastAttack') fields = F(null, p + '.name', { ph: 'attack name' });
    else if (c.type === 'chance') fields = F(null, p + '.value', { num: 1 }) + '<span class="unit">% chance</span>';
    else fields = SEL(null, p + '.op', OPS) + F(null, p + '.value', { num: 1 }) + (c.type === 'hour' ? '<span class="unit">(0–24)</span>' : '');
    return `<div class="crow"><div class="ctop">${SEL(null, p + '.type', Object.entries(CONDS).filter(([k]) => !isStory() || STORY_CONDS.includes(k)).map(([k, v]) => [k, v.label]), { kind: 'cond' })}${xBtn(path + '.list', i)}</div><div class="cf">${fields}</div></div>`;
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
    else if (e.type === 'gold' || e.type === 'exp' || e.type === 'enemyHp') fields = SEL(null, p + '.mode', MODES) + F(null, p + '.value', { num: 1 });
    else if (e.type === 'time') fields = F(null, p + '.value', { num: 1 }) + '<span class="unit">hours</span>';
    else if (e.type === 'flag') fields = F(null, p + '.flag', { list: 'flagList', ph: 'flag name' }) + SEL(null, p + '.value', [['set', 'turn on'], ['unset', 'turn off']]);
    else if (e.type === 'giveItem' || e.type === 'takeItem') fields = SEL(null, p + '.item', itemOpts()) + F(null, p + '.value', { num: 1 }) + '<span class="unit">×</span>';
    else if (e.type === 'wild') fields = SEL(null, p + '.wild', wildOpts());
    else if (e.type === 'cutscene') fields = SEL(null, p + '.cutscene', csOpts('— choose —'));
    return `<div class="crow"><div class="ctop">${SEL(null, p + '.type', Object.entries(EFFECTS).filter(([k]) => !isStory() || STORY_EFFECTS.includes(k)).map(([k, v]) => [k, v.label]), { kind: 'eff' })}${xBtn(path, i)}</div><div class="cf">${fields}</div></div>`;
  }).join('');
  return `<div class="cbox"><div class="chead"><b>${esc(title)}</b></div>${rows || '<div class="muted small">None.</div>'}
    <button class="btn small" data-act="addTo" data-path="${esc(path)}" data-tpl="eff">+ Effect</button></div>`;
}
function mediaBtn(label, path, kind) {
  const v = getPath(G, path) || '';
  let inner;
  if (isFolderRef(v)) inner = `<span class="th ph">🎲</span><span>Random from “${esc(folderPath(v.slice(7)).join(' › ') || 'Library')}”</span>`;
  else if (!v) inner = kind === 'audio' ? `<span class="th ph">—</span><span>No sound</span>`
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
  mediaFolder = ''; mSel = null; nav = [{ p: isStory() ? 'hubs' : 'world' }]; syncNav();
  await loadMedia(G.id);
  renderEditor(); window.scrollTo(0, 0);
}

function tabGame() {
  return SECT('game', 'Game', 'The basics shown on your launcher.',
      `${F('Game name', 'name')}
      ${F('Description (optional)', 'description', { area: 1 })}
      ${F('Starting gold', 'player.startGold', { num: 1 })}
      ${SUB('Starting items', `<div class="grid2">${SEL('Starting weapon', 'player.startWeapon', itemOpts('weapons', '— none —'))}${SEL('Starting armour', 'player.startArmour', itemOpts('armour', '— none —'))}</div>
        ${stacksUI('player.startItems', 'Also in the backpack')}`)}
      ${csSel('Opening cutscene (plays when a new run starts)', 'openingCutscene')}`) +
    SECT('game-next', 'Coming next', '', `<p class="muted" style="margin:0">The skill tree comes in step 5.</p>`);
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
        <div class="grid2">${F('Weapons section', 'backpack.weapons')}${F('Armour section', 'backpack.armour')}${F('Consumables section', 'backpack.consumables')}${F('Materials section', 'backpack.materials')}${F('Miscellaneous section', 'backpack.misc')}</div>`)}
      ${SUB(L.handbook, mediaBtn('Image / video', 'screens.handbook', 'screen'))}
      ${SUB('New day screen', `<p class="muted small">Shown behind “Day N” each morning.</p>${mediaBtn('Image / video', 'screens.newDay', 'screen')}`)}`;
  const town = `${F('Name', 'town.name', { rr: 1 })}${F('Description', 'town.description', { area: 1 })}${mediaBtn('Town screen image / video', 'town.media', 'screen')}
      ${SUB(`${G.terms.factor} reduction`, `<p class="muted small">Players pay gold to lower a ${esc(G.terms.factor.toLowerCase())} by 1. Takes no time.</p>
        ${CHK('Offer this in town', 'town.reduce.enabled')}
        ${G.town.reduce.enabled ? `<div class="grid2">${F('Name in town', 'town.reduce.name')}${F('Gold per point', 'town.reduce.price', { num: 1 })}</div>` : ''}`)}`;
  const wilds = `${G.wilds.map((w, i) => SECT('wild-' + w.id, w.name, '',
        `<div class="ctop"><span class="muted small">${w.owned ? 'Available from the start' : `Locked · ${esc(w.price)} gold`}</span>${xBtn('wilds', i, `Remove "${w.name}"?`)}</div>
        ${F('Name', `wilds.${i}.name`, { rr: 1 })}
        ${F('Description', `wilds.${i}.description`, { area: 1 })}
        ${mediaBtn('Image / video', `wilds.${i}.media`, 'screen')}
        ${SUB('Enemies found here', `<p class="muted small">Exploring picks one enemy or event at random using these weights together with this place's events.</p>
          ${w.encounters.map((en, k) => `<div class="opt"><div class="ctop">${SEL(null, `wilds.${i}.encounters.${k}.enemy`, enemyOpts())}${xBtn(`wilds.${i}.encounters`, k)}</div>
            ${F('Likelihood weight', `wilds.${i}.encounters.${k}.weight`, { num: 1 })}
            ${condsUI(`wilds.${i}.encounters.${k}.conds`, 'Only appears if')}</div>`).join('')}
          <button class="btn small" data-act="addTo" data-path="wilds.${i}.encounters" data-tpl="encounter">+ Enemy</button>`)}
        ${SUB('Boss', `${SEL('Boss enemy', `wilds.${i}.boss.enemy`, [['', '— none —'], ...enemyOpts()])}
          ${w.boss.enemy ? `${F('Chance to be offered each time you explore (%)', `wilds.${i}.boss.chance`, { num: 1 })}
            ${F('Offer text', `wilds.${i}.boss.prompt`, { area: 1, rows: 2, ph: 'You sense a powerful presence. Face it?' })}
            ${CHK('Can be fought again after being beaten', `wilds.${i}.boss.repeat`)}
            ${condsUI(`wilds.${i}.boss.conds`, 'Only offered if')}
            <p class="muted small">Beating a boss gives one ${esc(G.terms.trophy.toLowerCase())}.</p>` : ''}`)}
        ${CHK('Available from the start', `wilds.${i}.owned`)}
        ${w.owned ? '' : F('Shop price (gold)', `wilds.${i}.price`, { num: 1, rr: 1 })}`, 'item')).join('') || '<p class="muted">No wild locations.</p>'}
      <button class="btn" style="margin-top:12px" data-act="addTo" data-path="wilds" data-tpl="wild">+ Add wild location</button>`;
  return SECT('home', 'Home base', 'Where every day starts and ends.', home) +
    SECT('town', 'Town', 'The hub for the shop and services.', town) +
    SECT('wilds', 'Wild locations', 'Places to explore. Ones not available from the start can be unlocked by an effect now, or bought in the shop later.', wilds);
}
function tabMedia() {
  if (mediaFolder && !folderById(mediaFolder)) mediaFolder = '';
  const crumbs = [['', 'Library']]; { let f = folderById(mediaFolder); const chain = []; while (f) { chain.unshift([f.id, f.name]); f = folderById(f.parent); } crumbs.push(...chain); }
  const subs = G.folders.filter(f => (f.parent || '') === mediaFolder).sort((x, y) => x.name.localeCompare(y.name));
  const items = mediaInFolder(mediaFolder, null, false).sort((x, y) => x.name.localeCompare(y.name));
  const all = [...MEDIA.values()], total = all.reduce((t, m) => t + (m.size || 0), 0);
  return `<div class="sec"><h3>Media library</h3>
      <p class="muted small" style="margin:4px 0 8px">${all.length} file${all.length === 1 ? '' : 's'} · ${fmtSize(total)}. Files are copied into the app, so deleting them from your camera roll is fine.</p>
      <nav class="crumbs">${crumbs.map(([id, n], i) => i === crumbs.length - 1 ? `<b>${esc(n)}</b>` : `<button data-act="mfolder" data-id="${esc(id)}">${esc(n)}</button><span>›</span>`).join('')}</nav>
      <div class="grid2" style="margin-top:10px">
        <label class="btn gold">+ Photos &amp; videos<input type="file" hidden accept="image/*,video/*" multiple data-mimport></label>
        <label class="btn">+ Sounds<input type="file" hidden multiple data-mimport="audio"></label>
        <button class="btn" data-act="newFolder">+ Folder</button>
        <button class="btn" data-act="addSamples">+ Sample sounds</button>
        <button class="btn" data-act="${mSel ? 'mselCancel' : 'mselStart'}">${mSel ? 'Cancel select' : 'Select files'}</button>
      </div>
      ${mediaFolder ? `<div class="row" style="margin-top:8px"><button class="btn small" data-act="renFolder">Rename folder</button><button class="btn small" data-act="moveFolder">Move folder</button><button class="btn small danger" data-act="delFolder">Delete folder</button></div>` : ''}
      <p class="muted small" style="margin:10px 0 0">Sounds come from the Files app. New files go into the folder you're in.</p>
      ${subs.length ? `<div class="mgrid">${subs.map(f => `<button class="mcell" data-act="mfolder" data-id="${esc(f.id)}"><span class="th ph fold">📁</span><span>${esc(f.name)}</span><span class="cnt">${mediaInFolder(f.id).length}</span></button>`).join('')}</div>` : ''}
      <div class="mgrid">${items.map(m => `<button class="mcell${mSel && mSel.has(m.id) ? ' on' : ''}" data-act="${mSel ? 'msel' : 'mediaInfo'}" data-id="${esc(m.id)}">${thumbHTML(m.id)}<span>${esc(m.name)}</span>${mSel ? `<i class="tick">${mSel.has(m.id) ? '✓' : ''}</i>` : ''}</button>`).join('') || (subs.length ? '' : '<p class="muted">This folder is empty.</p>')}</div>
    </div>
    ${mSel ? `<div class="selbar"><span>${mSel.size} selected</span><button class="btn small" data-act="mselAll">All</button><button class="btn small gold" data-act="mselMove" ${mSel.size ? '' : 'disabled'}>Move</button><button class="btn small danger" data-act="mselDel" ${mSel.size ? '' : 'disabled'}>Delete</button></div>` : ''}`;
}
async function chooseFolder(title, exclude = new Set()) {
  const rows = [];
  const walk = (parent, depth) => G.folders.filter(f => (f.parent || '') === parent).sort((x, y) => x.name.localeCompare(y.name))
    .forEach(f => { if (exclude.has(f.id)) return; rows.push([f.id, f.name, depth]); walk(f.id, depth + 1); });
  walk('', 1);
  const v = await sheet({ title, html: `<div class="flist"><button class="mbtn" data-val="f:"><span class="th ph">🏠</span><span>Library (top level)</span></button>${
    rows.map(([id, n, d]) => `<button class="mbtn" style="margin-left:${d * 14}px;width:calc(100% - ${d * 14}px)" data-val="f:${esc(id)}"><span class="th ph">📁</span><span>${esc(n)}</span></button>`).join('')}</div>`,
    buttons: [{ label: 'Cancel', value: null }] });
  return v === null || v === undefined ? null : v.slice(2);
}
// Built-in pack of original RPG sounds shipped with the app (samples/index.json), added into
// "Sample sounds" › Combat / Jingles / UI / World / Ambience. Sounds already added are skipped.
async function addSamples() {
  let man;
  try { man = await (await fetch('samples/index.json', { cache: 'no-cache' })).json(); }
  catch (e) { return toast("Couldn't load the sample pack. Connect to the internet and try again.", 4000); }
  const ensure = (name, parent) => {
    let f = G.folders.find(x => x.name === name && (x.parent || '') === parent);
    if (!f) { f = { id: uid(), name, parent }; G.folders.push(f); }
    return f.id;
  };
  const root = ensure('Sample sounds', '');
  let added = 0, skipped = 0, failed = 0, k = 0;
  for (const m of man) {
    k++;
    const fid = m.folder.split('/').reduce((parent, name) => ensure(name, parent), root);
    if (mediaInFolder(fid, 'audio', false).some(x => x.name === m.name)) { skipped++; continue; }
    toast(`Adding sample sounds… ${k} of ${man.length}`, 60000);
    try {
      const blob = await (await fetch('samples/' + m.file)).blob();
      const ext = m.file.split('.').pop();
      const rec = await processFile(new File([blob], 'sample.' + ext, { type: ext === 'wav' ? 'audio/wav' : 'audio/mpeg' }), 'audio');
      rec.folder = fid; rec.name = m.name;
      await DB.put('media', rec); MEDIA.set(rec.id, rec); added++;
    } catch (e) { failed++; }
  }
  scheduleSave();
  mediaFolder = root; mSel = null;
  toast(added ? `Added ${added} sample sound${added === 1 ? '' : 's'}${failed ? ` (${failed} failed)` : ''}` : skipped ? 'You already have all the sample sounds' : 'No sample sounds could be added', 3500);
  warmSounds(); rerender();
}
async function moveMedia(ids, folder) {
  for (const id of ids) { const m = MEDIA.get(id); if (!m) continue; m.folder = folder; await DB.put('media', stripRec(m)); }
}
async function deleteMedia(ids) {
  for (const id of ids) {
    const m = MEDIA.get(id); if (!m) continue;
    await DB.del('media', id);
    if (m.url) URL.revokeObjectURL(m.url); if (m.turl) URL.revokeObjectURL(m.turl);
    MEDIA.delete(id); SFX.bufs.delete(id);
  }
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
const addStepRow = listPath => `<div class="addgrid">${stepTypes().map(([t, l]) => `<button class="btn small" data-act="addStep" data-path="${esc(listPath)}" data-t="${t}">${l}</button>`).join('')}</div>`;
// One step card. listPath is the array it lives in; labels are the ones it can jump to (this list and the lists around it).
function stepUI(s, i, listPath, labels, n) {
  const p = `${listPath}.${i}`;
  const tools = `<span class="tools">
      <button data-act="move" data-path="${listPath}" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button data-act="move" data-path="${listPath}" data-i="${i}" data-dir="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button data-act="dupAt" data-path="${listPath}" data-i="${i}" aria-label="Duplicate">⧉</button>
      <button data-act="insStep" data-path="${listPath}" data-i="${i + 1}" aria-label="Insert step below">＋</button>
      <button data-act="delAt" data-path="${listPath}" data-i="${i}" aria-label="Delete">✕</button></span>`;
  let body = '';
  if (s.type === 'line') {
    const m = s.media && s.media !== 'none' ? MEDIA.get(s.media) : null;
    body = `${F('Speaker', p + '.speaker', { list: 'speakerList', ph: 'Narrator (leave blank)' })}
      ${F('Text', p + '.text', { area: 1 })}
      <div class="grid2">${mediaBtn('Image / video', p + '.media', 'visual')}${soundField('Sound effect', p + '.sound', p + '.soundChance')}</div>
      ${m && m.kind === 'video' ? `<p class="muted small">Video sound is ${m.sound === false ? 'off' : 'on'} for this file (change it in the Media tab).</p>` : ''}`;
  } else if (s.type === 'choice') {
    body = `${F('Speaker', p + '.speaker', { list: 'speakerList', ph: 'optional' })}${F('Prompt', p + '.prompt', { area: 1, rows: 2, ph: 'Leave speaker and prompt blank to keep showing the dialogue just before this' })}
      ${s.options.map((o, k) => {
        const op = `${p}.options.${k}`;
        const sub = o.steps || (o.steps = []);
        const subLabels = [...labels, ...sub.filter(x => x.type === 'label').map(x => x.name)];
        const pathUI = SECT('path-' + o.id, `Path if “${o.text || 'this option'}” is chosen${sub.length ? ` · ${sub.length} step${sub.length === 1 ? '' : 's'}` : ''}`,
          sub.length ? '' : 'Steps added here play only when this option is picked. Choices inside a path branch again.',
          sub.map((x, j) => stepUI(x, j, op + '.steps', subLabels, sub.length)).join('') + addStepRow(op + '.steps'), 'path');
        return `<div class="opt"><div class="ctop"><b>Option ${k + 1}</b>${xBtn(p + '.options', k)}</div>
          ${F('Text', op + '.text', { rr: 1 })}
          ${condsUI(op + '.conds', 'Only available if')}
          ${o.conds.list.length ? SEL('When not available', op + '.locked', [['show', 'Show it greyed out'], ['hide', 'Hide it']]) : ''}
          ${effectsUI(op + '.effects', 'When chosen')}
          ${pathUI}
          ${SEL(sub.length ? 'After its path' : 'Then', op + '.then', targetOpts(labels))}</div>`;
      }).join('')}
      <button class="btn small" data-act="addTo" data-path="${p}.options" data-tpl="option">+ Option</button>`;
  } else if (s.type === 'effects') {
    body = effectsUI(p + '.effects', 'Apply');
  } else if (s.type === 'branch') {
    body = `${condsUI(p + '.conds', 'If')}<div class="grid2">${SEL('Then', p + '.then', targetOpts(labels))}${SEL('Otherwise', p + '.else', targetOpts(labels))}</div>
      ${labels.length ? '' : '<p class="muted small">Add a Label step to have somewhere to jump to.</p>'}`;
  } else if (s.type === 'label') {
    body = `${F('Label name', p + '.name', { rr: 1 })}<p class="muted small">A marker that choices and “If” steps can jump to.</p>`;
  } else if (s.type === 'video') {
    const D = (G.story || {}).dice || { seconds: 3, speeds: [] };
    body = `${mediaBtn('Video', p + '.media', 'screen')}
      ${F('Text shown with it (optional)', p + '.text', { area: 1, rows: 2, ph: s.twister ? 'Time Twister! Roll 1–5 to play, 6 to move on.' : '' })}
      ${CHK('⏱ Time Twister', p + '.twister')}
      ${s.twister ? `<p class="muted small">The player rolls a dice. 1–5 plays the video for a few seconds at ${D.speeds.slice(0, 5).map((v, k) => `${k + 1}=${v}×`).join(', ')}, then they roll again. A 6 moves on — or the same number three times in a row, after playing that speed for double the seconds. Speeds are set in Rules → Dice.</p>
        ${F(`Seconds per roll (blank = ${num(D.seconds, 3)})`, p + '.seconds', { ph: String(num(D.seconds, 3)) })}` : '<p class="muted small">Plays once, then the level carries on (tap to skip).</p>'}`;
  } else if (s.type === 'dice') {
    const covered = new Set(); (s.outcomes || []).forEach(o => { for (let k = Math.max(1, num(o.from)); k <= Math.min(6, num(o.to)); k++) covered.add(k); });
    const missing = [1, 2, 3, 4, 5, 6].filter(k => !covered.has(k));
    body = `${F('Prompt', p + '.prompt', { ph: 'Roll the dice!' })}
      ${(s.outcomes || []).map((o, k) => {
        const op = `${p}.outcomes.${k}`, sub = o.steps || (o.steps = []);
        const subLabels = [...labels, ...sub.filter(x => x.type === 'label').map(x => x.name)];
        return `<div class="opt"><div class="ctop"><b>Roll ${num(o.from)}${num(o.to) !== num(o.from) ? '–' + num(o.to) : ''}</b>${xBtn(p + '.outcomes', k)}</div>
          <div class="grid2">${F('From', op + '.from', { num: 1, rr: 1 })}${F('To', op + '.to', { num: 1, rr: 1 })}</div>
          ${SECT('path-' + o.id, `Path for this roll${sub.length ? ' · ' + sub.length + ' step' + (sub.length === 1 ? '' : 's') : ''}`, sub.length ? '' : 'Steps here play only on this roll.',
            sub.map((x, j) => stepUI(x, j, op + '.steps', subLabels, sub.length)).join('') + addStepRow(op + '.steps'), 'path')}
          ${SEL(sub.length ? 'After its path' : 'Then', op + '.then', targetOpts(labels))}</div>`;
      }).join('')}
      ${missing.length ? `<p class="warn">No outcome for ${missing.join(', ')} — those rolls just carry on.</p>` : ''}
      <button class="btn small" data-act="addTo" data-path="${p}.outcomes" data-tpl="outcome">+ Outcome</button>`;
  } else if (s.type === 'wait') {
    body = `<div class="grid2">${F('Seconds', p + '.seconds', { num: 1 })}${F('Text (optional)', p + '.text', { ph: 'Wait…' })}</div>
      ${CHK('Carry on automatically when it reaches 0', p + '.auto')}`;
  } else body = isStory() ? '<p class="muted small" style="margin:0">The level ends here and counts as completed.</p>' : '<p class="muted small" style="margin:0">The cutscene stops here.</p>';
  return `<div class="step s-${s.type}"><div class="shead"><span class="badge">${esc(STEP_NAME[s.type])}</span><span class="sn">#${i + 1}</span>${tools}</div>${body}</div>`;
}
function csDetail() {
  const ci = G.cutscenes.findIndex(c => c.id === editCs);
  if (ci < 0) { editCs = null; return tabCutscenes(); }
  const c = G.cutscenes[ci], base = `cutscenes.${ci}`;
  const labels = c.steps.filter(s => s.type === 'label').map(s => s.name);
  const L = base + '.steps';
  return `<div class="sec"><div class="row sb"><button class="btn small" data-act="closeCs">‹ All cutscenes</button><button class="btn small gold" data-act="preview" data-id="${esc(c.id)}">▶ Preview</button></div>
      ${F('Cutscene name', base + '.name')}
      <p class="muted small">Tip: write {gold}, {day}, {s1}, {s2} or {time} in text to show live values.</p></div>
    ${c.steps.map((s, i) => stepUI(s, i, L, labels, c.steps.length)).join('')}
    <div class="sec"><h3>Add a step</h3>${addStepRow(L)}</div>
    <div class="sec row"><button class="btn small" data-act="dupCs">Duplicate cutscene</button><button class="btn small danger" data-act="delCs">Delete cutscene</button></div>`;
}
function tabItems() {
  if (editItem) return itemDetail();
  return `<div class="sec"><h3>Items</h3><p class="muted">Weapons and armour are equipped from the backpack; consumables are used up; materials are for crafting at the workshop.</p></div>` +
    ITEM_CATS.map(c => {
      const list = G.items.filter(i => i.cat === c);
      return SECT('items-' + c, `${catName(c)} · ${list.length}`, '', `${list.map(i => `<div class="item"><div class="row sb">${refThumb(i.media, '<span class="th ph">◆</span>')}
          <div style="flex:1"><b>${esc(i.name)}</b><div class="muted small">${esc(itemSummary(i))}</div></div>
          <button class="btn small gold" data-act="openItem" data-id="${esc(i.id)}">Edit</button></div></div>`).join('')}
        <button class="btn small" style="margin-top:8px" data-act="newItem" data-cat="${c}">+ New ${esc(catName(c).toLowerCase().replace(/s$/, ''))}</button>`);
    }).join('');
}
function itemSummary(i) {
  const bits = [`${num(i.price)} gold`];
  if (i.cat === 'weapons') bits.unshift(`${num(i.damage)} damage${num(i.critChance) ? `, ${num(i.critChance)}% crit` : ''}`);
  if (i.cat === 'armour') bits.unshift([num(i.defT1) && `−${num(i.defT1)}% type 1`, num(i.defT2) && `−${num(i.defT2)}% type 2`, num(i.attackBonus) && `+${num(i.attackBonus)} attack`].filter(Boolean).join(', ') || 'no bonuses yet');
  if (i.cat === 'consumables') bits.unshift(`${i.useEffects.length} effect${i.useEffects.length === 1 ? '' : 's'}`);
  return bits.join(' · ');
}
function itemDetail() {
  const ii = G.items.findIndex(i => i.id === editItem);
  if (ii < 0) { editItem = null; return tabItems(); }
  const it = G.items[ii], p = `items.${ii}`;
  let kind = '';
  if (it.cat === 'weapons') kind = SECT('it-weapon', 'Weapon', 'Attacking uses the equipped weapon’s damage instead of the base attack from the Battle tab.',
    `<div class="grid3">${F('Damage', p + '.damage', { num: 1 })}${F('Critical chance %', p + '.critChance', { num: 1 })}${F('Critical ×', p + '.critMult', { num: 1 })}</div>
     ${effectsUI(p + '.hitEffects', 'Effects when it hits')}
     ${soundListUI('Hit sounds (replace the default hit sounds)', p + '.hitSounds', '')}`);
  if (it.cat === 'armour') kind = SECT('it-armour', 'Armour', 'Works while equipped.',
    `<div class="grid2">${F(`Type 1 reduction % (${G.stats.s1.name})`, p + '.defT1', { num: 1 })}${F(`Type 2 reduction % (${G.stats.s2.name})`, p + '.defT2', { num: 1 })}</div>
     ${F('Bonus attack damage', p + '.attackBonus', { num: 1 })}
     ${effectsUI(p + '.turnEffects', 'Effects at the start of each of your battle turns')}`);
  if (it.cat === 'consumables') kind = SECT('it-use', 'When used', 'Using an item in battle ends your turn.',
    `${CHK('Can be used in battle', p + '.inBattle')}${CHK('Can be used outside battle', p + '.outside')}
     ${F('Message', p + '.useText', { ph: 'You drink the potion.' })}
     ${soundField('Sound', p + '.useSound', p + '.useSoundChance')}
     ${effectsUI(p + '.useEffects', 'Effects')}
     ${inlineDialogueUI('itdlg-' + it.id, p + '.useSteps', it.useSteps, 'Optional lines and choices shown when it’s used.')}`);
  return `<div class="sec"><div class="row sb"><button class="btn small" data-act="closeItem">‹ All items</button><button class="btn small" data-act="dupItem">Duplicate</button></div></div>
    ${SECT('it-basic', 'Basics', '', `${F('Name', p + '.name', { rr: 1 })}
      ${SEL('Type', p + '.cat', ITEM_CATS.map(c => [c, catName(c)]))}
      ${F('Description', p + '.description', { area: 1, rows: 2 })}
      ${mediaBtn('Picture', p + '.media', 'screen')}
      <div class="grid2">${F('Shop price (gold)', p + '.price', { num: 1, rr: 1 })}${F('Sells for (blank = ' + num(G.shop.sellRate, 50) + '%)', p + '.sellPrice', { ph: String(sellPriceOf({ price: it.price, sellPrice: '' })) })}</div>
      ${CHK('Can’t be sold (key item)', p + '.noSell')}`)}
    ${kind}
    <div class="sec row"><button class="btn small danger" data-act="delItem">Delete item</button></div>`;
}
function listingsUI(path, hint) {
  const list = getPath(G, path);
  return `${hint ? `<p class="muted small">${esc(hint)}</p>` : ''}${list.map((l, i) => {
    const it = itemById(l.item);
    return `<div class="opt"><div class="ctop">${SEL(null, `${path}.${i}.item`, itemOpts())}${xBtn(path, i)}</div>
      <div class="grid2">${F('Price (blank = item price)', `${path}.${i}.price`, { ph: it ? String(num(it.price)) : '' })}${F('Stock per run (blank = unlimited)', `${path}.${i}.stock`, { ph: '∞' })}</div>
      ${condsUI(`${path}.${i}.conds`, 'Only for sale if')}</div>`;
  }).join('')}<button class="btn small" style="margin-top:8px" data-act="addTo" data-path="${esc(path)}" data-tpl="listing">+ Item for sale</button>`;
}
function tabShop() {
  const W = G.workshop;
  return SECT('shop', G.shop.name || 'Shop', 'In town. Players buy and sell items here, and buy wild locations (set which ones and their prices in Places → Wild locations).',
      `<div class="grid2">${F('Name', 'shop.name', { rr: 1 })}${F('Sell-back rate %', 'shop.sellRate', { num: 1, rr: 1 })}</div>
      ${mediaBtn('Image / video', 'shop.media', 'screen')}
      ${SUB('For sale', listingsUI('shop.listings'))}`) +
    SECT('workshop', W.name || 'Workshop', 'In town. Players buy materials and craft items from recipes.',
      `${F('Name', 'workshop.name', { rr: 1 })}${mediaBtn('Image / video', 'workshop.media', 'screen')}
      ${SUB('Materials for sale', listingsUI('workshop.listings'))}
      ${SUB('Recipes', `${W.recipes.map((r, i) => {
        const p = `workshop.recipes.${i}`, it = itemById(r.item);
        return SECT('rec-' + r.id, `Makes: ${it ? it.name : '?'}${num(r.count, 1) > 1 ? ' ×' + num(r.count, 1) : ''}`, '', `
          <div class="ctop">${SEL(null, p + '.item', itemOpts())}${xBtn('workshop.recipes', i)}</div>
          <div class="grid2">${F('How many it makes', p + '.count', { num: 1, rr: 1 })}${F('Gold cost', p + '.gold', { num: 1 })}</div>
          ${stacksUI(p + '.ingredients', 'Ingredients', '+ Ingredient')}
          ${condsUI(p + '.conds', 'Only craftable if')}`, 'item');
      }).join('')}<button class="btn small" style="margin-top:8px" data-act="addTo" data-path="workshop.recipes" data-tpl="recipe">+ Recipe</button>`)}`);
}
function tplSummary(a) {
  const t2 = String(a.type) === '2';
  return `Type ${t2 ? 2 : 1} · power ${num(a.power)}${a.conds && a.conds.list.length ? ' · has conditions' : ''}${(a.effects || []).length ? ' · ' + a.effects.length + ' effect' + (a.effects.length === 1 ? '' : 's') : ''}${(a.extraHits || []).length ? ' · extra hit' : ''}`;
}
function tabBattle() {
  return SECT('b-player', 'Player', 'Weapons and armour come in step 4 and will build on this.',
      F('Base attack damage', 'battle.playerAttack', { num: 1 }) +
      SUB('Default hit sounds', `<p class="muted small">Used for enemies that don't have their own (each group falls back separately).</p>
        ${soundListUI('Right on the hit', 'battle.hitSounds', '')}
        ${soundListUI('Shortly after', 'battle.hitSoundsLater', '')}
        ${F('“Shortly after” delay (seconds)', 'battle.hitDelay', { num: 1 })}`)) +
    SECT('b-factor', `${G.terms.factors} and type 2 attacks`, `A type 2 attack's amount = power × (1 + average of its tagged ${G.terms.factors.toLowerCase()} × this % ÷ 100). With 10%, a value of 5 makes it 1.5× stronger.`,
      F(`% added per ${G.terms.factor.toLowerCase()} point`, 'battle.factorScale', { num: 1 })) +
    SECT('b-trophy', G.terms.trophies, 'Earned by beating a boss. Use the condition “' + G.terms.trophies + ' owned” to gate progress.',
      `<div class="grid2">${F('Singular', 'terms.trophy', { rr: 1 })}${F('Plural', 'terms.trophies', { rr: 1 })}</div>`) +
    SECT('b-tpl', `Attack templates · ${G.attackTemplates.length}`, 'Pick one when adding an attack to an enemy. Save any attack as a template with “☆ Save as template” on it. Editing a template here doesn’t change attacks already made from it.',
      `${G.attackTemplates.map((t, i) => `<div class="opt"><div class="ctop"><b>${esc(t.name)}</b>${xBtn('attackTemplates', i, `Delete template "${t.name}"?`)}</div>
        <p class="muted small" style="margin:4px 0 0">${esc(t.desc || tplSummary(t.attack))}</p>
        ${F('Name', `attackTemplates.${i}.name`, { rr: 1 })}</div>`).join('') || '<p class="muted">No templates.</p>'}
      ${starterTemplates(G).some(t => !G.attackTemplates.some(x => x.name === t.name)) ? '<button class="btn small" style="margin-top:8px" data-act="restoreTpls">Restore missing starter templates</button>' : ''}`) +
    SECT('b-defeat', 'Defeat screen', 'Shown when a loss becomes a defeat. The player can restart the day or restart from Day 1.',
      `${F('Title', 'battle.defeatTitle')}${mediaBtn('Image / video', 'battle.defeatMedia', 'screen')}`);
}
function tabEnemies() {
  if (editEnemy) return enemyDetail();
  return `<div class="sec"><h3>Enemies</h3><p class="muted">Add enemies here, then place them in wild locations (Places tab) as normal enemies or bosses.</p>
    ${G.enemies.map(e => `<div class="item"><div class="row sb">${refThumb(e.media, '<span class="th ph">⚔</span>')}
      <div style="flex:1"><b>${esc(e.name)}</b><div class="muted small">${esc(e.hp)} HP · ${e.phases.length} phase${e.phases.length === 1 ? '' : 's'}</div></div>
      <button class="btn small" data-act="testBattle" data-id="${esc(e.id)}" aria-label="Test battle">⚔</button>
      <button class="btn small gold" data-act="openEnemy" data-id="${esc(e.id)}">Edit</button></div></div>`).join('') || '<p class="muted">No enemies yet.</p>'}
    <button class="btn gold" style="margin-top:12px" data-act="newEnemy">+ New enemy</button></div>`;
}
function attackUI(a, p, arr, i) {
  const t2 = String(a.type) === '2', s1 = G.stats.s1.name, s2 = G.stats.s2.name;
  return SECT('atk-' + a.id, a.name || 'Attack', '', `
    <div class="row" style="justify-content:flex-end;margin-bottom:6px"><button class="btn small" data-act="saveAtkTpl" data-path="${esc(p)}">☆ Save as template</button></div>
    <div class="ctop"><span class="muted small">${t2 ? 'Raises ' + esc(s2) : 'Lowers ' + esc(s1)} · power ${esc(a.power)}${t2 && a.factors.length ? ' · ' + esc(a.factors.map(id => (G.factors.find(f => f.id === id) || {}).name).filter(Boolean).join(' + ')) : ''}</span>${xBtn(arr, i)}</div>
    <div class="grid2">${F('Name', p + '.name', { rr: 1 })}${SEL('Type', p + '.type', [['1', `Type 1 · lowers ${s1}`], ['2', `Type 2 · raises ${s2}`]])}</div>
    <div class="grid2">${F('Power', p + '.power', { num: 1, rr: 1 })}${F('Likelihood weight', p + '.weight', { num: 1 })}</div>
    ${t2 ? `<div class="f"><span class="fl">${esc(G.terms.factor)} tags — the average of the tagged values boosts this attack</span><div class="chips">${
      G.factors.map(f => `<button class="chip" data-act="toggleTag" data-path="${esc(p)}.factors" data-id="${esc(f.id)}" aria-pressed="${a.factors.includes(f.id)}">${esc(f.name)}</button>`).join('') || '<span class="muted small">No ' + esc(G.terms.factors.toLowerCase()) + ' yet.</span>'}</div></div>` : ''}
    ${F('Battle text', p + '.text', { area: 1, rows: 2, ph: '{enemy} uses ' + (a.name || 'an attack') + '!' })}
    <div class="grid2">${mediaBtn('Image / video during attack', p + '.media', 'screen')}${soundField('Sound', p + '.sound', p + '.soundChance')}</div>
    ${t2 ? SUB('Extra hit', `<p class="muted small">After this attack hits, the first rule below whose condition is met rolls its chance. If it succeeds, the attack hits a second time for the same amount.</p>
      ${a.extraHits.map((x, k) => extraHitUI(a, x, `${p}.extraHits.${k}`, `${p}.extraHits`, k)).join('')}
      <div class="grid2"><button class="btn small" data-act="addTo" data-path="${p}.extraHits" data-tpl="xhitS2">+ When ${esc(s2)} is high</button>
      <button class="btn small" data-act="addTo" data-path="${p}.extraHits" data-tpl="xhitF">+ When a ${esc(G.terms.factor.toLowerCase())} is high</button></div>`) : ''}
    ${condsUI(p + '.conds', 'Only used if')}
    ${effectsUI(p + '.effects', 'Extra effects when it hits')}
    ${inlineDialogueUI('atkdlg-' + a.id, p + '.steps', a.steps, 'Lines and choices shown right after this attack hits, over the battle image. Choices can apply effects, branch, or check stats and ' + G.terms.factors.toLowerCase() + '.')}
    ${csSel('Cutscene after it hits', p + '.cutscene')}`, 'item');
}
// A sound picker plus its % chance of playing.
function soundField(label, path, chancePath) {
  const has = !!getPath(G, path);
  return `<div>${mediaBtn(label, path, 'audio')}${has ? `<label class="f chance"><span>Chance it plays (%)</span><input class="in" data-path="${esc(chancePath)}" data-num="1" type="number" inputmode="decimal" value="${esc(getPath(G, chancePath) ?? 100)}"></label>` : ''}</div>`;
}
// A list of sounds that all play together; each can be one file or 🎲 random from a folder.
function soundListUI(label, path, hint) {
  let list = getPath(G, path);
  if (!Array.isArray(list)) { list = []; setPath(G, path, list); }
  return `<div class="f"><span class="fl">${esc(label)}</span>
    ${list.map((o, i) => `<div class="sndrow"><div class="ctop">${mediaBtn('', `${path}.${i}.sound`, 'audio').replace('<span class="fl"></span>', '')}${xBtn(path, i)}</div>
      ${o && o.sound ? `<label class="f chance"><span>Chance it plays (%)</span><input class="in" data-path="${esc(path)}.${i}.chance" data-num="1" type="number" inputmode="decimal" value="${esc(o.chance ?? 100)}"></label>` : ''}</div>`).join('')}
    ${hint && !list.length ? `<p class="muted small" style="margin:4px 0 0">${esc(hint)}</p>` : ''}
    <button class="btn small" style="margin-top:6px" data-act="addTo" data-path="${esc(path)}" data-tpl="sound">+ Sound</button></div>`;
}
// Rows of "item × count".
function stacksUI(path, label, addLabel = '+ Item', cat) {
  const list = getPath(G, path) || [];
  return `<div class="f"><span class="fl">${esc(label)}</span>
    ${list.map((x, i) => `<div class="ctop stackrow">${SEL(null, `${path}.${i}.item`, itemOpts(cat))}${F(null, `${path}.${i}.count`, { num: 1 })}${xBtn(path, i)}</div>`).join('')}
    <button class="btn small" style="margin-top:6px" data-act="addTo" data-path="${esc(path)}" data-tpl="stack">${esc(addLabel)}</button></div>`;
}
// A step list edited in place (no separate cutscene needed).
function inlineDialogueUI(key, listPath, steps, hint) {
  const labels = steps.filter(x => x.type === 'label').map(x => x.name);
  return SECT(key, `Dialogue${steps.length ? ` · ${steps.length} step${steps.length === 1 ? '' : 's'}` : ''}`, steps.length ? '' : hint,
    steps.map((x, j) => stepUI(x, j, listPath, labels, steps.length)).join('') + addStepRow(listPath), 'path');
}
function extraHitUI(a, x, p, arr, k) {
  const s2 = G.stats.s2.name, fac = G.terms.factor.toLowerCase();
  const tagged = a.factors.map(id => G.factors.find(f => f.id === id)).filter(Boolean);
  const cond = x.on === 's2'
    ? F(`When ${s2} is at least`, p + '.value', { num: 1 })
    : `<div class="grid2">${SEL('Which ' + fac, p + '.which', [['any', 'Any tagged ' + fac], ['avg', 'Average of tags'], ...tagged.map(f => [f.id, f.name])])}${F('Is at least', p + '.value', { num: 1 })}</div>
       ${tagged.length ? '' : `<p class="warn">Tag this attack with a ${esc(fac)} first.</p>`}`;
  return `<div class="opt"><div class="ctop"><b>${x.on === 's2' ? 'When ' + esc(s2) + ' is high' : 'When a tagged ' + esc(fac) + ' is high'}</b>${xBtn(arr, k)}</div>
    ${cond}
    ${F('Chance of hitting twice (%)', p + '.chance', { num: 1 })}
    ${F('Text for the second hit', p + '.text', { area: 1, rows: 2, ph: '{enemy} strikes again!' })}
    <div class="grid2">${mediaBtn('Image / video', p + '.media', 'screen')}${soundField('Sound', p + '.sound', p + '.soundChance')}</div>
    ${effectsUI(p + '.effects', 'Extra effects on the second hit')}
    ${inlineDialogueUI('xdlg-' + x.id, p + '.steps', x.steps || (x.steps = []), 'Lines and choices shown right after the second hit.')}
    ${csSel('Cutscene after the second hit', p + '.cutscene')}</div>`;
}
function phaseUI(e, ep, ph, k) {
  const p = `${ep}.phases.${k}`, s1 = G.stats.s1.name, s2 = G.stats.s2.name;
  const pOpts = e.phases.map((x, j) => [x.id, `${j + 1}. ${x.name}`]);
  return SECT('ph-' + ph.id, `${k + 1}. ${ph.name}`, '', `
    <div class="ctop"><span class="muted small">${ph.attacks.length} attack${ph.attacks.length === 1 ? '' : 's'}</span>${e.phases.length > 1 ? xBtn(ep + '.phases', k, `Delete phase "${ph.name}"?`) : ''}</div>
    ${F('Phase name', p + '.name', { rr: 1 })}
    ${mediaBtn('Enemy image / video in this phase (blank = enemy default)', p + '.media', 'screen')}
    ${isFolderRef(ph.media) ? `<label class="tog"><input type="checkbox" data-path="${esc(p)}.keepPick" data-rr="1" ${ph.keepPick ? '' : 'checked'} data-invert="1"> Pick a new one every turn</label>` : ''}
    ${csSel('Cutscene when this phase starts', p + '.introCutscene')}
    ${SUB('Attacks', `<p class="muted small">Each enemy turn picks one attack at random, using the weights, from those whose conditions are met.</p>
      ${ph.attacks.map((a, i) => attackUI(a, `${p}.attacks.${i}`, `${p}.attacks`, i)).join('')}
      <button class="btn small" data-act="addAttack" data-path="${p}.attacks">+ Attack</button>`)}
    ${SUB(`When ${s1} hits 0`, `${SEL(null, p + '.s1Zero.action', [['loss', 'The player loses'], ['phase', `Change phase (${s1} set to 1)`]])}
      ${ph.s1Zero.action === 'phase' ? SEL('Go to phase', p + '.s1Zero.to', pOpts) : ''}`)}
    ${SUB(`When ${s2} hits max`, `${SEL(null, p + '.s2Max.action', [['loss', 'The player loses'], ['phase', 'Change phase']])}
      ${ph.s2Max.action === 'phase' ? `<div class="grid2">${SEL('Go to phase', p + '.s2Max.to', pOpts)}${F(`Reset ${s2} to`, p + '.s2Max.resetTo', { num: 1 })}</div>` : ''}
      ${effectsUI(p + '.s2Max.effects', `Also apply (e.g. change ${G.terms.factors.toLowerCase()})`)}`)}
    ${SUB('Move on after a number of turns', `<p class="muted small">Once this many full turns (your action + the enemy’s) have passed in this phase, the battle moves to another phase. Blank = never. Set every phase to 1 for a new phase each turn.</p>
      <div class="grid2">${F('Turns in this phase', p + '.afterTurns', { ph: 'never', rr: 1 })}${ph.afterTurns !== '' && ph.afterTurns != null ? SEL('Then go to', p + '.afterTo', [['next', 'Next phase (stays on the last)'], ...pOpts]) : ''}</div>`)}
    ${SUB('Phase changes', `<p class="muted small">Checked after every action; the first whose conditions are met happens. Needs at least one condition.</p>
      ${ph.transitions.map((t, i) => `<div class="opt"><div class="ctop"><b>Change to</b>${xBtn(p + '.transitions', i)}</div>
        ${SEL(null, `${p}.transitions.${i}.to`, pOpts)}${condsUI(`${p}.transitions.${i}.conds`, 'When')}</div>`).join('')}
      <button class="btn small" data-act="addTo" data-path="${p}.transitions" data-tpl="transition">+ Phase change</button>`)}`, 'item');
}
function enemyDetail() {
  const ei = G.enemies.findIndex(e => e.id === editEnemy);
  if (ei < 0) { editEnemy = null; return tabEnemies(); }
  const e = G.enemies[ei], ep = `enemies.${ei}`;
  return `<div class="sec"><div class="row sb"><button class="btn small" data-act="closeEnemy">‹ All enemies</button><button class="btn small gold" data-act="testBattle" data-id="${esc(e.id)}">⚔ Test battle</button></div>
      <p class="muted small" style="margin:8px 0 0">Test battles use your current run's stats (or a fresh one) and don't save anything.</p></div>
    ${SECT('en-basic', 'Basics', '', `${F('Name', ep + '.name', { rr: 1 })}${F('Description (shown in the handbook)', ep + '.description', { area: 1 })}
      ${SUB('Most active', `<p class="muted small">During these hours this enemy is more likely to be the one you meet. It can still appear at other times at its normal rate. Use a 24-hour clock; a window can run past midnight (e.g. 20 to 6). Leave blank for no active time.</p>
        <div class="grid3">${F('From (hour)', ep + '.activeFrom', { ph: 'e.g. 20' })}${F('To (hour)', ep + '.activeTo', { ph: 'e.g. 6' })}${F('× more likely', ep + '.activeBoost', { num: 1 })}</div>
        ${F('Shown in the handbook as (optional)', ep + '.active', { ph: e.activeFrom !== '' && e.activeTo !== '' ? `${fmtHour(e.activeFrom)} – ${fmtHour(e.activeTo)}` : 'e.g. Night' })}`)}
      <div class="grid2">${F('HP', ep + '.hp', { num: 1 })}${F('Flee chance %', ep + '.fleeChance', { num: 1 })}</div>
      <div class="grid2">${mediaBtn('Default image / video', ep + '.media', 'screen')}${mediaBtn('When hit (optional)', ep + '.hurtMedia', 'screen')}</div>
      ${isFolderRef(e.media) ? `<label class="tog"><input type="checkbox" data-path="${esc(ep)}.keepPick" data-rr="1" ${e.keepPick ? '' : 'checked'} data-invert="1"> Pick a new default every turn</label>` : ''}
      ${SUB('Sounds when you damage it', `<p class="muted small">Empty groups use the default hit sounds from the Battle tab.</p>
        ${soundListUI('Right on the hit', ep + '.hurtSounds', '')}
        ${soundListUI('Shortly after', ep + '.hurtSoundsLater', '')}
        ${(e.hurtSoundsLater || []).some(o => o && o.sound) ? F('“Shortly after” delay (seconds)', ep + '.hurtDelay', { num: 1 }) : ''}`)}
      ${csSel('Cutscene when the battle starts', ep + '.introCutscene')}`)}
    ${SECT('en-phases', 'Phases', 'The battle starts in phase 1. Each phase has its own attacks, image, and rules for when your stats run out.',
      e.phases.map((ph, k) => phaseUI(e, ep, ph, k)).join('') + `<button class="btn small" style="margin-top:10px" data-act="addTo" data-path="${ep}.phases" data-tpl="phase">+ Phase</button>`)}
    ${SECT('en-trig', 'Battle dialogue & triggers', 'Checked after every action. Use them for lines like “You look tired…” when stats or ' + G.terms.factors.toLowerCase() + ' change, or for gimmicks.',
      e.triggers.map((t, i) => `<div class="opt"><div class="ctop"><b>${esc(t.name)}</b>${xBtn(ep + '.triggers', i)}</div>
        ${F('Name (for you)', `${ep}.triggers.${i}.name`, { rr: 1 })}
        ${F('Line shown in battle', `${ep}.triggers.${i}.text`, { area: 1, rows: 2, ph: '{enemy}: You look tired…' })}
        ${condsUI(`${ep}.triggers.${i}.conds`, 'When')}
        ${CHK('Only once per battle', `${ep}.triggers.${i}.once`)}
        ${effectsUI(`${ep}.triggers.${i}.effects`, 'Effects')}
        ${csSel('Cutscene', `${ep}.triggers.${i}.cutscene`)}</div>`).join('') +
      `<button class="btn small" style="margin-top:10px" data-act="addTo" data-path="${ep}.triggers" data-tpl="trigger">+ Trigger</button>`)}
    ${SECT('en-rewards', 'Rewards for winning', '', `<div class="grid2">${F('EXP min', ep + '.expMin', { num: 1 })}${F('EXP max', ep + '.expMax', { num: 1 })}${F('Gold min', ep + '.goldMin', { num: 1 })}${F('Gold max', ep + '.goldMax', { num: 1 })}</div>
      ${SUB('Item drops', `<p class="muted small">Each drop rolls its own chance when you win.</p>
        ${e.drops.map((d, i) => `<div class="opt"><div class="ctop">${SEL(null, `${ep}.drops.${i}.item`, itemOpts())}${xBtn(ep + '.drops', i)}</div>
          <div class="grid3">${F('Chance %', `${ep}.drops.${i}.chance`, { num: 1 })}${F('Min', `${ep}.drops.${i}.min`, { num: 1 })}${F('Max', `${ep}.drops.${i}.max`, { num: 1 })}</div></div>`).join('')}
        <button class="btn small" data-act="addTo" data-path="${ep}.drops" data-tpl="drop">+ Drop</button>`)}
      ${effectsUI(ep + '.victoryEffects', 'Extra effects')}
      ${csSel('Victory cutscene', ep + '.victoryCutscene')}`)}
    ${SECT('en-loss', 'Losing to this enemy', 'Happens when a phase’s rule says “The player loses”.', `${csSel('Loss cutscene', ep + '.loss.cutscene')}
      ${SEL('Does the loss become a defeat?', ep + '.loss.defeat', [['never', 'Never — the player survives'], ['always', 'Always — defeat'], ['conds', 'Only if…']])}
      ${e.loss.defeat === 'conds' ? condsUI(ep + '.loss.defeatConds', 'Defeat if') : ''}
      ${e.loss.defeat !== 'never' ? csSel('Defeat cutscene', ep + '.loss.defeatCutscene') : ''}
      ${effectsUI(ep + '.loss.effects', 'If they survive, apply')}
      <p class="muted small">A survived loss sends the player home with at least 1 ${esc(G.stats.s1.name)} and below max ${esc(G.stats.s2.name)}.</p>`)}
    <div class="sec row"><button class="btn small" data-act="dupEnemy">Duplicate enemy</button><button class="btn small danger" data-act="delEnemy">Delete enemy</button></div>`;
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
        ${csSel('Cutscene', p + '.cutscene')}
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
// =====================================================================
// EDITOR NAVIGATION
// Bottom bar: World · Enemies · Items · Scenes · Media · Rules. Pages open on a stack so Back returns
// exactly where you were (scroll included); cross-links (Edit ›) jump between related things.
// =====================================================================
const RPG_SECTIONS = [['world', 'World', '🗺'], ['enemies', 'Enemies', '⚔'], ['items', 'Items', '◆'], ['scenes', 'Scenes', '🎬'], ['media', 'Media', '🖼'], ['rules', 'Rules', '⚙']];
const STORY_SECTIONS = [['hubs', 'Hubs', '🗺'], ['media', 'Media', '🖼'], ['rules', 'Rules', '⚙']];
const sections = () => (isStory() ? STORY_SECTIONS : RPG_SECTIONS);
let nav = [{ p: 'world' }];
const route = () => nav[nav.length - 1];
function syncNav() { const r = route(); editCs = r.p === 'scene' ? r.id : null; editEnemy = r.p === 'enemy' ? r.id : null; editItem = r.p === 'item' ? r.id : null; mSel = null; }
function go(r) { route().scroll = window.scrollY; nav.push(r); syncNav(); renderEditor(); window.scrollTo(0, 0); }
function back() { if (nav.length < 2) return; nav.pop(); syncNav(); renderEditor(); window.scrollTo(0, route().scroll || 0); }
function openSection(p) { nav = [{ p }]; syncNav(); renderEditor(); window.scrollTo(0, 0); }
function replaceRoute(r) { nav[nav.length - 1] = r; syncNav(); renderEditor(); window.scrollTo(0, 0); }
const sectionOf = p => ({ place: 'world', enemy: 'enemies', item: 'items', scene: 'scenes', hub: 'hubs', level: 'hubs' }[p] || p);

// ---- small building blocks ----
function subtabs(list) {
  const r = route(); if (!list.some(([k]) => k === r.sub)) r.sub = list[0][0];
  return `<div class="subtabs">${list.map(([k, l]) => `<button class="subtab" aria-pressed="${k === r.sub}" data-act="sub" data-sub="${k}">${esc(l)}</button>`).join('')}</div>`;
}
const navCard = (thumb, title, sub, attrs) => `<button class="navcard" ${attrs}>${thumb}<span class="grow"><b>${esc(title)}</b>${sub ? `<span class="muted small">${sub}</span>` : ''}</span><span class="chev">›</span></button>`;
const goAttrs = (p, id, sub) => `data-act="go" data-p="${p}"${id !== undefined ? ` data-id="${esc(id)}"` : ''}${sub ? ` data-sub="${sub}"` : ''}`;
// Cutscene picker with a shortcut to edit the chosen one, or make a new one right here.
function csSel(label, path) {
  const v = getPath(G, path);
  const btn = v && findCs(v) ? `<button class="btn small" ${goAttrs('scene', v)}>Edit ›</button>` : `<button class="btn small" data-act="newCsAt" data-path="${esc(path)}">+ New</button>`;
  return `<div class="f"><span class="fl">${esc(label)}</span><div class="ctop">${SEL(null, path, csOpts())}${btn}</div></div>`;
}
const enemyLink = id => (enemyById(id) ? `<button class="btn small" ${goAttrs('enemy', id)}>Edit ›</button>` : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const eventsAt = where => G.events.filter(e => e.where === where);
const placeName = w => (w === 'home' ? G.home.name : w === 'town' ? G.town.name : w === 'sleep' ? 'Going to sleep' : w === 'morning' ? 'Start of each day' : String(w).startsWith('wild:') ? ((G.wilds.find(x => 'wild:' + x.id === w) || {}).name || '?') : w);

// ---- events, shown inside the place they happen ----
function eventsUI(wheres, intro) {
  const list = G.events.map((ev, i) => [ev, i]).filter(([ev]) => wheres.some(([w]) => w === ev.where));
  return `<div class="sec"><p class="muted" style="margin:0 0 4px">${intro}</p>
    ${list.map(([ev, i]) => {
      const p = `events.${i}`, wild = String(ev.where).startsWith('wild:');
      return SECT('ev-' + ev.id, ev.name, '', `<div class="ctop"><span class="muted small">${wild ? 'weight ' + num(ev.weight, 1) : num(ev.chance) + '% chance'} · ${{ always: 'every time', daily: 'once per day', once: 'once per run' }[ev.repeat] || ''}</span>${xBtn('events', i, `Delete "${ev.name}"?`)}</div>
        ${F('Name', p + '.name', { rr: 1 })}
        ${wheres.length > 1 ? SEL('Happens', p + '.where', wheres) : ''}
        ${csSel('Cutscene', p + '.cutscene')}
        <div class="grid2">${wild ? F('Likelihood weight', p + '.weight', { num: 1 }) : F('Chance %', p + '.chance', { num: 1 })}${SEL('Repeats', p + '.repeat', [['always', 'Every time'], ['daily', 'Once per day'], ['once', 'Once per run']])}</div>
        ${condsUI(p + '.conds', 'Only happens if')}
        ${ev.cutscene && findCs(ev.cutscene) ? `<div class="row" style="margin-top:10px"><button class="btn small" data-act="preview" data-id="${esc(ev.cutscene)}">▶ Test</button></div>` : ''}`, 'item');
    }).join('') || '<p class="muted small">No events here yet.</p>'}
    <div class="row" style="margin-top:10px">${wheres.map(([w, l]) => `<button class="btn small gold" data-act="addEvent" data-where="${esc(w)}">+ Event${wheres.length > 1 ? ' · ' + esc(l) : ''}</button>`).join('')}</div></div>`;
}

// ---- WORLD ----
function pageWorld() {
  const ev = w => plural(eventsAt(w).length, 'event');
  return `<div class="sec"><h3>Places</h3><div class="cards2">
      ${navCard(refThumb(G.home.media, '<span class="th ph">🏠</span>'), G.home.name, `Home · ${ev('home')}`, goAttrs('place', 'home'))}
      ${navCard(refThumb(G.town.media, '<span class="th ph">🏘</span>'), G.town.name, `Town · ${esc(G.shop.name)}, ${esc(G.workshop.name)} · ${ev('town')}`, goAttrs('place', 'town'))}
      ${navCard('<span class="th ph">🌙</span>', 'Day & night', `${fmtHour(G.time.dayStart)}–${fmtHour(G.time.dayEnd)} · rest · ${plural(eventsAt('sleep').length + eventsAt('morning').length, 'event')}`, goAttrs('place', 'day'))}
    </div></div>
    <div class="sec"><h3>Wild locations</h3><div class="cards2">
      ${G.wilds.map(w => navCard(refThumb(stablePick(w.media), '<span class="th ph">⛰</span>'), w.name,
        `${plural((w.encounters || []).length, 'enemy').replace('enemys', 'enemies')}${w.boss && enemyById(w.boss.enemy) ? ' · boss' : ''} · ${ev('wild:' + w.id)} · ${w.owned ? 'open' : 'locked, ' + num(w.price) + ' gold'}`, goAttrs('place', w.id))).join('')}
      <button class="btn" data-act="newWild">+ Wild location</button></div></div>`;
}
function pagePlace(id) {
  const L = G.labels;
  if (id === 'home') return subtabs([['setup', 'Setup'], ['events', 'Events']]) + (route().sub === 'events'
    ? eventsUI([['home', 'Returning home']], `Events that can happen when the player returns home (after exploring, the town, or resting). Each rolls its chance.`)
    : SECT('home-setup', 'Home', 'Where every day starts and ends.', `${F('Name', 'home.name', { rr: 1 })}${F('Description', 'home.description', { area: 1 })}${mediaBtn('Home screen image / video', 'home.media', 'screen')}`) +
      SECT('home-screens', 'Screens opened from home', 'Menu names are in Rules → Names.', `${mediaBtn(L.explore + ' screen', 'screens.explore', 'screen')}${mediaBtn(L.backpack, 'screens.backpack', 'screen')}${mediaBtn(L.handbook, 'screens.handbook', 'screen')}`));
  if (id === 'town') {
    const sub = subtabs([['setup', 'Setup'], ['shop', G.shop.name || 'Shop'], ['workshop', G.workshop.name || 'Workshop'], ['events', 'Events']]);
    const r = route().sub, W = G.workshop;
    if (r === 'shop') return sub + SECT('shop', G.shop.name || 'Shop', 'Players buy and sell items here. Wild locations that aren’t open from the start are also sold here, at the price set on each location.',
      `<div class="grid2">${F('Name', 'shop.name', { rr: 1 })}${F('Sell-back rate %', 'shop.sellRate', { num: 1, rr: 1 })}</div>${mediaBtn('Image / video', 'shop.media', 'screen')}`) +
      SECT('shop-list', `For sale · ${G.shop.listings.length}`, '', listingsUI('shop.listings'));
    if (r === 'workshop') return sub + SECT('workshop', W.name || 'Workshop', 'Players buy materials and craft items here.', `${F('Name', 'workshop.name', { rr: 1 })}${mediaBtn('Image / video', 'workshop.media', 'screen')}`) +
      SECT('ws-list', `Materials for sale · ${W.listings.length}`, '', listingsUI('workshop.listings')) +
      SECT('ws-rec', `Recipes · ${W.recipes.length}`, '', `${W.recipes.map((rc, i) => {
        const p = `workshop.recipes.${i}`, it = itemById(rc.item);
        return SECT('rec-' + rc.id, `Makes: ${it ? it.name : '?'}${num(rc.count, 1) > 1 ? ' ×' + num(rc.count, 1) : ''}`, '', `
          <div class="ctop">${SEL(null, p + '.item', itemOpts())}${xBtn('workshop.recipes', i)}</div>
          <div class="grid2">${F('How many it makes', p + '.count', { num: 1, rr: 1 })}${F('Gold cost', p + '.gold', { num: 1 })}</div>
          ${stacksUI(p + '.ingredients', 'Ingredients', '+ Ingredient')}${condsUI(p + '.conds', 'Only craftable if')}`, 'item');
      }).join('')}<button class="btn small" style="margin-top:8px" data-act="addTo" data-path="workshop.recipes" data-tpl="recipe">+ Recipe</button>`);
    if (r === 'events') return sub + eventsUI([['town', 'Arriving in town']], `Events that can happen when the player arrives in ${esc(G.town.name)}. Each rolls its chance.`);
    return sub + SECT('town-setup', G.town.name, '', `${F('Name', 'town.name', { rr: 1 })}${F('Description', 'town.description', { area: 1 })}${mediaBtn('Town screen image / video', 'town.media', 'screen')}`) +
      SECT('town-reduce', `${G.terms.factor} reduction`, `Players pay gold to lower a ${G.terms.factor.toLowerCase()} by 1. Takes no time.`,
        `${CHK('Offer this in town', 'town.reduce.enabled')}${G.town.reduce.enabled ? `<div class="grid2">${F('Name in town', 'town.reduce.name')}${F('Gold per point', 'town.reduce.price', { num: 1 })}</div>` : ''}`);
  }
  if (id === 'day') {
    const sub = subtabs([['clock', 'Clock & rest'], ['events', 'Events']]);
    if (route().sub === 'events') return sub + eventsUI([['morning', 'Start of each day'], ['sleep', 'Going to sleep']], 'Events at the start of each day (after the “Day N” screen) or when the player goes to sleep. Each rolls its chance.');
    return sub + tabTime() + SECT('newday', 'New day screen', 'Shown behind “Day N” each morning.', mediaBtn('Image / video', 'screens.newDay', 'screen'));
  }
  const i = G.wilds.findIndex(w => w.id === id);
  if (i < 0) { nav.pop(); return pageWorld(); }
  const w = G.wilds[i], p = `wilds.${i}`;
  const sub = subtabs([['setup', 'Setup'], ['enemies', `Enemies · ${(w.encounters || []).length}`], ['events', `Events · ${eventsAt('wild:' + w.id).length}`]]);
  if (route().sub === 'enemies') return sub + SECT('w-enc', 'Enemies found here', 'Exploring picks one enemy or event at random, using these weights together with this place’s events.',
      `${w.encounters.map((en, k) => `<div class="opt"><div class="ctop">${SEL(null, `${p}.encounters.${k}.enemy`, enemyOpts())}${enemyLink(en.enemy)}${xBtn(`${p}.encounters`, k)}</div>
        ${F('Likelihood weight', `${p}.encounters.${k}.weight`, { num: 1 })}${condsUI(`${p}.encounters.${k}.conds`, 'Only appears if')}</div>`).join('')}
      <div class="row" style="margin-top:8px"><button class="btn small gold" data-act="addTo" data-path="${p}.encounters" data-tpl="encounter">+ Enemy</button><button class="btn small" data-act="newEnemyAt" data-path="${p}.encounters">+ Brand-new enemy</button></div>`) +
    SECT('w-boss', 'Boss', '', `<div class="f"><span class="fl">Boss enemy</span><div class="ctop">${SEL(null, `${p}.boss.enemy`, [['', '— none —'], ...enemyOpts()])}${enemyLink(w.boss.enemy)}</div></div>
      ${w.boss.enemy ? `${F('Chance to be offered each time you explore (%)', `${p}.boss.chance`, { num: 1 })}
        ${F('Offer text', `${p}.boss.prompt`, { area: 1, rows: 2, ph: 'You sense a powerful presence. Face it?' })}
        ${CHK('Can be fought again after being beaten', `${p}.boss.repeat`)}${condsUI(`${p}.boss.conds`, 'Only offered if')}
        <p class="muted small">Beating a boss gives one ${esc(G.terms.trophy.toLowerCase())}.</p>` : ''}`);
  if (route().sub === 'events') return sub + eventsUI([['wild:' + w.id, 'Exploring']], `Events that can happen while exploring ${esc(w.name)}. They share the random pick with this place’s enemies, by weight.`);
  return sub + SECT('w-setup', w.name, '', `${F('Name', `${p}.name`, { rr: 1 })}${F('Description', `${p}.description`, { area: 1 })}${mediaBtn('Image / video', `${p}.media`, 'screen')}
      ${CHK('Open from the start', `${p}.owned`)}${w.owned ? '' : F(`Price in ${G.shop.name} (gold)`, `${p}.price`, { num: 1, rr: 1 })}`) +
    `<div class="sec row"><button class="btn small danger" data-act="delWild" data-id="${esc(w.id)}">Delete ${esc(w.name)}</button></div>`;
}

// ---- ENEMIES ----
function pageEnemies() {
  return `<div class="sec"><div class="cards2">${G.enemies.map(e => navCard(refThumb(e.media, '<span class="th ph">⚔</span>'), e.name,
      `${esc(e.hp)} HP · ${plural(e.phases.length, 'phase')} · ${G.wilds.filter(w => (w.encounters || []).some(x => x.enemy === e.id) || (w.boss && w.boss.enemy === e.id)).map(w => esc(w.name)).join(', ') || 'not placed yet'}`, goAttrs('enemy', e.id))).join('') || '<p class="muted">No enemies yet.</p>'}
    <button class="btn gold" data-act="newEnemy">+ New enemy</button></div></div>`;
}
function pageEnemy() {
  const ei = G.enemies.findIndex(e => e.id === editEnemy);
  if (ei < 0) { nav.pop(); syncNav(); return pageEnemies(); }
  const e = G.enemies[ei], ep = `enemies.${ei}`;
  const where = G.wilds.filter(w => (w.encounters || []).some(x => x.enemy === e.id) || (w.boss && w.boss.enemy === e.id));
  const tools = `<div class="toolrow"><button class="btn small gold" data-act="testBattle" data-id="${esc(e.id)}">⚔ Test battle</button><button class="btn small" data-act="dupEnemy">Duplicate</button><button class="btn small danger" data-act="delEnemy">Delete</button></div>`;
  const sub = subtabs([['basics', 'Basics'], ['phases', `Phases · ${e.phases.length}`], ['dialogue', `Dialogue · ${e.triggers.length}`], ['rewards', 'Rewards'], ['losing', 'Losing']]);
  const r = route().sub;
  let body = '';
  if (r === 'phases') body = `<div class="sec"><p class="muted" style="margin:0">The battle starts in phase 1. Each phase has its own attacks, image, and rules for when your stats run out.</p></div>` +
    e.phases.map((ph, k) => `<div class="pw">${phaseUI(e, ep, ph, k)}</div>`).join('') + `<div class="sec"><button class="btn small" data-act="addTo" data-path="${ep}.phases" data-tpl="phase">+ Phase</button></div>`;
  else if (r === 'dialogue') body = `<div class="sec"><p class="muted" style="margin:0 0 6px">Lines and triggers checked after every action, e.g. “You look tired…” when stats or ${esc(G.terms.factors.toLowerCase())} change, or gimmicks.</p>
      ${e.triggers.map((t, i) => SECT('trg-' + t.id, t.name, '', `<div class="ctop"><span class="muted small">${t.once ? 'once per battle' : 'every time'}</span>${xBtn(ep + '.triggers', i)}</div>
        ${F('Name (for you)', `${ep}.triggers.${i}.name`, { rr: 1 })}
        ${F('Line shown in battle', `${ep}.triggers.${i}.text`, { area: 1, rows: 2, ph: '{enemy}: You look tired…' })}
        ${condsUI(`${ep}.triggers.${i}.conds`, 'When')}${CHK('Only once per battle', `${ep}.triggers.${i}.once`)}
        ${effectsUI(`${ep}.triggers.${i}.effects`, 'Effects')}${csSel('Cutscene', `${ep}.triggers.${i}.cutscene`)}`, 'item')).join('')}
      <button class="btn small gold" style="margin-top:10px" data-act="addTo" data-path="${ep}.triggers" data-tpl="trigger">+ Trigger</button></div>`;
  else if (r === 'rewards') body = SECT('en-rewards', 'Rewards for winning', '', `<div class="grid2">${F('EXP min', ep + '.expMin', { num: 1 })}${F('EXP max', ep + '.expMax', { num: 1 })}${F('Gold min', ep + '.goldMin', { num: 1 })}${F('Gold max', ep + '.goldMax', { num: 1 })}</div>
      ${SUB('Item drops', `<p class="muted small">Each drop rolls its own chance when you win.</p>
        ${e.drops.map((d, i) => `<div class="opt"><div class="ctop">${SEL(null, `${ep}.drops.${i}.item`, itemOpts())}${xBtn(ep + '.drops', i)}</div>
          <div class="grid3">${F('Chance %', `${ep}.drops.${i}.chance`, { num: 1 })}${F('Min', `${ep}.drops.${i}.min`, { num: 1 })}${F('Max', `${ep}.drops.${i}.max`, { num: 1 })}</div></div>`).join('')}
        <button class="btn small" data-act="addTo" data-path="${ep}.drops" data-tpl="drop">+ Drop</button>`)}
      ${effectsUI(ep + '.victoryEffects', 'Extra effects')}${csSel('Victory cutscene', ep + '.victoryCutscene')}`);
  else if (r === 'losing') body = SECT('en-loss', 'Losing to this enemy', 'Happens when a phase’s rule says “The player loses”.', `${csSel('Loss cutscene', ep + '.loss.cutscene')}
      ${SEL('Does the loss become a defeat?', ep + '.loss.defeat', [['never', 'Never — the player survives'], ['always', 'Always — defeat'], ['conds', 'Only if…']])}
      ${e.loss.defeat === 'conds' ? condsUI(ep + '.loss.defeatConds', 'Defeat if') : ''}
      ${e.loss.defeat !== 'never' ? csSel('Defeat cutscene', ep + '.loss.defeatCutscene') : ''}
      ${effectsUI(ep + '.loss.effects', 'If they survive, apply')}
      <p class="muted small">A survived loss sends the player home with at least 1 ${esc(G.stats.s1.name)} and below max ${esc(G.stats.s2.name)}.</p>`);
  else body = SECT('en-basic', 'Basics', '', `${F('Name', ep + '.name', { rr: 1 })}${F('Description (shown in the handbook)', ep + '.description', { area: 1 })}
      <div class="grid2">${F('HP', ep + '.hp', { num: 1 })}${F('Flee chance %', ep + '.fleeChance', { num: 1 })}</div>
      <div class="grid2">${mediaBtn('Default image / video', ep + '.media', 'screen')}${mediaBtn('When hit (optional)', ep + '.hurtMedia', 'screen')}</div>
      ${isFolderRef(e.media) ? `<label class="tog"><input type="checkbox" data-path="${esc(ep)}.keepPick" data-rr="1" ${e.keepPick ? '' : 'checked'} data-invert="1"> Pick a new default every turn</label>` : ''}
      ${csSel('Cutscene when the battle starts', ep + '.introCutscene')}
      <div class="f"><span class="fl">Found in</span><div class="row">${where.map(w => `<button class="btn small" ${goAttrs('place', w.id, 'enemies')}>${esc(w.name)} ›</button>`).join('') || '<span class="muted small">Not placed in any wild location yet — add it from a location’s Enemies tab.</span>'}</div></div>`) +
    SECT('en-active', 'Most active', 'During these hours this enemy is more likely to be the one you meet. It can still appear at other times. 24-hour clock; can run past midnight (e.g. 20 to 6). Blank = no active time.',
      `<div class="grid3">${F('From (hour)', ep + '.activeFrom', { ph: 'e.g. 20' })}${F('To (hour)', ep + '.activeTo', { ph: 'e.g. 6' })}${F('× more likely', ep + '.activeBoost', { num: 1 })}</div>
      ${F('Shown in the handbook as (optional)', ep + '.active', { ph: e.activeFrom !== '' && e.activeTo !== '' ? `${fmtHour(e.activeFrom)} – ${fmtHour(e.activeTo)}` : 'e.g. Night' })}`) +
    SECT('en-sounds', 'Sounds when you damage it', 'Empty groups use the default hit sounds (Rules → Battle).',
      `${soundListUI('Right on the hit', ep + '.hurtSounds', '')}${soundListUI('Shortly after', ep + '.hurtSoundsLater', '')}
      ${(e.hurtSoundsLater || []).some(o => o && o.sound) ? F('“Shortly after” delay (seconds)', ep + '.hurtDelay', { num: 1 }) : ''}`);
  return tools + sub + body;
}

// ---- ITEMS ----
function pageItems() {
  return ITEM_CATS.map(c => {
    const list = G.items.filter(i => i.cat === c);
    return SECT('items-' + c, `${catName(c)} · ${list.length}`, '', `<div class="cards2">${list.map(i => navCard(refThumb(i.media, '<span class="th ph">◆</span>'), i.name, esc(itemSummary(i)), goAttrs('item', i.id))).join('')}
      <button class="btn small" data-act="newItem" data-cat="${c}">+ New ${esc(catName(c).toLowerCase().replace(/s$/, ''))}</button></div>`);
  }).join('');
}
function itemUses(id) {
  const out = [];
  if (G.shop.listings.some(l => l.item === id)) out.push([`${G.shop.name}`, goAttrs('place', 'town', 'shop')]);
  if (G.workshop.listings.some(l => l.item === id) || G.workshop.recipes.some(r => r.item === id || r.ingredients.some(g => g.item === id))) out.push([`${G.workshop.name}`, goAttrs('place', 'town', 'workshop')]);
  G.enemies.filter(e => (e.drops || []).some(d => d.item === id)).forEach(e => out.push([`${e.name} (drop)`, goAttrs('enemy', e.id, 'rewards')]));
  return out;
}
function pageItem() {
  const html = itemDetail().replace(/<div class="sec"><div class="row sb"><button class="btn small" data-act="closeItem">‹ All items<\/button><button class="btn small" data-act="dupItem">Duplicate<\/button><\/div><\/div>/, '')
    .replace(/<div class="sec row"><button class="btn small danger" data-act="delItem">Delete item<\/button><\/div>/, '');
  const uses = itemUses(editItem);
  return `<div class="toolrow"><button class="btn small" data-act="dupItem">Duplicate</button><button class="btn small danger" data-act="delItem">Delete</button></div>${html}
    <div class="sec"><h3>Used in</h3><div class="row" style="margin-top:6px">${uses.map(([n, at]) => `<button class="btn small" ${at}>${esc(n)} ›</button>`).join('') || '<span class="muted small">Not sold, crafted or dropped anywhere yet.</span>'}</div></div>`;
}

// ---- SCENES (cutscenes) ----
function csUses(id) {
  const out = [];
  if (G.openingCutscene === id) out.push(['Opening cutscene', goAttrs('rules', undefined, 'game')]);
  G.events.filter(e => e.cutscene === id).forEach(e => { const w = e.where; out.push([`${e.name} (event at ${placeName(w)})`,
    goAttrs('place', w.startsWith('wild:') ? w.slice(5) : w === 'sleep' || w === 'morning' ? 'day' : w, 'events')]); });
  G.enemies.forEach(e => { if (JSON.stringify(e).includes('"' + id + '"')) out.push([e.name, goAttrs('enemy', e.id)]); });
  G.cutscenes.forEach(c => { if (c.id !== id && JSON.stringify(c.steps).includes('"' + id + '"')) out.push([c.name, goAttrs('scene', c.id)]); });
  return out;
}
function pageScenes() {
  return `<div class="sec"><p class="muted" style="margin:0 0 8px">Dialogue with images or looping videos, choices and effects. Events, enemies and other scenes play them.</p><div class="cards2">
    ${G.cutscenes.map(c => { const u = csUses(c.id).length;
      return `<div class="navrow">${navCard('<span class="th ph">🎬</span>', c.name, `${plural(c.steps.length, 'step')} · ${u ? 'used ' + u + '×' : 'not used yet'}`, goAttrs('scene', c.id))}<button class="btn small" data-act="preview" data-id="${esc(c.id)}" aria-label="Preview">▶</button></div>`; }).join('') || '<p class="muted">No scenes yet.</p>'}
    <button class="btn gold" data-act="newCs">+ New scene</button></div></div>`;
}
function pageScene() {
  const html = csDetail().replace(/<div class="row sb"><button class="btn small" data-act="closeCs">‹ All cutscenes<\/button><button class="btn small gold" data-act="preview" data-id="[^"]*">▶ Preview<\/button><\/div>/, '')
    .replace(/<div class="sec row"><button class="btn small" data-act="dupCs">Duplicate cutscene<\/button><button class="btn small danger" data-act="delCs">Delete cutscene<\/button><\/div>/, '');
  const uses = csUses(editCs);
  return `<div class="toolrow"><button class="btn small gold" data-act="preview" data-id="${esc(editCs)}">▶ Preview</button><button class="btn small" data-act="dupCs">Duplicate</button><button class="btn small danger" data-act="delCs">Delete</button></div>${html}
    <div class="sec"><h3>Used by</h3><div class="row" style="margin-top:6px">${uses.map(([n, at]) => `<button class="btn small" ${at}>${esc(n)} ›</button>`).join('') || '<span class="muted small">Nothing plays this scene yet.</span>'}</div></div>`;
}

// ---- RULES ----
function pageRules() {
  const sub = subtabs([['game', 'Game'], ['player', 'Player'], ['battle', 'Battle'], ['names', 'Names']]);
  const r = route().sub;
  if (r === 'player') return sub +
    SECT('s1', G.stats.s1.name, 'Starts full. Enemies reduce it; reaching 0 is bad.', `<div class="grid2">${F('Name', 'stats.s1.name', { rr: 1 })}${F('Maximum', 'stats.s1.max', { num: 1 })}</div>`) +
    SECT('s2', G.stats.s2.name, 'Starts at 0. Enemies increase it; reaching max is bad.', `<div class="grid2">${F('Name', 'stats.s2.name', { rr: 1 })}${F('Maximum', 'stats.s2.max', { num: 1 })}</div>`) +
    SECT('factors', `${G.terms.factors} · ${G.factors.length}`, `Each ${G.terms.factor.toLowerCase()} boosts type 2 attacks tagged with it. Values change during play.`,
      `${G.factors.map((f, i) => `<div class="opt"><div class="ctop"><b>${esc(f.name)}</b>${xBtn('factors', i, `Remove "${f.name}"? Conditions and effects using it will stop working.`)}</div>
        <div class="grid2">${F('Name', `factors.${i}.name`, { rr: 1 })}${F('Starting value', `factors.${i}.start`, { num: 1 })}</div></div>`).join('') || '<p class="muted">None.</p>'}
      <button class="btn small" style="margin-top:10px" data-act="addTo" data-path="factors" data-tpl="factor">+ ${esc(G.terms.factor)}</button>`) +
    SECT('start', 'Starting kit', '', `${F('Starting gold', 'player.startGold', { num: 1 })}
      <div class="grid2">${SEL('Starting weapon', 'player.startWeapon', itemOpts('weapons', '— none —'))}${SEL('Starting armour', 'player.startArmour', itemOpts('armour', '— none —'))}</div>
      ${stacksUI('player.startItems', 'Also in the backpack')}`);
  if (r === 'battle') return sub +
    SECT('b-player', 'Attacking', 'With no weapon equipped, attacks use this base damage.', F('Base attack damage', 'battle.playerAttack', { num: 1 }) +
      SUB('Default hit sounds', `<p class="muted small">Used for enemies (and weapons) without their own. Each group falls back separately.</p>
        ${soundListUI('Right on the hit', 'battle.hitSounds', '')}${soundListUI('Shortly after', 'battle.hitSoundsLater', '')}
        ${F('“Shortly after” delay (seconds)', 'battle.hitDelay', { num: 1 })}`)) +
    SECT('b-factor', `${G.terms.factors} and type 2 attacks`, `Type 2 amount = power × (1 + average of tagged ${G.terms.factors.toLowerCase()} × this % ÷ 100). With 10%, a value of 5 makes it 1.5× stronger.`,
      F(`% added per ${G.terms.factor.toLowerCase()} point`, 'battle.factorScale', { num: 1 })) +
    SECT('b-tpl', `Attack templates · ${G.attackTemplates.length}`, 'Pick one when adding an attack. Save any attack with “☆ Save as template”. Editing a template doesn’t change attacks already made from it.',
      `${G.attackTemplates.map((t, i) => `<div class="opt"><div class="ctop"><b>${esc(t.name)}</b>${xBtn('attackTemplates', i, `Delete template "${t.name}"?`)}</div>
        <p class="muted small" style="margin:4px 0 0">${esc(t.desc || tplSummary(t.attack))}</p>${F('Name', `attackTemplates.${i}.name`, { rr: 1 })}</div>`).join('') || '<p class="muted">No templates.</p>'}
      ${starterTemplates(G).some(t => !G.attackTemplates.some(x => x.name === t.name)) ? '<button class="btn small" style="margin-top:8px" data-act="restoreTpls">Restore missing starter templates</button>' : ''}`) +
    SECT('b-defeat', 'Defeat screen', 'Shown when a loss becomes a defeat. The player can restart the day or restart from Day 1.',
      `${F('Title', 'battle.defeatTitle')}${mediaBtn('Image / video', 'battle.defeatMedia', 'screen')}`);
  if (r === 'names') return sub +
    SECT('n-terms', 'Words used in the game', '', `<div class="grid2">${F('Factor (singular)', 'terms.factor', { rr: 1, ph: 'Factor' })}${F('Factors (plural)', 'terms.factors', { rr: 1, ph: 'Factors' })}
      ${F('Boss trophy (singular)', 'terms.trophy', { rr: 1 })}${F('Boss trophies (plural)', 'terms.trophies', { rr: 1 })}
      ${F('Stat 1', 'stats.s1.name', { rr: 1 })}${F('Stat 2', 'stats.s2.name', { rr: 1 })}</div>`) +
    SECT('n-menu', 'Home menu', '', `<div class="grid2">${F('Explore', 'labels.explore', { rr: 1 })}${F('Town', 'labels.town')}${F('Rest', 'labels.rest', { rr: 1 })}${F('Backpack', 'labels.backpack', { rr: 1 })}${F('Handbook', 'labels.handbook', { rr: 1 })}${F('Sleep', 'labels.sleep')}</div>${F('Return home', 'labels.returnHome')}`) +
    SECT('n-bp', 'Backpack sections', '', `<div class="grid2">${F('Weapons', 'backpack.weapons', { rr: 1 })}${F('Armour', 'backpack.armour', { rr: 1 })}${F('Consumables', 'backpack.consumables', { rr: 1 })}${F('Materials', 'backpack.materials', { rr: 1 })}${F('Miscellaneous', 'backpack.misc', { rr: 1 })}</div>`) +
    SECT('n-places', 'Places', 'Wild locations are renamed on their own page.', `<div class="grid2">${F('Home', 'home.name', { rr: 1 })}${F('Town', 'town.name', { rr: 1 })}${F('Shop', 'shop.name', { rr: 1 })}${F('Workshop', 'workshop.name', { rr: 1 })}</div>`);
  return sub + SECT('game', 'Game', 'The basics shown on your launcher.', `${F('Game name', 'name')}${F('Description (optional)', 'description', { area: 1 })}
      ${csSel('Opening cutscene (plays when a new run starts)', 'openingCutscene')}`) +
    SECT('game-next', 'Coming next', '', `<p class="muted" style="margin:0">The skill tree comes in step 5.</p>`);
}

// ---- Search ----
function searchIndex() {
  const out = [];
  if (isStory()) {
    G.hubs.forEach(h => { out.push([h.name, T().hub, goAttrs('hub', h.id)]); h.levels.forEach(l => out.push([l.name, `${T().level} · ${h.name}`, goAttrs('level', l.id)])); });
    [['Game name', 'game'], ['Dice & Time Twister', 'dice'], ['Names', 'names']].forEach(([n, sub]) => out.push([n, 'Rules', goAttrs('rules', undefined, sub)]));
    [...MEDIA.values()].forEach(m => out.push([m.name, 'Media · ' + m.kind, `data-act="mediaGo" data-id="${esc(m.id)}"`]));
    return out;
  }
  out.push([G.home.name, 'Place', goAttrs('place', 'home')], [G.town.name, 'Place', goAttrs('place', 'town')], ['Day & night', 'Place', goAttrs('place', 'day')],
    [G.shop.name, 'Town', goAttrs('place', 'town', 'shop')], [G.workshop.name, 'Town', goAttrs('place', 'town', 'workshop')]);
  G.wilds.forEach(w => out.push([w.name, 'Wild location', goAttrs('place', w.id)]));
  G.enemies.forEach(e => out.push([e.name, 'Enemy', goAttrs('enemy', e.id)]));
  G.items.forEach(i => out.push([i.name, catName(i.cat), goAttrs('item', i.id)]));
  G.cutscenes.forEach(c => out.push([c.name, 'Scene', goAttrs('scene', c.id)]));
  G.events.forEach(e => { const w = e.where; out.push([e.name, 'Event · ' + placeName(w), goAttrs('place', w.startsWith('wild:') ? w.slice(5) : w === 'sleep' || w === 'morning' ? 'day' : w, 'events')]); });
  [['Stats, factors & starting kit', 'player'], ['Battle rules, hit sounds & templates', 'battle'], ['Names & labels', 'names'], ['Game name & opening', 'game']].forEach(([n, sub]) => out.push([n, 'Rules', goAttrs('rules', undefined, sub)]));
  [...MEDIA.values()].forEach(m => out.push([m.name, 'Media · ' + m.kind, `data-act="mediaGo" data-id="${esc(m.id)}"`]));
  return out;
}
async function openSearch() {
  const idx = searchIndex();
  const rows = q => { const t = q.trim().toLowerCase();
    return idx.filter(([n, k]) => !t || n.toLowerCase().includes(t) || k.toLowerCase().includes(t)).slice(0, 40)
      .map(([n, k, at]) => `<button class="mbtn srow" ${at.replace('data-act=', 'data-sact=')}><span class="grow"><b>${esc(n)}</b> <span class="muted small">${esc(k)}</span></span><span class="chev">›</span></button>`).join('') || '<p class="muted">No matches.</p>'; };
  const v = await sheet({ title: 'Search', html: `<input class="in" id="askIn" placeholder="Enemy, item, place, scene, media…" autocomplete="off"><div class="ilist" id="sres">${rows('')}</div>`,
    buttons: [{ label: 'Close', value: null }],
    mount: (scrim, close) => {
      const inp = scrim.querySelector('#askIn'), res = scrim.querySelector('#sres');
      inp.addEventListener('input', () => { res.innerHTML = rows(inp.value); });
      res.addEventListener('click', e => { const b = e.target.closest('[data-sact]'); if (b) close({ ...b.dataset }); });
    } });
  if (!v || typeof v !== 'object') return;
  if (v.sact === 'mediaGo') { const m = MEDIA.get(v.id); mediaFolder = (m && m.folder) || ''; openSection('media'); return mediaInfo(v.id); }
  nav = sections().some(x => x[0] === v.p) ? [{ p: v.p, sub: v.sub }] : [{ p: sectionOf(v.p) }, { p: v.p, id: v.id, sub: v.sub }];
  syncNav(); renderEditor(); window.scrollTo(0, 0);
}

// =====================================================================
// STORY EDITOR: Hubs → hub (Levels / Setup / Intro) → level (Steps / Setup); Rules (Game / Dice / Names)
// =====================================================================
const T = () => G.story.terms;
const hubKeysAvailable = h => h.levels.reduce((t, l) => t + Math.max(0, num(l.keys, 1)), 0);
function hubPath(id) { const i = G.hubs.findIndex(h => h.id === id); return i < 0 ? null : `hubs.${i}`; }
function levelLoc(id) { for (let i = 0; i < G.hubs.length; i++) { const j = G.hubs[i].levels.findIndex(l => l.id === id); if (j >= 0) return { hi: i, li: j, hub: G.hubs[i], level: G.hubs[i].levels[j], path: `hubs.${i}.levels.${j}` }; } return null; }
function pageHubs() {
  return `<div class="sec"><p class="muted" style="margin:0 0 8px">Players work through the ${esc(T().hub.toLowerCase())}s in order. Finishing ${esc(T().level.toLowerCase())}s earns that ${esc(T().hub.toLowerCase())}’s ${esc(T().keys.toLowerCase())}; enough ${esc(T().keys.toLowerCase())} open the gate to the next one.</p><div class="cards2">
    ${G.hubs.map((h, i) => `<div class="navrow">${navCard(refThumb(stablePick(h.media), '<span class="th ph">🗺</span>'), `${i + 1}. ${h.name}`,
        `${plural(h.levels.length, T().level.toLowerCase())} · ${i < G.hubs.length - 1 ? `gate needs ${num(h.keysNeeded)} of ${hubKeysAvailable(h)} ${esc(T().keys.toLowerCase())}` : 'final ' + esc(T().hub.toLowerCase())}`, goAttrs('hub', h.id))}
        <span class="tools"><button data-act="move" data-path="hubs" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-act="move" data-path="hubs" data-i="${i}" data-dir="1" ${i === G.hubs.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button></span></div>`).join('') || '<p class="muted">No hubs yet.</p>'}
    <button class="btn gold" data-act="newHub">+ New ${esc(T().hub.toLowerCase())}</button></div></div>`;
}
function pageHub(id) {
  const hp = hubPath(id); if (!hp) { nav.pop(); syncNav(); return pageHubs(); }
  const h = getPath(G, hp), idx = G.hubs.indexOf(h), next = G.hubs[idx + 1];
  const sub = subtabs([['levels', `${T().level}s · ${h.levels.length}`], ['setup', 'Setup'], ['intro', `Intro · ${h.introSteps.length}`]]);
  const r = route().sub;
  if (r === 'setup') {
    const avail = hubKeysAvailable(h);
    return sub + SECT('hub-setup', h.name, '', `${F('Name', hp + '.name', { rr: 1 })}${F('Description', hp + '.description', { area: 1 })}${mediaBtn(`${T().hub} screen image / video`, hp + '.media', 'screen')}`) +
      SECT('hub-gate', next ? `Gate to ${next.name}` : 'Final ' + T().hub.toLowerCase(), next ? `How many of this ${T().hub.toLowerCase()}’s ${T().keys.toLowerCase()} the player needs to go on. ${T().level}s here give ${avail} in total.` : `There’s no ${T().hub.toLowerCase()} after this one. Add another to make a gate.`,
        next ? `${F(`${T().keys} needed`, hp + '.keysNeeded', { num: 1, rr: 1 })}${num(h.keysNeeded) > avail ? `<p class="warn">Only ${avail} ${esc(T().keys.toLowerCase())} can be earned here — the gate could never open.</p>` : ''}
          ${F('Gate text (optional)', hp + '.gateText', { ph: `The gate to ${next.name} opens…` })}` : '') +
      `<div class="sec row"><button class="btn small danger" data-act="delHub" data-id="${esc(h.id)}">Delete ${esc(h.name)}</button></div>`;
  }
  if (r === 'intro') {
    const L = hp + '.introSteps', labels = h.introSteps.filter(x => x.type === 'label').map(x => x.name);
    return sub + `<div class="sec"><p class="muted" style="margin:0">Plays the first time the player arrives in ${esc(h.name)}. Optional.</p>${h.introSteps.length ? `<button class="btn small gold" style="margin-top:8px" data-act="previewSteps" data-path="${esc(L)}">▶ Preview</button>` : ''}</div>
      ${h.introSteps.map((x, i) => stepUI(x, i, L, labels, h.introSteps.length)).join('')}<div class="sec"><h3>Add a step</h3>${addStepRow(L)}</div>`;
  }
  return sub + `<div class="sec">${F(`${T().hub} name`, hp + '.name', { rr: 1 })}<p class="muted small" style="margin:0">Players can pick any ${esc(T().level.toLowerCase())} here, in any order.</p></div><div class="sec"><div class="cards2">${h.levels.map((l, i) => `<div class="navrow">${navCard(refThumb(stablePick(l.media), '<span class="th ph">▶</span>'), l.name,
      `${plural(l.steps.length, 'step')} · gives ${num(l.keys, 1)} ${esc((num(l.keys, 1) === 1 ? T().key : T().keys).toLowerCase())}`, goAttrs('level', l.id))}
      <span class="tools"><button data-act="move" data-path="${hp}.levels" data-i="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-act="move" data-path="${hp}.levels" data-i="${i}" data-dir="1" ${i === h.levels.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button></span></div>`).join('') || '<p class="muted">No levels yet.</p>'}
    <button class="btn gold" data-act="newLevel" data-path="${hp}.levels">+ New ${esc(T().level.toLowerCase())}</button></div>
    ${next ? `<p class="muted small" style="margin:10px 0 0">🔑 ${hubKeysAvailable(h)} available here · gate to ${esc(next.name)} needs ${num(h.keysNeeded)}</p>` : ''}</div>`;
}
function pageLevel(id) {
  const loc = levelLoc(id); if (!loc) { nav.pop(); syncNav(); return pageHubs(); }
  const l = loc.level, p = loc.path, L = p + '.steps';
  const tools = `<div class="toolrow"><button class="btn small gold" data-act="previewSteps" data-path="${esc(L)}">▶ Play ${esc(T().level.toLowerCase())}</button><button class="btn small" data-act="dupLevel" data-id="${esc(id)}">Duplicate</button><button class="btn small danger" data-act="delLevel" data-id="${esc(id)}">Delete</button></div>`;
  const sub = subtabs([['steps', `Steps · ${l.steps.length}`], ['setup', 'Setup']]);
  if (route().sub === 'setup') return tools + sub + SECT('lvl-setup', l.name, `In ${loc.hub.name}.`, `${F('Name', p + '.name', { rr: 1 })}${F('Description (shown on its card)', p + '.description', { area: 1, rows: 2 })}
      ${mediaBtn('Card image / video', p + '.media', 'screen')}
      ${F(`${T().keys} given when finished`, p + '.keys', { num: 1, rr: 1 })}
      <p class="muted small">${esc(T().keys)} are given the first time the ${esc(T().level.toLowerCase())} is finished. Replays give none.</p>`);
  const labels = l.steps.filter(x => x.type === 'label').map(x => x.name);
  return tools + sub + `<div class="sec">${F(`${T().level} name`, p + '.name', { rr: 1 })}<p class="muted small" style="margin:0">Tip: a Choice without a speaker or prompt reuses the dialogue just before it. Write {roll} to show the last dice roll.</p></div>
    ${l.steps.map((x, i) => stepUI(x, i, L, labels, l.steps.length)).join('')}<div class="sec"><h3>Add a step</h3>${addStepRow(L)}</div>`;
}
function pageStoryRules() {
  const sub = subtabs([['game', 'Game'], ['dice', 'Dice'], ['names', 'Names']]);
  const r = route().sub, D = G.story.dice;
  if (r === 'dice') return sub + SECT('dice', '⏱ Time Twister', 'For video steps with Time Twister on: what speed each roll plays at, and for how long before the next roll. A 6 always moves on. Rolling the same number three times in a row also moves on, after playing that speed for double the seconds.',
      `<div class="grid3">${[0, 1, 2, 3, 4].map(k => F(`Roll ${k + 1} speed ×`, `story.dice.speeds.${k}`, { num: 1 })).join('')}${F('Seconds per roll', 'story.dice.seconds', { num: 1 })}</div>
      <p class="muted small">1 = normal speed, 0.5 = half speed, 2 = double. iPhone keeps voices at their normal pitch.</p>`);
  if (r === 'names') return sub + SECT('snames', 'Words used in the game', '', `<div class="grid2">${F('Key', 'story.terms.key', { rr: 1 })}${F('Keys', 'story.terms.keys', { rr: 1 })}${F('Hub', 'story.terms.hub', { rr: 1 })}${F('Level', 'story.terms.level', { rr: 1 })}</div>`);
  return sub + SECT('sgame', 'Game', 'Shown on your launcher.', `${F('Game name', 'name')}${F('Description (optional)', 'description', { area: 1 })}`);
}
function pageTitle() {
  const r = route();
  if (r.p === 'hub') return ((G.hubs || []).find(h => h.id === r.id) || {}).name || 'Hub';
  if (r.p === 'level') return (levelLoc(r.id) || { level: {} }).level.name || 'Level';
  if (r.p === 'place') return r.id === 'home' ? G.home.name : r.id === 'town' ? G.town.name : r.id === 'day' ? 'Day & night' : ((G.wilds.find(w => w.id === r.id) || {}).name || 'Place');
  if (r.p === 'enemy') return (enemyById(r.id) || {}).name || 'Enemy';
  if (r.p === 'item') return (itemById(r.id) || {}).name || 'Item';
  if (r.p === 'scene') return (findCs(r.id) || {}).name || 'Scene';
  return (sections().find(s2 => s2[0] === r.p) || [0, G.name])[1];
}
function editorBody() {
  termFix();
  const r = route();
  if (isStory()) switch (r.p) {
    case 'hub': return pageHub(r.id);
    case 'level': return pageLevel(r.id);
    case 'media': return tabMedia();
    case 'rules': return pageStoryRules();
    default: return pageHubs();
  }
  switch (r.p) {
    case 'place': return pagePlace(r.id);
    case 'enemies': return pageEnemies();
    case 'enemy': return pageEnemy();
    case 'items': return pageItems();
    case 'item': return pageItem();
    case 'scenes': return pageScenes();
    case 'scene': return pageScene();
    case 'media': return tabMedia();
    case 'rules': return pageRules();
    default: return pageWorld();
  }
}
function renderEditor() {
  const scroll = window.scrollY;
  const r = route(), sec = sectionOf(r.p);
  app.innerHTML = `
    <div class="top">
      ${nav.length > 1 ? `<button class="btn small" data-act="back" aria-label="Back">‹ Back</button>` : `<button class="btn small" data-act="home" aria-label="Back to games">‹ Games</button>`}
      <div class="title">${esc(pageTitle())}${nav.length > 1 ? '' : `<span class="muted small gname"> · ${esc(G.name)}</span>`}</div>
      <span id="status" class="status ok">✓</span>
      <button class="btn small icon" data-act="search" aria-label="Search">🔍</button>
      <button class="btn small gold icon" data-act="playThis" aria-label="Play this game">▶</button>
    </div>
    <div id="edBody">${editorBody()}</div>${datalists()}
    <nav class="bnav">${sections().map(([k, l, ic]) => `<button data-act="nav" data-p="${k}" aria-current="${k === sec}"><span>${ic}</span>${esc(l)}</button>`).join('')}</nav>`;
  window.scrollTo(0, scroll);
}
const rerender = () => { if (G && document.getElementById('edBody')) renderEditor(); };

// ---- Editor input binding ----
let pendingRR = false;
function onField(el) {
  const p = el.dataset && el.dataset.path; if (!p || !G) return;
  let v = el.type === 'checkbox' ? (el.dataset.invert ? !el.checked : el.checked) : el.value;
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
    if (el.dataset.mimport !== undefined) { await importMedia(files, mediaFolder, el.dataset.mimport || undefined); rerender(); }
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
  const cur = getPath(G, path) || '';
  let folder = isFolderRef(cur) ? (folderById(cur.slice(7)) || {}).parent || '' : (MEDIA.get(cur) || {}).folder || '';
  if (folder && !folderById(folder)) folder = '';
  const k = kind === 'audio' ? 'audio' : 'visual';
  for (;;) {
    const base = kind === 'audio' ? [['__keep', 'No sound']] : kind === 'screen' ? [['__keep', 'No image']] : [['__keep', 'Keep previous'], ['none', 'None (clear)']];
    const crumbs = [['', 'Library']]; { let f = folderById(folder); const chain = []; while (f) { chain.unshift([f.id, f.name]); f = folderById(f.parent); } crumbs.push(...chain); }
    const subs = G.folders.filter(f => (f.parent || '') === folder).sort((x, y) => x.name.localeCompare(y.name));
    const items = mediaInFolder(folder, k, false).sort((x, y) => x.name.localeCompare(y.name));
    const here = folderById(folder);
    const html = `<div class="row" style="margin-bottom:10px">${base.map(([v, l]) => `<button class="btn small" data-val="${v}">${l}</button>`).join('')}</div>
      <nav class="crumbs">${crumbs.map(([id, n], i) => i === crumbs.length - 1 ? `<b>${esc(n)}</b>` : `<button data-val="nav:${esc(id)}">${esc(n)}</button><span>›</span>`).join('')}</nav>
      ${here ? `<button class="btn gold" style="margin-top:10px" data-val="folder:${esc(here.id)}">🎲 Random from “${esc(here.name)}” (${mediaInFolder(here.id, k).length})</button>` : ''}
      <label class="btn" style="margin-top:10px">Import from phone into ${here ? '“' + esc(here.name) + '”' : 'Library'}<input type="file" hidden${kind === 'audio' ? '' : ' accept="image/*,video/*"'}></label>
      ${subs.length ? `<div class="mgrid">${subs.map(f => `<button class="mcell" data-val="nav:${esc(f.id)}"><span class="th ph fold">📁</span><span>${esc(f.name)}</span><span class="cnt">${mediaInFolder(f.id, k).length}</span></button>`).join('')}</div>` : ''}
      <div class="mgrid">${items.map(m => `<button class="mcell${m.id === cur ? ' on' : ''}" data-val="${esc(m.id)}">${thumbHTML(m.id)}<span>${esc(m.name)}</span></button>`).join('') || (subs.length ? '' : '<p class="muted">Nothing here yet.</p>')}</div>
      <p class="muted small">Tip: open a folder and choose 🎲 to have the game pick a random file from it (including its subfolders) each time.</p>`;
    const v = await sheet({ title: kind === 'audio' ? 'Choose a sound' : 'Choose an image or video', html, buttons: [{ label: 'Cancel', value: null }],
      mount: (scrim, close) => scrim.querySelector('input[type=file]').addEventListener('change', async e => {
        const files = [...e.target.files]; if (!files.length) return;
        const ids = await importMedia(files, folder, kind === 'audio' ? 'audio' : undefined); close(ids[0] || null);
      }) });
    if (v === null || v === undefined) return;
    if (v.startsWith('nav:')) { folder = v.slice(4); continue; }
    setPath(G, path, v === '__keep' ? '' : v); scheduleSave(); return rerender();
  }
}
async function mediaInfo(id) {
  const m = MEDIA.get(id); if (!m) return;
  const u = murl(id);
  const prev = m.kind === 'image' ? `<img class="prev" src="${esc(u)}" alt="">`
    : m.kind === 'video' ? `<video class="prev" src="${esc(u)}" controls playsinline loop muted autoplay></video>`
    : `<audio controls src="${esc(u)}" style="width:100%"></audio>`;
  const used = mediaInUse(id);
  const visual = m.kind !== 'audio';
  const sndUI = m.kind === 'video' ? `<h3 style="margin-top:14px">Video sound</h3>
    <div class="chips" style="margin-top:6px"><button class="chip" data-vsnd="on" aria-pressed="${m.sound !== false}">Sound on</button><button class="chip" data-vsnd="off" aria-pressed="${m.sound === false}">Muted</button></div>
    <p class="muted small" style="margin:6px 0 0">Applies everywhere this video plays: cutscenes, screens, enemies and attacks.</p>` : '';
  const fitUI = visual ? `${sndUI}<h3 style="margin-top:14px">On screen</h3>
    <div class="chips" style="margin-top:6px"><button class="chip" data-fit="fit" aria-pressed="${m.fit !== 'fill'}">Fit · blurred edges</button><button class="chip" data-fit="fill" aria-pressed="${m.fit === 'fill'}">Fill · crop</button></div>
    <div class="phone stg" id="fitprev">${stageInner(id, false, true)}</div>
    <p class="muted small" id="fithint" style="text-align:center">${m.fit === 'fill' ? 'Tap the preview to choose which part stays in view.' : 'Shows the whole picture; the gaps are filled with a blur of it.'}</p>` : '';
  const c = await sheet({ title: m.name, html: `${prev}<p class="muted small">${esc(m.kind)} · ${fmtSize(m.size)}${m.w ? ` · ${m.w}×${m.h}` : ''}${used ? ' · in use' : ''}</p>${fitUI}`,
    mount: scrim => {
      if (!visual) return;
      const pv = scrim.querySelector('#fitprev'), hint = scrim.querySelector('#fithint');
      const redraw = () => {
        pv.innerHTML = stageInner(id, false, true);
        scrim.querySelectorAll('[data-fit]').forEach(b => b.setAttribute('aria-pressed', String((m.fit === 'fill') === (b.dataset.fit === 'fill'))));
        hint.textContent = m.fit === 'fill' ? 'Tap the preview to choose which part stays in view.' : 'Shows the whole picture; the gaps are filled with a blur of it.';
        if (m.fit === 'fill') { const dot = document.createElement('i'); dot.className = 'focus'; dot.style.left = num(m.fx, 50) + '%'; dot.style.top = num(m.fy, 50) + '%'; pv.appendChild(dot); }
      };
      const save = () => DB.put('media', stripRec(m)).catch(() => toast('Could not save'));
      scrim.addEventListener('click', e => {
        const vs = e.target.closest('[data-vsnd]');
        if (vs) { m.sound = vs.dataset.vsnd === 'on'; save(); scrim.querySelectorAll('[data-vsnd]').forEach(b => b.setAttribute('aria-pressed', String(b === vs))); return; }
        const f = e.target.closest('[data-fit]');
        if (f) { m.fit = f.dataset.fit; save(); redraw(); return; }
        if (m.fit === 'fill' && e.target.closest('#fitprev')) {
          const r = pv.getBoundingClientRect();
          m.fx = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * 100);
          m.fy = Math.round(clamp((e.clientY - r.top) / r.height, 0, 1) * 100);
          save(); redraw();
        }
      });
      redraw();
    },
    buttons: [{ label: 'Rename', value: 'ren' }, { label: 'Move to folder', value: 'move' }, { label: 'Delete', cls: 'danger', value: 'del' }, { label: 'Close', value: null }] });
  if (c === 'move') {
    const f = await chooseFolder('Move to…'); if (f === null) return;
    await moveMedia([id], f); rerender();
  } else if (c === 'ren') {
    const n = await askText('Rename', m.name); if (!n) return;
    m.name = n; await DB.put('media', stripRec(m)); rerender();
  } else if (c === 'del') {
    if (!(await ask('Delete this file?', used ? 'It is used in this game. Those places will show nothing.' : 'It will be removed from the app.', 'Delete', 'danger'))) return;
    await DB.del('media', id);
    if (m.url) URL.revokeObjectURL(m.url); if (m.turl) URL.revokeObjectURL(m.turl);
    MEDIA.delete(id); rerender();
  }
}
async function insertStep(path, at) {
  const list = getPath(G, path); if (!list) return;
  const c = findCs(editCs) || { steps: list };
  const t = await sheet({ title: 'Add a step', html: `<div class="addgrid">${stepTypes().map(([k, l]) => `<button class="btn" data-val="${k}">${l}</button>`).join('')}</div>`, buttons: [{ label: 'Cancel', value: null }] });
  if (!t) return;
  list.splice(at, 0, stepTpl(t, c)); scheduleSave(); rerender();
}
function newCutscene(name) {
  const c = { id: uid(), name: name || `Cutscene ${G.cutscenes.length + 1}`, steps: [] };
  c.steps.push(stepTpl('line', c));
  G.cutscenes.push(c); scheduleSave();
  return c;
}
// Play a level or hub intro from the editor; nothing is saved.
async function previewSteps(steps) {
  if (!steps || !steps.length) return toast('Add some steps first');
  if (saveTimer) await flushSave();
  const st = storyRun(); st.preview = true;
  WATCH_ST = st;
  const r = await playCutscene({ steps }, st, { preview: true });
  WATCH_ST = null;
  toast(r && r.exited ? 'Back to the editor' : 'Preview ended — nothing was saved');
}
async function preview(id) {
  if (!findCs(id)) return toast('Choose a cutscene first');
  if (saveTimer) await flushSave();
  const existing = await DB.get('saves', G.id);
  const st = existing ? existing : makeRun();
  st.preview = true;
  const before = JSON.stringify({ ...st, dayStart: 0 });
  WATCH_ST = st;
  await playCutscene(id, st, { preview: true });
  WATCH_ST = null;
  const changed = before !== JSON.stringify({ ...st, dayStart: 0 });
  toast(changed ? 'Preview ended — its effects were not saved' : 'Preview ended');
}

// =====================================================================
// PLAY
// =====================================================================
function makeRun() {
  const factors = {}; G.factors.forEach(f => (factors[f.id] = num(f.start)));
  const st = {
    gameId: G.id, day: 1, hour: G.time.dayStart, place: 'home',
    s1: G.stats.s1.max, s2: 0, factors,
    gold: num(G.player.startGold), exp: 0,
    ownedWilds: G.wilds.filter(w => w.owned).map(w => w.id),
    inventory: {}, equipped: { weapon: '', armour: '' }, stock: {}, flags: {}, seen: {}, encountered: {}, kills: {}, trophies: [], started: Date.now(),
  };
  return startKit(st);
}
// Starting items and equipment from the Game tab.
function startKit(st) {
  for (const s2 of G.player.startItems || []) giveItem(st, s2.item, Math.max(0, Math.round(num(s2.count, 1))));
  for (const slot of ['weapon', 'armour']) {
    const id = G.player['start' + slot[0].toUpperCase() + slot.slice(1)];
    if (id && itemById(id)) { if (!itemCount(st, id)) giveItem(st, id, 1); st.equipped[slot] = id; }
  }
  return st;
}
function snapshotDay() { const c = clone(S); delete c.dayStart; S.dayStart = c; }
function reconcile() {
  S.s1 = clamp(num(S.s1), 0, G.stats.s1.max);
  S.s2 = clamp(num(S.s2), 0, G.stats.s2.max);
  S.flags = S.flags || {}; S.seen = S.seen || {}; S.encountered = S.encountered || {}; S.kills = S.kills || {}; S.trophies = S.trophies || [];
  for (const f of G.factors) if (S.factors[f.id] === undefined) S.factors[f.id] = num(f.start);
  const ids = new Set(G.wilds.map(w => w.id));
  S.ownedWilds = S.ownedWilds.filter(id => ids.has(id));
  for (const w of G.wilds) if (w.owned && !S.ownedWilds.includes(w.id)) S.ownedWilds.push(w.id);
  if (!['home', 'town'].includes(S.place)) S.place = 'home';
  const inv = invOf(S); for (const id of Object.keys(inv)) if (!itemById(id) || !(num(inv[id]) > 0)) delete inv[id];
  S.equipped = Object.assign({ weapon: '', armour: '' }, S.equipped); S.stock = S.stock || {};
  for (const slot of ['weapon', 'armour']) if (S.equipped[slot] && !itemCount(S, S.equipped[slot])) S.equipped[slot] = '';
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
  if (isStory()) return openStory(existing);
  if (existing) {
    const c = await sheet({ title: G.name, html: `<p class="muted">You have a run in progress: day ${esc(existing.day)}, ${esc(fmtHour(existing.hour))}.</p>`,
      buttons: [{ label: 'Continue', cls: 'gold', value: 'c' }, { label: 'Start a new run', value: 'n' }, { label: 'Cancel', value: null }] });
    if (!c) return;
    if (c === 'c') { S = existing; reconcile(); await saveRun(); return renderPlay(); }
    if (!(await ask('Start over?', 'Your current run will be replaced.', 'Start new run', 'danger'))) return;
  }
  startNewRun();
}
// =====================================================================
// STORY PLAYER: hub screen → levels → keys → gate → next hub
// =====================================================================
function storyRun() {
  return { gameId: G.id, type: 'story', hub: (G.hubs[0] || {}).id || '', unlocked: G.hubs[0] ? [G.hubs[0].id] : [], keys: {}, done: {}, flags: {}, lastRoll: 0, seenHub: {} };
}
function storyReconcile() {
  const ids = new Set(G.hubs.map(h => h.id));
  S.keys = S.keys || {}; S.done = S.done || {}; S.flags = S.flags || {}; S.seenHub = S.seenHub || {};
  S.unlocked = (S.unlocked || []).filter(x => ids.has(x));
  if (G.hubs[0] && !S.unlocked.includes(G.hubs[0].id)) S.unlocked.unshift(G.hubs[0].id);
  // Keys come from finished levels, so recount them (levels may have been edited, moved or deleted).
  S.keys = {};
  G.hubs.forEach(h => h.levels.forEach(l => { if (S.done[l.id]) S.keys[h.id] = (S.keys[h.id] || 0) + Math.max(0, num(l.keys, 1)); }));
  if (!ids.has(S.hub)) S.hub = S.unlocked[S.unlocked.length - 1] || '';
}
async function openStory(existing) {
  if (!G.hubs.length) { toast('Add a hub in the editor first'); return showLauncher(); }
  if (existing && existing.type === 'story') {
    const n = Object.keys(existing.done || {}).length;
    const c = await sheet({ title: G.name, html: `<p class="muted">You’re part way through: ${plural(n, T().level.toLowerCase())} finished.</p>`,
      buttons: [{ label: 'Continue', cls: 'gold', value: 'c' }, { label: 'Start again', value: 'n' }, { label: 'Cancel', value: null }] });
    if (!c) return;
    if (c === 'c') { S = existing; storyReconcile(); await saveRun(); return enterHub(S.hub); }
    if (!(await ask('Start again?', 'Your progress in this story will be replaced.', 'Start again', 'danger'))) return;
  }
  S = storyRun(); await saveRun(); enterHub(S.hub);
}
async function enterHub(hubId) {
  const h = G.hubs.find(x => x.id === hubId); if (!h) return showLauncher();
  S.hub = h.id;
  if (!S.seenHub[h.id] && h.introSteps.length) {
    S.seenHub[h.id] = true; await saveRun();
    renderHub();
    await playCutscene({ steps: h.introSteps }, S);
  }
  S.seenHub[h.id] = true; await saveRun();
  renderHub();
}
function renderHub() {
  const h = G.hubs.find(x => x.id === S.hub); if (!h) return;
  const idx = G.hubs.indexOf(h), next = G.hubs[idx + 1], have = num(S.keys[h.id]), need = num(h.keysNeeded);
  const tr = T(), keyWord = n => esc((n === 1 ? tr.key : tr.keys).toLowerCase());
  const open = next && have >= need, nextUnlocked = next && S.unlocked.includes(next.id);
  const chips = S.unlocked.length > 1 ? `<div class="hubchips">${G.hubs.filter(x => S.unlocked.includes(x.id)).map(x => `<button class="chip${x.id === h.id ? ' on' : ''}" data-act="goHub" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>` : '';
  const levels = h.levels.map(l => {
    const d = !!S.done[l.id];
    return `<button class="lvl${d ? ' done' : ''}" data-act="playLevel" data-id="${esc(l.id)}">${refThumb(stablePick(l.media), '<span class="th ph">▶</span>')}
      <span class="grow"><b>${esc(l.name)}</b>${l.description ? `<span class="muted small">${esc(l.description)}</span>` : ''}
      <span class="lk">${d ? '✓ Done · play again' : `🔑 +${num(l.keys, 1)} ${keyWord(num(l.keys, 1))}`}</span></span></button>`;
  }).join('') || `<p class="muted">No ${esc(tr.level.toLowerCase())}s here yet.</p>`;
  const gate = next ? `<div class="gate${open ? ' open' : ''}">
      <div><b>${open ? '🔓' : '🔒'} Gate to ${esc(next.name)}</b><div class="muted small">${open ? (h.gateText ? esc(h.gateText) : 'The way is open.') : `Needs ${need} ${keyWord(need)} — you have ${have}.`}</div></div>
      <button class="btn ${open ? 'gold' : ''}" data-act="gate" ${open ? '' : 'disabled'}>${nextUnlocked ? 'Go' : 'Open'}</button></div>`
    : (h.levels.length && h.levels.every(l => S.done[l.id]) ? `<div class="gate open"><b>🏁 You’ve finished every ${esc(tr.level.toLowerCase())} here.</b></div>` : '');
  app.innerHTML = `<div class="hud storyhud"><span>${esc(tr.hub)} ${idx + 1}</span><span class="keys">🔑 ${have}${next ? ' / ' + need : ''}</span></div>${chips}
    <div class="place fade${screenMedia(h.media) ? ' hasm' : ''}">${screenMedia(h.media)}<div class="ptext"><h2>${esc(h.name)}</h2>${h.description ? `<p class="muted">${esc(h.description)}</p>` : ''}</div></div>
    <div class="menu fade levels">${levels}${gate}</div>
    <div class="foot"><button class="btn small" data-act="pause">☰ Menu</button></div>`;
}
async function playLevel(id) {
  const loc = levelLoc(id); if (!loc) return;
  const first = !S.done[id];
  S.lastRoll = 0;
  const before = JSON.stringify({ flags: S.flags, lastRoll: S.lastRoll });
  const r = await playCutscene({ steps: loc.level.steps }, S, { level: true });
  if (r && r.exited) {                                  // left mid-level: undo anything the level changed
    Object.assign(S, JSON.parse(before));
    await saveRun();
    toast(`Back to the ${T().hub.toLowerCase()} — ${loc.level.name} wasn’t finished`);
    return renderHub();
  }
  const keys = Math.max(0, num(loc.level.keys, 1)), tr = T();
  if (first) { S.done[id] = true; S.keys[loc.hub.id] = num(S.keys[loc.hub.id]) + keys; }
  await saveRun();
  const idx = G.hubs.indexOf(loc.hub), next = G.hubs[idx + 1];
  const nowOpen = first && next && num(S.keys[loc.hub.id]) >= num(loc.hub.keysNeeded) && num(S.keys[loc.hub.id]) - keys < num(loc.hub.keysNeeded);
  await sheet({ title: `${tr.level} complete`, html: `<div class="lvldone"><div class="big">${first && keys ? '🔑'.repeat(Math.min(keys, 5)) : '✓'}</div>
      <p>${first ? (keys ? `You earned ${keys} ${esc((keys === 1 ? tr.key : tr.keys).toLowerCase())}.` : 'Finished!') : 'Played again — no new keys this time.'}</p>
      ${nowOpen ? `<p class="gold-t">🔓 The gate to ${esc(next.name)} is open!</p>` : ''}</div>`, buttons: [{ label: 'Continue', cls: 'gold', value: 1 }] });
  renderHub();
}
async function storyPause() {
  const c = await sheet({ title: 'Menu', buttons: [
    { label: 'Resume', cls: 'gold', value: null },
    { label: 'Start the story again', value: 'restart' },
    { label: 'Edit this game', value: 'edit' },
    { label: 'Quit to games', value: 'quit' },
  ]});
  if (c === 'restart') { if (await ask('Start again?', 'All progress in this story will be lost.', 'Start again', 'danger')) { S = storyRun(); await saveRun(); enterHub(S.hub); } }
  else if (c === 'edit') { await saveRun(); const id = G.id; S = null; openEditor(id); }
  else if (c === 'quit') { await saveRun(); showLauncher(); }
}
async function startNewRun() {
  S = makeRun(); snapshotDay(); await saveRun();
  app.innerHTML = '';
  if (G.openingCutscene && findCs(G.openingCutscene)) { await playCutscene(G.openingCutscene, S); snapshotDay(); await saveRun(); }
  dayIntro(startDay);
}
async function startDay() { renderPlay(); await runEvent('morning'); renderPlay(); }

function hud(st = S) {
  const t = G.time, span = Math.max(1, t.dayEnd - t.dayStart);
  const prog = clamp((st.hour - t.dayStart) / span, 0, 1) * 100;
  const s1p = (st.s1 / G.stats.s1.max) * 100, s2p = (st.s2 / G.stats.s2.max) * 100;
  return `<div class="hud">
    <div class="clock"><b>Day ${esc(st.day)} · ${esc(fmtHour(st.hour))}</b><span class="gold">${esc(st.gold)} gold</span></div>
    <div class="daybar" aria-label="Time of day"><i style="width:${prog}%"></i></div>
    <div class="meter"><div class="lbl"><span>${esc(G.stats.s1.name)}</span><span>${esc(st.s1)} / ${esc(G.stats.s1.max)}</span></div><div class="bar"><i style="width:${s1p}%;background:var(--s1)"></i></div></div>
    <div class="meter"><div class="lbl"><span>${esc(G.stats.s2.name)}</span><span>${esc(st.s2)} / ${esc(G.stats.s2.max)}</span></div><div class="bar"><i style="width:${s2p}%;background:var(--s2)"></i></div></div>
  </div>`;
}
// An image or looping (muted) video for a screen; empty string if none is set.
// How a picture sits in its frame. "Fit" shows the whole image with soft edges over a blurred,
// darkened copy of itself; "Fill" crops to cover the frame, keeping the chosen focal point in view.
// Videos use their still thumbnail for the blur, which is far cheaper than playing them twice.
function stageInner(id, forceFill, silent) {
  const m = id && MEDIA.get(id);
  if (!m || m.kind === 'audio') return '';
  const u = esc(murl(id)), fill = forceFill || m.fit === 'fill';
  const tag = (cls, style) => m.kind === 'video'
    ? `<video class="${cls}" src="${u}" style="${style}"${silent ? '' : ` data-mid="${esc(id)}"`} autoplay loop muted playsinline></video>`
    : `<img class="${cls}" src="${u}" style="${style}" alt="">`;
  if (fill) return tag('cover', `object-position:${clamp(num(m.fx, 50), 0, 100)}% ${clamp(num(m.fy, 50), 0, 100)}%`);
  const bg = turl(id) ? `<img class="bg" src="${esc(turl(id))}" alt="">` : '';
  const r = m.w && m.h ? m.w / m.h : 0;
  const size = r ? `aspect-ratio:${r};width:min(100cqw,calc(100cqh * ${r}))` : 'max-width:100%;max-height:100%';
  return `${bg}<div class="fgw">${tag('fg', size)}</div>`;
}
function screenMedia(id, cls = 'pmedia', forceFill = false) {
  id = stablePick(id, 'visual');
  const inner = stageInner(id, forceFill);
  return inner ? `<div class="${cls} stg">${inner}</div>` : '';
}
function renderPlay(view) {
  if (!S) return;
  const L = G.labels;
  let place = '', menu = '', media = '';
  if (view === 'explore') {
    const owned = G.wilds.filter(w => S.ownedWilds.includes(w.id));
    media = G.screens.explore;
    place = `<h2>${esc(L.explore)}</h2><p class="muted">Where will you go? Exploring takes 1 hour.</p>`;
    menu = owned.map(w => `<button class="btn" data-act="goWild" data-id="${esc(w.id)}">${refThumb(stablePick(w.media), '')}${esc(w.name)}</button>`).join('') || '<p class="muted">You have no wild locations yet.</p>';
    menu += `<button class="btn" data-act="pv" data-v="">${esc(L.returnHome)}</button>`;
  } else if (S.place === 'town') {
    media = G.town.media;
    place = `<h2>${esc(G.town.name)}</h2>${G.town.description ? `<p class="muted">${esc(G.town.description)}</p>` : ''}`;
    menu = `<button class="btn" data-act="shop">${esc(G.shop.name || 'Shop')}</button>
            <button class="btn" data-act="workshop">${esc(G.workshop.name || 'Workshop')}</button>
            ${G.town.reduce.enabled ? `<button class="btn" data-act="reduce">${esc(G.town.reduce.name || G.terms.factor + ' reduction')}</button>` : ''}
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
  d.innerHTML = `${screenMedia(G.screens.newDay, 'dmedia', true)}${sub ? `<p>${esc(sub)}</p>` : ''}<h1>Day ${esc(S.day)}</h1><p>${esc(fmtHour(S.hour))} · ${esc(G.home.name)}</p><p class="small" style="margin-top:28px">Tap to continue</p>`;
  d.addEventListener('click', () => { d.querySelectorAll('video').forEach(v => v.pause()); d.remove(); then(); }, { once: true });
  document.body.appendChild(d);
}
function weighted(list, wf) {
  const total = list.reduce((t, x) => t + Math.max(0, num(wf(x), 1)), 0);
  if (total <= 0) return null;
  let r = Math.random() * total;
  for (const x of list) { r -= Math.max(0, num(wf(x), 1)); if (r < 0) return x; }
  return list[list.length - 1];
}
const enemyById = id => G.enemies.find(e => e.id === id);
async function explore(id) {
  const w = G.wilds.find(x => x.id === id); if (!w) return;
  S.trophies = S.trophies || [];
  const boss = w.boss || {}, be = enemyById(boss.enemy);
  if (be && (boss.repeat || !S.trophies.includes(be.id)) && condsTrue(boss.conds, S) && Math.random() * 100 < num(boss.chance)) {
    const fight = await sheet({ title: be.name, html: `${screenMedia(be.media, 'smedia')}<p>${esc(fillText(boss.prompt || 'You sense a powerful presence. Face it?', S))}</p>`,
      buttons: [{ label: 'Fight', cls: 'gold', value: true }, { label: 'Not now', value: false }] });
    if (fight) return afterBattle(await runBattle(be.id, S, { boss: true }));
  }
  const pool = [
    ...G.events.filter(ev => eligible(ev, 'wild:' + id)).map(ev => ({ w: ev.weight, ev })),
    ...(w.encounters || []).filter(en => enemyById(en.enemy) && condsTrue(en.conds, S)).map(en => {
      const foe = enemyById(en.enemy);
      return { w: Math.max(0, num(en.weight, 1)) * (inActiveTime(foe, S.hour) ? Math.max(1, num(foe.activeBoost, 3)) : 1), en };
    }),
  ];
  const pick = weighted(pool, x => x.w);
  if (pick && pick.ev) {
    S.seen[pick.ev.id] = S.day;
    await playCutscene(pick.ev.cutscene, S); await saveRun();
  } else if (pick && pick.en) {
    return afterBattle(await runBattle(pick.en.enemy, S));
  } else {
    await sheet({ title: w.name, html: `${screenMedia(w.media, 'smedia')}${w.description ? `<p>${esc(w.description)}</p>` : ''}<p class="muted">You explore for a while, but nothing happens.</p>`,
      buttons: [{ label: G.labels.returnHome, cls: 'gold', value: 1 }] });
  }
  await passHours(1); await arriveHome();
}
async function afterBattle(r) {
  await saveRun();
  if (r === 'defeat') return defeatScreen();
  await passHours(1); await arriveHome();
}

// =====================================================================
// BATTLE ENGINE
// =====================================================================
const rint = (a, b) => { a = num(a); b = num(b, a); if (b < a) [a, b] = [b, a]; return Math.floor(a + Math.random() * (b - a + 1)); };
function runBattle(enemyId, st, opts = {}) {
  const e = enemyById(enemyId);
  if (!e || !e.phases.length) { toast('This enemy is not set up yet'); return Promise.resolve('flee'); }
  st.encountered = st.encountered || {}; st.kills = st.kills || {}; st.trophies = st.trophies || [];
  st.encountered[e.id] = true;
  const B = BATTLE = { enemy: e, st, pi: 0, hp: num(e.hp, 1), turn: 1, last: '', fired: new Set(), defending: false, flash: '', shown: null, baseMedia: pickFrom(e.media), phaseMedia: '', boss: !!opts.boss, preview: !!opts.preview, onAct: null, onNext: null };
  const max1 = G.stats.s1.max, max2 = G.stats.s2.max;
  const phase = () => e.phases[B.pi] || e.phases[0];

  app.innerHTML = `<div class="bscreen${battleUiHidden ? ' hideui' : ''}" id="bscreen">
    <div class="fstage" data-act="bstage"></div>
    <div class="btop"><span class="bclock" id="bclock"></span><span class="row" style="gap:6px">${opts.preview ? '<button class="bhide" data-act="bdebug">🛠 Debug</button>' : ''}<button class="bhide" data-act="btoggle">Hide UI</button></span></div>
    <button class="bshow" data-act="btoggle">Show UI</button>
    <div class="bpanel">
      <div class="bfoe"><div class="row sb"><b>${esc(e.name)}</b><span class="muted small" id="bphase"></span><span class="small" id="bhpt"></span></div>
        <div class="bar hp"><i id="bhp"></i></div></div>
      <div class="bstats" id="bstats"></div>
      <div class="bmsg" data-act="bnext" id="bmsg"></div>
      <div class="acts" id="acts">
        <button class="btn gold" data-act="bact" data-v="attack">Attack</button>
        <button class="btn" data-act="bact" data-v="defend">Defend</button>
        <button class="btn" data-act="bact" data-v="backpack">${esc(G.labels.backpack)}</button>
        <button class="btn" data-act="bact" data-v="flee">Flee</button></div>
    </div></div>`;
  const stage = app.querySelector('.fstage'), msgEl = app.querySelector('#bmsg'), acts = app.querySelector('#acts');
  function refresh() {
    app.querySelector('#bclock').textContent = `Day ${st.day} · ${fmtHour(st.hour)} · ${st.gold} gold`;
    const bar = (n, v, mx, col) => `<div class="mini"><span>${esc(n)}</span><div class="bar"><i style="width:${clamp(v / mx, 0, 1) * 100}%;background:${col}"></i></div><b>${esc(v)}/${esc(mx)}</b></div>`;
    app.querySelector('#bstats').innerHTML = bar(G.stats.s1.name, st.s1, max1, 'var(--s1)') + bar(G.stats.s2.name, st.s2, max2, 'var(--s2)');
    const pct = clamp(B.hp / Math.max(1, num(e.hp, 1)), 0, 1) * 100;
    app.querySelector('#bhp').style.width = pct + '%';
    app.querySelector('#bhpt').textContent = `${Math.max(0, B.hp)}/${num(e.hp, 1)} HP`;
    app.querySelector('#bphase').textContent = e.phases.length > 1 ? phase().name : '';
    const m = B.blank ? '' : B.flash || B.phaseMedia || B.baseMedia;
    if (m !== B.shown) { B.shown = m; stage.querySelectorAll('video').forEach(v => v.pause()); stage.innerHTML = screenMedia(m, 'fmedia') || `<div class="fmedia none">⚔</div>`; }
  }
  const say = text => new Promise(res => {
    acts.hidden = true; msgEl.classList.add('wait');
    msgEl.textContent = text; B.onNext = () => { msgEl.classList.remove('wait'); res(); };
  });
  const chooseAct = () => new Promise(res => { acts.hidden = false; msgEl.classList.remove('wait'); msgEl.textContent = `What will you do?`; B.onAct = res; });
  // Cutscenes and dialogue during a battle pause the battle video (and its sound) and resume it after.
  const hush = on => stage.querySelectorAll('video').forEach(v => (on ? quietVideo(v) : resumeVideo(v)));
  const play = async id => { if (id && findCs(id)) { hush(true); await playCutscene(id, st); hush(false); refresh(); } };
  const sound = (v, chance) => playSound(v, chance);
  async function effects(list) { const r = applyEffects(list, st); refresh(); if (r.cutscene) await play(r.cutscene); }
  // Test battles only: change stats, factors, enemy HP, phase and more on the fly. Nothing is saved.
  B.debug = async () => {
    const fld = (label, k, v) => `<label class="f"><span>${esc(label)}</span><input class="in" type="number" inputmode="decimal" data-k="${k}" value="${esc(v)}"></label>`;
    const html = `<p class="muted small" style="margin:0">Test battle only — nothing is saved. Changes apply when you tap Apply; limits (like ${esc(G.stats.s1.name)} at 0) are checked after your next action.</p>
      <div class="chips" style="margin-top:10px"><button class="chip" data-quick="fresh">Fresh start</button><button class="chip" data-quick="s1low">${esc(G.stats.s1.name)} at 1</button><button class="chip" data-quick="s2high">${esc(G.stats.s2.name)} 1 below max</button><button class="chip" data-quick="hp1">Enemy at 1 HP</button><button class="chip" data-quick="fzero">All ${esc(G.terms.factors.toLowerCase())} 0</button><button class="chip" data-quick="fplus">All ${esc(G.terms.factors.toLowerCase())} +5</button></div>
      <h3 style="margin-top:14px">You</h3><div class="grid2">${fld(`${G.stats.s1.name} (max ${max1})`, 's1', st.s1)}${fld(`${G.stats.s2.name} (max ${max2})`, 's2', st.s2)}${fld('Gold', 'gold', num(st.gold))}${fld('EXP', 'exp', num(st.exp))}</div>
      ${G.factors.length ? `<h3 style="margin-top:14px">${esc(G.terms.factors)}</h3><div class="grid2">${G.factors.map(f => fld(f.name, 'f:' + f.id, num(st.factors[f.id]))).join('')}</div>` : ''}
      <h3 style="margin-top:14px">${esc(e.name)}</h3><div class="grid2">${fld(`HP (max ${num(e.hp, 1)})`, 'hp', B.hp)}${fld('Turn number', 'turn', B.turn)}</div>
      ${e.phases.length > 1 ? `<label class="f"><span>Phase (switches without its opening cutscene)</span><select class="in" data-k="phase">${e.phases.map((ph, k) => `<option value="${k}"${k === B.pi ? ' selected' : ''}>${k + 1}. ${esc(ph.name)}</option>`).join('')}</select></label>` : ''}`;
    const vals = await sheet({ title: '🛠 Debug', html,
      buttons: [{ label: 'Apply', cls: 'gold', fn: sc => { const o = {}; sc.querySelectorAll('[data-k]').forEach(el => { o[el.dataset.k] = el.value; }); return o; } }, { label: 'Cancel', value: null }],
      mount: sc => sc.addEventListener('click', ev => {
        const q = ev.target.closest('[data-quick]'); if (!q) return;
        const set = (k, v) => { const el = sc.querySelector(`[data-k="${k}"]`); if (el) el.value = v; };
        const allF = fn => G.factors.forEach(f => { const el = sc.querySelector(`[data-k="f:${f.id}"]`); if (el) el.value = fn(num(el.value)); });
        ({ fresh: () => { set('s1', max1); set('s2', 0); }, s1low: () => set('s1', 1), s2high: () => set('s2', max2 - 1), hp1: () => set('hp', 1),
          fzero: () => allF(() => 0), fplus: () => allF(v => v + 5) })[q.dataset.quick]();
        q.classList.add('flash'); setTimeout(() => q.classList.remove('flash'), 300);
      }) });
    if (!vals || typeof vals !== 'object') return;
    st.s1 = clamp(num(vals.s1, st.s1), 0, max1); st.s2 = clamp(num(vals.s2, st.s2), 0, max2);
    st.gold = Math.max(0, num(vals.gold, st.gold)); st.exp = Math.max(0, num(vals.exp, st.exp));
    for (const f of G.factors) if (vals['f:' + f.id] !== undefined) st.factors[f.id] = Math.max(0, num(vals['f:' + f.id]));
    B.hp = clamp(num(vals.hp, B.hp), 0, num(e.hp, 1)); B.turn = Math.max(1, Math.round(num(vals.turn, B.turn)));
    if (vals.phase !== undefined && +vals.phase !== B.pi) { B.pi = +vals.phase; B.phaseTurns = 0; B.phaseMedia = pickFrom(phase().media); B.shown = null; }
    watchObj = null; // re-snapshot quietly, so debug edits don't pop bubbles
    refresh(); toast('Debug changes applied');
  };
  async function dialogue(steps) { if (steps && steps.length) { hush(true); await playCutscene({ steps }, st, { startMedia: B.shown }); hush(false); refresh(); } }

  // A phase's opening cutscene plays on its own: the old video is removed first, and the new phase's
  // image/video only appears once the cutscene is over and the phase actually begins.
  async function enterPhase(i, first) {
    B.pi = i; B.phaseTurns = 0;
    const ph = phase();
    if (findCs(ph.introCutscene)) {
      B.blank = true; refresh();
      await playCutscene(ph.introCutscene, st);
    }
    B.blank = false; B.phaseMedia = pickFrom(ph.media); refresh();
    // No automatic message: phase changes are seamless unless the phase has its own opening cutscene.
  }
  const phaseIndex = id => e.phases.findIndex(p => p.id === id);
  async function win() {
    B.hp = 0; refresh();
    await play(e.victoryCutscene);
    const exp = rint(e.expMin, e.expMax), gold = rint(e.goldMin, e.goldMax);
    st.exp = num(st.exp) + exp; st.gold = num(st.gold) + gold;
    st.kills[e.id] = num(st.kills[e.id]) + 1;
    applyEffects(e.victoryEffects, st);
    let extra = '';
    if (B.boss) { if (!st.trophies.includes(e.id)) st.trophies.push(e.id); else st.trophies.push(e.id + ':' + uid()); extra = `, +1 ${G.terms.trophy}`; }
    for (const d of e.drops || []) {
      const it = itemById(d.item);
      if (!it || Math.random() * 100 >= num(d.chance)) continue;
      const n = rint(Math.max(1, num(d.min, 1)), Math.max(1, num(d.max, 1)));
      giveItem(st, it.id, n); extra += `, ${it.name}${n > 1 ? ' ×' + n : ''}`;
    }
    refresh();
    await say(`${e.name} is defeated! +${exp} EXP, +${gold} gold${extra}.`);
    return 'win';
  }
  async function lose() {
    refresh();
    await play(e.loss.cutscene);
    const defeat = e.loss.defeat === 'always' || (e.loss.defeat === 'conds' && condsTrue(e.loss.defeatConds, st));
    if (defeat) { await play(e.loss.defeatCutscene); return 'defeat'; }
    applyEffects(e.loss.effects, st);
    st.s1 = clamp(st.s1, 1, max1); st.s2 = clamp(st.s2, 0, Math.max(0, max2 - 1));
    refresh();
    await say('You stagger home…');
    return 'loss';
  }
  async function checkStats() {
    const ph = phase();
    if (st.s1 <= 0) {
      const j = phaseIndex(ph.s1Zero.to);
      if (ph.s1Zero.action === 'phase' && j >= 0 && j !== B.pi) { st.s1 = 1; await enterPhase(j); }
      else return lose();
    }
    if (st.s2 >= max2) {
      await effects(ph.s2Max.effects);
      const j = phaseIndex(ph.s2Max.to);
      if (ph.s2Max.action === 'phase' && j >= 0 && j !== B.pi) { st.s2 = clamp(num(ph.s2Max.resetTo), 0, max2 - 1); await enterPhase(j); }
      else return lose();
    }
    return null;
  }
  // After any action: enemy HP, stat limits, phase changes, triggers.
  async function settle() {
    for (let loop = 0; loop < 6; loop++) {
      if (B.hp <= 0) return win();
      const r = await checkStats(); if (r) return r;
      let changed = false;
      const cur = phase(), after = cur.afterTurns === '' || cur.afterTurns == null ? 0 : Math.round(num(cur.afterTurns));
      if (after > 0 && num(B.phaseTurns) >= after) {
        const j = cur.afterTo && cur.afterTo !== 'next' ? phaseIndex(cur.afterTo) : B.pi + 1;
        if (j >= 0 && j < e.phases.length && j !== B.pi) { await enterPhase(j); continue; }
      }
      for (const t of phase().transitions) {
        const j = phaseIndex(t.to);
        if (j >= 0 && j !== B.pi && t.conds.list.length && condsTrue(t.conds, st)) { await enterPhase(j); changed = true; break; }
      }
      for (const t of e.triggers) {
        if (t.once && B.fired.has(t.id)) continue;
        if (!condsTrue(t.conds, st)) continue;
        B.fired.add(t.id); changed = changed || !t.once;
        if (t.text) await say(fillText(t.text, st));
        await effects(t.effects);
        await play(t.cutscene);
      }
      if (!changed) break;
    }
    if (B.hp <= 0) return win();
    return checkStats();
  }
  const tagsOf = a => (a.factors || []).filter(id => G.factors.some(f => f.id === id));
  function hitAmount(a) {
    const t2 = String(a.type) === '2';
    let amt = num(a.power);
    if (t2) {
      const tags = tagsOf(a);
      const avg = tags.length ? tags.reduce((t, id) => t + num(st.factors[id]), 0) / tags.length : 0;
      amt = amt * (1 + avg * num(G.battle.factorScale) / 100);
    }
    if (B.defending) amt = amt / 2;
    const ar = armourOf(st);
    if (ar) amt = amt * (1 - clamp(num(t2 ? ar.defT2 : ar.defT1), 0, 100) / 100);
    return Math.max(0, Math.round(amt));
  }
  function applyHit(a, amt) {
    if (B.defending && amt > 0) bubbleNote = 'halved';
    if (String(a.type) === '2') st.s2 = clamp(st.s2 + amt, 0, max2); else st.s1 = clamp(st.s1 - amt, 0, max1);
  }
  function extraHitRule(a) {
    for (const x of a.extraHits || []) {
      let ok;
      if (x.on === 's2') ok = num(st.s2) >= num(x.value);
      else {
        const tags = tagsOf(a), vals = tags.map(id => num(st.factors[id]));
        if (!vals.length) ok = false;
        else if (x.which === 'avg') ok = vals.reduce((t, v) => t + v, 0) / vals.length >= num(x.value);
        else if (x.which === 'any') ok = vals.some(v => v >= num(x.value));
        else ok = tags.includes(x.which) && num(st.factors[x.which]) >= num(x.value);
      }
      if (ok) return Math.random() * 100 < num(x.chance) ? x : null;
    }
    return null;
  }
  async function enemyTurn() {
    const list = phase().attacks.filter(a => condsTrue(a.conds, st));
    const a = weighted(list, x => x.weight);
    if (!a) { await say(`${e.name} watches you carefully.`); return null; }
    B.last = a.name;
    const t2 = String(a.type) === '2';
    const statName = t2 ? G.stats.s2.name : G.stats.s1.name;
    let amt = hitAmount(a);
    applyHit(a, amt);
    B.flash = pickFrom(a.media) || ''; refresh(); sound(a.sound, a.soundChance);
    await say(fillText(a.text || `{enemy} uses ${a.name}!`, st));
    await effects(a.effects);
    await dialogue(a.steps);
    await play(a.cutscene);
    if (t2) {
      const x = extraHitRule(a);
      if (x) {
        amt = hitAmount(a);
        applyHit(a, amt);
        B.flash = pickFrom(x.media) || B.flash; refresh(); sound(x.sound, x.soundChance);
        await say(fillText(x.text || '{enemy} strikes again!', st));
        await effects(x.effects);
        await dialogue(x.steps);
        await play(x.cutscene);
      }
    }
    B.flash = ''; refresh();
    return null;
  }

  return (async () => {
    try {
      if (findCs(e.introCutscene)) { B.blank = true; refresh(); await playCutscene(e.introCutscene, st); }
      refresh();
      await enterPhase(0, true);
      await say(`${B.boss ? 'Boss battle! ' : ''}${e.name} appears!`);
      let r = await settle(); if (r) return r;
      for (;;) {
        B.defending = false;
        // New turn: re-pick a randomised phase / default image unless it's set to keep its pick.
        if (B.turn > 1) {
          const ph = phase();
          if (isFolderRef(ph.media) && !ph.keepPick) B.phaseMedia = pickFresh(ph.media, B.shown);
          else if (!ph.media && isFolderRef(e.media) && !e.keepPick) B.baseMedia = pickFresh(e.media, B.shown);
          refresh();
        }
        const arT = armourOf(st);
        if (arT && arT.turnEffects.length) { await effects(arT.turnEffects); r = await settle(); if (r) return r; }
        const act = await chooseAct();
        if (act === 'backpack') {
          const used = await openBackpack(st, true);
          refresh();
          if (!used) continue; // equipping or just looking doesn't use the turn
          if (used.msg) await say(used.msg);
        }
        if (act === 'attack') {
          const w = weaponOf(st), ar = armourOf(st);
          let dmg = (w ? num(w.damage) : num(G.battle.playerAttack)) + (ar ? num(ar.attackBonus) : 0);
          const crit = !!w && Math.random() * 100 < num(w.critChance);
          if (crit) dmg *= num(w.critMult, 1.5);
          dmg = Math.max(0, Math.round(dmg));
          B.hp = Math.max(0, B.hp - dmg); B.flash = pickFrom(e.hurtMedia) || ''; refresh();
          if (dmg > 0) {
            const real = l => (l || []).filter(o => o && o.sound);
            const now = real(e.hurtSounds).length ? real(e.hurtSounds) : real(w && w.hitSounds).length ? real(w.hitSounds) : real(G.battle.hitSounds);
            now.forEach(o => sound(o.sound, o.chance));
            const ownLater = real(e.hurtSoundsLater);
            const later = ownLater.length ? ownLater : real(G.battle.hitSoundsLater);
            const delay = Math.max(0, num(ownLater.length ? e.hurtDelay : G.battle.hitDelay, 0.4)) * 1000;
            if (later.length) setTimeout(() => later.forEach(o => sound(o.sound, o.chance)), delay);
          }
          await say(`You attack ${e.name}${w ? ' with ' + w.name : ''} for ${dmg} damage${crit ? ' — critical hit!' : '.'}`);
          if (w && dmg > 0 && w.hitEffects.length) await effects(w.hitEffects);
          B.flash = ''; refresh();
        } else if (act === 'defend') {
          B.defending = true; await say('You brace yourself. The next attack is halved.');
        } else if (act === 'flee') {
          if (Math.random() * 100 < num(e.fleeChance)) { await say('You got away safely!'); return 'flee'; }
          await say("You couldn't get away!");
        }
        r = await settle(); if (r) return r;
        r = await enemyTurn(); if (r) return r;
        r = await settle(); if (r) return r;
        B.turn++; B.phaseTurns = num(B.phaseTurns) + 1;
        r = await settle(); if (r) return r; // a phase can end right as its turn count is reached
      }
    } finally { stage.querySelectorAll('video').forEach(v => v.pause()); BATTLE = null; }
  })();
}
async function testBattle(id) {
  if (saveTimer) await flushSave();
  const e = enemyById(id); if (!e) return;
  const ex = await DB.get('saves', G.id);
  const st = ex || makeRun();
  for (const f of G.factors) if (st.factors[f.id] === undefined) st.factors[f.id] = num(f.start);
  st.flags = st.flags || {};
  st.s1 = clamp(num(st.s1), 1, G.stats.s1.max); st.s2 = clamp(num(st.s2), 0, G.stats.s2.max - 1);
  window.scrollTo(0, 0);
  const r = await runBattle(id, st, { preview: true });
  toast({ win: 'Test battle: you won', loss: 'Test battle: you lost (survived)', defeat: 'Test battle: defeat', flee: 'Test battle: you fled' }[r] + ' — nothing was saved', 3500);
  renderEditor();
}
function defeatScreen() {
  const d = document.createElement('div');
  d.className = 'dayin defeat';
  d.innerHTML = `${screenMedia(G.battle.defeatMedia, 'dmedia', true)}<h1>${esc(G.battle.defeatTitle || 'Defeat')}</h1><p>Day ${esc(S.day)}</p>
    <div class="dbtns"><button class="btn gold" data-d="day">Restart day ${esc(S.day)}</button><button class="btn" data-d="one">Restart from Day 1</button><button class="btn" data-d="quit">Quit to games</button></div>`;
  d.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-d]'); if (!b) return;
    d.querySelectorAll('video').forEach(v => v.pause()); d.remove();
    const snap = S.dayStart; S = clone(snap); S.dayStart = snap; await saveRun();
    if (b.dataset.d === 'day') dayIntro(startDay);
    else if (b.dataset.d === 'one') startNewRun();
    else showLauncher();
  });
  document.body.appendChild(d);
}
async function reduceFactors() {
  const R = G.town.reduce, price = Math.max(0, num(R.price));
  for (;;) {
    const html = `<p class="muted">${esc(price)} gold per point. You have ${esc(S.gold)} gold.</p>` + G.factors.map(f => {
      const v = num(S.factors[f.id]), ok = v > 0 && S.gold >= price;
      return `<div class="item row sb"><span>${esc(f.name)}</span><b>${esc(v)}</b><button class="btn small${ok ? ' gold' : ''}" data-val="${esc(f.id)}" ${ok ? '' : 'disabled'}>−1</button></div>`;
    }).join('');
    const id = await sheet({ title: R.name || G.terms.factor + ' reduction', html, buttons: [{ label: 'Done', value: null }] });
    if (!id) return;
    if (num(S.factors[id]) > 0 && S.gold >= price) { S.factors[id] = num(S.factors[id]) - 1; S.gold -= price; await saveRun(); renderPlay(); }
  }
}
async function rest() {
  const b1 = S.s1, b2 = S.s2;
  S.s1 = clamp(S.s1 + num(G.rest.s1), 0, G.stats.s1.max);
  S.s2 = clamp(S.s2 - num(G.rest.s2), 0, G.stats.s2.max);
  await passHours(1);
  await arriveHome(`You rest for an hour. ${G.stats.s1.name} +${S.s1 - b1}, ${G.stats.s2.name} −${b2 - S.s2}.`);
}
async function goTown() { S.place = 'town'; await saveRun(); renderPlay(); await runEvent('town'); renderPlay(); }
// ---- Backpack ----
let bpCat = 'weapons';
const itemRow = (it, right, sub = '') => `<div class="irow">${refThumb(it.media, '<span class="th ph">◆</span>')}
  <div class="grow"><b>${esc(it.name)}</b>${sub ? `<div class="muted small">${sub}</div>` : ''}</div>${right}</div>`;
function itemStats(it) {
  if (it.cat === 'weapons') return `${num(it.damage)} damage${num(it.critChance) ? ` · ${num(it.critChance)}% critical (×${num(it.critMult, 1.5)})` : ''}`;
  if (it.cat === 'armour') return [num(it.defT1) && `−${num(it.defT1)}% ${G.stats.s1.name} damage`, num(it.defT2) && `−${num(it.defT2)}% ${G.stats.s2.name} gain`, num(it.attackBonus) && `+${num(it.attackBonus)} attack`].filter(Boolean).join(' · ');
  if (it.cat === 'consumables') return [it.inBattle && 'usable in battle', it.outside && 'usable outside battle'].filter(Boolean).join(' · ');
  return '';
}
// Returns { msg } when an item was used (in battle that ends the turn), otherwise null.
async function openBackpack(st, inBattle) {
  for (;;) {
    const inv = invOf(st), eq = st.equipped || (st.equipped = { weapon: '', armour: '' });
    const ids = Object.keys(inv).filter(id => (itemById(id) || {}).cat === bpCat).sort((x, y) => itemById(x).name.localeCompare(itemById(y).name));
    const cnt = c => Object.keys(inv).filter(id => (itemById(id) || {}).cat === c).length;
    const html = `${screenMedia(G.screens.backpack, 'smedia')}
      <div class="chips bpcats">${ITEM_CATS.map(c => `<button class="chip" data-val="cat:${c}" aria-pressed="${c === bpCat}">${esc(catName(c))}${cnt(c) ? ' · ' + cnt(c) : ''}</button>`).join('')}</div>
      ${inBattle ? `<p class="muted small" style="margin:8px 0 0">Switching weapon or armour doesn’t use your turn. Using an item does.</p>` : ''}
      <div class="ilist">${ids.map(id => {
        const it = itemById(id), on = eq.weapon === id || eq.armour === id;
        return `<button class="irowbtn" data-val="item:${esc(id)}">${itemRow(it, `<b class="qty">×${inv[id]}</b>`, (on ? '<span class="eq">Equipped</span> ' : '') + esc(itemStats(it)))}</button>`;
      }).join('') || '<p class="muted">Nothing here.</p>'}</div>`;
    const v = await sheet({ title: `${G.labels.backpack} · ${num(st.gold)} gold`, html, buttons: [{ label: 'Close', value: null }] });
    if (!v) return null;
    if (v.startsWith('cat:')) { bpCat = v.slice(4); continue; }
    const r = await itemSheet(st, v.slice(5), inBattle);
    if (r) return r;
  }
}
async function itemSheet(st, id, inBattle) {
  const it = itemById(id); if (!it) return null;
  const eq = st.equipped, slot = it.cat === 'weapons' ? 'weapon' : it.cat === 'armour' ? 'armour' : '';
  const btns = [];
  if (slot) btns.push(eq[slot] === id ? { label: 'Unequip', value: 'unequip' } : { label: 'Equip', cls: 'gold', value: 'equip' });
  if (it.cat === 'consumables' && (inBattle ? it.inBattle : it.outside)) btns.push({ label: inBattle ? 'Use (ends your turn)' : 'Use', cls: 'gold', value: 'use' });
  btns.push({ label: 'Back', value: null });
  const c = await sheet({ title: it.name, html: `${screenMedia(it.media, 'smedia')}${it.description ? `<p>${esc(it.description)}</p>` : ''}
    <p class="muted small">${esc(itemStats(it))}${itemStats(it) ? ' · ' : ''}You have ${itemCount(st, id)}</p>`, buttons: btns });
  if (c === 'equip') { eq[slot] = id; toast(`Equipped ${it.name}`); if (!st.preview) await saveRun(); }
  else if (c === 'unequip') { eq[slot] = ''; toast(`Unequipped ${it.name}`); if (!st.preview) await saveRun(); }
  else if (c === 'use') return useItem(st, it);
  return null;
}
async function useItem(st, it) {
  takeItem(st, it.id, 1);
  playSound(it.useSound, it.useSoundChance);
  const r = applyEffects(it.useEffects, st);
  if (it.useSteps && it.useSteps.length) await playCutscene({ steps: it.useSteps }, st, { startMedia: BATTLE ? BATTLE.shown : '' });
  if (r.cutscene) await playCutscene(r.cutscene, st);
  if (!st.preview) await saveRun();
  return { msg: fillText(it.useText || `You use ${it.name}.`, st) };
}
async function backpack() {
  const r = await openBackpack(S, false);
  renderPlay();
  if (r && r.msg) toast(r.msg);
  if (S.hour >= G.time.dayEnd) return sleep(true);
}

// ---- Shop & workshop ----
const listPrice = l => { const it = itemById(l.item); return l.price === '' || l.price === undefined ? num(it && it.price) : num(l.price); };
const stockLeft = l => (l.stock === '' || l.stock === undefined ? Infinity : Math.max(0, num(l.stock) - num(S.stock[l.id])));
function listingRows(list) {
  return list.filter(l => itemById(l.item) && condsTrue(l.conds, S)).map(l => {
    const it = itemById(l.item), price = listPrice(l), left = stockLeft(l), ok = left > 0 && S.gold >= price;
    return itemRow(it, `<button class="btn small${ok ? ' gold' : ''}" data-val="buy:${esc(l.id)}" ${ok ? '' : 'disabled'}>${left > 0 ? price + ' gold' : 'Sold out'}</button>`,
      esc([it.description, itemStats(it), left !== Infinity && left > 0 ? `${left} left` : ''].filter(Boolean).join(' · ')) + (itemCount(S, it.id) ? ` · <i>have ${itemCount(S, it.id)}</i>` : ''));
  }).join('') || '<p class="muted">Nothing for sale right now.</p>';
}
async function buyListing(list, lid) {
  const l = list.find(x => x.id === lid), it = l && itemById(l.item); if (!it) return;
  const price = listPrice(l);
  if (stockLeft(l) <= 0 || S.gold < price) return;
  S.gold -= price; giveItem(S, it.id, 1); S.stock[l.id] = num(S.stock[l.id]) + 1;
  toast(`Bought ${it.name}`); await saveRun(); renderPlay();
}
async function shopScreen() {
  let tab = 'buy';
  for (;;) {
    let body = '';
    if (tab === 'buy') body = listingRows(G.shop.listings);
    else if (tab === 'sell') {
      const inv = invOf(S);
      body = Object.keys(inv).map(itemById).filter(it => it && !it.noSell).sort((x, y) => x.name.localeCompare(y.name)).map(it =>
        itemRow(it, `<button class="btn small gold" data-val="sell:${esc(it.id)}">+${sellPriceOf(it)} gold</button>`, `have ${inv[it.id]}${(S.equipped.weapon === it.id || S.equipped.armour === it.id) ? ' · equipped' : ''}`)).join('') || '<p class="muted">You have nothing to sell.</p>';
    } else {
      const avail = G.wilds.filter(w => !S.ownedWilds.includes(w.id) && !w.owned);
      body = avail.map(w => { const ok = S.gold >= num(w.price);
        return `<div class="irow">${refThumb(stablePick(w.media), '<span class="th ph">⛰</span>')}<div class="grow"><b>${esc(w.name)}</b>${w.description ? `<div class="muted small">${esc(w.description)}</div>` : ''}</div>
          <button class="btn small${ok ? ' gold' : ''}" data-val="wild:${esc(w.id)}" ${ok ? '' : 'disabled'}>${num(w.price)} gold</button></div>`; }).join('') || '<p class="muted">No new places for sale.</p>';
    }
    const v = await sheet({ title: `${G.shop.name} · ${S.gold} gold`, html: `${screenMedia(G.shop.media, 'smedia')}
      <div class="chips bpcats">${[['buy', 'Buy'], ['sell', 'Sell'], ['places', 'Places']].map(([k, l]) => `<button class="chip" data-val="tab:${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div>
      <div class="ilist">${body}</div>`, buttons: [{ label: 'Leave', value: null }] });
    if (!v) return;
    const [k, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
    if (k === 'tab') tab = id;
    else if (k === 'buy') await buyListing(G.shop.listings, id);
    else if (k === 'sell') { const it = itemById(id); if (it && itemCount(S, id)) { takeItem(S, id, 1); S.gold += sellPriceOf(it); toast(`Sold ${it.name}`); await saveRun(); renderPlay(); } }
    else if (k === 'wild') { const w = G.wilds.find(x => x.id === id); if (w && S.gold >= num(w.price) && !S.ownedWilds.includes(id)) { S.gold -= num(w.price); S.ownedWilds.push(id); toast(`${w.name} unlocked — find it under ${G.labels.explore}`); await saveRun(); renderPlay(); } }
  }
}
function recipeOk(r) {
  return (r.ingredients || []).every(g => itemById(g.item) && itemCount(S, g.item) >= Math.max(1, num(g.count, 1))) && S.gold >= num(r.gold);
}
async function workshopScreen() {
  let tab = 'craft';
  for (;;) {
    let body = '';
    if (tab === 'craft') {
      body = G.workshop.recipes.filter(r => itemById(r.item) && condsTrue(r.conds, S)).map(r => {
        const it = itemById(r.item), n = Math.max(1, num(r.count, 1)), ok = recipeOk(r);
        const needs = (r.ingredients || []).filter(g => itemById(g.item)).map(g => { const need = Math.max(1, num(g.count, 1)), have = itemCount(S, g.item);
          return `<span class="${have >= need ? 'ok' : 'no'}">${esc(itemById(g.item).name)} ${have}/${need}</span>`; });
        if (num(r.gold)) needs.push(`<span class="${S.gold >= num(r.gold) ? 'ok' : 'no'}">${num(r.gold)} gold</span>`);
        return itemRow({ ...it, name: it.name + (n > 1 ? ' ×' + n : '') }, `<button class="btn small${ok ? ' gold' : ''}" data-val="craft:${esc(r.id)}" ${ok ? '' : 'disabled'}>Craft</button>`, needs.join(' · ') || 'No ingredients');
      }).join('') || '<p class="muted">No recipes yet.</p>';
    } else body = listingRows(G.workshop.listings);
    const v = await sheet({ title: `${G.workshop.name} · ${S.gold} gold`, html: `${screenMedia(G.workshop.media, 'smedia')}
      <div class="chips bpcats">${[['craft', 'Craft'], ['buy', 'Buy materials']].map(([k, l]) => `<button class="chip" data-val="tab:${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div>
      <div class="ilist">${body}</div>`, buttons: [{ label: 'Leave', value: null }] });
    if (!v) return;
    const [k, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
    if (k === 'tab') tab = id;
    else if (k === 'buy') await buyListing(G.workshop.listings, id);
    else if (k === 'craft') {
      const r = G.workshop.recipes.find(x => x.id === id), it = r && itemById(r.item);
      if (!it || !recipeOk(r)) continue;
      for (const g of r.ingredients) takeItem(S, g.item, Math.max(1, num(g.count, 1)));
      S.gold -= num(r.gold); giveItem(S, it.id, Math.max(1, num(r.count, 1)));
      toast(`Crafted ${it.name}${num(r.count, 1) > 1 ? ' ×' + num(r.count, 1) : ''}`); await saveRun(); renderPlay();
    }
  }
}
function enemyMediaIds(e) {
  const out = new Set();
  const add = id => {
    if (isFolderRef(id)) { mediaInFolder(id.slice(7), 'visual').forEach(m => out.add(m.id)); return; }
    const m = id && MEDIA.get(id); if (m && m.kind !== 'audio') out.add(id);
  };
  const addCs = id => { const c = findCs(id); if (c) c.steps.forEach(st => add(st.media)); };
  add(e.media); add(e.hurtMedia); addCs(e.introCutscene); addCs(e.victoryCutscene); addCs(e.loss.cutscene); addCs(e.loss.defeatCutscene);
  e.phases.forEach(p => { add(p.media); addCs(p.introCutscene); p.attacks.forEach(a => { add(a.media); addCs(a.cutscene); }); });
  e.triggers.forEach(t => addCs(t.cutscene));
  return [...out];
}
async function enemyInfo(e) {
  const where = G.wilds.filter(w => (w.encounters || []).some(x => x.enemy === e.id) || (w.boss && w.boss.enemy === e.id)).map(w => w.name + (w.boss && w.boss.enemy === e.id ? ' (boss)' : ''));
  const gal = enemyMediaIds(e);
  const v = await sheet({ title: e.name, html: `${screenMedia(e.media, 'smedia')}
    ${e.description ? `<p>${esc(e.description)}</p>` : ''}
    <div class="item"><div class="row sb"><span>Found in</span><b>${esc(where.join(', ') || 'Unknown')}</b></div>
    <div class="row sb" style="margin-top:6px"><span>Most active</span><b>${esc(activeLabel(e))}</b></div>
    <div class="row sb" style="margin-top:6px"><span>Defeated</span><b>${esc(num((S.kills || {})[e.id]))}×</b></div></div>
    <h3 style="margin-top:14px">Gallery</h3><div class="mgrid">${gal.map(id => `<button class="mcell" data-val="${esc(id)}">${thumbHTML(id)}</button>`).join('') || '<p class="muted small">Nothing yet.</p>'}</div>`,
    buttons: [{ label: 'Close', value: null }] });
  if (v) { await sheet({ title: e.name, html: screenMedia(v, 'smedia big'), buttons: [{ label: 'Back', value: 1 }] }); return enemyInfo(e); }
}
async function handbook() {
  const seen = G.enemies.filter(e => (S.encountered || {})[e.id]);
  const v = await sheet({ title: G.labels.handbook, html: `${screenMedia(G.screens.handbook, 'smedia')}
    <div class="item"><h3>${esc(G.terms.factors)}</h3>${G.factors.map(f => `<div class="row sb" style="margin-top:6px"><span>${esc(f.name)}</span><b>${esc(S.factors[f.id] ?? 0)}</b></div>`).join('') || '<p class="muted small">None.</p>'}</div>
    <div class="item"><h3>Progress</h3><div class="row sb" style="margin-top:6px"><span>Experience</span><b>${esc(S.exp)}</b></div>
      <div class="row sb" style="margin-top:6px"><span>${esc(G.terms.trophies)}</span><b>${esc((S.trophies || []).length)}</b></div></div>
    <div class="item"><h3>Skill tree</h3><p class="muted small" style="margin:4px 0 0">Coming in step 5.</p></div>
    <div class="item"><h3>Enemies</h3>${seen.map(e => `<button class="mbtn" style="margin-top:8px" data-val="${esc(e.id)}">${refThumb(stablePick(e.media), '<span class="th ph">⚔</span>')}<span>${esc(e.name)}</span></button>`).join('') || '<p class="muted small" style="margin:4px 0 0">None encountered yet.</p>'}</div>`,
    buttons: [{ label: 'Close', value: null }] });
  if (v) { const e = enemyById(v); if (e) { await enemyInfo(e); return handbook(); } }
}
async function pause() {
  if (isStory()) return storyPause();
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
    case 'playLevel': return playLevel(id);
    case 'goHub': return enterHub(id);
    case 'gate': {
      const h = G.hubs.find(x => x.id === S.hub), next = G.hubs[G.hubs.indexOf(h) + 1];
      if (!next || num(S.keys[h.id]) < num(h.keysNeeded)) return;
      if (!S.unlocked.includes(next.id)) S.unlocked.push(next.id);
      return enterHub(next.id);
    }
    case 'more': return moreMenu(id);
    // editor
    // ---- navigation ----
    case 'nav': return openSection(b.dataset.p);
    case 'back': return back();
    case 'go': {
      const p = b.dataset.p, sub = b.dataset.sub;
      if (sections().some(x => x[0] === p)) { nav = [{ p, sub }]; syncNav(); renderEditor(); return window.scrollTo(0, 0); }
      return go({ p, id: id, sub });
    }
    case 'sub': route().sub = b.dataset.sub; renderEditor(); return window.scrollTo(0, 0);
    case 'search': return openSearch();
    case 'newCsAt': {
      // Name the new scene after what it belongs to, e.g. "Wolf · intro" or the event's name.
      const owner = getPath(G, path.split('.').slice(0, 2).join('.')), field = path.split('.').pop();
      const suffix = { introCutscene: 'intro', victoryCutscene: 'victory', defeatCutscene: 'defeat', openingCutscene: 'opening' }[field] || (path.endsWith('loss.cutscene') ? 'loss' : '');
      const base = path === 'openingCutscene' ? 'Opening' : owner && owner.name ? owner.name : '';
      const c = newCutscene(base ? base + (suffix && base !== 'Opening' ? ' · ' + suffix : '') : undefined);
      setPath(G, path, c.id); scheduleSave(); return go({ p: 'scene', id: c.id });
    }
    case 'addEvent': { const ev = tpl('event'); ev.where = b.dataset.where; ev.name = `Event ${G.events.length + 1}`; G.events.push(ev); scheduleSave(); return rerender(); }
    case 'newHub': {
      const nm = (await askText(`Name your ${T().hub.toLowerCase()}`, `${T().hub} ${G.hubs.length + 1}`) || '').trim(); if (!nm) return;
      const h = hubTpl(nm); G.hubs.push(h); scheduleSave(); return go({ p: 'hub', id: h.id, sub: 'setup' }); }
    case 'delHub': {
      const h = G.hubs.find(x => x.id === id); if (!h) return;
      if (!(await ask(`Delete “${h.name}”?`, `Its ${h.levels.length} ${T().level.toLowerCase()}(s) go with it.`, 'Delete', 'danger'))) return;
      G.hubs = G.hubs.filter(x => x.id !== id); scheduleSave(); return back();
    }
    case 'newLevel': {
      const list = getPath(G, path);
      const nm = (await askText(`Name your ${T().level.toLowerCase()}`, `${T().level} ${list.length + 1}`) || '').trim(); if (!nm) return;
      const l = levelTpl(nm); list.push(l); scheduleSave(); return go({ p: 'level', id: l.id }); }
    case 'dupLevel': { const loc = levelLoc(id); const c = reId(clone(loc.level)); c.name += ' copy'; loc.hub.levels.splice(loc.li + 1, 0, c); scheduleSave(); toast('Duplicated — you’re now editing the copy'); return replaceRoute({ p: 'level', id: c.id }); }
    case 'delLevel': {
      const loc = levelLoc(id); if (!loc) return;
      if (!(await ask(`Delete “${loc.level.name}”?`, '', 'Delete', 'danger'))) return;
      loc.hub.levels.splice(loc.li, 1); scheduleSave(); return back();
    }
    case 'previewSteps': return previewSteps(getPath(G, path));
    case 'newWild': { const w = tpl('wild'); w.encounters = []; w.boss = { enemy: '', chance: 15, prompt: '', repeat: false, conds: grp() }; G.wilds.push(w); scheduleSave(); return go({ p: 'place', id: w.id }); }
    case 'delWild': {
      const w = G.wilds.find(x => x.id === id); if (!w) return;
      if (!(await ask(`Delete “${w.name}”?`, 'Its enemy list, boss and events go with it.', 'Delete', 'danger'))) return;
      G.wilds = G.wilds.filter(x => x.id !== id); G.events = G.events.filter(e => e.where !== 'wild:' + id); scheduleSave(); return back();
    }
    case 'newEnemyAt': { const e = tpl('enemy'); G.enemies.push(e); getPath(G, path).push({ id: uid(), enemy: e.id, weight: 1, conds: grp() }); scheduleSave(); return go({ p: 'enemy', id: e.id }); }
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
    case 'addSamples': return guarded(addSamples);
    case 'mfolder': mediaFolder = id || ''; mSel = null; window.scrollTo(0, 0); return rerender();
    case 'newFolder': { const n = await askText('New folder', ''); if (!n) return; G.folders.push({ id: uid(), name: n, parent: mediaFolder }); scheduleSave(); return rerender(); }
    case 'renFolder': { const f = folderById(mediaFolder); const n = await askText('Rename folder', f.name); if (!n) return; f.name = n; scheduleSave(); return rerender(); }
    case 'moveFolder': {
      const f = folderById(mediaFolder); const to = await chooseFolder(`Move “${f.name}” into…`, folderTree(f.id));
      if (to === null) return; f.parent = to; scheduleSave(); return rerender();
    }
    case 'delFolder': {
      const f = folderById(mediaFolder);
      const used = JSON.stringify(G).includes('folder:' + f.id);
      if (!(await ask(`Delete folder “${f.name}”?`, `Its files and subfolders move up a level, nothing is deleted.${used ? ' Some things pick randomly from this folder; they will show nothing.' : ''}`, 'Delete folder', 'danger'))) return;
      const up = f.parent || '';
      G.folders.forEach(x => { if ((x.parent || '') === f.id) x.parent = up; });
      await moveMedia(mediaInFolder(f.id, null, false).map(m => m.id), up);
      G.folders = G.folders.filter(x => x.id !== f.id); mediaFolder = up; scheduleSave(); return rerender();
    }
    case 'mselStart': mSel = new Set(); return rerender();
    case 'mselCancel': mSel = null; return rerender();
    case 'msel': if (mSel.has(id)) mSel.delete(id); else mSel.add(id); return rerender();
    case 'mselAll': mediaInFolder(mediaFolder, null, false).forEach(m => mSel.add(m.id)); return rerender();
    case 'mselMove': { const f = await chooseFolder(`Move ${mSel.size} file${mSel.size === 1 ? '' : 's'} to…`); if (f === null) return; await moveMedia([...mSel], f); mSel = null; return rerender(); }
    case 'mselDel': {
      const used = [...mSel].some(mediaInUse);
      if (!(await ask(`Delete ${mSel.size} file${mSel.size === 1 ? '' : 's'}?`, used ? 'Some are used in this game; those places will show nothing.' : 'They will be removed from the app.', 'Delete', 'danger'))) return;
      await deleteMedia([...mSel]); mSel = null; return rerender();
    }
    case 'newCs': { const c = newCutscene(); return go({ p: 'scene', id: c.id }); }
    case 'newCsFor': { const ev = G.events[i]; const c = newCutscene(ev.name); ev.cutscene = c.id; return go({ p: 'scene', id: c.id }); }
    case 'openCs': return go({ p: 'scene', id });
    case 'closeCs': return back();
    case 'addStep': { const list = getPath(G, path); list.push(stepTpl(b.dataset.t, findCs(editCs) || { steps: list })); scheduleSave(); return rerender(); }
    case 'insStep': return insertStep(path, i);
    case 'dupCs': { const c = reId(clone(findCs(editCs))); c.name += ' copy'; G.cutscenes.push(c); scheduleSave(); toast('Duplicated — you’re now editing the copy'); return replaceRoute({ p: 'scene', id: c.id }); }
    case 'delCs': {
      const c = findCs(editCs);
      if (!(await ask(`Delete "${c.name}"?`, 'Events using it will stop playing anything.', 'Delete', 'danger'))) return;
      G.cutscenes = G.cutscenes.filter(x => x.id !== c.id); scheduleSave(); return nav.length > 1 ? back() : openSection('scenes');
    }
    case 'preview': return preview(id);
    case 'newEnemy': { const e = tpl('enemy'); G.enemies.push(e); scheduleSave(); return go({ p: 'enemy', id: e.id }); }
    case 'openEnemy': return go({ p: 'enemy', id });
    case 'closeEnemy': return back();
    case 'dupEnemy': { const e = reId(clone(G.enemies.find(x => x.id === editEnemy))); e.name += ' copy'; G.enemies.push(e); scheduleSave(); toast('Duplicated — you’re now editing the copy'); return replaceRoute({ p: 'enemy', id: e.id, sub: route().sub }); }
    case 'delEnemy': {
      const e = G.enemies.find(x => x.id === editEnemy);
      if (!(await ask(`Delete "${e.name}"?`, 'Wild locations using it will stop spawning it.', 'Delete', 'danger'))) return;
      G.enemies = G.enemies.filter(x => x.id !== e.id); scheduleSave(); return nav.length > 1 ? back() : openSection('enemies');
    }
    case 'testBattle': return testBattle(id);
    case 'addAttack': {
      const v = await sheet({ title: 'New attack', html: `<button class="mbtn" data-val="__blank"><span class="th ph">＋</span><span><b>Blank attack</b></span></button>
        <h3 style="margin-top:14px">From a template</h3>${G.attackTemplates.map(t => `<button class="mbtn tplbtn" data-val="${esc(t.id)}"><span class="th ph">☆</span><span><b>${esc(t.name)}</b><br><span class="muted small">${esc(t.desc || tplSummary(t.attack))}</span></span></button>`).join('') || '<p class="muted">No templates yet. Save one with “☆ Save as template” on any attack.</p>'}`,
        buttons: [{ label: 'Cancel', value: null }] });
      if (!v) return;
      const t = G.attackTemplates.find(x => x.id === v);
      const atk = t ? reId(clone(t.attack)) : attackTpl('New attack');
      if (t) { atk.factors = (atk.factors || []).filter(fid => G.factors.some(f => f.id === fid)); if (String(atk.type) === '2' && !atk.factors.length && G.factors[0]) atk.factors = [G.factors[0].id]; }
      getPath(G, path).push(atk); scheduleSave(); toast(t ? `Added “${atk.name}” from template` : 'Added a blank attack'); return rerender();
    }
    case 'saveAtkTpl': {
      const a = getPath(G, path); if (!a) return;
      const n = await askText('Template name', a.name); if (!n) return;
      const copy = reId(clone(a)); copy.name = a.name;
      G.attackTemplates.push({ id: uid(), name: n, desc: '', attack: copy }); scheduleSave();
      return toast(`Saved “${n}” as a template`);
    }
    case 'restoreTpls': { for (const t of starterTemplates(G)) if (!G.attackTemplates.some(x => x.name === t.name)) G.attackTemplates.push(t); scheduleSave(); return rerender(); }
    case 'newItem': { const it = normItem({ id: uid(), name: `New ${catName(b.dataset.cat).toLowerCase().replace(/s$/, '')}`, cat: b.dataset.cat }); G.items.push(it); scheduleSave(); return go({ p: 'item', id: it.id }); }
    case 'openItem': return go({ p: 'item', id });
    case 'closeItem': return back();
    case 'dupItem': { const it = reId(clone(itemById(editItem))); it.name += ' copy'; G.items.push(it); scheduleSave(); toast('Duplicated — you’re now editing the copy'); return replaceRoute({ p: 'item', id: it.id }); }
    case 'delItem': {
      const it = itemById(editItem);
      if (!(await ask(`Delete "${it.name}"?`, 'Shops, recipes, drops and effects using it will skip it.', 'Delete', 'danger'))) return;
      G.items = G.items.filter(x => x.id !== it.id); scheduleSave(); return nav.length > 1 ? back() : openSection('items');
    }
    case 'toggleTag': { const arr = getPath(G, path); const k = arr.indexOf(id); if (k >= 0) arr.splice(k, 1); else arr.push(id); scheduleSave(); return rerender(); }
    case 'bact': if (BATTLE && BATTLE.onAct) { const f = BATTLE.onAct; BATTLE.onAct = null; f(b.dataset.v); } return;
    case 'bdebug': if (BATTLE && BATTLE.debug) return BATTLE.debug(); return;
    case 'btoggle': { battleUiHidden = !battleUiHidden; const sc = document.getElementById('bscreen'); if (sc) sc.classList.toggle('hideui', battleUiHidden); return; }
    case 'bstage': if (battleUiHidden) return; // fall through to advance the message
    case 'bnext': if (BATTLE && BATTLE.onNext) { const f = BATTLE.onNext; BATTLE.onNext = null; f(); } return;
    case 'reduce': return guarded(reduceFactors);
    // play
    case 'pv': return renderPlay(b.dataset.v || undefined);
    case 'goWild': return guarded(() => explore(id));
    case 'goTown': return guarded(goTown);
    case 'leaveTown': return guarded(async () => { await passHours(1); await arriveHome(); });
    case 'rest': return guarded(rest);
    case 'backpack': return guarded(backpack);
    case 'shop': return guarded(shopScreen);
    case 'workshop': return guarded(workshopScreen);
    case 'handbook': return handbook();
    case 'sleep': return guarded(() => sleep(false));
    case 'pause': return pause();
  }
});

// Offline support + updates: always check for a new version when the app opens or comes back to the front,
// and offer a reload as soon as one has downloaded.
try {
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
    let shown = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || shown) return; shown = true;
      const b = document.createElement('button');
      b.className = 'toast'; b.style.cursor = 'pointer';
      b.textContent = 'A new version is ready — tap to update';
      b.onclick = async () => { if (saveTimer) await flushSave(); if (S && !S.preview) await saveRun(); location.reload(); };
      document.body.appendChild(b);
    });
  }
} catch (e) {}
showLauncher();
}
