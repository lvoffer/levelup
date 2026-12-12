'use strict';
/* =========================================================
   LEVEL UP – et RPG hvor dit liv er spillet
   Al data gemmes lokalt på telefonen (IndexedDB). Ingen server.
   ========================================================= */

const APP_VERSION = '1.0.0';

/* ---------------- Små hjælpere ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad = (n) => String(n).padStart(2, '0');

let dayOffset = 0; // kun til test (window.__LU.skipDays)
const now = () => { const d = new Date(); if (dayOffset) d.setDate(d.getDate() + dayOffset); return d; };
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => keyOf(now());
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
const DAYS = ['søndag', 'mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
function prettyDay(k) {
  const t = todayKey();
  if (k === t) return 'I dag';
  if (k === addDays(t, -1)) return 'I går';
  const d = parseKey(k);
  return DAYS[d.getDay()][0].toUpperCase() + DAYS[d.getDay()].slice(1);
}
const dateLong = (k) => { const d = parseKey(k); return `${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const goldStr = (g) => String(Math.trunc(g));
const signed = (n) => (n > 0 ? '+' : '') + n;

/* ---------------- Spil-konstanter ---------------- */
const STATS = {
  work: { name: 'Arbejde', icon: '💼', color: '#ffb347' },
  body: { name: 'Krop', icon: '💪', color: '#ff6b6b' },
  looks: { name: 'Hud & looks', icon: '✨', color: '#4ecdc4' },
  mind: { name: 'Mind', icon: '🧠', color: '#a78bfa' },
};
const STAT_ORDER = ['work', 'body', 'looks', 'mind'];
const TITLES = [
  [1, 'Rookie setter'], [3, 'Setter'], [5, 'Top setter'], [8, 'Junior closer'],
  [11, 'Closer'], [15, 'Elite closer'], [20, 'Sales legend'], [30, 'Den sultne konge'],
];
const titleFor = (lvl) => TITLES.filter((t) => lvl >= t[0]).pop()[1];
const nextTitle = (lvl) => TITLES.find((t) => t[0] > lvl);
const BOSS_BONUS = 250;
const DEATH_PENALTY = 150;
const MAX_HP = 100;
const BACK_DAYS = 30; // hvor langt tilbage man kan rette

// XP-kurve: level n -> n+1 kræver base + step*(n-1)
function levelInfo(xp, base, step) {
  let level = 1, need = base, rest = Math.max(0, Math.floor(xp));
  while (rest >= need) { rest -= need; level++; need = base + step * (level - 1); }
  return { level, into: rest, need };
}
const heroLevel = (xp) => levelInfo(xp, 150, 75);
const statLevel = (xp) => levelInfo(xp, 100, 50);

/* ---------------- Standard-data ---------------- */
function defaultState() {
  const t = todayKey();
  const q = (id, stat, name, xp) => ({ id, stat, name, xp, created: t, deleted: null });
  const b = (name, questId, target, color) => ({ id: uid(), name, questId, target, color, created: t, defeated: null });
  const r = (icon, name, cost) => ({ id: uid(), icon, name, cost });
  return {
    v: 1, name: 'Helten', startDate: t, lastSettled: addDays(t, -1),
    xp: 0, hp: MAX_HP, gold: 0, deaths: 0, everBought: false, lastBackup: null,
    quests: [
      q('dials', 'work', '300 dials / fuld arbejdsdag', 30),
      q('jobsoeg', 'work', 'Søg 1 ny rolle', 15),
      q('closing', 'work', '30 min closing-træning', 20),
      q('traening', 'body', 'Træning', 25),
      q('seng', 'body', 'I seng før 01:00', 20),
      q('koffein', 'body', 'Ingen koffein efter kl. 15', 10),
      q('spis', 'body', 'Spis ordentligt', 10),
      q('acnatac', 'looks', 'Acnatac om aftenen', 15),
      q('ansigt', 'looks', 'Vask ansigt + solcreme', 10),
      q('haar', 'looks', 'Style håret', 5),
      q('journal', 'mind', 'Journal', 15),
      q('laes', 'mind', 'Læs 10 sider', 10),
      q('boen', 'mind', 'Bøn', 10),
      q('scroll', 'mind', 'Under 1 time scrolling', 15),
    ],
    log: {},      // { 'YYYY-MM-DD': { questId: tildelt XP } }
    settled: {},  // { 'YYYY-MM-DD': { delta, pct, done, count } }
    rewards: [r('📺', '1 afsnit serie', 30), r('🍔', 'Cheat meal', 100), r('🍻', 'Byaften', 150)],
    purchases: [],
    bosses: [
      b('Den rene hud', 'acnatac', 84, '#4ecdc4'),
      b('$10k-dragen', 'dials', 200, '#ffb347'),
      b('Closer-porten', 'closing', 50, '#ff6b6b'),
      b('Søvnens herre', 'seng', 60, '#6c7bff'),
      b('Jobjægeren', 'jobsoeg', 30, '#a78bfa'),
      b('Stålkroppen', 'traening', 100, '#9aa5b1'),
    ],
    achievements: {},
    settings: { sound: true, haptics: true, reminder: true, reminderQuest: 'acnatac' },
  };
}

function normalize(s) {
  const d = defaultState();
  const o = { ...d, ...s };
  o.settings = { ...d.settings, ...(s.settings || {}) };
  for (const k of ['quests', 'rewards', 'purchases', 'bosses']) if (!Array.isArray(o[k])) o[k] = d[k];
  for (const k of ['log', 'settled', 'achievements']) if (!o[k] || typeof o[k] !== 'object') o[k] = {};
  for (const k of ['xp', 'gold', 'deaths']) if (!Number.isFinite(o[k])) o[k] = 0;
  o.hp = Number.isFinite(o.hp) ? clamp(o.hp, 1, MAX_HP) : MAX_HP;
  if (!/^\d{4}-\d\d-\d\d$/.test(o.startDate)) o.startDate = todayKey();
  if (!/^\d{4}-\d\d-\d\d$/.test(o.lastSettled)) o.lastSettled = addDays(todayKey(), -1);
  return o;
}

/* ---------------- Lagring (IndexedDB + backup i localStorage) ---------------- */
let dbPromise = null;
function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('levelup', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbGet(key) {
  try {
    dbPromise = dbPromise || openDb();
    const db = await dbPromise;
    return await new Promise((res, rej) => {
      const rq = db.transaction('kv', 'readonly').objectStore('kv').get(key);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
  } catch (e) {
    const v = localStorage.getItem('lu_' + key);
    return v ? JSON.parse(v) : undefined;
  }
}
async function dbSet(key, val) {
  try {
    dbPromise = dbPromise || openDb();
    const db = await dbPromise;
    await new Promise((res, rej) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = res;
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) {
    try { localStorage.setItem('lu_' + key, JSON.stringify(val)); } catch (_) { /* fuld */ }
  }
}
const save = () => dbSet('state', JSON.parse(JSON.stringify(S)));

/* ---------------- Tilstand ---------------- */
let S = null;
let tab = 'quests';
let viewDate = null;
let lastToday = null;
const editMode = { quests: false, shop: false };

/* ---------------- Beregninger ---------------- */
const activeOn = (q, d) => q.created <= d && (!q.deleted || q.deleted > d);
const questMap = () => Object.fromEntries(S.quests.map((q) => [q.id, q]));
const isDone = (d, id) => S.log[d] != null && S.log[d][id] != null;
const minDate = () => { const m = addDays(todayKey(), -BACK_DAYS); return m > S.startDate ? m : S.startDate; };

function dayStats(d) {
  const qs = S.quests.filter((q) => activeOn(q, d));
  const log = S.log[d] || {};
  let total = 0, earned = 0, done = 0;
  for (const q of qs) {
    total += q.xp;
    if (log[q.id] != null) { earned += log[q.id]; done++; }
  }
  return { qs, total, earned, done, count: qs.length, pct: total ? earned / total : 0, perfect: qs.length > 0 && done === qs.length };
}
function hpDeltaFor(st) {
  if (st.done === 0) return -25;
  if (st.perfect) return 10;
  if (st.pct >= 0.75) return 5;
  if (st.pct < 0.4) return -15;
  return 0;
}
function statXpAll() {
  const qm = questMap();
  const out = { work: 0, body: 0, looks: 0, mind: 0 };
  for (const d in S.log) for (const id in S.log[d]) { const q = qm[id]; if (q && out[q.stat] != null) out[q.stat] += S.log[d][id]; }
  return out;
}
function streakOf(id) {
  const t = todayKey();
  let d = isDone(t, id) ? t : addDays(t, -1);
  let n = 0;
  while (isDone(d, id)) { n++; d = addDays(d, -1); }
  return n;
}
function bestStreakOverall() {
  const t = todayKey();
  let best = 0;
  const cur = {};
  for (let d = S.startDate; d <= t; d = addDays(d, 1)) {
    const l = S.log[d] || {};
    for (const q of S.quests) {
      cur[q.id] = l[q.id] != null ? (cur[q.id] || 0) + 1 : 0;
      if (cur[q.id] > best) best = cur[q.id];
    }
  }
  return best;
}
function bossDamage(b) {
  let n = 0;
  for (const d in S.log) if (d >= b.created && S.log[d][b.questId] != null) n++;
  return n;
}

/* ---------------- Achievements ---------------- */
const ACH = [
  { id: 'first', icon: '👣', name: 'Første skridt', desc: 'Fuldfør din første quest', test: () => Object.keys(S.log).length > 0 },
  { id: 'perfect', icon: '⭐', name: 'Fejlfri dag', desc: 'Fuldfør alle quests på én dag', test: () => Object.keys(S.log).some((d) => dayStats(d).perfect) },
  { id: 'streak7', icon: '🔥', name: 'Uge-kriger', desc: '7 dages streak på en quest', test: () => bestStreakOverall() >= 7 },
  { id: 'streak30', icon: '☄️', name: 'Ustoppelig', desc: '30 dages streak på en quest', test: () => bestStreakOverall() >= 30 },
  { id: 'lv5', icon: '🥉', name: 'Level 5', desc: 'Nå level 5', test: () => heroLevel(S.xp).level >= 5 },
  { id: 'lv10', icon: '🥈', name: 'Level 10', desc: 'Nå level 10', test: () => heroLevel(S.xp).level >= 10 },
  { id: 'lv20', icon: '🥇', name: 'Level 20', desc: 'Nå level 20', test: () => heroLevel(S.xp).level >= 20 },
  { id: 'lv30', icon: '👑', name: 'Den sultne konge', desc: 'Nå level 30', test: () => heroLevel(S.xp).level >= 30 },
  { id: 'buy', icon: '🛒', name: 'Forkæl dig selv', desc: 'Køb din første belønning', test: () => S.everBought },
  { id: 'risen', icon: '👻', name: 'Genopstanden', desc: 'Dø og kom tilbage', test: () => S.deaths > 0 },
  { id: 'boss', icon: '⚔️', name: 'Bossdræber', desc: 'Besejr din første boss', test: () => S.bosses.some((b) => b.defeated) },
  { id: 'allround', icon: '💎', name: 'Allrounder', desc: 'Alle 4 stats på level 5', test: () => { const sx = statXpAll(); return STAT_ORDER.every((k) => statLevel(sx[k]).level >= 5); } },
];
function checkAchievements() {
  for (const a of ACH) {
    if (S.achievements[a.id]) continue;
    let ok = false;
    try { ok = a.test(); } catch (e) { ok = false; }
    if (ok) {
      S.achievements[a.id] = todayKey();
      toast(`🏆 Achievement: ${a.name}`, 'ach');
      sfx('ach');
    }
  }
}

/* ---------------- Spil-handlinger ---------------- */
const snap = () => {
  const sx = statXpAll();
  return { lv: heroLevel(S.xp).level, stats: Object.fromEntries(STAT_ORDER.map((k) => [k, statLevel(sx[k]).level])) };
};

// Kaldes efter enhver ændring: bosser, level-ups, achievements, gem, tegn.
function commit(before) {
  checkBosses();
  const lv = heroLevel(S.xp).level;
  if (before && lv > before.lv) {
    queueOverlay({ type: 'levelup', level: lv, newTitle: titleFor(lv) !== titleFor(before.lv) ? titleFor(lv) : null });
  }
  if (before) {
    const sx = statXpAll();
    for (const k of STAT_ORDER) {
      const l = statLevel(sx[k]).level;
      if (l > before.stats[k]) toast(`${STATS[k].icon} ${STATS[k].name} nåede level ${l}!`);
    }
  }
  checkAchievements();
  save();
  render();
}

// Returnerer true hvis helten døde
function changeHp(delta) {
  if (!delta) return false;
  S.hp = Math.min(MAX_HP, S.hp + delta);
  if (delta < 0) hurtFx();
  if (S.hp <= 0) {
    S.deaths++;
    S.xp = Math.max(0, S.xp - DEATH_PENALTY);
    S.hp = MAX_HP;
    return true;
  }
  return false;
}

function toggleQuest(id, d, x, y) {
  const q = S.quests.find((qq) => qq.id === id);
  if (!q || d > todayKey() || d < minDate()) return;
  const before = snap();
  S.log[d] = S.log[d] || {};
  const log = S.log[d];
  if (log[id] != null) {
    const a = log[id];
    delete log[id];
    if (!Object.keys(log).length) delete S.log[d];
    S.xp = Math.max(0, S.xp - a);
    S.gold -= a / 2;
    floatText(x, y, `−${a} XP`, 'neg');
    sfx('undo');
  } else {
    const a = q.xp;
    log[id] = a;
    S.xp += a;
    S.gold += a / 2;
    floatText(x, y, `+${a} XP`);
    floatText(x + 34, y + 26, `+${a / 2}🪙`, 'gold small');
    const st = dayStats(d);
    if (st.perfect) { sfx('perfect'); toast(d === todayKey() ? '⭐ PERFEKT DAG! +10 HP ved midnat' : '⭐ Perfekt dag!'); }
    else sfx('check');
  }
  haptic();
  if (S.settled[d]) resettle(d);
  commit(before);
}

// Når man retter en dag, der allerede er gjort op, justeres HP med forskellen
function resettle(d) {
  const st = dayStats(d);
  const nd = hpDeltaFor(st);
  const old = S.settled[d].delta;
  S.settled[d] = { delta: nd, pct: st.pct, done: st.done, count: st.count };
  const diff = nd - old;
  if (diff) {
    toast(`❤️ HP for ${prettyDay(d).toLowerCase()} justeret ${signed(diff)}`);
    if (changeHp(diff)) queueOverlay({ type: 'death' });
  }
}

// Midnatsopgørelse: gør alle afsluttede dage op
function settleDays() {
  const t = todayKey();
  const reports = [];
  let died = 0;
  let d = addDays(S.lastSettled, 1);
  let guard = 0;
  while (d < t && guard++ < 4000) {
    if (d >= S.startDate) {
      const st = dayStats(d);
      const delta = hpDeltaFor(st);
      S.settled[d] = { delta, pct: st.pct, done: st.done, count: st.count };
      const hpBefore = S.hp;
      const dead = changeHp(delta);
      if (dead) died++;
      reports.push({ d, delta, pct: st.pct, done: st.done, count: st.count, perfect: st.perfect, dead, hpBefore });
    }
    S.lastSettled = d;
    d = addDays(d, 1);
  }
  if (reports.length) {
    queueOverlay({ type: 'report', reports, hp: S.hp });
    for (let i = 0; i < died; i++) queueOverlay({ type: 'death' });
  }
  return reports.length;
}

function checkBosses() {
  for (const b of S.bosses) {
    if (b.defeated) continue;
    if (bossDamage(b) >= b.target) {
      b.defeated = todayKey();
      S.xp += BOSS_BONUS;
      S.gold += BOSS_BONUS / 2;
      queueOverlay({ type: 'boss', id: b.id });
    }
  }
}

function buy(id, x, y) {
  const r = S.rewards.find((rr) => rr.id === id);
  if (!r) return;
  if (S.gold < r.cost) {
    toast(`Du mangler ${Math.ceil(r.cost - S.gold)} guld`);
    sfx('nope'); haptic();
    return;
  }
  const before = snap();
  S.gold -= r.cost;
  S.everBought = true;
  S.purchases.unshift({ id: uid(), name: r.name, icon: r.icon, cost: r.cost, at: Date.now() });
  S.purchases = S.purchases.slice(0, 50);
  floatText(x, y, `−${r.cost}🪙`, 'gold');
  toast(`${r.icon} ${r.name} – nyd det!`);
  sfx('coin'); haptic();
  commit(before);
}
function undoPurchase(pid) {
  const i = S.purchases.findIndex((p) => p.id === pid);
  if (i < 0) return;
  const p = S.purchases[i];
  S.gold += p.cost;
  S.purchases.splice(i, 1);
  toast(`↩️ Fortrudt – ${p.cost} guld retur`);
  sfx('undo'); haptic();
  commit(null);
}

/* ---------------- Lyd (8-bit, genereret i koden) ---------------- */
let AC = null;
function audio() {
  if (!AC) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    AC = new C();
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, start, dur, type = 'square', vol = 0.07, slideTo = null) {
  const a = AC;
  const t0 = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}
const SFX = {
  check: () => { tone(660, 0, 0.07); tone(990, 0.06, 0.12); },
  perfect: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.07, 0.14)),
  undo: () => tone(500, 0, 0.14, 'square', 0.05, 180),
  coin: () => { tone(988, 0, 0.08); tone(1319, 0.08, 0.3); },
  nope: () => { tone(160, 0, 0.12, 'square', 0.06); tone(120, 0.12, 0.18, 'square', 0.06); },
  levelup: () => [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, i === 6 ? 0.5 : 0.12)),
  boss: () => { [262, 330, 392, 523].forEach((f, i) => tone(f, i * 0.12, 0.14, 'square', 0.08)); [523, 659, 784, 1047].forEach((f) => tone(f, 0.55, 0.7, 'triangle', 0.06)); },
  death: () => [392, 370, 349, 330, 262, 196].forEach((f, i) => tone(f, i * 0.22, 0.32, 'triangle', 0.12)),
  hurt: () => { tone(220, 0, 0.25, 'sawtooth', 0.07, 70); },
  ach: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.12, 'square', 0.05)),
  report: () => { tone(330, 0, 0.12, 'triangle', 0.08); tone(440, 0.12, 0.2, 'triangle', 0.08); },
};
function sfx(name) {
  if (!S || !S.settings.sound) return;
  try { if (audio() && SFX[name]) SFX[name](); } catch (e) { /* ingen lyd */ }
}

/* ---------------- Haptik ---------------- */
// Android: vibrate(). iPhone (iOS 18+): et skjult "switch"-felt giver et lille tap i Safari.
function haptic() {
  if (!S || !S.settings.haptics) return;
  try {
    if (navigator.vibrate) { navigator.vibrate(12); return; }
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch (e) { /* ikke understøttet */ }
}

/* ---------------- Pixel-sprites ---------------- */
const HERO = [
  '.....yYhYYy.....',
  '...yYhYYYhYYy...',
  '..yYYyYhYyYYYy..',
  '..YhYYYYYYYhYY..',
  '.yYYSSSSSSSSYYy.',
  '.YYSSSSSSSSSSYY.',
  '..YSSESSSSESSY..',
  '..ySSESSSSESSy..',
  '...SSSSssSSSS...',
  '...sSMSSSSMSs...',
  '....sSMMMMSs....',
  '...KKKssssKKK...',
  '..KKKKKDDKKKKK..',
  '.KKkKKKDDKKKkKK.',
  '.KKkKKKKKKKKkKK.',
  '.KKkKKkkkkKKkKK.',
  '.SSkKKkkkkKKkSS.',
  '.SS.KKKKKKKK.SS.',
  '....PPPPPPPP....',
  '....PPP..PPP....',
  '....PPP..PPP....',
  '...BBBB..BBBB...',
];
const HERO_PAL = {
  Y: '#f6d55c', y: '#c8962c', h: '#fff1a6', S: '#f5c8a0', s: '#d99c74', E: '#1b1b2f', M: '#b5543c',
  K: '#1a1a20', k: '#3c3c4c', D: '#e8e8e8', P: '#2c3e66', B: '#f1f1f1',
};
const MONSTER = [
  '..H........H..',
  '..HH......HH..',
  '...RRRRRRRR...',
  '..RRRRRRRRRR..',
  '.RRWWRRRRWWRR.',
  '.RRWERRRRWERR.',
  'RRRRRRRRRRRRRR',
  'RrRRMMMMMMRRrR',
  'RrRMTMTTMTMRrR',
  '.rRRMMMMMMRRr.',
  '..rrRRRRRRrr..',
  '..rr..rr..rr..',
];
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => clamp(Math.round(v * f), 0, 255));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
};
const grey = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const l = Math.round(((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11);
  const v = Math.round(40 + l * 0.45);
  return '#' + [v, v, v].map((x) => x.toString(16).padStart(2, '0')).join('');
};
function drawSprite(canvas, map, pal, isGrey) {
  canvas.width = map[0].length;
  canvas.height = map.length;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  map.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const c = pal[ch];
      if (!c) return;
      ctx.fillStyle = isGrey ? grey(c) : c;
      ctx.fillRect(x, y, 1, 1);
    });
  });
}
function paintSprites(root) {
  root.querySelectorAll('canvas[data-sprite]').forEach((c) => {
    const g = c.dataset.grey === '1';
    if (c.dataset.sprite === 'hero') drawSprite(c, HERO, HERO_PAL, g);
    else {
      const col = c.dataset.color || '#ff6b6b';
      drawSprite(c, MONSTER, { H: '#efe6d2', R: col, r: shade(col, 0.65), W: '#ffffff', E: '#111111', M: '#2b0a12', T: '#ffffff' }, g);
    }
  });
}

/* ---------------- Effekter ---------------- */
function floatText(x, y, text, cls = '') {
  if (x == null || (x === 0 && y === 0)) { x = innerWidth / 2; y = innerHeight / 2; }
  const el = document.createElement('div');
  el.className = 'float ' + cls;
  el.textContent = text;
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}
function toast(text, cls = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + cls;
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2900);
}
function hurtFx() {
  const app = $('#app');
  app.classList.remove('shake');
  void app.offsetWidth;
  app.classList.add('shake');
  setTimeout(() => app.classList.remove('shake'), 600);
  sfx('hurt');
}

/* ---------------- Overlays (LEVEL UP, BOSS, DØD, opgørelse) ---------------- */
const overlayQ = [];
let overlayOpen = false;
function queueOverlay(o) {
  overlayQ.push(o);
  if (!overlayOpen) nextOverlay();
}
function nextOverlay() {
  const el = $('#overlay');
  const o = overlayQ.shift();
  if (!o) { overlayOpen = false; el.className = ''; el.innerHTML = ''; return; }
  overlayOpen = true;
  el.className = 'show ' + o.type;
  el.innerHTML = overlayHtml(o);
  paintSprites(el);
  const sound = { levelup: 'levelup', boss: 'boss', death: 'death', report: 'report' }[o.type];
  if (sound) sfx(sound);
  if (o.type === 'report' && o.reports.some((r) => r.delta < 0)) {
    const box = $('.ov-box', el);
    box.classList.add('shake');
    sfx('hurt');
  }
  haptic();
}
function overlayHtml(o) {
  switch (o.type) {
    case 'levelup':
      return `<div class="ov-box">
        <div class="stars">${'<i>✦</i>'.repeat(12)}</div>
        <div class="ov-title">LEVEL UP!</div>
        <canvas class="sprite ovhero jump" data-sprite="hero"></canvas>
        <div class="ov-big">Level ${o.level}</div>
        ${o.newTitle ? `<div class="ov-sub">Ny titel låst op:<br><b class="gold">${esc(o.newTitle)}</b></div>` : `<div class="ov-sub">${esc(titleFor(o.level))}</div>`}
        <button class="btn gold wide" data-action="ov-close">Fortsæt ▶</button></div>`;
    case 'boss': {
      const b = S.bosses.find((bb) => bb.id === o.id) || { name: 'Boss', color: '#ff6b6b' };
      return `<div class="ov-box">
        <div class="stars">${'<i>✦</i>'.repeat(12)}</div>
        <div class="ov-title">BOSS<br>BESEJRET!</div>
        <canvas class="sprite ovmonster defeated" data-sprite="monster" data-color="${esc(b.color)}" data-grey="1"></canvas>
        <div class="ov-big">${esc(b.name)}</div>
        <div class="ov-sub">+${BOSS_BONUS} XP · +${BOSS_BONUS / 2} 🪙</div>
        <button class="btn gold wide" data-action="ov-close">Sejr! ▶</button></div>`;
    }
    case 'death':
      return `<div class="ov-box">
        <div class="ov-title">DU DØDE</div>
        <canvas class="sprite ovhero fallen" data-sprite="hero" data-grey="1"></canvas>
        <div class="ov-sub">Dit HP ramte 0.<br><b class="neg">−${DEATH_PENALTY} XP</b></div>
        <div class="ov-sub dim">…men en ægte helt giver aldrig op.<br>Du genopstår med ${MAX_HP} HP.</div>
        <button class="btn danger wide" data-action="ov-close">Genopstå ▶</button></div>`;
    case 'report': {
      const rows = o.reports.slice(-7).map((r) => `
        <div class="rep-row">
          <span>${esc(prettyDay(r.d))}<small>${r.done}/${r.count} quests · ${Math.round(r.pct * 100)}%</small></span>
          <b class="${r.delta < 0 ? 'neg' : r.delta > 0 ? 'pos' : ''}">${r.perfect ? '⭐ ' : ''}${signed(r.delta)} HP</b>
        </div>`).join('');
      const more = o.reports.length > 7 ? `<div class="ov-sub dim">(+${o.reports.length - 7} ældre dage)</div>` : '';
      return `<div class="ov-box">
        <div class="ov-title small">MIDNATS&shy;OPGØRELSE</div>
        <div class="rep">${rows}</div>${more}
        <div class="ov-sub">HP nu: <b>${o.hp}/${MAX_HP}</b></div>
        <div class="ov-sub dim">Glemt at krydse af? Gå tilbage med ◀ på quest-siden.</div>
        <button class="btn gold wide" data-action="ov-close">Ny dag ▶</button></div>`;
    }
    case 'welcome':
      return `<div class="ov-box">
        <div class="ov-title small">LEVEL UP</div>
        <canvas class="sprite ovhero jump" data-sprite="hero"></canvas>
        <div class="ov-sub">Dit liv er spillet.</div>
        <ul class="rules">
          <li>⚔️ Kryds dagens quests af → XP + guld</li>
          <li>❤️ Ved midnat gøres dagen op. Perfekt dag +10 HP, under 40 % −15 HP</li>
          <li>☠️ 0 HP = du dør og mister ${DEATH_PENALTY} XP</li>
          <li>🐉 Besejr bosser med dine vaner</li>
          <li>🛒 Brug guld på belønninger</li>
        </ul>
        ${navigator.standalone === false ? '<div class="ov-sub dim">Tip: Tryk på Del-knappen ⬆️ i Safari → «Føj til hjemmeskærm» for at få appen.</div>' : ''}
        <button class="btn gold wide" data-action="ov-close">Start eventyret ▶</button></div>`;
    default: return '';
  }
}

/* ---------------- Modal (formularer og bekræftelser) ---------------- */
let formCtx = null;
let askCb = null;
function showModal(html) {
  const m = $('#modal');
  m.innerHTML = html;
  m.className = 'show';
}
function closeModal() {
  const m = $('#modal');
  m.className = '';
  m.innerHTML = '';
  formCtx = null;
  askCb = null;
}
function ask(text, okLabel, cb, danger = false) {
  showModal(`<div class="sheet"><p class="ask">${text}</p>
    <div class="row"><button class="btn ghost" data-action="modal-close">Annuller</button>
    <button class="btn ${danger ? 'danger' : 'gold'}" data-action="ask-ok">${esc(okLabel)}</button></div></div>`);
  askCb = cb;
}
function openForm({ title, fields, onSave, onDelete, saveLabel = 'Gem' }) {
  const inputs = fields.map((f) => {
    let ctl;
    if (f.type === 'select') {
      ctl = `<select name="${f.key}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${v === f.value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    } else if (f.type === 'number') {
      ctl = `<input name="${f.key}" type="number" inputmode="numeric" min="1" step="1" value="${esc(f.value ?? '')}">`;
    } else {
      ctl = `<input name="${f.key}" type="text" maxlength="${f.max || 40}" value="${esc(f.value ?? '')}" autocomplete="off">`;
    }
    return `<label class="field"><span>${esc(f.label)}</span>${ctl}</label>`;
  }).join('');
  showModal(`<div class="sheet"><h2>${esc(title)}</h2>${inputs}<div class="err"></div>
    <div class="row"><button class="btn ghost" data-action="modal-close">Annuller</button>
    <button class="btn gold" data-action="form-save">${esc(saveLabel)}</button></div>
    ${onDelete ? '<button class="btn danger wide" data-action="form-delete">🗑 Slet</button>' : ''}</div>`);
  formCtx = { fields, onSave, onDelete };
}
function readForm() {
  const vals = {};
  for (const f of formCtx.fields) {
    const el = $(`#modal [name="${f.key}"]`);
    vals[f.key] = f.type === 'number' ? Math.round(Number(el.value)) : el.value.trim();
  }
  return vals;
}

const statOptions = () => STAT_ORDER.map((k) => [k, `${STATS[k].icon} ${STATS[k].name}`]);

function editQuest(id, stat) {
  const q = id ? S.quests.find((qq) => qq.id === id) : null;
  openForm({
    title: q ? 'Redigér quest' : 'Ny quest',
    fields: [
      { key: 'name', label: 'Navn', value: q ? q.name : '', max: 40 },
      { key: 'stat', label: 'Stat', type: 'select', value: q ? q.stat : stat, options: statOptions() },
      { key: 'xp', label: 'XP', type: 'number', value: q ? q.xp : 10 },
    ],
    onSave: (v) => {
      if (!v.name) return 'Giv questen et navn';
      if (!(v.xp >= 1 && v.xp <= 500)) return 'XP skal være mellem 1 og 500';
      if (q) Object.assign(q, { name: v.name, stat: v.stat, xp: v.xp });
      else S.quests.push({ id: uid(), stat: v.stat, name: v.name, xp: v.xp, created: todayKey(), deleted: null });
      toast(q ? 'Quest gemt' : '✨ Ny quest tilføjet');
    },
    onDelete: q ? () => {
      const t = todayKey();
      const used = Object.keys(S.log).some((d) => S.log[d][q.id] != null);
      if (!used) S.quests = S.quests.filter((qq) => qq.id !== q.id);
      else q.deleted = t; // historik bevares
      toast('Quest slettet');
    } : null,
  });
}
function editReward(id) {
  const r = id ? S.rewards.find((rr) => rr.id === id) : null;
  openForm({
    title: r ? 'Redigér belønning' : 'Ny belønning',
    fields: [
      { key: 'icon', label: 'Ikon (emoji)', value: r ? r.icon : '🎁', max: 4 },
      { key: 'name', label: 'Navn', value: r ? r.name : '', max: 40 },
      { key: 'cost', label: 'Pris i guld', type: 'number', value: r ? r.cost : 50 },
    ],
    onSave: (v) => {
      if (!v.name) return 'Giv belønningen et navn';
      if (!(v.cost >= 1 && v.cost <= 100000)) return 'Prisen skal være mindst 1';
      const data = { icon: v.icon || '🎁', name: v.name, cost: v.cost };
      if (r) Object.assign(r, data); else S.rewards.push({ id: uid(), ...data });
    },
    onDelete: r ? () => { S.rewards = S.rewards.filter((rr) => rr.id !== r.id); } : null,
  });
}
const BOSS_COLORS = ['#ff6b6b', '#ffb347', '#4ecdc4', '#a78bfa', '#6c7bff', '#9aa5b1', '#7bd389', '#ff8fd1'];
function editBoss(id) {
  const b = id ? S.bosses.find((bb) => bb.id === id) : null;
  const t = todayKey();
  const qs = S.quests.filter((q) => activeOn(q, t) || (b && q.id === b.questId));
  if (!qs.length) { toast('Opret en quest først'); return; }
  openForm({
    title: b ? 'Redigér boss' : 'Ny boss',
    fields: [
      { key: 'name', label: 'Navn', value: b ? b.name : '', max: 30 },
      { key: 'questId', label: 'Skade fra quest', type: 'select', value: b ? b.questId : qs[0].id, options: qs.map((q) => [q.id, q.name]) },
      { key: 'target', label: 'Boss-HP (antal gange)', type: 'number', value: b ? b.target : 30 },
    ],
    onSave: (v) => {
      if (!v.name) return 'Giv bossen et navn';
      if (!(v.target >= 1 && v.target <= 10000)) return 'HP skal være mindst 1';
      if (b) Object.assign(b, { name: v.name, questId: v.questId, target: v.target });
      else S.bosses.push({ id: uid(), name: v.name, questId: v.questId, target: v.target, color: BOSS_COLORS[S.bosses.length % BOSS_COLORS.length], created: t, defeated: null });
    },
    onDelete: b ? () => { S.bosses = S.bosses.filter((bb) => bb.id !== b.id); } : null,
  });
}

/* ---------------- Backup ---------------- */
async function exportBackup() {
  const data = JSON.stringify({ app: 'levelup', version: APP_VERSION, exported: new Date().toISOString(), state: S });
  const name = `levelup-backup-${todayKey()}.json`;
  const file = new File([data], name, { type: 'application/json' });
  const done = () => { S.lastBackup = todayKey(); save(); render(); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Level Up backup' });
      done(); toast('💾 Backup gemt');
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  done(); toast('💾 Backup downloadet');
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    const st = data && data.state ? data.state : data;
    if (!st || !Array.isArray(st.quests) || typeof st.log !== 'object') throw new Error('format');
    const when = data.exported ? ` fra ${dateLong(keyOf(new Date(data.exported)))}` : '';
    ask(`Erstat ALT nuværende data med backuppen${esc(when)}?<br><small>Level ${heroLevel(st.xp || 0).level} · ${Math.trunc(st.gold || 0)} guld</small>`, 'Ja, gendan', () => {
      S = normalize(st);
      viewDate = todayKey();
      settleDays();
      save();
      render();
      toast('📂 Backup gendannet');
    });
  } catch (e) {
    toast('⚠️ Filen er ikke en gyldig Level Up-backup');
  }
}

/* ---------------- Tegning af skærme ---------------- */
function render() {
  renderHud();
  renderBanner();
  const v = $('#view');
  v.innerHTML = { quests: renderQuests, bosses: renderBosses, shop: renderShop, hero: renderHero }[tab]();
  paintSprites(v);
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

function renderHud() {
  const li = heroLevel(S.xp);
  $('#hName').textContent = S.name;
  $('#hLv').textContent = 'LV ' + li.level;
  $('#hTitle').textContent = titleFor(li.level);
  $('#xpFill').style.width = (li.into / li.need) * 100 + '%';
  $('#xpTxt').textContent = `XP ${li.into}/${li.need}`;
  $('#hpFill').style.width = (S.hp / MAX_HP) * 100 + '%';
  $('#hpTxt').textContent = `HP ${S.hp}/${MAX_HP}`;
  $('#hpBar').classList.toggle('low', S.hp <= 30);
  $('#goldTxt').textContent = '🪙 ' + goldStr(S.gold);
}

function reminderQuest() {
  const t = todayKey();
  const q = S.quests.find((qq) => qq.id === S.settings.reminderQuest && activeOn(qq, t));
  if (!q || !S.settings.reminder || now().getHours() < 21 || isDone(t, q.id)) return null;
  return q;
}
function renderBanner() {
  const q = reminderQuest();
  $('#banner').innerHTML = q
    ? `<div class="banner"><span>🌙 ${q.id === 'acnatac' ? 'Har du taget Acnatac?' : 'Husk: ' + esc(q.name)}</span><button class="btn gold sm" data-action="banner-done">Ja ✓</button></div>`
    : '';
}

function renderQuests() {
  const t = todayKey();
  const d = viewDate;
  const st = dayStats(d);
  const isToday = d === t;
  const log = S.log[d] || {};
  const pct = Math.round(st.pct * 100);
  const settled = S.settled[d];
  const delta = settled ? settled.delta : hpDeltaFor(st);
  const sx = statXpAll();
  let h = `<div class="daynav">
      <button class="navbtn" data-action="day-prev" ${d > minDate() && !editMode.quests ? '' : 'disabled'} aria-label="Forrige dag">◀</button>
      <button class="daylabel" data-action="day-today"><b>${prettyDay(d)}</b><small>${dateLong(d)}</small></button>
      <button class="navbtn" data-action="day-next" ${d < t ? '' : 'disabled'} aria-label="Næste dag">▶</button>
    </div>`;
  if (!isToday) h += `<div class="note">⏪ Du retter en tidligere dag – XP, guld og HP justeres automatisk.</div>`;
  h += `<div class="panel dayprog">
      <div class="row-sb"><span>Dagens XP</span><b>${st.earned} / ${st.total}</b></div>
      <div class="bar big" style="--c:var(--xp)"><i style="width:${clamp(pct, 0, 100)}%"></i><em style="left:40%"></em><em style="left:75%"></em><span>${pct}%</span></div>
      <div class="row-sb small"><span>${st.done}/${st.count} quests</span>
      <span class="${delta < 0 ? 'neg' : delta > 0 ? 'pos' : ''}">${settled ? 'Opgjort' : 'Ved midnat'}: ${signed(delta)} HP</span></div>
    </div>`;
  for (const k of STAT_ORDER) {
    const qs = st.qs.filter((q) => q.stat === k);
    if (!qs.length && !editMode.quests) continue;
    const info = STATS[k];
    h += `<section class="group" style="--c:${info.color}"><h2><span>${info.icon} ${info.name}</span><small>LV ${statLevel(sx[k]).level}</small></h2>`;
    for (const q of qs) {
      if (editMode.quests) {
        h += `<button class="quest editing" data-action="quest-edit" data-id="${q.id}"><span class="qname">${esc(q.name)}</span><span class="qxp">${q.xp} XP</span><span class="pen">✎</span></button>`;
      } else {
        const done = log[q.id] != null;
        const streak = streakOf(q.id);
        h += `<button class="quest ${done ? 'done' : ''}" data-action="toggle" data-id="${q.id}">
          <span class="check">${done ? '✓' : ''}</span>
          <span class="qname">${esc(q.name)}</span>
          <span class="qmeta"><span class="qxp">+${done ? log[q.id] : q.xp}</span>${streak > 1 ? `<span class="streak">🔥${streak}</span>` : ''}</span>
        </button>`;
      }
    }
    if (editMode.quests) h += `<button class="addbtn" data-action="quest-add" data-stat="${k}">+ Ny quest</button>`;
    h += `</section>`;
  }
  h += `<button class="btn ghost wide" data-action="edit-quests">${editMode.quests ? '✓ Færdig' : '✎ Redigér quests'}</button>`;
  return h;
}

function renderBosses() {
  const qm = questMap();
  let h = `<p class="intro">Hver gang du klarer en boss' quest, tager den 1 skade. Besejr den for <b class="gold">+${BOSS_BONUS} XP</b>.</p>`;
  const list = [...S.bosses].sort((a, b) => Number(!!a.defeated) - Number(!!b.defeated));
  for (const b of list) {
    const dmg = Math.min(b.target, bossDamage(b));
    const left = b.defeated ? 0 : b.target - dmg;
    h += `<div class="panel boss ${b.defeated ? 'dead' : ''}" style="--c:${esc(b.color)}">
      <canvas class="sprite monster" data-sprite="monster" data-color="${esc(b.color)}" ${b.defeated ? 'data-grey="1"' : ''}></canvas>
      <div class="boss-info">
        <div class="row-sb"><b class="bname">${esc(b.name)}</b><button class="iconbtn" data-action="boss-edit" data-id="${b.id}" aria-label="Redigér">✎</button></div>
        <small>⚔️ ${esc(qm[b.questId] ? qm[b.questId].name : '(slettet quest)')}</small>
        <div class="bar" style="--c:var(--hp)"><i style="width:${(left / b.target) * 100}%"></i><span>HP ${left}/${b.target}</span></div>
        <small>${b.defeated ? `🏆 Besejret ${dateLong(b.defeated)}` : `${dmg} slag landet`}</small>
      </div></div>`;
  }
  h += `<button class="btn ghost wide" data-action="boss-add">+ Ny boss</button>`;
  return h;
}

function renderShop() {
  let h = `<div class="panel goldbox"><span class="coin">🪙</span><div><b>${goldStr(S.gold)}</b><small>guld · du får ½ guld pr. XP</small></div></div>`;
  for (const r of S.rewards) {
    if (editMode.shop) {
      h += `<button class="reward editing" data-action="reward-edit" data-id="${r.id}"><span class="ricon">${esc(r.icon)}</span><span class="rname">${esc(r.name)}</span><span class="rcost">${r.cost} 🪙</span><span class="pen">✎</span></button>`;
    } else {
      const can = S.gold >= r.cost;
      h += `<div class="reward"><span class="ricon">${esc(r.icon)}</span><span class="rname">${esc(r.name)}</span>
        <button class="btn ${can ? 'gold' : 'locked'} buy" data-action="buy" data-id="${r.id}">${r.cost} 🪙</button></div>`;
    }
  }
  if (editMode.shop) h += `<button class="addbtn" data-action="reward-add">+ Ny belønning</button>`;
  h += `<button class="btn ghost wide" data-action="edit-shop">${editMode.shop ? '✓ Færdig' : '✎ Redigér belønninger'}</button>`;
  if (S.purchases.length) {
    h += `<h3>Seneste køb</h3><div class="panel hist">`;
    for (const p of S.purchases.slice(0, 10)) {
      const dt = new Date(p.at);
      h += `<div class="hist-row"><span>${esc(p.icon)} ${esc(p.name)}<small>${dt.getDate()}. ${MONTHS[dt.getMonth()]} kl. ${pad(dt.getHours())}:${pad(dt.getMinutes())} · ${p.cost} 🪙</small></span>
        <button class="btn ghost sm" data-action="undo" data-id="${p.id}">↩ Fortryd</button></div>`;
    }
    h += `</div>`;
  }
  return h;
}

function renderHero() {
  const li = heroLevel(S.xp);
  const sx = statXpAll();
  const nt = nextTitle(li.level);
  const unlocked = ACH.filter((a) => S.achievements[a.id]).length;
  const tog = (k, label) => `<button class="toggle" data-action="set-toggle" data-key="${k}"><span>${label}</span><span class="pill ${S.settings[k] ? 'on' : ''}">${S.settings[k] ? 'TIL' : 'FRA'}</span></button>`;
  let h = `<div class="panel herocard">
      <div class="herobox"><canvas class="sprite herobig" data-sprite="hero"></canvas></div>
      <div class="heroinfo">
        <button class="namebtn" data-action="rename">${esc(S.name)} <span class="pen">✎</span></button>
        <div class="gold">${esc(titleFor(li.level))}</div>
        <small>Level ${li.level} · ${S.xp} XP i alt</small>
        <small>${nt ? `Næste titel: ${esc(nt[1])} (LV ${nt[0]})` : 'Højeste titel nået 👑'}</small>
        <small>Dage med quests: ${Object.keys(S.log).length} · Dødsfald: ${S.deaths}</small>
      </div></div>
    <h3>Stats</h3><div class="statgrid">`;
  for (const k of STAT_ORDER) {
    const l = statLevel(sx[k]);
    h += `<div class="panel stat" style="--c:${STATS[k].color}"><div class="row-sb"><span>${STATS[k].icon} ${STATS[k].name}</span></div>
      <b class="slv">LV ${l.level}</b><div class="bar sm" style="--c:${STATS[k].color}"><i style="width:${(l.into / l.need) * 100}%"></i><span>${l.into}/${l.need}</span></div></div>`;
  }
  h += `</div><h3>Achievements ${unlocked}/${ACH.length}</h3><div class="achgrid">`;
  for (const a of ACH) {
    const got = S.achievements[a.id];
    h += `<div class="ach ${got ? 'got' : ''}"><span class="aicon">${got ? a.icon : '🔒'}</span><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div>`;
  }
  h += `</div><h3>Indstillinger</h3><div class="panel settings">
      ${tog('sound', '🔊 Lyd')}
      ${tog('haptics', '📳 Haptisk feedback')}
      ${tog('reminder', '🌙 Aften-påmindelse i appen')}
      <button class="btn ghost wide" data-action="notif-guide">🔔 Notifikation kl. 22 – sådan</button>
      <button class="btn ghost wide" data-action="export">💾 Eksportér backup</button>
      <small class="center">Sidste backup: ${S.lastBackup ? dateLong(S.lastBackup) : 'aldrig'}</small>
      <button class="btn ghost wide" data-action="import">📂 Importér backup</button>
      <button class="btn ghost wide" data-action="rules">📜 Spillets regler</button>
      <button class="btn danger wide" data-action="reset">☠️ Nulstil alt</button>
    </div>
    <p class="ver">Level Up v${APP_VERSION} · data gemmes kun på denne telefon</p>`;
  return h;
}

const RULES_HTML = `<div class="sheet"><h2>📜 Spillets regler</h2><ul class="rules">
  <li>⚔️ Kryds quests af → du får deres XP og ½ guld pr. XP.</li>
  <li>📈 Level-kurve: level 2 kræver 150 XP, og hvert level kræver 75 XP mere end det forrige.</li>
  <li>❤️ Ved midnat gøres dagen op:<br>Perfekt dag <b class="pos">+10 HP</b> · mindst 75 % af dagens XP <b class="pos">+5</b> · 40–75 % <b>±0</b> · under 40 % <b class="neg">−15</b> · ingen quests <b class="neg">−25</b>.</li>
  <li>☠️ Ved 0 HP dør du: <b class="neg">−${DEATH_PENALTY} XP</b> og du genopstår med ${MAX_HP} HP.</li>
  <li>⏪ Glemt at krydse af? Gå op til ${BACK_DAYS} dage tilbage med ◀. HP for den dag regnes om.</li>
  <li>🐉 Bosser tager 1 skade, hver gang du klarer deres quest. Besejret boss = <b class="gold">+${BOSS_BONUS} XP</b>.</li>
  <li>🔥 Streak = antal dage i træk, du har klaret en quest.</li>
  <li>🛒 Køb belønninger for guld. Fortryd, hvis du trykkede forkert.</li>
</ul><button class="btn gold wide" data-action="modal-close">Forstået</button></div>`;

const NOTIF_HTML = `<div class="sheet"><h2>🔔 Påmindelse kl. 22</h2>
  <p>iPhone tillader kun push-beskeder fra web-apps, hvis en <b>server</b> sender dem. Appen kan ikke selv planlægge en notifikation, så her er den nemmeste gratis løsning (1 minut):</p>
  <h3>Påmindelser-appen (anbefalet)</h3>
  <ol class="rules">
    <li>Åbn appen <b>Påmindelser</b> på din iPhone.</li>
    <li>Tryk <b>+ Ny påmindelse</b> og skriv: <i>Har du taget Acnatac? 🧴</i></li>
    <li>Tryk på <b>ⓘ</b> → slå <b>Dato</b> og <b>Tid</b> til → vælg <b>22:00</b>.</li>
    <li><b>Gentag</b> → <b>Dagligt</b> → <b>OK</b>.</li>
  </ol>
  <p class="dim">Derudover viser Level Up selv et banner efter kl. 21, hvis du ikke har krydset Acnatac af endnu.</p>
  <button class="btn gold wide" data-action="modal-close">Forstået</button></div>`;

/* ---------------- Klik-håndtering ---------------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) {
    if (e.target.id === 'modal') closeModal();
    return;
  }
  const a = el.dataset.action;
  const id = el.dataset.id;
  const x = e.clientX, y = e.clientY;
  switch (a) {
    case 'tab':
      if (tab !== el.dataset.tab) { tab = el.dataset.tab; editMode.quests = editMode.shop = false; render(); $('#view').scrollTop = 0; haptic(); }
      break;
    case 'toggle': toggleQuest(id, viewDate, x, y); break;
    case 'banner-done': toggleQuest(S.settings.reminderQuest, todayKey(), x, y); break;
    case 'day-prev': if (viewDate > minDate()) { viewDate = addDays(viewDate, -1); haptic(); render(); } break;
    case 'day-next': if (viewDate < todayKey()) { viewDate = addDays(viewDate, 1); haptic(); render(); } break;
    case 'day-today': viewDate = todayKey(); render(); break;
    case 'edit-quests': editMode.quests = !editMode.quests; viewDate = todayKey(); haptic(); render(); break;
    case 'edit-shop': editMode.shop = !editMode.shop; haptic(); render(); break;
    case 'quest-add': editQuest(null, el.dataset.stat); break;
    case 'quest-edit': editQuest(id); break;
    case 'reward-add': editReward(null); break;
    case 'reward-edit': editReward(id); break;
    case 'boss-add': editBoss(null); break;
    case 'boss-edit': editBoss(id); break;
    case 'buy': buy(id, x, y); break;
    case 'undo': {
      const p = S.purchases.find((pp) => pp.id === id);
      if (p) ask(`Fortryd købet af <b>${esc(p.name)}</b>? Du får ${p.cost} guld tilbage.`, 'Fortryd køb', () => undoPurchase(id));
      break;
    }
    case 'ov-close': haptic(); nextOverlay(); break;
    case 'modal-close': closeModal(); break;
    case 'form-save': {
      if (!formCtx) break;
      const err = formCtx.onSave(readForm());
      if (err) { $('#modal .err').textContent = err; sfx('nope'); break; }
      closeModal(); sfx('check'); haptic(); commit(snap());
      break;
    }
    case 'form-delete': {
      if (!formCtx) break;
      const del = formCtx.onDelete;
      ask('Er du sikker på, at du vil slette?', 'Slet', () => { del(); commit(snap()); }, true);
      break;
    }
    case 'ask-ok': { const cb = askCb; closeModal(); if (cb) cb(); break; }
    case 'set-toggle': {
      const k = el.dataset.key;
      S.settings[k] = !S.settings[k];
      if (S.settings[k]) { sfx('check'); haptic(); }
      save(); render();
      break;
    }
    case 'rename':
      openForm({
        title: 'Heltens navn', fields: [{ key: 'name', label: 'Navn', value: S.name, max: 20 }],
        onSave: (v) => { if (!v.name) return 'Skriv et navn'; S.name = v.name; },
      });
      break;
    case 'export': exportBackup(); break;
    case 'import': $('#importFile').click(); break;
    case 'rules': showModal(RULES_HTML); break;
    case 'notif-guide': showModal(NOTIF_HTML); break;
    case 'reset':
      ask('Slet <b>ALT</b> og start forfra som level 1?<br><small>Kan ikke fortrydes. Tag evt. en backup først.</small>', 'Ja, nulstil', () => {
        S = defaultState(); viewDate = todayKey(); tab = 'quests';
        save(); render(); queueOverlay({ type: 'welcome' });
      }, true);
      break;
    default: break;
  }
});

/* ---------------- Opstart ---------------- */
function rollover() {
  const t = todayKey();
  if (lastToday && lastToday !== t && viewDate === lastToday) viewDate = t;
  if (viewDate < minDate()) viewDate = t;
  lastToday = t;
  const before = snap();
  const n = settleDays();
  if (n) commit(before); else render();
}

async function init() {
  const saved = await dbGet('state');
  S = normalize(saved || defaultState());
  viewDate = todayKey();
  lastToday = viewDate;
  paintSprites($('#hud'));
  render();
  setTimeout(() => document.body.classList.add('ready'), 100); // animér barer først efter første visning
  if (!saved) queueOverlay({ type: 'welcome' });
  rollover();
  save();

  setInterval(rollover, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') rollover(); else save();
  });
  document.addEventListener('touchstart', () => {}, { passive: true }); // aktiverer :active på iOS
  $('#importFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) importBackup(f);
    e.target.value = '';
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// Kun til test i konsollen: __LU.skipDays(1) springer en dag frem.
window.__LU = {
  state: () => S,
  skipDays(n) { dayOffset += n; rollover(); return todayKey(); },
};

init();
