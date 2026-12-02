(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let K = 1; window.__K = 1;
const wait = ms => new Promise(r => setTimeout(r, ms * K));
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const TG = window.Telegram && window.Telegram.WebApp;
const IN_TG = !!(TG && TG.initData);
const CONCEPT = !IN_TG && /[?&]concept=1/.test(location.search);
if (CONCEPT) { const pn = document.getElementById('panel'); if (pn) pn.hidden = false; document.body.classList.remove('panel-hidden'); document.body.classList.add('concept'); }
const screen = $('#screen');
const V = { sc: 1 };
const fmt = n => Math.round(n).toLocaleString('en-US');
const compact = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : fmt(n);
const hap = {
  tap(v = 'light') { try { IN_TG && TG.HapticFeedback.impactOccurred(v); } catch (_) {} },
  sel() { try { IN_TG && TG.HapticFeedback.selectionChanged(); } catch (_) {} },
  ok() { try { IN_TG && TG.HapticFeedback.notificationOccurred('success'); } catch (_) {} },
};
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
const ICO = {
  chev: '<svg class="chev" viewBox="0 0 7 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l5 5-5 5"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="7.5" width="16.5" height="12" rx="3"/><circle cx="16" cy="13.5" r="1.3" fill="#fff"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 2 4.5 13.5h6l-1 8.5 9-11.5h-6l1-8.5Z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 4c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.9-.4L5 19.5l1.1-3.6C4.5 14.6 3.5 12.9 3.5 11c0-3.9 3.8-7 8.5-7Z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="8" r="3.6"/><path d="M3.5 19.5c.8-3.4 3.4-5.2 6.5-5.2s5.7 1.8 6.5 5.2M18.5 8v6M15.5 11h6"/></svg>',
  checks: '<svg viewBox="0 0 18 12" width="16" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 6.5l3 3 6.5-7.5M7.5 9.5l.5.5 6.5-8"/></svg>',
  face: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9v1.5M15 9v1.5M12 9v4h-1M9.5 16c1.5 1 3.5 1 5 0"/></svg>',
};
const TI = {
  mint: ['linear-gradient(#ffb74d,#ff8a00)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5c3.5 0 6.5 4.7 6.5 9.2 0 3.8-2.9 6.8-6.5 6.8s-6.5-3-6.5-6.8c0-4.5 3-9.2 6.5-9.2Z"/><path d="M12 9v6M9 12h6" stroke-linecap="round"/></svg>'],
  hold: ['linear-gradient(#5aa2ff,#2d6fe0)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>'],
  stake: ['linear-gradient(#4cd964,#22a447)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16.5l5-5 3.5 3.5L20 7.5"/><path d="M15 7.5h5v5"/></svg>'],
  lp: ['linear-gradient(#b48cff,#7a4ce2)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="12" r="5"/><circle cx="15" cy="12" r="5"/></svg>'],
  dao: ['linear-gradient(#ff7aa8,#e2457a)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20h14M7 20V10M12 20V10M17 20V10M4 10l8-5.5 8 5.5"/></svg>'],
  send: ['linear-gradient(#53d6ff,#1aa3e0)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M21 3 3.6 10.3c-.8.3-.8 1.4 0 1.7l6.1 2.3 2.3 6.1c.3.8 1.4.8 1.7 0L21 3Z"/></svg>'],
  chan: ['linear-gradient(#5aa2ff,#2d6fe0)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M4 10v4l9 5V5l-9 5Z"/><path d="M16.5 9a4 4 0 0 1 0 6" stroke-linecap="round"/></svg>'],
  story: ['linear-gradient(#ff7aa8,#b452ff)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3.2 2.4"><circle cx="12" cy="12" r="8"/></svg>'],
  boost: ['linear-gradient(#b48cff,#6a4ce2)', '<svg viewBox="0 0 24 24" fill="#fff"><path d="M13.5 2 4.5 13.5h6l-1 8.5 9-11.5h-6l1-8.5Z"/></svg>'],
  squad: ['linear-gradient(#7c6cff,#4b3fd6)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="17" cy="8" r="2.6"/><path d="M16.6 13.2c2.4.1 4 1.7 4.5 4.6"/></svg>'],
  invite: ['linear-gradient(#ff9f6b,#ff6a3d)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="8" r="3.4"/><path d="M3.5 19.5c.8-3.4 3.4-5.2 6.5-5.2s5.7 1.8 6.5 5.2M18.5 8v6M15.5 11h6"/></svg>'],
  star: ['linear-gradient(#c38bff,#8a5cff)', '<svg viewBox="0 0 24 24" fill="#fff"><path d="M12 3.2l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.6l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8Z"/></svg>'],
  day: ['linear-gradient(#ffd45c,#ff9f0a)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5.5" width="16" height="14.5" rx="3.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/><path d="M9.5 15l1.8 1.8 3.4-3.6"/></svg>'],
  hatch: ['linear-gradient(#ffd45c,#ff9f0a)', '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5c3.5 0 6.5 4.7 6.5 9.2 0 3.8-2.9 6.8-6.5 6.8s-6.5-3-6.5-6.8c0-4.5 3-9.2 6.5-9.2Z"/><path d="M6.5 12.5l2.4-1.6 2.2 1.6 2.2-1.6 2.2 1.6 2-1.4" stroke-linecap="round"/></svg>'],
};

/* ---------------- data (fictional) ---------------- */
const AV = [['#ff885e', '#ff516a'], ['#ffcd6a', '#ffa85c'], ['#82b1ff', '#665fff'], ['#a0de7e', '#54cb68'], ['#53edd6', '#28c9b7'], ['#72d5fd', '#2a9ef1'], ['#e0a2f3', '#d669ed']];
const P = {
  me: { n: 'Sasha Lane', f: 'Sasha', c: 5 }, emma: { n: 'Emma Wilson', f: 'Emma', c: 0 }, leo: { n: 'Leo Martins', f: 'Leo', c: 2 }, nina: { n: 'Nina Park', f: 'Nina', c: 6 },
  sam: { n: 'Sam Okafor', f: 'Sam', c: 3 }, kai: { n: 'Kai Tanaka', f: 'Kai', c: 4 }, mia: { n: 'Mia Rossi', f: 'Mia', c: 1 }, olga: { n: 'Olga Ivanova', f: 'Olga', c: 5 },
  ravi: { n: 'Ravi Shah', f: 'Ravi', c: 2 }, lu: { n: 'Lu Chen', f: 'Lu', c: 6 }, ana: { n: 'Ana Souza', f: 'Ana', c: 0 },
  g1: { n: 'Weekend Plans', f: 'Weekend', c: 3, group: true }, g2: { n: 'Design Hatchery', f: 'Hatchery', c: 2, group: true }, g3: { n: 'Family', f: 'Family', c: 1, group: true },
};
const SEASON = { day: 23, days: 66, goal: 1e9, hatched: 412880114, perDay: 17.9e6 };
const S = { bal: 12480, today: 312, rank: 18204, tray: ['golden', 'egg', 'cocoon'], sel: 0, maxEggs: 5, nextEgg: 2 * 3600 + 14 * 60 + 9 };
Object.defineProperty(S, 'eggs', { get: () => S.tray.length });
// egg types — the 3D shells live in egg3d.js
const TYPES = {
  egg:     { n: 'Egg',         rw: 5,  d: '+5 EGG each',          tag: '',     odds: 70, col: 'var(--s2)', bg: 'radial-gradient(circle at 50% 45%,#fff3d6,#f2b45a 75%)' },
  golden:  { n: 'Golden egg',  rw: 15, d: '+15 EGG each · ×3',    tag: '×3',   odds: 20, col: 'var(--s3)', bg: 'radial-gradient(circle at 50% 45%,#ffeeb0,#d98a00 75%)' },
  cocoon:  { n: 'Cocoon egg',  rw: 40, d: 'Powered by Cocoon · +40', tag: 'AI', odds: 8,  col: 'var(--s4)', bg: 'radial-gradient(circle at 50% 40%,#3a7dff,#111c5a 55%,#2a0f5e 100%)' },
  diamond: { n: 'Diamond egg', rw: 50, d: '+50 EGG each · rare',  tag: 'RARE', odds: 2,  col: 'var(--s1)', bg: 'radial-gradient(circle at 50% 45%,#eef7ff,#4f86d6 78%)' },
};
const TYPE_KEYS = Object.keys(TYPES);
/* ---------------- live mode: real data from the bot (inside Telegram); the demo data above stays for browser previews ---------------- */
const EL = window.EggLive || { on: false };
const LIVE = !!EL.on;
const LV = { tasks: null, squad: null, board: null, lb: null, stats: null, balances: { 1: '0', 2: '0', 3: '0', 4: '0' }, kinds: null, seenHatch: null, rank: null };
const KIND_DEC = { egg: 9, golden: 9, diamond: 9, cocoon: 0 };
const KIND_ID = { egg: 1, golden: 2, diamond: 3, cocoon: 4 };
const KIND_UNIT = { egg: 'EGG', golden: 'Golden egg', diamond: 'Diamond egg', cocoon: 'Cocoon egg' };
// a real player as a person record for avatar(): @username or "Player"
function person(id, username, name, photo) {
  const k = 'u' + id;
  const n = username ? '@' + username : name || 'Player ' + String(id).slice(-4);
  if (!P[k]) P[k] = { n, f: username ? '@' + username : name ? name.split(' ')[0] : 'A friend', c: Math.abs(Number(id)) % 7 };
  if (photo) P[k].photo = photo;
  if (name && !username) { P[k].n = name; P[k].f = name.split(' ')[0]; }
  return k;
}
const ago = t => { const s = Math.max(0, Date.now() / 1000 - t); if (s < 60) return 'Just now'; if (s < 3600) return `${s / 60 | 0} min ago`; if (s < 86400) return `${s / 3600 | 0}h ago`; return new Date(t * 1000).toLocaleDateString(); };
const fmtK = (u, k) => { const v = EL.units ? EL.units(u, KIND_DEC[k]) : 0; return v >= 1e4 ? compact(v) : (Math.round(v * 100) / 100).toLocaleString('en-US'); };
const lname = k => k === 'cocoon' ? 'Cocoon egg' : TYPES[k].n.toLowerCase();
let hatching = false;
const rollType = () => { let r = Math.random() * 100; for (const k of TYPE_KEYS) { r -= TYPES[k].odds; if (r < 0) return k; } return 'egg'; };
const LEAGUES = [
  { n: 'Bronze', min: 0, c: ['#f1b98e', '#a8602f'], perk: '3 egg slots' },
  { n: 'Silver', min: 2500, c: ['#f2f4f8', '#8f97a8'], perk: '4 egg slots' },
  { n: 'Gold', min: 10000, c: ['#ffe28a', '#d18f00'], perk: '5 egg slots' },
  { n: 'Platinum', min: 50000, c: ['#d5f2ff', '#4f9ec4'], perk: '6 slots · ×1.2 hatch bonus' },
  { n: 'Diamond', min: 250000, c: ['#ddd2ff', '#6a4ce2'], perk: '8 slots · ×1.5 hatch bonus' },
];
const leagueOf = b => LEAGUES.reduce((a, l, i) => b >= l.min ? i : a, 0);
let PENDING = [{ who: 'leo', sent: '2h ago', left: 22 * 3600 }, { who: 'g1', sent: '9h ago', left: 15 * 3600 }];
let HATCHED = [{ who: 'emma', when: 'Today, 14:32', amt: 50, k: 'diamond' }, { who: 'sam', when: 'Today, 09:10', amt: 15, k: 'golden' }, { who: 'g3', when: 'Yesterday', amt: 5, by: 'Mia', k: 'egg' }];
const MARK = {
  hex: '<path d="M12 3.5 19.4 7.8v8.4L12 20.5 4.6 16.2V7.8Z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="#fff"/>',
  moon: '<path d="M15.5 4.5a8 8 0 1 0 4 11.2A6.5 6.5 0 0 1 15.5 4.5Z" fill="#fff"/>',
  wave: '<path d="M3.5 10c2.5-2.5 4.5-2.5 6 0s3.5 2.5 6 0 4-2.5 5 0M3.5 15.5c2.5-2.5 4.5-2.5 6 0s3.5 2.5 6 0 4-2.5 5 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',
  sun: '<circle cx="12" cy="12" r="4.2" fill="#fff"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
  tri: '<path d="M12 4.5 20 18.5H4Z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10.5 15.2 16H8.8Z" fill="#fff"/>',
  bolt: '<path d="M13.5 3 5 13.5h6l-1 7.5 8.5-10.5h-6l1-7.5Z" fill="#fff"/>',
  leaf: '<path d="M5 19c0-8 5-13.5 14-14 .5 9-5 14-13 14Zm0 0 7-7" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  dots: '<circle cx="8" cy="8" r="2.4" fill="#fff"/><circle cx="16" cy="8" r="2.4" fill="#fff"/><circle cx="8" cy="16" r="2.4" fill="#fff"/><circle cx="16" cy="16" r="2.4" fill="#fff" opacity=".55"/>',
};
// squad leagues: a squad moves up when it hatches enough eggs this season
const SQ_LG = [0, 1e6, 10e6, 25e6, 50e6];
const sqLeague = e => SQ_LG.reduce((a, m, i) => e >= m ? i : a, 0);
const SQUADS = [
  { id: 'sun', n: 'Sunny Side Up', m: 'sun', g: ['#ffb74d', '#ff7043'], mem: 48210, eggs: 61.4e6 },
  { id: 'owl', n: 'Night Owls', m: 'moon', g: ['#7c6cff', '#3d2fb3'], mem: 39804, eggs: 52.9e6 },
  { id: 'ome', n: 'Omelette Club', m: 'dots', g: ['#ffd45c', '#e0a100'], mem: 35120, eggs: 47.2e6 },
  { id: 'shk', n: 'Shell Shock', m: 'bolt', g: ['#ff7aa8', '#c2185b'], mem: 22417, eggs: 31.8e6 },
  { id: 'pix', n: 'Pixel Farm', m: 'leaf', g: ['#66d97a', '#1f9e46'], mem: 19903, eggs: 24.6e6 },
  { id: 'tid', n: 'Tide Hatch', m: 'wave', g: ['#53d6ff', '#1a7fe0'], mem: 15288, eggs: 18.1e6 },
  { id: 'dlt', n: 'Delta Nest', m: 'tri', g: ['#b48cff', '#6a4ce2'], mem: 11034, eggs: 12.7e6 },
  { id: 'ylk', n: 'Yolk Folk', m: 'sun', g: ['#ffd45c', '#ff9f0a'], mem: 6120, eggs: 8.9e6 },
  { id: 'lab', n: 'Hatch Lab', m: 'hex', g: ['#53d6ff', '#3e5ff0'], mem: 5310, eggs: 7.4e6 },
  { id: 'crk', n: 'Crack Team', m: 'bolt', g: ['#ff9f6b', '#e2457a'], mem: 4402, eggs: 6.1e6 },
  { id: 'dsn', n: 'Design Hatchery', m: 'hex', g: ['#6a4ce2', '#2aa6ef'], mem: 1284, eggs: 4.82e6, handle: '@designhatchery' },
  { id: 'exc', n: 'Eggcellent', m: 'dots', g: ['#66d97a', '#13a07c'], mem: 2210, eggs: 3.3e6 },
  { id: 'nst', n: 'Nestlings', m: 'leaf', g: ['#9be15d', '#3fae2a'], mem: 1650, eggs: 2.2e6 },
  { id: 'mrn', n: 'Morning Crew', m: 'sun', g: ['#ffb74d', '#ff7a45'], mem: 990, eggs: 1.6e6 },
  { id: 'coo', n: 'The Coop', m: 'tri', g: ['#f1b98e', '#a8602f'], mem: 640, eggs: 820e3 },
  { id: 'brn', n: 'Brunch Squad', m: 'wave', g: ['#ff7aa8', '#b452ff'], mem: 410, eggs: 540e3 },
  { id: 'slf', n: 'Shellfie', m: 'moon', g: ['#8a96ff', '#4b3fd6'], mem: 230, eggs: 310e3 },
];
const sqById = id => SQUADS.find(x => x.id === id);
const RECRUIT = ['shk', 'tid', 'ylk', 'lab', 'exc', 'nst', 'mrn', 'coo'];
const EARN = [
  { h: 'Get started', items: [
    { id: 'o1', ic: 'send', t: 'Send your first egg', rw: 500 },
    { id: 'o2', ic: 'hatch', t: 'Hatch an egg a friend sent you', rw: 500 },
    { id: 'o3', ic: 'squad', t: 'Join a squad', rw: 1000, squad: true },
    { id: 'o4', ic: 'invite', t: 'Invite 3 friends', rw: 3000, prog: '1/3' } ] },
  { h: 'Every day', items: [
    { id: 'd1', ic: 'send', t: 'Send 3 eggs in chats', rw: 150, prog: '1/3' },
    { id: 'd2', ic: 'hatch', t: 'Get 2 of your eggs hatched', rw: 100, prog: '1/2' },
    { id: 'd3', ic: 'chan', t: 'Read today’s Egg post', rw: 50 } ] },
  { h: 'On TON', items: [
    { id: 'mint', ic: 'mint', t: 'Mint today’s egg as a collectible', rw: 2000, tx: { what: 'Mint Egg Collectible', amt: '0.05', to: 'EQB4…eggmint' } },
    { id: 'stake', ic: 'stake', t: 'Stake EGG until the season ends', rw: 3000, tx: { what: 'Stake 1,000 EGG', amt: '0.03', to: 'EQC9…nestpool' } },
    { id: 'dao', ic: 'dao', t: 'Vote: 2 eggs for newcomers', rw: 500, tx: { what: 'Vote on proposal #12', amt: '0.01', to: 'EQD7…eggdao' } } ] },
  { h: 'Specials', items: [
    { id: 's1', ic: 'chan', t: 'Join the Egg channel', rw: 300 },
    { id: 's4', ic: 'star', t: 'Have Telegram Premium', rw: 5000 },
    { id: 's2', ic: 'boost', t: 'Boost your squad', rw: 1000 },
    { id: 's3', ic: 'story', t: 'Post a story with your egg', rw: 400 } ] },
];
const DONE = new Set(['o1', 'd3']);

/* ---------------- egg 3D + snapshots ---------------- */
let EGG = null; const SNAP = {};
const eggImg = (w = 40, cracked, k = 'egg') => `<img class="egglyph" src="${SNAP[(cracked ? 'c_' : '') + k]}" width="${w}" height="${w}" alt="">`;
function initEgg() {
  const cv = $('#eggCanvas');
  EGG = Egg3D.create(cv, { skin: S.tray[S.sel] || 'egg', onFrame: (bob, st) => {
    $('#eggShadow').style.transform = `scale(${(1 - bob * 1.6).toFixed(3)})`; $('#eggShadow').style.opacity = (0.8 - bob * 2).toFixed(2);
    const sp = Math.min(1, Math.abs(st.spin + st.spinV) / 20); $('#nestGlow').style.opacity = (0.75 + sp * .6).toFixed(2);
  } });
  LGIMG = Egg3D.emblems(160);
  TYPE_KEYS.forEach(k => { SNAP[k] = EGG.snapshot(k, 160); SNAP['c_' + k] = EGG.snapshot(k, 220, .55); });
  $$('img[data-egg]').forEach(i => i.src = SNAP.egg);
  EGG.start();
}
function avatar(id, size = 40) {
  const p = P[id] || { n: '?', f: '?', c: 0 }; const [a, b] = AV[p.c]; const ini = p.group ? p.f[0] : p.n.startsWith('@') ? p.n[1].toUpperCase() : p.n.split(' ').map(w => w[0]).join('').slice(0, 2);
  // a real player's Telegram avatar covers the initials; if it can not load, the initials stay
  const img = p.photo ? `<img src="${String(p.photo).replace(/"/g, '')}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;border-radius:50%;object-fit:cover">` : '';
  return `<div class="ava" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px;background:linear-gradient(${a},${b})">${ini}${img}</div>`;
}
const sqLogo = (s, size = 40) => `<div class="sqlogo" style="width:${size}px;height:${size}px;background:linear-gradient(140deg,${s.g[0]},${s.g[1]})"><svg viewBox="0 0 24 24" width="${size * .55}" height="${size * .55}">${MARK[s.m]}</svg></div>`;
// league badge: 3D emblem rendered once by Egg3D.emblems()
let LGIMG = [];
const badge = (i, w = 24) => `<img class="lgb" src="${LGIMG[i] || ''}" width="${w}" height="${Math.round(w * 1.18)}" alt="">`;
function roll(el, text) {
  const prev = el._t; el._t = text;
  if (prev == null || prev === text) { el.textContent = text; return; }
  const a = [...text], b = [...prev]; let out = '';
  for (let i = 0; i < a.length; i++) { const ri = a.length - 1 - i, pc = b[b.length - 1 - ri]; out += pc === a[i] ? `<span class="c"><span>${a[i]}</span></span>` : `<span class="c">${pc != null ? `<span class="o">${pc}</span>` : ''}<span class="n" style="animation-delay:${(ri * .02).toFixed(2)}s">${a[i]}</span></span>`; }
  el.innerHTML = out; clearTimeout(el._rt); el._rt = setTimeout(() => { if (el._t === text) el.textContent = text; }, 600 * K);
}
function addBal(n) { S.bal += n; S.today += n; roll($('#balV'), fmt(S.bal)); renderMeta(); $('#iBal').value = S.bal; }

/* ================= NEST ================= */
function renderMe() {
  if (LIVE && EL.me) P.me = { n: [EL.me.first_name, EL.me.last_name].filter(Boolean).join(' ') || 'You', f: EL.me.first_name || 'You', c: EL.me.id % 7, photo: EL.me.photo_url || null };
  const li = leagueOf(S.bal);
  $('#me').innerHTML = `${avatar('me', 40)}<div class="who"><div class="nm">${P.me.f}</div><div class="lg"><span class="day">${LIVE ? 'Hatch eggs · earn EGG' : `Season 1 · Day ${SEASON.day} of ${SEASON.days}`}</span></div></div>
    <button class="lgChip glass" id="lgChip">${badge(li, 24)}${LEAGUES[li].n} League</button>`;
  $('#lgChip').onclick = () => { hap.tap(); openLeague(); };
}
function renderMeta() {
  if (LIVE) {
    // rare eggs: what the wallet holds on-chain plus what is signed or being signed for it; the game's ledger until the wallet answers
    const sk = id => (W && W.st && W.st.sft ? W.st.sft.kinds.find(x => x.id === id) : null);
    const val = k => { const x = sk(KIND_ID[k]); if (!x) return LV.balances[KIND_ID[k]]; try { return String(BigInt(x.onchain) + BigInt(x.unclaimed) + BigInt(x.pending)); } catch (_) { return '0'; } };
    const chip = k => `<span style="display:inline-flex;align-items:center;gap:3px">${eggImg(16, false, k)}<b>${fmtK(val(k), k)}</b></span>`;
    $('#balMeta').innerHTML = `${chip('golden')}${chip('diamond')}${chip('cocoon')}${LV.rank ? `<span style="opacity:.5">·</span>#${fmt(LV.rank)} this week` : ''}`;
    return;
  }
  $('#balMeta').innerHTML = `<b>+${fmt(S.today)}</b> today<span style="opacity:.5">·</span>#${fmt(S.rank)} in ${LEAGUES[leagueOf(S.bal)].n}`; }
function fmtT(s) { const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, ss = s % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`; }
function renderTray(popIdx = -1) {
  S.sel = Math.min(S.sel, Math.max(0, S.eggs - 1)); const cur = S.tray[S.sel];
  $('#tray').innerHTML = `<div class="slots">${Array.from({ length: S.maxEggs }, (_, i) => `<div class="slot ${i < S.eggs ? '' : 'empty'} ${i === popIdx ? 'pop' : ''} ${i === S.sel && i < S.eggs ? 'sel' : ''}" ${i < S.eggs ? `data-slot="${i}"` : ''}>${eggImg(32, false, S.tray[i] || 'egg')}</div>`).join('')}</div>
    <div class="tl"><b>${cur ? TYPES[cur].n : 'Tray is empty'}</b>${LIVE && S.unlimited && cur === 'egg' ? 'always in your tray · ' : ''}${S.eggs} of ${S.maxEggs} · ${S.eggs >= S.maxEggs || S.nextEgg == null ? 'tray is full' : `next in <span class="num" id="nextT">${fmtT(S.nextEgg)}</span>`}</div>`;
  if (cur && EGG && EGG.skin !== cur && !hatching) EGG.setSkin(cur);
  screen.dataset.skin = cur || 'egg';
}
setInterval(() => { if (S.nextEgg != null) S.nextEgg = Math.max(0, S.nextEgg - 1); if (LIVE && S.nextEgg === 0 && !LV.dropping) { LV.dropping = true; loadEggs().finally(() => { LV.dropping = false; }); } const e = $('#nextT'); if (e) e.textContent = fmtT(S.nextEgg); PENDING.forEach(p => p.left = Math.max(0, p.left - 1)); }, 1000);
$('#tray').addEventListener('click', e => { const sl = e.target.closest('[data-slot]'); if (!sl) return; const i = +sl.dataset.slot; if (i === S.sel) return; S.sel = i; hap.sel(); renderTray(); EGG.poke(.6); });
function renderInlineHint() {
  $('#inlineHint').innerHTML = `<div class="mini">${eggImg(34)}</div><div class="mock"><div class="t">Send eggs right from any chat</div><div class="s">Type @hatchapp in a chat and pick an egg. When your friend hatches it, you both earn.</div><div class="bar"><b>@hatchapp</b><span class="caret"></span></div></div>`;
}
const ringSVG = (p, col = 'var(--accent)') => { const r = 12, c = 2 * Math.PI * r; return `<svg class="ring" viewBox="0 0 30 30"><circle cx="15" cy="15" r="${r}" stroke="var(--fill)"/><circle cx="15" cy="15" r="${r}" stroke="${col}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 15 15)"/></svg>`; };
function renderLists() {
  if (LIVE) {
    $('#pending').innerHTML = PENDING.length ? PENDING.map(x => { const h = Math.max(1, Math.ceil(x.left / 3600)); return `<div class="row"><div class="mini" style="width:40px;display:flex;justify-content:center">${eggImg(34, false, x.kind)}</div><div class="main"><div class="t">${TYPES[x.kind].n} · sent ${x.sent}</div><div class="s">${ringSVG(x.left / 86400, 'var(--yolk)').replace('class="ring"', 'class="ring" style="width:14px;height:14px"')}Back to your tray in ${h}h</div></div></div>`; }).join('')
      : `<div class="row" style="justify-content:center;color:var(--sec);font-size:15px">${S.unlimited ? 'Plain eggs are always in your tray' : 'No eggs waiting in chats'}</div>`;
    $('#hatched').innerHTML = HATCHED.length ? HATCHED.map(x => `<div class="row">${avatar(x.who)}<div class="main"><div class="t">${P[x.who].f} hatched your egg</div><div class="s">${TYPES[x.k || 'egg'].n} · ${x.when}</div></div><div class="earn">+${x.amt}${eggImg(18, false, x.k || 'egg')}</div></div>`).join('')
      : `<div class="row" style="justify-content:center;color:var(--sec);font-size:15px">Share an egg in a chat — friends who hatch it show up here</div>`;
    return;
  }
  $('#pending').innerHTML = PENDING.length ? PENDING.map((x, i) => { const h = Math.ceil(x.left / 3600); return `<div class="row" data-pend="${i}">${avatar(x.who)}<div class="main"><div class="t">${P[x.who].n}</div><div class="s">${ringSVG(x.left / 86400, 'var(--yolk)').replace('class="ring"', 'class="ring" style="width:14px;height:14px"')}Back to your tray in ${h}h</div></div><button class="nudge" data-nudge="${i}">Remind</button></div>`; }).join('')
    : `<div class="row" style="justify-content:center;color:var(--sec);font-size:15px">All your eggs have hatched</div>`;
  $('#hatched').innerHTML = HATCHED.map(x => `<div class="row">${avatar(x.who)}<div class="main"><div class="t">${x.by || P[x.who].f} hatched your egg</div><div class="s">${TYPES[x.k || 'egg'].n} · ${x.by ? 'in ' + P[x.who].n + ' · ' : ''}${x.when}</div></div><div class="earn">+${x.amt}${eggImg(18, false, x.k || 'egg')}</div></div>`).join('');
}
$('#pending').addEventListener('click', e => { const b = e.target.closest('[data-nudge]'); if (!b) return; e.stopPropagation(); hap.tap(); b.textContent = 'Sent'; b.style.opacity = .5; toast(`Reminder sent to ${P[PENDING[+b.dataset.nudge].who].f}`); });
$('#sparkles').innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="left:${15 + (i * 53) % 290}px;top:${60 + (i * 97) % 220}px;--d:${3 + (i % 5) * .7}s;--dl:${-(i * .63).toFixed(2)}s;width:${3 + i % 4}px;height:${3 + i % 4}px"></i>`).join('');
// drag to spin (no tapping)
const cv = $('#eggCanvas'); let drag = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0 }; EGG.dragStart(); });
cv.addEventListener('pointermove', e => {
  if (!drag) { const r = cv.getBoundingClientRect(); EGG.tilt(((e.clientX - r.left) / r.width - .5) * 2, ((e.clientY - r.top) / r.height - .5) * 2); return; }
  const now = performance.now(), dx = (e.clientX - drag.x) / V.sc, dy = (e.clientY - drag.y) / V.sc, dt = Math.max(1, now - drag.t);
  drag.vx = drag.vx * .6 + (dx / dt * 1000) * .4; drag.x = e.clientX; drag.y = e.clientY; drag.t = now; EGG.dragMove(dx, dy);
});
const endDrag = () => { if (!drag) return; const v = performance.now() - drag.t > 80 ? 0 : drag.vx; EGG.dragEnd(v); if (Math.abs(v) > 600) { hap.tap('soft'); $('#spinHint').classList.add('gone'); } drag = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
cv.addEventListener('pointerleave', () => { if (!drag) EGG.tilt(0, 0); });
function flick(v) { EGG.dragStart(); EGG.dragEnd(v); $('#spinHint').classList.add('gone'); }
// a friend hatches one of your eggs → the egg on the Nest cracks open

async function friendHatchedNest(who = 'emma', k = EGG.skin) {
  const amt = TYPES[k].rw; if (EGG.skin !== k) EGG.setSkin(k);
  if (hatching) return; hatching = true; if (tab !== 'pNest') setTab('pNest');
  await wait(250); await EGG.hatch(K); hap.ok();
  $('#hatchRw').innerHTML = `${eggImg(64, true, k)}+${amt}`;
  $('#hatchRs').innerHTML = `${P[who].f} hatched your ${lname(k)}.<br>You both got <b style="color:var(--yolk)">+${amt} EGG</b>.`;
  $('#hatch').classList.add('on'); confetti($('#confetti'));
  addBal(amt); HATCHED.unshift({ who, when: 'Just now', amt, k }); HATCHED = HATCHED.slice(0, 4);
  const pi = PENDING.findIndex(p => p.who === who); if (pi >= 0) PENDING.splice(pi, 1); renderLists();
}
function closeHatch() { $('#hatch').classList.remove('on'); EGG.reset(); hatching = false; renderTray(); }
$('#hatchBtn').addEventListener('click', () => { closeHatch(); setTimeout(openSend, 250 * K); });
$('#hatch .bgx').addEventListener('click', closeHatch);
function newEggArrives() {
  if (S.eggs >= S.maxEggs) { toast('Your tray is full — send an egg first'); return; }
  const k = rollType(); S.tray.push(k); S.nextEgg = 3 * 3600; renderTray(S.eggs - 1); hap.ok(); toast(k === 'egg' ? 'A new egg landed in your tray' : `Lucky! A ${lname(k)} landed in your tray`, k);
}
function confetti(box) {
  box.innerHTML = ''; const cols = ['#ffd45c', '#ff9f0a', '#fff3c4', '#5aa2ff', '#34c759', '#ff7aa8'];
  for (let i = 0; i < 70; i++) {
    const c = document.createElement('i'); c.style.background = cols[i % cols.length]; box.appendChild(c);
    const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 240;
    c.animate([{ transform: 'translate(-50%,-50%) rotate(0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + 260}px) rotate(${Math.random() * 900}deg)`, opacity: 0 }], { duration: (1300 + Math.random() * 900) * K, easing: 'cubic-bezier(.15,.7,.4,1)', fill: 'forwards' });
  }
}

/* ================= SEND (chat chooser → chat → inline @egg) ================= */
let chosen = null;
const CHAT_IDS = ['emma', 'leo', 'nina', 'g1', 'sam', 'g2', 'kai', 'mia', 'g3', 'olga', 'ravi', 'lu'];
function renderChatGrid() { $('#chatGrid').innerHTML = CHAT_IDS.map(id => `<div class="c" data-chat="${id}"><div style="position:relative">${avatar(id, 62)}<span class="ring2"></span><span class="ck">${ICO.check}</span></div><span>${P[id].f}</span></div>`).join(''); }
$('#chatGrid').addEventListener('click', e => {
  const c = e.target.closest('[data-chat]'); if (!c) return; hap.sel();
  $$('#chatGrid .c').forEach(x => x.classList.toggle('sel', x === c && !x.classList.contains('sel')));
  chosen = $('#chatGrid .c.sel') ? c.dataset.chat : null;
  const b = $('#openChat'); b.disabled = !chosen; b.innerHTML = chosen ? `Send to ${P[chosen].f}` : 'Choose a chat';
});
async function sendLive(k) {
  if (!k) { toast('No eggs in your tray — a new one arrives soon'); return; }
  if (LV.sending) return; LV.sending = true;
  try {
    const r = await EL.send(k);
    if (r.sent) {
      hap.ok();
      if (!(k === 'egg' && S.unlimited)) { const i = S.tray.indexOf(k); if (i >= 0) S.tray.splice(i, 1); renderTray(); }
      toast(k === 'egg' ? 'Egg sent — it hatches when a friend taps it' : `${TYPES[k].n} sent`, k);
    }
  } catch (e) {
    toast(e.code === 'tray-empty' ? `No ${lname(k)}s in your tray` : 'Could not send the egg, try again');
  } finally { LV.sending = false; loadEggs(); }
}
function openSend() { if (LIVE) { hap.tap(); return sendLive(S.tray[S.sel]); } if (S.eggs <= 0) { toast('No eggs in your tray — a new one arrives soon'); return; } chosen = null; renderChatGrid(); $('#openChat').disabled = true; $('#openChat').textContent = 'Choose a chat'; openSheet('sendSheet'); }
$('#bSend').addEventListener('click', () => { hap.tap(); openSend(); });
$('#fab').addEventListener('click', () => { hap.tap(); openSend(); });
$('#inlineHint').addEventListener('click', () => { hap.tap(); openSend(); });
$('#bInvite').addEventListener('click', () => {
  hap.tap();
  if (LIVE) { const url = `https://t.me/${EL.BOT}?startapp=ref_${EL.me ? EL.me.id : ''}`; return EL.openLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent('Hatch eggs with me 🥚')}`); }
  toast('Invite link copied · t.me/hatchapp?start=sasha');
});
$('#openChat').addEventListener('click', () => { if (!chosen) return; closeSheet('sendSheet'); setTimeout(() => openChat(chosen), 200 * K); });
(function wall() {
  let s = ''; let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 70; i++) { const x = rnd() * 420, y = rnd() * 900, r = 6 + rnd() * 8, rot = rnd() * 360;
    s += rnd() > .5 ? `<ellipse cx="${x}" cy="${y}" rx="${r * .78}" ry="${r}" transform="rotate(${rot} ${x} ${y})" fill="none" stroke="currentColor" stroke-width="1.4"/>` : `<circle cx="${x}" cy="${y}" r="${r * .25}" fill="currentColor"/>`; }
  const w = $('#wall'); w.setAttribute('viewBox', '0 0 420 900'); w.setAttribute('preserveAspectRatio', 'xMidYMid slice'); w.style.color = 'rgba(255,255,255,.07)'; w.innerHTML = s;
})();
let chatWho = null;
function openChat(id) {
  chatWho = id; const p = P[id];
  $('#chatName').textContent = p.n; $('#chatSt').textContent = p.group ? '5 members, 2 online' : 'online'; $('#chatSt').classList.remove('typing');
  $('#chatAva').innerHTML = avatar(id, 40);
  $('#cbody').innerHTML = `<div class="date">Today</div>
    <div class="msg in">${p.group ? '<b style="color:#ff8a65;font-size:14px;display:block">Mia</b>' : ''}are you playing the egg thing?<span class="tm">14:02</span></div>
    <div class="msg out">yes! sending you one rn<span class="tm">14:03 ${ICO.checks}</span></div>`;
  $('#fld').className = 'fld glass'; $('#fld').textContent = 'Message'; $('#inlineRes').classList.remove('on');
  $('#chat').classList.add('open'); stack.push('chat'); syncBack(); pauseEgg(true);
  setTimeout(typeInline, 550 * K);
}
async function typeInline() {
  const f = $('#fld'); f.className = 'fld glass has'; const txt = '@hatchapp '; f.innerHTML = '<span class="bot"></span><span class="caret"></span>';
  for (let i = 1; i <= txt.length; i++) { f.firstChild.textContent = txt.slice(0, i); await wait(85); }
  renderInline(); $('#inlineRes').classList.add('on'); hap.sel();
}
// pick which egg from your tray to send
function renderInline() {
  const cnt = k => S.tray.filter(x => x === k).length;
  $('#inlineRes').innerHTML = `<div class="ih"><span><b>Egg</b> · ${S.eggs} in your tray</span><span>Hatch within 24h</span></div><div class="items">${TYPE_KEYS.map(k => { const c = cnt(k), T_ = TYPES[k]; return `<div class="ires ${c ? '' : 'none'}" data-ir="${k}"><div class="im" style="background:${T_.bg}">${eggImg(54, false, k)}<span class="lock" style="background:rgba(0,0,0,.35)">×${c}</span></div><div class="nm">${T_.n}</div><div class="rw">${c ? T_.d : 'None in your tray'}</div></div>`; }).join('')}</div>`;
}
$('#inlineRes').addEventListener('click', e => {
  const r = e.target.closest('[data-ir]'); if (!r) return; const k = r.dataset.ir, it = { k, n: TYPES[k].n };
  if (!S.tray.includes(k)) { hap.err ? hap.err() : hap.tap(); toast(`No ${lname(k)}s in your tray yet`); return; }
  hap.tap('medium'); sendEgg(it);
});
let msgN = 0;
async function sendEgg(it) {
  S.tray.splice(S.tray.indexOf(it.k), 1); renderTray();
  $('#inlineRes').classList.remove('on'); $('#fld').className = 'fld glass'; $('#fld').textContent = 'Message';
  const id = 'em' + (++msgN); const who = chatWho; const bonus = TYPES[it.k].rw;
  const cap = { egg: ['An egg for you 🥚', 'Hatch it within 24 hours — you both get <b>+5 EGG</b>.'], golden: ['A golden egg for you ✨', 'Worth ×3 — hatch it and you both get <b>+15 EGG</b>.'],
    diamond: ['A diamond egg 💎', 'One of the rarest eggs. Hatch it — you both get <b>+50 EGG</b>.'], cocoon: ['A Cocoon egg 🥚', 'Powered by Cocoon — Telegram’s confidential compute network on TON. Hatch it — you both get <b>+40 EGG</b>.'] }[it.k];
  $('#cbody').insertAdjacentHTML('beforeend', `<div class="msg out eggMsg" id="${id}"><div class="media" data-k="${it.k}" style="background:${TYPES[it.k].bg}"><div class="rays"></div><span class="tagS">${eggImg(14, false, it.k)} ${it.n.toUpperCase()}</span><img class="egg" src="${SNAP[it.k]}" alt=""></div>
    <div class="cap"><div class="t">${cap[0]}</div><div class="s">${cap[1]}</div></div><div class="via">via @hatchapp<span class="tm" style="color:inherit">${nowT()} ${ICO.checks}</span></div></div>
    <div class="ikb" id="${id}k"><button>Hatch the Egg</button></div>`);
  scrollChat();
  PENDING.unshift({ who, sent: 'just now', left: 24 * 3600 }); renderLists();
  await wait(1100); if (chatWho !== who) return;
  const st = $('#chatSt'); st.textContent = P[who].group ? 'Mia is typing…' : 'typing…'; st.classList.add('typing');
  await wait(1400); if (chatWho !== who) return;
  friendHatch(id, who, bonus, it.k);
}
async function friendHatch(id, who, bonus, k = 'egg') {
  const m = $('#' + id); if (!m) return; const name = P[who].group ? 'Mia' : P[who].f;
  const egg = m.querySelector('.egg'); for (const r of [-12, 10, -6]) { egg.style.transform = `rotate(${r}deg) scale(1.05)`; await wait(130); }
  egg.src = SNAP['c_' + k]; egg.style.transform = 'scale(1.12)'; setTimeout(() => egg.style.transform = '', 260 * K);
  $('#' + id + 'k').innerHTML = `<button class="done">${ICO.check.replace('viewBox', 'width="16" height="16" viewBox')} Hatched by ${name}</button>`;
  m.querySelector('.cap .t').textContent = 'Egg hatched 🐣';
  const st = $('#chatSt'); st.classList.remove('typing'); st.textContent = P[who].group ? '5 members, 3 online' : 'online';
  $('#cbody').insertAdjacentHTML('beforeend', `<div class="svc">${eggImg(16, false, k)} ${name} hatched your ${lname(k)} · +${bonus} EGG each</div>`);
  await wait(700);
  $('#cbody').insertAdjacentHTML('beforeend', `<div class="msg in">${P[who].group ? '<b style="color:#ff8a65;font-size:14px;display:block">Mia</b>' : ''}it cracked!! sending one back 😄<span class="tm">${nowT()}</span></div>`);
  scrollChat(); hap.ok();
  addBal(bonus); toast(`+${bonus} EGG · ${name} hatched your ${lname(k)}`, k);
  const pi = PENDING.findIndex(x => x.who === who && x.sent === 'just now'); if (pi >= 0) PENDING.splice(pi, 1);
  HATCHED.unshift({ who, when: 'Just now', amt: bonus, by: P[who].group ? 'Mia' : null, k }); HATCHED = HATCHED.slice(0, 4); renderLists();
}
function scrollChat() { const b = $('#cbody'); b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }); }
function nowT() { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function closeChat() { $('#chat').classList.remove('open'); chatWho = null; const i = stack.indexOf('chat'); if (i >= 0) stack.splice(i, 1); syncBack(); pauseEgg(false); }
$('#chatBack').addEventListener('click', () => { hap.tap(); closeChat(); });

/* ================= LEAGUE ================= */
function openLeague(start) {
  const cur = leagueOf(S.bal); let view = start ?? cur;
  const sh = $('#leagueSheet');
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl">Leagues</div><span style="width:44px"></span></div>
    <div class="sbody"><div class="lgCarousel" id="lgCar">${LEAGUES.map((l, i) => `<div class="lgItem" data-l="${i}">${badge(i, 110)}<div class="n">${l.n}</div><div class="r">${i < LEAGUES.length - 1 ? `${compact(l.min)} – ${compact(LEAGUES[i + 1].min)} EGG` : `${compact(l.min)}+ EGG`}</div></div>`).join('')}</div>
    <div class="lgDots">${LEAGUES.map((_, i) => `<i data-d="${i}"></i>`).join('')}</div><div id="lgBody"></div></div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('leagueSheet');
  const car = $('#lgCar'); const items = $$('.lgItem', car);
  const setView = (i, scroll) => {
    view = i; items.forEach((el, k) => el.classList.toggle('cur', k === i)); $$('.lgDots i', sh).forEach((d, k) => d.classList.toggle('on', k === i));
    if (scroll) car.scrollTo({ left: items[i].offsetLeft - (car.clientWidth - items[i].offsetWidth) / 2, behavior: scroll === 'instant' ? 'instant' : 'smooth' });
    renderLeagueBody(i, cur);
  };
  let st; car.addEventListener('scroll', () => { clearTimeout(st); st = setTimeout(() => { const c = car.scrollLeft + car.clientWidth / 2; let best = 0, bd = 1e9; items.forEach((el, k) => { const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - c); if (d < bd) { bd = d; best = k; } }); if (best !== view) { hap.sel(); setView(best); } }, 80); }, { passive: true });
  items.forEach((el, k) => el.addEventListener('click', () => setView(k, true)));
  openSheet('leagueSheet'); requestAnimationFrame(() => setView(view, 'instant'));
}
function renderLeagueBody(i, cur) {
  const L = LEAGUES[i], next = LEAGUES[i + 1];
  const players = [['ana', 48210], ['ravi', 44102], ['lu', 39850], ['olga', 31270], ['kai', 26400], ['mia', 21980], ['me', S.bal], ['emma', 11920], ['nina', 10870], ['leo', 10310]];
  const mine = i === cur;
  let prog = '';
  if (mine && next) { const p = (S.bal - L.min) / (next.min - L.min); prog = `<div class="card lgProg"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:16px">${fmt(next.min - S.bal)} EGG to ${next.n}</b><span style="font-size:13px;color:var(--sec)">${Math.round(p * 100)}%</span></div><div class="bar"><i style="width:${p * 100}%;background:linear-gradient(90deg,${L.c[0]},${L.c[1]})"></i></div><div class="tl"><span>${L.n} · ${fmt(S.bal)}</span><span>${next.n} · ${compact(next.min)}</span></div></div>`; }
  else if (i > cur) prog = `<div class="card lgProg"><b style="font-size:16px">Reach ${compact(L.min)} EGG to unlock</b><div style="font-size:13px;color:var(--sec);margin-top:4px">You need ${fmt(L.min - S.bal)} more EGG.</div></div>`;
  else prog = `<div class="card lgProg"><b style="font-size:16px">You passed this league ✓</b><div style="font-size:13px;color:var(--sec);margin-top:4px">Leagues never drop during a season.</div></div>`;
  const perks = `<div class="hdr">${L.n} perks</div><div class="card perks">
    <div class="row"><span class="pi">${eggImg(20)}</span><div class="main"><div class="t" style="font-size:16px">${L.perk.split(' · ')[0]}</div><div class="s">More eggs to send every day</div></div></div>
    ${L.perk.includes('×') ? `<div class="row"><span class="pi" style="color:var(--yolk)">${ICO.bolt}</span><div class="main"><div class="t" style="font-size:16px">${L.perk.split(' · ')[1]}</div><div class="s">Every egg your friends hatch is worth more</div></div></div>` : ''}
    <div class="row"><span class="pi">${badge(i, 18)}</span><div class="main"><div class="t" style="font-size:16px">${L.n} badge on your profile</div><div class="s">Shown next to your name in @egg messages</div></div></div></div>`;
  const lb = mine ? `<div class="hdr">${L.n} League · ${fmt(24810)} players</div><div class="card">
    <div class="zone up">Top 100 share 1M EGG at season end</div>
    ${players.map(([id, b], k) => `<div class="row lbrow ${id === 'me' ? 'me' : ''}">${k < 3 ? MEDAL(k + 1) : `<span class="rank">${id === 'me' ? fmt(S.rank) : k + 1}</span>`}${avatar(id)}<div class="main"><div class="t">${P[id].n}${id === 'me' ? ' <span class="youTag">You</span>' : ''}</div><div class="s">${fmt(b)} EGG</div></div></div>`).join('')}</div>` : '';
  $('#lgBody').innerHTML = prog + perks + lb; animateIn($('#lgBody'));
}

/* ================= SQUAD ================= */
// state: S.squad = squad id or null; the page shows the squad's league + its goal, or the "join a squad" list
S.squad = 'dsn'; let sqView = null;
const SPARK = '<svg class="spk" viewBox="0 0 24 24"><path d="M12 1.5c.6 4.6 2.4 7.4 7.5 8.5-5.1 1.1-6.9 3.9-7.5 8.5-.6-4.6-2.4-7.4-7.5-8.5 5.1-1.1 6.9-3.9 7.5-8.5Z" fill="#fff"/></svg>';
let sqWas;
function renderSquad() {
  const box = $('#squadBody'); if (sqWas !== S.squad) { sqWas = S.squad; $('#pSquad').scrollTop = 0; }
  if (!S.squad) { box.innerHTML = joinHTML(); bindJoin(box); return; }
  const my = sqById(S.squad), myL = sqLeague(my.eggs); if (sqView == null) sqView = myL;
  const L = LEAGUES[sqView], inL = SQUADS.filter(x => sqLeague(x.eggs) === sqView).sort((a, b) => b.eggs - a.eggs);
  const next = SQ_LG[sqView + 1], mine = sqView === myL;
  const goal = mine ? (next ? `<div class="sqNum"><b class="num">${fmt(my.eggs)}</b> / ${compact(next)} eggs</div><div class="sqBar"><i id="sqBarI" style="width:0%;--a:${L.c[0]};--b:${L.c[1]}"></i></div><div class="sqHint">Hatch <b>${compact(next - my.eggs)}</b> more eggs together to move up to <b>${LEAGUES[sqView + 1].n}</b></div>` : `<div class="sqHint">Top league. Stay in the top 10 to share the season prize.</div>`)
    : `<div class="sqHint">${next ? `Squads with ${compact(SQ_LG[sqView])}–${compact(next)} hatched eggs` : `Squads with ${compact(SQ_LG[sqView])}+ hatched eggs`}${sqView > myL ? ` · your squad needs <b>${compact(SQ_LG[sqView] - my.eggs)}</b> more` : ''}</div>`;
  box.innerHTML = `<div class="sqHero" style="--c1:${L.c[1]}">
      <button class="sqArr l" data-arr="-1" ${sqView === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5 7.5 12l7 7"/></svg></button>
      <button class="sqArr r" data-arr="1" ${sqView === LEAGUES.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 5l7 7-7 7"/></svg></button>
      <div class="sqBadge">${badge(sqView, 112)}<i class="s1">${SPARK}</i><i class="s2">${SPARK}</i><i class="s3">${SPARK}</i></div>
      <div class="sqTitle">${L.n} League</div>${goal}</div>
    <div class="card sqMine" id="sqMine">${sqLogo(my, 48)}<div class="main"><div class="t">${my.n}</div><div class="s">Your squad · ${fmt(my.mem)} members · ${badge(myL, 12)} ${LEAGUES[myL].n}</div></div>${ICO.chev}</div>
    <div class="sqActs"><button class="btn" id="sqInvite">${ICO.user}Invite to squad</button><button class="btn sec sq" id="sqChat" aria-label="Squad chat">${ICO.chat}</button></div>
    <div class="hdr">${inL.length} squads in ${L.n}</div>
    <div class="card" style="margin:0 16px" id="lb">${inL.length ? inL.map((x, i) => `<div class="row lbrow ${x.id === S.squad ? 'me' : ''}" data-sq="${x.id}">${i < 3 ? MEDAL(i + 1) : `<span class="rank">${i + 1}</span>`}${sqLogo(x, 40)}<div class="main"><div class="t">${x.n}${x.id === S.squad ? ' <span class="youTag">You</span>' : ''}</div><div class="s">${fmt(x.mem)} members</div></div><div class="eg">${compact(x.eggs)}${eggImg(16)}</div></div>`).join('') : `<div class="row" style="justify-content:center;color:var(--sec)">No squads here yet</div>`}</div>
    <button class="linkBtn" id="sqFind">Find another squad</button>
    <div style="height:110px"></div>`;
  $$('[data-arr]', box).forEach(b => b.onclick = () => { hap.sel(); sqView = clamp(sqView + +b.dataset.arr, 0, LEAGUES.length - 1); renderSquad(); });
  $('#sqMine').onclick = () => { hap.tap(); openSquad(my.id); };
  $('#sqInvite').onclick = () => { hap.tap(); if (LIVE) { const url = `https://t.me/${EL.BOT}?startapp=squad_${my.rid}`; return EL.openLink(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent('Join my Egg squad ' + my.n)}`); } toast('Squad invite link copied'); };
  $('#sqChat').onclick = () => { hap.tap(); if (LIVE) { if (my.link) EL.openLink(my.link); else toast('This squad has no chat yet'); return; } openChat('g2'); };
  $('#sqFind').onclick = () => { hap.tap(); openJoin(); };
  $('#lb').onclick = e => { const r = e.target.closest('[data-sq]'); if (r) { hap.tap(); openSquad(r.dataset.sq); } };
  animateIn($('#lb'));
  if (mine && next) requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('#sqBarI'); b && (b.style.width = (my.eggs - SQ_LG[sqView]) / (next - SQ_LG[sqView]) * 100 + '%'); }));
}
function joinHTML(sheet) {
  return `<div class="joinHero ${sheet ? 'inSheet' : ''}"><div class="eggs3"><img src="${SNAP.golden}" class="e2"><img src="${SNAP.cocoon}" class="e1"><img src="${SNAP.egg}" class="e3"><i class="s1">${SPARK}</i><i class="s2">${SPARK}</i><i class="s3">${SPARK}</i></div>
    <div class="jt">Join a squad</div><div class="js">Hatch eggs together and climb leagues as a team. These squads are recruiting now.</div></div>
    <div class="search sqSearch"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.6-4.6"/></svg><input placeholder="Search squads" data-q></div>
    <div class="card joinList" data-jl></div>
    <div class="joinCta ${sheet ? 'inSheet' : ''}"><button class="btn blue" data-create><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>Create a squad</button></div>`;
}
function joinRows(q = '') {
  const list = q ? SQUADS.filter(x => x.n.toLowerCase().includes(q.toLowerCase())) : RECRUIT.map(sqById);
  return list.filter(x => x.id !== S.squad).map(x => `<div class="row" data-sq="${x.id}">${sqLogo(x, 52)}<div class="main"><div class="t">${x.n}</div><div class="s">${badge(sqLeague(x.eggs), 14)} ${LEAGUES[sqLeague(x.eggs)].n} · ${fmt(x.mem)} members</div></div>${ICO.chev}</div>`).join('') || `<div class="row" style="justify-content:center;color:var(--sec)">No squads found</div>`;
}
function bindJoin(root) {
  const jl = $('[data-jl]', root); jl.innerHTML = joinRows(); animateIn(jl);
  $('[data-q]', root).oninput = e => { jl.innerHTML = joinRows(e.target.value); };
  jl.onclick = e => { const r = e.target.closest('[data-sq]'); if (r) { hap.tap(); openSquad(r.dataset.sq); } };
  $('[data-create]', root).onclick = () => {
    hap.tap();
    if (!LIVE) return toast('Turn any group or channel you own into a squad');
    const cta = $('[data-create]', root).parentElement;
    if (cta.querySelector('input')) return;
    cta.insertAdjacentHTML('afterbegin', `<div class="search" style="margin:0 0 10px"><input placeholder="Squad name" maxlength="24" data-nm style="flex:1;width:100%;background:transparent;border:0;color:inherit;font:inherit;font-size:17px;outline:none;padding:12px 4px"></div><div class="search" style="margin:0 0 10px"><input placeholder="t.me link of your chat (optional)" data-lk style="flex:1;width:100%;background:transparent;border:0;color:inherit;font:inherit;font-size:17px;outline:none;padding:12px 4px"></div>`);
    const b = $('[data-create]', root); b.innerHTML = 'Create'; b.onclick = async () => {
      const name = $('[data-nm]', root).value.trim(), link = $('[data-lk]', root).value.trim();
      try { await EL.call('squad', { action: 'create', name, link }); hap.ok(); toast(`Squad ${name} created`, true); if (stack.includes('joinSheet')) closeSheet('joinSheet'); await loadSquad(); renderSquad(); }
      catch (e) { toast({ 'bad-name': 'Use 3–24 letters, digits or spaces', 'name-taken': 'This name is taken', 'hatch-first': 'Hatch your first egg to create a squad', cooldown: 'You can change squads once a day', 'bad-link': 'The link must be a t.me link' }[e.code] || 'Could not create the squad'); }
    };
  };
}
function openJoin() {
  const sh = $('#joinSheet'); sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl"></div><span style="width:44px"></span></div><div class="sbody">${joinHTML(true)}</div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('joinSheet'); bindJoin(sh); openSheet('joinSheet');
}
function openSquad(id) {
  const x = sqById(id), li = sqLeague(x.eggs), next = SQ_LG[li + 1], mine = id === S.squad, rank = SQUADS.filter(y => sqLeague(y.eggs) === li && y.eggs > x.eggs).length + 1;
  const sh = $('#sqSheet');
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><span></span><span style="width:44px"></span></div>
    <div class="sqCard">${sqLogo(x, 84)}<h3>${x.n}</h3><div class="sub">${badge(li, 16)} ${LEAGUES[li].n} League · #${rank}</div>
      <div class="kv"><div><b class="num">${fmt(x.mem)}</b><span>Members</span></div><div><b class="num">${compact(x.eggs)}</b><span>Eggs hatched</span></div><div><b class="num">${next ? compact(next - x.eggs) : '—'}</b><span>${next ? 'To ' + LEAGUES[li + 1].n : 'Top league'}</span></div></div>
      ${next ? `<div class="sqBar"><i style="width:${(x.eggs - SQ_LG[li]) / (next - SQ_LG[li]) * 100}%;--a:${LEAGUES[li].c[0]};--b:${LEAGUES[li].c[1]}"></i></div>` : ''}
      <p>Every egg a member gets hatched counts for the squad. Move up a league and everyone gets a bigger tray.</p></div>
    <div class="sfoot">${mine ? `<button class="btn sec" data-leave>Leave squad</button>` : `<button class="btn" data-join>Join ${x.n}</button>`}</div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('sqSheet');
  if (LIVE) {
    const act = async (action) => {
      try { await EL.call('squad', action === 'join' ? { action, id: x.rid } : { action }); hap.ok(); closeSheet('sqSheet'); if (stack.includes('joinSheet')) closeSheet('joinSheet'); sqView = null; await loadSquad(); renderSquad(); toast(action === 'join' ? `You joined ${x.n}` : 'You left the squad', action === 'join'); }
      catch (e) { toast({ cooldown: 'You can change squads once a day', full: 'This squad is full', banned: 'Your account can not join squads' }[e.code] || 'Something went wrong'); }
    };
    const jj = sh.querySelector('[data-join]'); jj && (jj.onclick = () => act('join'));
    const ll = sh.querySelector('[data-leave]'); ll && (ll.onclick = () => act('leave'));
    return openSheet('sqSheet');
  }
  const j = sh.querySelector('[data-join]'); j && (j.onclick = () => { hap.ok(); S.squad = id; sqView = null; closeSheet('sqSheet'); if (stack.includes('joinSheet')) closeSheet('joinSheet'); if (!DONE.has('o3')) { DONE.add('o3'); addBal(1000); } renderSquad(); toast(`You joined ${x.n}`, true); });
  const l = sh.querySelector('[data-leave]'); l && (l.onclick = () => { hap.tap(); S.squad = null; sqView = null; closeSheet('sqSheet'); renderSquad(); toast('You left the squad'); });
  openSheet('sqSheet');
}
const MEDAL = n => { const c = [['#ffd45c', '#d99a00'], ['#e3e6ee', '#9aa1b2'], ['#f0b384', '#b86a35']][n - 1]; return `<svg class="medal" viewBox="0 0 26 30"><path d="M8 1h4l2 9H10ZM18 1h-4l-2 9h4Z" fill="${n === 1 ? '#3e88f7' : n === 2 ? '#34c759' : '#ff7aa8'}"/><circle cx="13" cy="19" r="9" fill="url(#m${n})"/><defs><linearGradient id="m${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient></defs><text x="13" y="23" text-anchor="middle" font-size="11" font-weight="800" fill="#fff" font-family="system-ui">${n}</text></svg>`; };
// people leaderboards (live in Stats now)
function peopleLB(kind) {
  const ppl = kind === 'friends' ? ['emma', 'sam', 'leo', 'nina', 'kai'] : ['ana', 'ravi', 'lu', 'olga', 'kai'];
  return ppl.map((id, i) => { const h = [412, 380, 301, 245, 198][i] * (kind === 'friends' ? .3 : 1) | 0; return `<div class="row lbrow">${i < 3 ? MEDAL(i + 1) : `<span class="rank">${i + 1}</span>`}${avatar(id)}<div class="main"><div class="t">${P[id].n}</div><div class="s">${fmt(h)} eggs hatched</div></div></div>`; }).join('')
    + `<div class="row lbrow me"><span class="rank" style="color:var(--text)">${kind === 'friends' ? '3' : '18K'}</span>${avatar('me')}<div class="main"><div class="t">${P.me.n} <span class="youTag">You</span></div><div class="s">168 eggs hatched</div></div></div>`;
}

/* ================= EARN ================= */
const taskState = {}; let TON = 0.42; let dayClaimed = false;
function earnRow(t) {
  const done = DONE.has(t.id) || (t.squad && S.squad), busy = taskState[t.id] === 'busy';
  const right = done ? `<div class="done">${ICO.check}</div>` : busy ? `<span class="spin sm"></span>` : t.prog ? `<span class="prg">${t.prog}</span>${ICO.chev}` : ICO.chev;
  return `<div class="row erow ${done ? 'isdone' : ''}" data-go="${t.id}"><div class="ti">${TI[t.ic][1].replace('stroke="#fff"', 'stroke="currentColor"').replace('fill="#fff"', 'fill="currentColor"')}</div><div class="main"><div class="t">${t.t}</div><div class="rwl">+${fmt(t.rw)}${eggImg(14)}</div></div>${right}</div>`;
}
function liveTaskRow(t) {
  const busy = taskState[t.id] === 'busy', check = taskState[t.id] === 'check';
  const right = t.done ? `<div class="done">${ICO.check}</div>` : busy ? `<span class="spin sm"></span>` : check ? `<span class="prg" style="color:var(--accent)">Check</span>` : ICO.chev;
  const ic = (t.custom ? { channel: 'chan', code: 'star', link: 'story' }[t.type] : { friend: 'invite', friends3: 'invite', squad: 'squad', premium: 'star', streak7: 'day', channel: 'chan', claim: 'mint', transfer: 'send' }[t.id]) || 'hatch';
  const k = 'egg';
  const amt = fmtK(t.reward, 'egg');
  return `<div class="row erow ${t.done ? 'isdone' : ''}" data-go="${t.id}"><div class="ti">${TI[ic][1].replace('stroke="#fff"', 'stroke="currentColor"').replace('fill="#fff"', 'fill="currentColor"')}</div><div class="main"><div class="t">${t.title}</div><div class="rwl">+${amt}${eggImg(14, false, k)}${k !== 'egg' ? ` <span style="opacity:.6">${KIND_UNIT[k]}</span>` : ''}</div></div>${right}</div>`;
}
function renderTasks() {
  if (LIVE) {
    const T = LV.tasks;
    if (!T) { $('#taskBody').innerHTML = '<div class="row" style="justify-content:center;color:var(--sec)"><span class="spin sm"></span></div>'; return; }
    const quests = T.custom || [];
    $('#taskBody').innerHTML = (quests.length ? `<div class="hdr">Specials</div><div class="card" style="margin:0 16px">${quests.map(liveTaskRow).join('')}</div>` : '')
      + `<div class="hdr">Get started</div><div class="card" style="margin:0 16px">${T.list.map(liveTaskRow).join('')}</div>`
      + `<div class="ftr">Tasks are checked by the bot — on Telegram and on TON — and pay once.${T.error ? ' ' + T.error : ''}</div><div style="height:90px"></div>`;
    return;
  }
  $('#taskBody').innerHTML = `<div class="card daily"><div class="ti" style="background:${TI.day[0]}">${TI.day[1]}</div><div class="main"><div class="t">Daily check-in</div><div class="s">Day 5 · come back tomorrow for more</div></div><button class="claim" id="claimDay" ${dayClaimed ? 'disabled' : ''}>${dayClaimed ? 'Claimed' : `+200${eggImg(14)}`}</button></div>`
    + EARN.map(g => `<div class="hdr">${g.h}</div><div class="card" style="margin:0 16px">${g.items.map(earnRow).join('')}</div>`).join('')
    + `<div class="ftr">On TON tasks are paid from your built-in Egg Wallet — no seed phrase, gas is a few cents.</div><div style="height:90px"></div>`;
  const cd = $('#claimDay'); cd.onclick = () => { if (dayClaimed) return; hap.ok(); dayClaimed = true; addBal(200); toast('+200 EGG · day 5 check-in', true); renderTasks(); };
}
const allTasks = () => EARN.flatMap(g => g.items);
const TASK_WHY = { 'not-joined': 'Join the chat first, then tap Check', 'play-first': 'Hatch or send your first egg to unlock tasks', 'wrong-code': 'That is not the code', 'check-failed': 'Telegram did not answer, try again', banned: 'Your account can not earn right now', supply: 'All EGG are out' };
function openCode(t) {
  const sh = $('#txSheet');
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><span></span><span style="width:44px"></span></div>
    <div class="txc"><div class="aic" style="background:radial-gradient(circle at 50% 40%,#3a2a10,#141414)">${eggImg(52)}</div><h3>${t.title}</h3><p>${t.hint || 'Enter the secret code'}</p>
      <div class="search" style="margin:14px 0 0"><input data-code placeholder="Code" autocomplete="off" style="flex:1;width:100%;background:transparent;border:0;color:inherit;font:inherit;font-size:17px;outline:none;padding:12px 4px"></div></div>
    <div class="btns2"><button class="btn sec" data-c="0">Cancel</button><button class="btn" data-c="1">Check</button></div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('txSheet');
  sh.querySelector('[data-c="0"]').onclick = () => closeSheet('txSheet');
  sh.querySelector('[data-c="1"]').onclick = async () => {
    const code = sh.querySelector('[data-code]').value.trim(); if (!code) return;
    try { const r = await EL.call('tasks', { action: 'check', id: t.id, code }); if (r.ok) { hap.ok(); closeSheet('txSheet'); toast(`+${fmtK(t.reward, 'egg')} EGG · ${t.title}`, true); LV.tasks = await EL.call('tasks', {}); renderTasks(); loadEggs(); } else toast(TASK_WHY[r.reason] || 'Not done yet'); }
    catch (_) { toast('Could not check, try again'); }
  };
  openSheet('txSheet');
}
async function liveTask(id) {
  const T = LV.tasks; if (!T) return;
  const t = [...(T.custom || []), ...T.list].find(x => x.id === id); if (!t || t.done || taskState[id] === 'busy') return;
  hap.tap();
  if (t.custom && t.type === 'code') return openCode(t);
  if (t.custom && taskState[id] !== 'check') {
    // first tap: go and do it; the second tap asks the bot to check
    if (t.url) EL.openLink(t.url);
    taskState[id] = 'check'; renderTasks(); return;
  }
  if (!t.custom) {
    if (t.id === 'squad') return setTab('pSquad');
    if (t.id === 'friend' || t.id === 'friends3') return openSend();
    if (t.id === 'claim' || t.id === 'transfer') { location.href = '/'; return; }
  }
  taskState[id] = 'busy'; renderTasks();
  try {
    if (t.custom) {
      const r = await EL.call('tasks', { action: 'check', id });
      delete taskState[id];
      if (r.ok) { hap.ok(); toast(`+${fmtK(t.reward, 'egg')} EGG · ${t.title}`, true); loadEggs(); }
      else toast(TASK_WHY[r.reason] || 'Not done yet');
      LV.tasks = await EL.call('tasks', {});
    } else {
      const r = await EL.call('tasks', {});
      LV.tasks = r; delete taskState[id];
      const now = r.list.find(x => x.id === id);
      if (now && now.done) { hap.ok(); toast(`Done · ${t.title}`, true); loadEggs(); } else toast('Not done yet');
    }
  } catch (_) { delete taskState[id]; toast('Could not check, try again'); }
  renderTasks();
}
$('#taskBody').addEventListener('click', e => {
  const r = e.target.closest('[data-go]'); if (!r) return; if (LIVE) return liveTask(r.dataset.go); const t = allTasks().find(x => x.id === r.dataset.go); if (!t || DONE.has(t.id) || taskState[t.id]) return; hap.tap();
  if (t.squad) { setTab('pSquad'); return; }
  if (t.tx) return openTx(t);
  if (t.prog) { toast(t.ic === 'invite' ? 'Invite link copied — 1 of 3 friends joined' : `Keep going — ${t.prog} done`); return; }
  verifyTask(t);
});
async function verifyTask(t) { taskState[t.id] = 'busy'; renderTasks(); await wait(1100); delete taskState[t.id]; DONE.add(t.id); renderTasks(); hap.ok(); addBal(t.rw); toast(`+${fmt(t.rw)} EGG · ${t.t}`, true); }
function openTx(t) {
  const sh = $('#txSheet');
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><span></span><span style="width:44px"></span></div>
    <div class="txc"><div class="aic" style="background:radial-gradient(circle at 50% 40%,#3a2a10,#141414)">${eggImg(52)}</div><h3>${t.tx.what}</h3><p>Paid from your <b style="color:var(--text)">Egg Wallet</b></p>
      <div class="tcard"><div style="font-size:13px;opacity:.75">Network fee</div><div class="amt">−${t.tx.amt}<small>TON</small></div><div class="to">to ${t.tx.to}</div></div>
      <div class="fee">You’ll get <b style="color:var(--yolk)">+${fmt(t.rw)} EGG</b> once it’s confirmed</div></div>
    <div class="btns2"><button class="btn sec" data-c="0">Cancel</button><button class="btn" data-c="1">${ICO.face}Confirm</button></div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('txSheet');
  sh.querySelector('[data-c="0"]').onclick = () => closeSheet('txSheet');
  sh.querySelector('[data-c="1"]').onclick = async e => { const b = e.currentTarget; hap.tap('heavy'); b.innerHTML = '<span class="spin"></span>'; await wait(1200); hap.ok(); closeSheet('txSheet'); TON = Math.max(0, TON - +t.tx.amt); taskState[t.id] = 'busy'; renderTasks(); await wait(900); delete taskState[t.id]; DONE.add(t.id); renderTasks(); addBal(t.rw); toast(`+${fmt(t.rw)} EGG · transaction confirmed`, true); const c = document.createElement('div'); c.className = 'confetti'; screen.appendChild(c); confetti(c); setTimeout(() => c.remove(), 2400 * K); };
  openSheet('txSheet');
}

/* ================= DASHBOARD (season-based) ================= */
function series(n, seed, base, amp) { let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const out = []; let v = base; for (let i = 0; i < n; i++) { v = Math.max(1, v + (r() - .42) * amp); out.push(Math.round(v)); } return out; }
const BYTYPE = [['egg', 148], ['golden', 41], ['cocoon', 14], ['diamond', 4]];
function liveLB() {
  const lb = LV.lb; if (!lb) return '<div class="row" style="justify-content:center;color:var(--sec)"><span class="spin sm"></span></div>';
  const rows = lb.top.slice(0, 10).map((x, i) => `<div class="row lbrow ${x.id === lb.me.id ? 'me' : ''}">${i < 3 ? MEDAL(i + 1) : `<span class="rank">${x.rank}</span>`}${avatar(x.id === lb.me.id ? 'me' : person(x.id, /^@/.test(x.name || '') ? x.name.slice(1) : null, /^@/.test(x.name || '') ? null : x.name, x.photo))}<div class="main"><div class="t">${x.name || 'Player'}${x.id === lb.me.id ? ' <span class="youTag">You</span>' : ''}</div><div class="s">${fmtK(x.score, 'egg')} EGG</div></div></div>`).join('');
  const inTop = lb.top.slice(0, 10).some(x => x.id === lb.me.id);
  return (rows || '<div class="row" style="justify-content:center;color:var(--sec)">Nobody yet — be the first</div>') + (inTop ? '' : `<div class="row lbrow me"><span class="rank" style="color:var(--text)">${lb.me.rank ? compact(lb.me.rank) : '—'}</span>${avatar('me')}<div class="main"><div class="t">${P.me.n} <span class="youTag">You</span></div><div class="s">${fmtK(lb.me.score, 'egg')} EGG</div></div></div>`);
}
function renderStatsLive() {
  const st = LV.stats; const issued = st ? EL.units(st.issued) : 0, today = st ? EL.units(st.stats.today) : 0, pct = issued / 1e9;
  const kinds = st && st.kinds ? st.kinds : { 1: '0', 2: '0', 3: '0', 4: '0' };
  const by = TYPE_KEYS.map(k => [k, EL.units(kinds[KIND_ID[k]], KIND_DEC[k])]);
  $('#stSub').textContent = 'Live · all of Telegram';
  $('#statsBody').innerHTML = `
  <div class="card goalHero"><div class="glow"></div><div class="lab">1,000,000,000 EGG · ever</div>
    <div class="bn">${eggImg(40)}<span class="num" id="gNum">0</span></div><div style="font-size:15px;color:var(--sec);margin-top:2px">EGG hatched so far</div>
    <div class="meter"><i id="gBar" style="width:0%"></i></div>
    <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--sec);margin-top:8px"><span>${st ? fmt(st.stats.users) : '—'} players</span><span>${(pct * 100).toFixed(3)}%</span></div>
    <div class="row3"><div><b>${compact(today)}</b><span>EGG today</span></div><div><b>${st ? compact(st.stats.newUsersToday) : '—'}</b><span>New players today</span></div><div><b>${st ? compact(st.stats.eggHatches) : '—'}</b><span>Eggs hatched in chats</span></div></div></div>
  <div class="card supply" style="margin-top:12px"><div style="font-weight:600;font-size:17px;letter-spacing:-.4px">Your eggs</div><div style="font-size:13px;color:var(--sec);margin-top:2px">Each kind is its own token in the Egg SFT-Jetton</div>
    <div class="rlegend">${TYPE_KEYS.map(k => `<span>${eggImg(16, false, k)}${TYPES[k].n}<b>${fmtK(LV.balances[KIND_ID[k]], k)}</b></span>`).join('')}</div></div>
  <div class="hdr">Leaderboard</div>
  <div class="seg" id="stLbSeg"><div class="sp"></div><button class="${!LV.lbAll ? 'on' : ''}" data-v="week">This week</button><button class="${LV.lbAll ? 'on' : ''}" data-v="all">All time</button></div>
  <div class="card" style="margin:10px 0 0" id="stLb">${liveLB()}</div>
  <div class="card supply" style="margin-top:12px"><div style="font-weight:600;font-size:17px;letter-spacing:-.4px">Rare eggs in the world</div><div style="font-size:13px;color:var(--sec);margin-top:2px">Tokens of each kind given out so far</div>
    <div class="rlegend">${by.map(([k, v]) => `<span><i style="background:${TYPES[k].col}"></i>${eggImg(16, false, k)}${TYPES[k].n}<b>${compact(v)}</b></span>`).join('')}</div></div>
  <div style="height:110px"></div>`;
  requestAnimationFrame(() => placeSeg($('#stLbSeg')));
  $('#stLbSeg').onclick = async e => { const b = e.target.closest('button'); if (!b) return; hap.sel(); segSet($('#stLbSeg'), b); LV.lbAll = b.dataset.v === 'all'; LV.lb = null; $('#stLb').innerHTML = liveLB(); try { LV.lb = await EL.call('leaderboard', { scope: LV.lbAll ? 'all' : 'week' }); } catch (_) {} $('#stLb').innerHTML = liveLB(); animateIn($('#stLb')); };
  requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('#gBar'); b && (b.style.width = Math.max(.5, pct * 100) + '%'); countUp($('#gNum'), issued, 1400); }));
}
function renderStats() {
  if (LIVE) return renderStatsLive();
  const D = SEASON.day, N = SEASON.days;
  $('#stSub').textContent = `Season 1 · Day ${D} of ${N}`;
  const sent = series(D, 11, 6, 3.2), hatched = sent.map((v, i) => Math.max(0, Math.round(v * (.62 + .25 * Math.sin(i / 4)))));
  const totS = sent.reduce((a, b) => a + b, 0), totH = hatched.reduce((a, b) => a + b, 0);
  const pct = SEASON.hatched / SEASON.goal, proj = clamp((SEASON.hatched + SEASON.perDay * (N - D)) / SEASON.goal, 0, 1.2);
  const finishDay = Math.ceil(D + (SEASON.goal - SEASON.hatched) / SEASON.perDay);
  $('#statsBody').innerHTML = `
  <div class="card goalHero"><div class="glow"></div><div class="lab">Season goal · all of Telegram</div>
    <div class="bn">${eggImg(40)}<span class="num">1,000,000,000</span></div><div style="font-size:15px;color:var(--sec);margin-top:2px">eggs to hatch together</div>
    <div class="meter"><i id="gBar" style="width:0%"></i><span class="pj" style="left:${Math.min(100, proj * 100)}%" title="Projected"></span></div>
    <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--sec);margin-top:8px"><span><b style="color:var(--text)" class="num" id="gNum">0</b> hatched</span><span>${(pct * 100).toFixed(1)}%</span></div>
    <div class="row3"><div><b>${compact(SEASON.perDay)}</b><span>Hatched per day</span></div><div><b>Day ${finishDay}</b><span>Projected finish</span></div><div><b>${N - D}</b><span>Days left</span></div></div></div>
  <div class="hdr">Leaderboard</div>
  <div class="seg" id="stLbSeg"><div class="sp"></div><button class="on" data-v="all">Top hatchers</button><button data-v="friends">Friends</button></div>
  <div class="card" style="margin:10px 0 0" id="stLb">${peopleLB('all')}</div>
  <div class="card season" style="margin-top:12px"><div class="d"><b>Season 1 · Day ${D}</b><span>Ends on day ${N} · ${N - D} days left</span></div><div class="dots">${Array.from({ length: N }, (_, i) => `<i class="${i < D - 1 ? 'on' : i === D - 1 ? 'today' : ''}"></i>`).join('')}</div></div>
  <div class="card supply" style="margin-top:12px"><div style="font-weight:600;font-size:17px;letter-spacing:-.4px">Eggs by type</div><div style="font-size:13px;color:var(--sec);margin-top:2px">Everything you sent this season · ${fmt(BYTYPE.reduce((a, b) => a + b[1], 0))} eggs</div>
    <div class="segbar">${BYTYPE.map(([k, v]) => { const pc = Math.round(v / BYTYPE.reduce((a, b) => a + b[1], 0) * 100); return `<div style="flex:${v} 1 0;background:${TYPES[k].col}">${pc >= 10 ? pc + '%' : ''}</div>`; }).join('')}</div>
    <div class="rlegend">${BYTYPE.map(([k, v]) => `<span><i style="background:${TYPES[k].col}"></i>${eggImg(16, false, k)}${TYPES[k].n}<b>${v}</b></span>`).join('')}</div></div>
  <div class="card chartCard" style="margin-top:12px"><div class="ch"><div><div class="l">Your EGG this season</div><div class="v num">${fmt(S.bal)}</div></div><div class="dl">+${fmt(S.today)} today</div></div>
    <div class="legend"><span><i style="background:var(--s1)"></i>Eggs sent</span><span><i style="background:var(--s2)"></i>Eggs hatched</span></div>
    <div class="chartWrap" id="cw"></div></div>
  <div class="kpis" style="margin-top:10px">
    ${kpi('Eggs sent', fmt(totS), '+12 this week', sent)}${kpi('Hatched by friends', fmt(totH), '+9 this week', hatched)}
    ${kpi('Hatch rate', Math.round(totH / totS * 100) + '%', '+4 pts', hatched.map((h, i) => h / Math.max(1, sent[i])))}${kpi('Streak', '12 days', 'Best: 19', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])}
  </div>
  <div class="card tree treeMini" style="margin-top:12px" id="treeCard"><div class="th2"><div><div class="t">Your egg tree</div><div class="s">${TREE.total} eggs grew from the ${TREE.gens[1]} you sent</div></div><span class="pill acc">Open</span></div>
    <svg class="eggTree" id="treeMini" viewBox="0 0 340 430" style="height:300px"></svg>
    <div class="gens">${[['You', 1, 0], ['Friends', TREE.gens[1], 1], ['2nd gen', TREE.gens[2], 2], ['3rd gen', TREE.gens[3], 3]].map(([l, v, g]) => `<div><b>${v}</b><i style="background:${GEN_COL[g]}"></i>${l}</div>`).join('')}</div></div>
  <div class="card supply" style="margin-top:12px"><div style="font-weight:600;font-size:17px;letter-spacing:-.4px">Activity</div><div style="font-size:13px;color:var(--sec);margin-top:2px">Eggs you sent each day of the season</div>
    <div class="heatS" id="heat"></div><div style="display:flex;justify-content:flex-end;align-items:center;gap:4px;font-size:11px;color:var(--sec);margin-top:8px">Less ${[.12, .3, .5, .75, 1].map(o => `<i style="width:10px;height:10px;border-radius:3px;background:var(--s1);opacity:${o}"></i>`).join('')} More</div></div>
  <div style="height:8px"></div>`;
  lineChart($('#cw'), sent, hatched);
  requestAnimationFrame(() => placeSeg($('#stLbSeg')));
  $('#stLbSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; hap.sel(); segSet($('#stLbSeg'), b); $('#stLb').innerHTML = peopleLB(b.dataset.v); animateIn($('#stLb')); };
  drawTree($('#treeMini'), { mini: true });
  $('#treeCard').onclick = () => { hap.tap(); openTree(); };
  const mx = Math.max(...sent);
  $('#heat').innerHTML = Array.from({ length: N }, (_, i) => { if (i >= D) return '<i class="fut"></i>'; const v = sent[i] / mx; const o = v < .2 ? .12 : v < .4 ? .3 : v < .6 ? .5 : v < .8 ? .75 : 1; return `<i class="${i === D - 1 ? 'today' : ''}" style="background:var(--s1);opacity:${o}" title="Day ${i + 1}: ${sent[i]} eggs"></i>`; }).join('');
  requestAnimationFrame(() => requestAnimationFrame(() => { const b = $('#gBar'); b && (b.style.width = pct * 100 + '%'); countUp($('#gNum'), SEASON.hatched, 1400); }));
}
function countUp(el, to, ms) { const t0 = performance.now(); const step = t => { const k = clamp((t - t0) / (ms * K)); el.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
function kpi(l, v, d, data) {
  const max = Math.max(...data), min = Math.min(...data); const pts = data.map((y, i) => `${(i / (data.length - 1) * 100).toFixed(1)},${(26 - (y - min) / Math.max(1e-6, max - min) * 22).toFixed(1)}`);
  const last = pts[pts.length - 1].split(',');
  return `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="dl up">${d}</div><svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none"><polyline points="${pts.join(' ')}" fill="none" stroke="var(--sec)" stroke-width="1.6" stroke-opacity=".55" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.5" fill="var(--s1)" vector-effect="non-scaling-stroke"/></svg></div>`;
}
function lineChart(box, a, b) {
  // x axis = the whole season (day 1 … 66); data so far, the rest is upcoming
  const W = 345, H = 170, pl = 12, pr = 36, pt = 10, pb = 22; const N = SEASON.days, n = a.length; const max = Math.ceil(Math.max(...a) * 1.15);
  const x = i => pl + i / (N - 1) * (W - pl - pr), y = v => pt + (1 - v / max) * (H - pt - pb);
  const path = d => d.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const area = d => path(d) + `L${x(n - 1)} ${H - pb}L${x(0)} ${H - pb}Z`;
  const ticks = [0, Math.round(max / 2), max];
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
    ${ticks.map(t => `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="var(--grid)"/><text x="${W - pr + 6}" y="${y(t) + 4}" font-size="11" fill="var(--sec)">${t}</text>`).join('')}
    <rect x="${x(n - 1)}" y="${pt}" width="${x(N - 1) - x(n - 1)}" height="${H - pt - pb}" fill="var(--fill2)" opacity=".5" rx="6"/>
    <text x="${(x(n - 1) + x(N - 1)) / 2}" y="${(H - pb + pt) / 2 + 4}" font-size="12" fill="var(--sec)" text-anchor="middle">${N - n} days to go</text>
    <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--s2)" stop-opacity=".28"/><stop offset="1" stop-color="var(--s2)" stop-opacity="0"/></linearGradient></defs>
    <path d="${area(b)}" fill="url(#ga)"/>
    <path class="ln" d="${path(a)}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <path class="ln" d="${path(b)}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <text x="${pl}" y="${H - 4}" font-size="11" fill="var(--sec)">Day 1</text><text x="${x(n - 1)}" y="${H - 4}" font-size="11" fill="var(--sec)" text-anchor="middle">Today</text><text x="${W - pr}" y="${H - 4}" font-size="11" fill="var(--sec)" text-anchor="end">Day ${N}</text>
    <line id="xh" y1="${pt}" y2="${H - pb}" stroke="var(--sec)" stroke-opacity=".5" stroke-dasharray="3 3" opacity="0"/>
    <circle id="xa" r="4.5" fill="var(--s1)" stroke="var(--card)" stroke-width="2" opacity="0"/><circle id="xb" r="4.5" fill="var(--s2)" stroke="var(--card)" stroke-width="2" opacity="0"/>
    <rect x="${pl}" y="0" width="${x(n - 1) - pl}" height="${H}" fill="transparent"/></svg><div class="tip" id="tip"></div>`;
  $$('.ln', box).forEach(p => { const L = p.getTotalLength(); p.style.strokeDasharray = L; p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 1000 * K, easing: 'cubic-bezier(.3,.8,.3,1)' }); });
  const svg = box.querySelector('svg'), tip = $('#tip', box);
  const move = e => {
    const r = svg.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * W; const i = Math.round(clamp((px - pl) / (x(n - 1) - pl)) * (n - 1));
    const xi = x(i); ['#xh', '#xa', '#xb'].forEach(s => $(s, box).setAttribute('opacity', 1));
    $('#xh', box).setAttribute('x1', xi); $('#xh', box).setAttribute('x2', xi); $('#xa', box).setAttribute('cx', xi); $('#xa', box).setAttribute('cy', y(a[i])); $('#xb', box).setAttribute('cx', xi); $('#xb', box).setAttribute('cy', y(b[i]));
    tip.innerHTML = `<div style="color:var(--sec)">Day ${i + 1}${i === n - 1 ? ' · today' : ''}</div><div class="r"><i style="background:var(--s1)"></i>Sent <b>${a[i]}</b></div><div class="r"><i style="background:var(--s2)"></i>Hatched <b>${b[i]}</b></div>`;
    tip.style.opacity = 1; const tx = xi / W * r.width / V.sc; tip.style.left = Math.min(r.width / V.sc - 110, Math.max(0, tx - 50)) + 'px';
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tip.style.opacity = 0; ['#xh', '#xa', '#xb'].forEach(s => $(s, box).setAttribute('opacity', 0)); });
}

/* ================= EGG TREE (egg-shaped, clickable) ================= */
const GEN_COL = ['var(--yolk)', '#2f6fd0', '#5f9cf0', '#9cc4f7'];
const FIRST = ['Emma', 'Leo', 'Nina', 'Sam', 'Kai', 'Mia', 'Olga', 'Ravi', 'Lu', 'Ana', 'Ivan', 'Zoe', 'Omar', 'Yuki', 'Ben', 'Ada', 'Tom', 'Lea', 'Max', 'Ines', 'Noah', 'Ela', 'Jon', 'Sara', 'Dan', 'Kim', 'Ari', 'Liv', 'Eli', 'Rae'];
const LAST = ['W.', 'M.', 'P.', 'O.', 'T.', 'R.', 'I.', 'S.', 'C.', 'K.', 'B.', 'D.', 'L.', 'N.', 'H.', 'F.'];
const TREE = (() => {
  let s = 21; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const root = { id: 0, g: 0, name: 'You', kids: [], c: 5 }; const all = [root]; const gens = [1, 0, 0, 0];
  const mk = (par, g) => { const n = { id: all.length, g, par, kids: [], name: FIRST[(r() * FIRST.length) | 0] + ' ' + LAST[(r() * LAST.length) | 0], c: (r() * 7) | 0, day: Math.max(1, Math.min(SEASON.day, (par.day || 1) + 1 + ((r() * 6) | 0))) }; par.kids.push(n); all.push(n); gens[g]++; return n; };
  for (let i = 0; i < 24; i++) mk(root, 1);
  root.kids.forEach(k => { const c = r() < .2 ? 0 : 1 + ((r() * r() * 9) | 0); for (let i = 0; i < c; i++) mk(k, 2); });
  all.filter(n => n.g === 2).forEach(k => { const c = r() < .35 ? 0 : 1 + ((r() * r() * 7) | 0); for (let i = 0; i < c; i++) mk(k, 3); });
  const size = n => (n.size = 1 + n.kids.reduce((a, k) => a + size(k), 0));
  size(root);
  return { root, all, gens, total: all.length - 1 };
})();
// egg silhouette: θ=0 at the top (narrow end). Point on an egg contour scaled by k.
const EGGC = { cx: 170, cy: 228, A: 150, B: 196 };
function eggPt(th, k) { const x = EGGC.cx + EGGC.A * k * Math.sin(th) * (1 - .14 * Math.cos(th)); const y = EGGC.cy - EGGC.B * k * Math.cos(th); return [x, y]; }
function layoutTree() {
  const R = TREE.root; const ringK = [0, .44, .7, .93];
  const place = (n, a0, a1) => {
    n.th = (a0 + a1) / 2;
    if (n.g === 0) { n.x = EGGC.cx; n.y = EGGC.cy + 22; } else { const k = ringK[n.g] + (n.g === 3 ? ((n.id * 7) % 5) * .012 : 0); [n.x, n.y] = eggPt(n.th, k); }
    let a = a0; const tot = n.kids.reduce((s, k) => s + k.size, 0);
    n.kids.forEach(k => { const w = (a1 - a0) * k.size / tot; place(k, a, a + w); a += w; });
  };
  place(R, -Math.PI + .05, Math.PI - .05 + 2 * Math.PI * 0); // full turn, leaving the bottom seam free
}
layoutTree();
function drawTree(svg, { mini = false, onPick } = {}) {
  const outline = Array.from({ length: 73 }, (_, i) => eggPt(i / 72 * Math.PI * 2, 1.04)).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z';
  const rings = [.44, .7, .93].map(k => Array.from({ length: 73 }, (_, i) => eggPt(i / 72 * Math.PI * 2, k)).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z');
  let links = '', nodes = '';
  TREE.all.forEach(n => {
    if (n.par) { const p = n.par; const mx = (p.x + n.x) / 2, my = (p.y + n.y) / 2; const cxp = mx + (EGGC.cx - mx) * -.08, cyp = my + (EGGC.cy - my) * -.08;
      const d = (n.g - 1) * 280 + (n.id % 24) * 8;
      links += `<path class="lk" data-l="${n.id}" d="M${p.x.toFixed(1)} ${p.y.toFixed(1)}Q${cxp.toFixed(1)} ${cyp.toFixed(1)} ${n.x.toFixed(1)} ${n.y.toFixed(1)}" stroke="${GEN_COL[n.g]}" stroke-opacity=".38" stroke-width="1" fill="none" pathLength="1" style="stroke-dasharray:1;stroke-dashoffset:1;animation:dash ${600 * K}ms ${d * K}ms forwards"/>`; }
    if (n.g === 0) return;
    const r = [0, 8.5, 4.8, 3.2][n.g]; const d = (n.g - 1) * 280 + (n.id % 24) * 8 + 250;
    const ini = n.name.split(' ').map(w => w[0]).join('');
    nodes += `<g class="node" data-n="${n.id}" style="transform-origin:${n.x.toFixed(1)}px ${n.y.toFixed(1)}px;transform:scale(0);animation:nodeIn ${450 * K}ms ${d * K}ms cubic-bezier(.3,1.6,.5,1) forwards">
      ${mini ? '' : `<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${Math.max(12, r + 6)}" fill="transparent"/>`}
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${r}" fill="${n.g === 1 ? `url(#av${n.c})` : GEN_COL[n.g]}" stroke="var(--card)" stroke-width="${n.g === 1 ? 1.5 : .8}"/>
      ${n.g === 1 ? `<text x="${n.x.toFixed(1)}" y="${(n.y + 3).toFixed(1)}" text-anchor="middle" font-size="6.5" font-weight="700" fill="#fff" font-family="system-ui" pointer-events="none">${ini}</text>` : ''}</g>`;
  });
  const avDefs = AV.map((c, i) => `<linearGradient id="av${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`).join('');
  svg.innerHTML = `<style>@keyframes dash{to{stroke-dashoffset:0}}@keyframes nodeIn{to{transform:scale(1)}}</style>
    <defs>${avDefs}<radialGradient id="shell" cx=".42" cy=".38" r=".7"><stop offset="0" stop-color="#fff7e6" stop-opacity=".10"/><stop offset=".7" stop-color="#ffd27a" stop-opacity=".05"/><stop offset="1" stop-color="#ffb347" stop-opacity=".12"/></radialGradient></defs>
    <path d="${outline}" fill="url(#shell)" stroke="var(--yolk)" stroke-opacity=".45" stroke-width="1.5"/>
    ${rings.map(d => `<path d="${d}" fill="none" stroke="var(--sec)" stroke-opacity=".12" stroke-dasharray="2 4"/>`).join('')}
    <g id="lks">${links}</g><g>${nodes}</g>
    <g class="node" data-n="0"><circle cx="${TREE.root.x}" cy="${TREE.root.y}" r="22" fill="var(--yolk)" opacity=".18"/><circle cx="${TREE.root.x}" cy="${TREE.root.y}" r="16" fill="url(#av5)" stroke="var(--yolk)" stroke-width="2"/><text x="${TREE.root.x}" y="${TREE.root.y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff" font-family="system-ui" pointer-events="none">You</text></g>
    <circle class="sel" id="selRing" r="0" cx="0" cy="0" opacity="0"/>`;
  if (onPick) svg.onclick = e => { const g = e.target.closest('.node'); onPick(g ? TREE.all[+g.dataset.n] : null); };
}
let treeGen = 'all';
function openTree() {
  const sh = $('#treeSheet');
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl">Egg tree</div><span style="width:44px"></span></div>
    <div class="sbody"><div class="genChips" id="genChips">${[['all', 'All', TREE.total], ['1', 'Friends', TREE.gens[1]], ['2', '2nd gen', TREE.gens[2]], ['3', '3rd gen', TREE.gens[3]]].map(([v, l, c]) => `<button data-g="${v}" class="${v === 'all' ? 'on' : ''}">${v !== 'all' ? `<i style="background:${GEN_COL[+v]}"></i>` : ''}${l} · ${c}</button>`).join('')}</div>
    <svg class="eggTree" id="treeBig" viewBox="0 0 340 430" style="height:400px;margin-top:4px"></svg>
    <div class="card nodeCard" id="nodeCard"></div>
    <div class="hdr">Biggest branches</div><div class="card" style="margin:0 16px" id="branches"></div>
    <div class="ftr">Each egg that hatches can be passed on. You earn +1 EGG for every hatch in your tree, up to the 3rd generation.</div></div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('treeSheet');
  const svg = $('#treeBig'); drawTree(svg, { onPick: pickNode });
  $('#branches').innerHTML = [...TREE.root.kids].sort((a, b) => b.size - a.size).slice(0, 6).map(k => `<div class="row" data-br="${k.id}"><div class="ava" style="width:40px;height:40px;font-size:15px;background:linear-gradient(${AV[k.c][0]},${AV[k.c][1]})">${k.name.split(' ').map(w => w[0]).join('')}</div><div class="main"><div class="t">${k.name}’s branch</div><div class="s">${k.size - 1} eggs grew from it · ${k.kids.length} direct</div></div><div class="earn" style="color:var(--text)">+${k.size}${eggImg(16)}</div></div>`).join('');
  $('#branches').onclick = e => { const r = e.target.closest('[data-br]'); if (r) { hap.sel(); pickNode(TREE.all[+r.dataset.br]); $('#treeSheet .sbody').scrollTo({ top: 0, behavior: 'smooth' }); } };
  $('#genChips').onclick = e => { const b = e.target.closest('button'); if (!b) return; hap.sel(); $$('#genChips button').forEach(x => x.classList.toggle('on', x === b)); treeGen = b.dataset.g; filterGen(); };
  treeGen = 'all'; pickNode(null);
  openSheet('treeSheet');
}
function filterGen() {
  const svg = $('#treeBig'); if (!svg) return;
  if (treeGen === 'all') { svg.classList.remove('focus'); $$('.on', svg).forEach(e => e.classList.remove('on')); return; }
  svg.classList.add('focus'); const g = +treeGen;
  $$('.node', svg).forEach(el => el.classList.toggle('on', TREE.all[+el.dataset.n].g === g || +el.dataset.n === 0));
  $$('.lk', svg).forEach(el => el.classList.remove('on'));
}
function pickNode(n) {
  const svg = $('#treeBig'), card = $('#nodeCard'); const ring = $('#selRing', svg);
  $$('.on', svg).forEach(e => e.classList.remove('on'));
  if (!n || n.g === 0) {
    svg.classList.remove('focus'); ring.setAttribute('opacity', 0); if (treeGen !== 'all') filterGen();
    card.innerHTML = `${avatar('me', 44)}<div class="main"><div class="t">You started it all</div><div class="s"><b>${TREE.total}</b> eggs hatched in your tree · you earned <b>+${TREE.total} EGG</b> from it</div><div class="s" style="margin-top:4px">Tap anyone in the egg to see their branch</div></div>`;
    card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); return;
  }
  hap.sel(); svg.classList.add('focus');
  const path = []; let c = n; while (c) { path.unshift(c); c = c.par; }
  const sub = []; (function walk(x) { sub.push(x); x.kids.forEach(walk); })(n);
  [...path, ...sub].forEach(x => { const el = $(`.node[data-n="${x.id}"]`, svg); el && el.classList.add('on'); const l = $(`.lk[data-l="${x.id}"]`, svg); l && x.g > 0 && l.classList.add('on'); });
  const r = [0, 8.5, 4.8, 3.2][n.g] + 5; ring.setAttribute('cx', n.x); ring.setAttribute('cy', n.y); ring.setAttribute('r', r); ring.setAttribute('opacity', 1);
  ring.animate([{ r: r + 10, opacity: 0 }, { r, opacity: 1 }], { duration: 300 * K, easing: 'cubic-bezier(.3,1.4,.5,1)' });
  const ini = n.name.split(' ').map(w => w[0]).join('');
  const gname = ['', 'Friend', '2nd generation', '3rd generation'][n.g];
  card.innerHTML = `<div class="ava" style="width:44px;height:44px;font-size:16px;background:linear-gradient(${AV[n.c][0]},${AV[n.c][1]})">${ini}</div><div class="main"><div class="t">${n.name}</div>
    <div class="s">${gname} · hatched on day ${n.day} · <b>${n.size - 1}</b> eggs grew from them</div>
    <div class="path">${path.map(p => `<span>${p.g === 0 ? 'You' : p.name.split(' ')[0]}</span>`).join('›')}</div></div><div class="earn" style="color:var(--text)">+${n.size}${eggImg(16)}</div>`;
  card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
}

function segSet(seg, b) { $$('button', seg).forEach(x => x.classList.toggle('on', x === b)); placeSeg(seg); }
function placeSeg(seg) { const on = $('button.on', seg), sp = $('.sp', seg); if (on && sp) { sp.style.left = on.offsetLeft + 'px'; sp.style.width = on.offsetWidth + 'px'; } }
function animateIn(el) { [...el.querySelectorAll(':scope > .row, :scope > .card, .card > .row')].slice(0, 16).forEach((r, i) => r.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 380 * K, delay: i * 30 * K, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'backwards' })); }

/* ================= tabs / sheets / back ================= */
let tab = 'pNest';
function setTab(id) {
  if (tab === id) return; tab = id; hap.sel();
  $$('.page').forEach(p => p.classList.toggle('off', p.id !== id));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === id)); placeTab();
  pauseEgg(id !== 'pNest'); $('#' + id).scrollTop = 0;
  if (id === 'pStats') renderStats();
  if (id === 'pSquad') { sqView = null; renderSquad(); }
  if (id === 'pTasks') { renderTasks(); animateIn($('#taskBody')); }
}
function placeTab() { const on = $('#tabs button.on'), sel = $('#tabs .sel'); sel.style.left = on.offsetLeft + 'px'; sel.style.width = on.offsetWidth + 'px'; }
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
function pauseEgg(p) { if (!EGG) return; if (p || tab !== 'pNest' || $('#chat').classList.contains('open') || stack.some(s => s === 'treeSheet' || s === 'leagueSheet' || s === 'joinSheet')) EGG.stop(); else EGG.start(); }
const stack = [];
function openSheet(id) { $('#' + id).classList.add('open'); $('#dim').classList.add('on'); stack.push(id); syncBack(); pauseEgg(); }
function closeSheet(id) { $('#' + id).classList.remove('open'); const i = stack.indexOf(id); if (i >= 0) stack.splice(i, 1); if (!stack.some(s => s !== 'chat')) $('#dim').classList.remove('on'); syncBack(); pauseEgg(); }
$$('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.dataset.close)));
$('#dim').addEventListener('click', () => { const top = stack.filter(s => s !== 'chat').pop(); top && closeSheet(top); });
function back() { if ($('#hatch').classList.contains('on')) return closeHatch(); const top = stack[stack.length - 1]; if (!top) return; if (top === 'chat') closeChat(); else closeSheet(top); }
function syncBack() { if (IN_TG && TG.BackButton) { stack.length ? TG.BackButton.show() : TG.BackButton.hide(); } }
if (IN_TG && TG.BackButton) TG.BackButton.onClick(back);
let toastT;
function toast(text, egg) { $('#toastTx').textContent = text; $('#toastIc').innerHTML = egg ? eggImg(26, false, typeof egg === 'string' ? egg : 'egg') : `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#34c759" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/></svg>`; $('#toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').classList.remove('on'), 2600 * K); }

/* ================= panel, touches, keys, fit ================= */
function touchAt(x, y) { if (!$('#oTouch').checked || IN_TG) return; const t = document.createElement('div'); t.className = 'touch'; t.style.left = x + 'px'; t.style.top = y + 'px'; screen.appendChild(t); setTimeout(() => t.remove(), 700 * K); }
screen.addEventListener('pointerdown', e => { const r = screen.getBoundingClientRect(); touchAt((e.clientX - r.left) / V.sc, (e.clientY - r.top) / V.sc); }, true);
let zoom = 'fit';
function fit() {
  if (IN_TG) { V.sc = 1; return; }
  const hidden = document.body.classList.contains('panel-hidden'), narrow = innerWidth <= 760;
  const pw = hidden || narrow ? 0 : 300, ph = !hidden && narrow ? innerHeight * .5 : 0;
  document.documentElement.style.setProperty('--panelw', pw + 'px');
  const d = $('#device'); const w = d.offsetWidth, h = d.offsetHeight;
  const s = zoom === 'fit' ? Math.min((innerWidth - pw - 40) / w, (innerHeight - ph - 40) / h) : +zoom;
  $('#scaler').style.transform = `scale(${s})` + (ph ? ` translateY(${-ph / 2 / s}px)` : ''); $('#scaler').style.width = w + 'px'; $('#scaler').style.height = h + 'px';
  V.sc = screen.getBoundingClientRect().width / screen.clientWidth || 1;
}
function setTheme(dark) { screen.classList.toggle('light', !dark); $$('[data-ctl="theme"] button').forEach(b => b.classList.toggle('on', (b.dataset.v === 'dark') === dark)); $('#wall').style.color = dark ? 'rgba(255,255,255,.07)' : 'rgba(40,90,40,.12)'; if (tab === 'pStats') renderStats(); }
document.addEventListener('click', e => {
  const b = e.target.closest('[data-ctl] button'); if (!b) return; const ctl = b.parentElement.dataset.ctl, v = b.dataset.v;
  $$(`[data-ctl="${ctl}"] button`).forEach(x => x.classList.toggle('on', x === b));
  if (ctl === 'theme') setTheme(v === 'dark');
  if (ctl === 'speed') { K = +v; window.__K = K; document.documentElement.style.setProperty('--k', v); }
  if (ctl === 'zoom') { zoom = v; fit(); }
  if (ctl === 'squad') { S.squad = v === 'in' ? 'dsn' : null; sqView = null; if (tab !== 'pSquad') setTab('pSquad'); else renderSquad(); }
  if (ctl === 'type') { if (!S.eggs) S.tray.push(v); else S.tray[S.sel] = v; if (tab !== 'pNest') setTab('pNest'); renderTray(); EGG.poke(.6); }
});
$('#oFrame').addEventListener('change', e => { document.body.classList.toggle('noframe', !e.target.checked); fit(); });
$('#bgSw').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $$('#bgSw button').forEach(x => x.classList.toggle('on', x === b)); document.documentElement.style.setProperty('--stage', b.dataset.v); });
$('#iBal').addEventListener('input', e => { const v = parseInt(e.target.value); if (!isNaN(v)) { S.bal = v; roll($('#balV'), fmt(v)); renderMe(); renderMeta(); } });
$('#pNewEgg').addEventListener('click', () => { if (tab !== 'pNest') setTab('pNest'); newEggArrives(); });
$('#pFriend').addEventListener('click', () => friendHatchedNest(['emma', 'kai', 'mia', 'ravi'][Math.random() * 4 | 0]));
$('#pReset').addEventListener('click', () => location.reload());
$('#pDemo').addEventListener('click', demo);
$('#showPanel').addEventListener('click', () => { document.body.classList.remove('panel-hidden'); fit(); });
document.addEventListener('keydown', e => {
  if (e.target.matches('input')) return; const k = e.key;
  if (k >= '1' && k <= '4') setTab(['pNest', 'pSquad', 'pTasks', 'pStats'][+k - 1]);
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && tab === 'pNest') flick(k === 'ArrowLeft' ? -1400 : 1400);
  if (k === 'Escape') back();
  if (k === 'h' || k === 'H') { document.body.classList.toggle('panel-hidden'); document.body.classList.remove('recording'); fit(); }
  if (k === 'r' || k === 'R') { const on = !document.body.classList.contains('recording'); document.body.classList.toggle('recording', on); document.body.classList.toggle('panel-hidden', on); fit(); }
  if (k === 'd' || k === 'D') setTheme(screen.classList.contains('light'));
  if (k === 'f' || k === 'F') $('#oFrame').click();
  if (k === 'p' || k === 'P') demo();
});
addEventListener('resize', fit);
document.addEventListener('visibilitychange', () => pauseEgg(document.hidden));
if (LIVE) { $('.bal .lab').textContent = 'EGG balance'; $('.bal .lab').style.cursor = 'pointer'; }
let taps = []; $('.bal .lab').addEventListener('click', () => { if (LIVE) { openRecv(); return; } const t = Date.now(); taps = taps.filter(x => t - x < 600); taps.push(t); if (taps.length >= 3) { taps = []; document.body.classList.toggle('panel-hidden'); } });

/* ================= demo ================= */
let demoOn = false;
async function tapEl(el, hold = 150) {
  const cur = $('#cursor'); const sr = screen.getBoundingClientRect(), r = el.getBoundingClientRect();
  const x = (r.left + r.width / 2 - sr.left) / V.sc, y = (r.top + r.height / 2 - sr.top) / V.sc;
  cur.classList.add('on'); cur.style.left = x + 'px'; cur.style.top = y + 'px'; await wait(560);
  cur.classList.add('down'); el.classList.add('pressed'); touchAt(x, y); await wait(hold); cur.classList.remove('down'); el.classList.remove('pressed');
  el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await wait(180);
}
async function swipeEgg() {
  const cur = $('#cursor'); const sr = screen.getBoundingClientRect(), r = cv.getBoundingClientRect();
  const y = (r.top - sr.top) / V.sc + 160, x0 = (r.left - sr.left) / V.sc + 70, x1 = x0 + 160;
  cur.classList.add('on'); cur.style.left = x0 + 'px'; cur.style.top = y + 'px'; await wait(600); cur.classList.add('down'); EGG.dragStart();
  cur.style.transition = 'none';
  for (let i = 1; i <= 12; i++) { const x = x0 + (x1 - x0) * (i / 12) ** 1.4; cur.style.left = x + 'px'; EGG.dragMove(((x1 - x0) / 12) * 1.2, 0); await wait(16); }
  EGG.dragEnd(1800); $('#spinHint').classList.add('gone'); cur.classList.remove('down'); cur.style.transition = ''; hap.tap('soft'); await wait(300);
}
async function demo() {
  if (demoOn) return; demoOn = true; [...stack].reverse().forEach(back); if ($('#hatch').classList.contains('on')) closeHatch(); setTab('pNest'); $('#pNest').scrollTop = 0;
  const cur = $('#cursor'); cur.style.transition = 'none'; cur.style.left = '200px'; cur.style.top = '760px'; void cur.offsetWidth; cur.style.transition = '';
  await wait(500); await swipeEgg(); await wait(1400); cur.classList.remove('on');
  await friendHatchedNest('sam', 'golden'); await wait(2600); cur.classList.add('on'); await tapEl($('#hatchBtn')); await wait(800);
  await tapEl($('#chatGrid [data-chat="emma"]')); await wait(300); await tapEl($('#openChat')); cur.classList.remove('on'); await wait(1900);
  cur.classList.add('on'); await tapEl($('#inlineRes [data-ir="golden"]')); cur.classList.remove('on'); await wait(4200);
  cur.classList.add('on'); await tapEl($('#chatBack')); await wait(600);
  await tapEl($('#lgChip')); await wait(1300); const items = $$('#lgCar .lgItem'); await tapEl(items[3]); await wait(1200); await tapEl(items[2]); await wait(1000); await tapEl($('#leagueSheet [data-x]')); await wait(500);
  await tapEl($('#tabs [data-tab="pSquad"]')); await wait(1500);
  await tapEl($('#tabs [data-tab="pTasks"]')); await wait(800);
  await tapEl($('[data-go="mint"]')); await wait(900); await tapEl($('#txSheet [data-c="1"]')); cur.classList.remove('on'); await wait(2800);
  cur.classList.add('on'); await tapEl($('#tabs [data-tab="pStats"]')); await wait(2200);
  $('#pStats').scrollTo({ top: 560, behavior: 'smooth' }); await wait(1300);
  await tapEl($('#treeCard')); await wait(2600);
  const big = $('#treeBig'); const pick = [...TREE.root.kids].sort((a, b) => b.size - a.size)[0];
  const nodeEl = $(`.node[data-n="${pick.id}"]`, big); await tapEl(nodeEl.querySelector('circle:last-of-type') || nodeEl); await wait(1800);
  const g3 = TREE.all.find(n => n.g === 3 && n.par.par === pick); if (g3) { await tapEl($(`.node[data-n="${g3.id}"]`, big)); await wait(1800); }
  await tapEl($('#genChips [data-g="2"]')); await wait(1400); await tapEl($('#genChips [data-g="all"]')); await wait(600);
  await tapEl($('#treeSheet [data-x]')); await wait(500); await tapEl($('#tabs [data-tab="pNest"]')); cur.classList.remove('on'); demoOn = false;
}

/* ================= wallet: Send / Receive on the blockchain (window.EggWallet, loaded from /game/bridge.js) ================= */
var W = { st: null, asset: 'EGG', busy: false };
const EW = () => window.EggWallet;
const big = s => { try { return BigInt(s || '0'); } catch (_) { return 0n; } };
const wu = (s, d = 9) => (EL.units ? EL.units(String(s), d) : 0);
const wfmt = (s, d = 9) => { const v = wu(s, d); return v >= 1e6 ? compact(v) : v.toLocaleString('en-US', { maximumFractionDigits: d ? (v < 1 ? 4 : 2) : 0 }); };
const exact = (s, d) => { const v = big(s), one = 10n ** BigInt(d); const w = v / one, f = v % one; return f ? `${w}.${f.toString().padStart(d, '0').replace(/0+$/, '')}` : String(w); };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TONICON = '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="11" fill="#0098ea"/><path d="M8 7.5h8c.7 0 1.1.8.7 1.4l-4 6.6c-.3.5-1 .5-1.3 0l-4-6.6C7 8.3 7.4 7.5 8 7.5Zm4 .9v7" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const ASSETS = [
  { id: 'EGG', k: 'egg', n: 'EGG', d: 9 }, { id: 2, k: 'golden', n: 'Golden', d: 9 }, { id: 3, k: 'diamond', n: 'Diamond', d: 9 },
  { id: 4, k: 'cocoon', n: 'Cocoon', d: 0 }, { id: 'TON', k: null, n: 'TON', d: 9 },
];
const assetIcon = (a, w = 22) => (a.k ? eggImg(w, false, a.k) : TONICON);
const sftKind = id => W.st && W.st.sft ? W.st.sft.kinds.find(x => x.id === id) : null;
function spendOf(a) {
  const st = W.st; if (!st) return '0';
  if (a.id === 'EGG') return String(big(st.egg.onchain) + big(st.egg.ready));
  if (a.id === 'TON') { const t = big(st.ton) - 20000000n; return String(t > 0n ? t : 0n); }
  const k = sftKind(a.id); return k ? k.spendable : '0';
}
/** What "Get eggs" would move into the wallet now: EGG committed on-chain plus every rare kind signed for this wallet. */
function claimables() {
  const st = W.st; if (!st) return [];
  const out = [];
  if (big(st.egg.ready) > 0n) out.push({ a: ASSETS[0], v: st.egg.ready });
  for (const a of ASSETS.slice(1, 4)) { const k = sftKind(a.id); if (k && big(k.unclaimed) > 0n) out.push({ a, v: k.unclaimed }); }
  return out;
}
function pendings() {
  const st = W.st; if (!st) return [];
  const out = [];
  if (big(st.egg.accruing) > 0n) out.push({ a: ASSETS[0], v: st.egg.accruing });
  for (const a of ASSETS.slice(1, 4)) { const k = sftKind(a.id); if (k && big(k.pending) > 0n) out.push({ a, v: k.pending }); }
  return out;
}
const WERR = {
  'need-ton': 'Not enough TON for the network fee. Add about 0.1 TON to your wallet (Receive → copy your address); most of it comes back.',
  insufficient: 'More than you have.', 'bad-amount': 'Enter an amount.', 'bad-address': 'That is not a TON address or @username.',
  self: 'That is your own wallet.', 'testnet-address': 'This is a testnet address.', 'username-needs-telegram': 'Sending to a @username works inside Telegram.',
  'wallet-not-ready': 'Your wallet is still starting, try again in a moment.', 'sft-unavailable': 'Rare eggs are not on the blockchain yet.',
  'nothing-to-claim': 'Nothing new to get right now.', 'proof-mismatch': 'The server’s answer did not match the blockchain, so nothing was sent.',
  'egg-not-configured': 'EGG is not configured.',
};
const werr = e => { const m = (e && (e.code || e.message)) || ''; if (/reject|denied|cancel/i.test(m)) return 'Cancelled.'; return WERR[m] || 'Could not send. Check your connection and try again.'; };

function applyWallet(st) {
  W.st = st;
  if (st.phase === 'ready' && !st.loading) { S.bal = wu(st.egg.total); roll($('#balV'), fmt(S.bal)); }
  renderMeta(); renderWallet(); renderHistory();
  const n = claimables().length; $('#recvCnt').textContent = n ? String(n) : '';
  if (stack.includes('wRecvSheet') && !W.busy) renderRecv();
}
window.addEventListener('eggwallet', e => applyWallet(e.detail));
window.addEventListener('eggwallet-ready', e => applyWallet(e.detail));

function renderWallet() {
  const el = $('#wallet'); if (!el) return;
  const st = W.st;
  if (!LIVE) { el.innerHTML = `<div class="row"><div class="ti" style="background:linear-gradient(#5aa2ff,#2d6fe0)">${ICO.wallet}</div><div class="main"><div class="t">Your TON wallet</div><div class="s">Opens inside Telegram</div></div></div>`; return; }
  if (!st || st.phase !== 'ready') { el.innerHTML = `<div class="row"><div class="ti" style="background:linear-gradient(#5aa2ff,#2d6fe0)">${ICO.wallet}</div><div class="main"><div class="t">Setting up your wallet…</div><div class="s">Keys stay in your Telegram account</div></div></div>`; return; }
  el.innerHTML = `<div class="row" data-w="copy"><div class="ti" style="background:#0098ea">${TONICON}</div><div class="main"><div class="t">${wfmt(st.ton)} TON</div><div class="s num">${esc(st.address.slice(0, 6))}…${esc(st.address.slice(-6))} · tap to copy</div></div>${ICO.chev}</div>
    <div class="row" data-w="keys"><div class="ti" style="background:linear-gradient(#ffd45c,#ff9f0a)"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/></svg></div><div class="main"><div class="t">Keys &amp; Backup</div><div class="s">Secret phrase, self-custody</div></div>${ICO.chev}</div>
    <div class="row" data-w="explorer"><div class="ti" style="background:linear-gradient(#a0de7e,#54cb68)"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg></div><div class="main"><div class="t">View on the blockchain</div><div class="s">${st.network === 'testnet' ? 'Testnet explorer' : 'tonviewer.com'}</div></div>${ICO.chev}</div>`;
}
$('#wallet').addEventListener('click', e => {
  const r = e.target.closest('[data-w]'); if (!r || !W.st) return; hap.tap();
  if (r.dataset.w === 'copy') { try { navigator.clipboard.writeText(W.st.address); } catch (_) {} toast('Address copied'); }
  if (r.dataset.w === 'keys') EW() && EW().open('settings');
  if (r.dataset.w === 'explorer' && W.st.explorer) EL.openLink(W.st.explorer);
});

function renderHistory() {
  const el = $('#history'); if (!el) return;
  const list = (W.st && W.st.activity) || [];
  if (!list.length) { el.innerHTML = `<div class="row" style="cursor:default"><div class="main"><div class="s" style="text-align:center">${LIVE ? 'Your transfers will show up here' : 'Transfers show up here inside Telegram'}</div></div></div>`; return; }
  el.innerHTML = list.slice(0, 15).map(a => {
    const egg = a.kind === 'egg', inn = a.direction === 'in';
    const title = a.label === 'hatch' ? 'Got eggs' : `${inn ? 'Received' : 'Sent'}${a.failed ? ' · failed' : ''}`;
    const peer = a.label === 'hatch' ? 'Verified by the blockchain' : a.peer ? `${a.peer.replace(/^0:/, '').slice(0, 5)}…${a.peer.slice(-4)}` : '';
    return `<div class="row" style="cursor:default"><div class="ti" style="background:var(--fill)">${egg ? eggImg(26, false, 'egg') : TONICON}</div><div class="main"><div class="t">${title}</div><div class="s">${esc(peer)}${a.comment && a.label !== 'hatch' ? ' · ' + esc(a.comment) : ''} · ${ago(a.time)}</div></div><div class="earn" style="color:${inn ? 'var(--green)' : 'var(--text)'}">${inn ? '+' : '−'}${wfmt(a.amount, a.decimals)} <span style="color:var(--sec);font-weight:500">${esc(a.symbol)}</span></div></div>`;
  }).join('');
}

/* ---- Send ---- */
function openWSend(asset) {
  hap.tap();
  if (!LIVE) return toast('Sending on the blockchain works inside Telegram');
  if (!W.st || W.st.phase !== 'ready') return toast('Your wallet is starting, one moment…');
  if (asset !== undefined) W.asset = asset;
  renderWSend(); openSheet('wSendSheet');
}
function renderWSend(done) {
  const sh = $('#wSendSheet');
  const a = ASSETS.find(x => x.id === W.asset) || ASSETS[0];
  if (done) {
    sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl">Sent</div><span style="width:44px"></span></div>
      <div class="sbody"><div class="wdone"><div class="wcheck">${ICO.check}</div><h2>${esc(done.amount)} ${esc(a.n)}</h2><p>are on their way to <b>${esc(done.to.label)}</b>${done.to.prepared ? '. They have not opened Egg yet: the wallet waits for them and becomes theirs alone when they do' : ''}. It takes a few seconds on the blockchain.</p></div></div>
      <div class="sfoot"><button class="btn" data-x>Done</button></div>`;
    sh.querySelectorAll('[data-x]').forEach(b => b.onclick = () => closeSheet('wSendSheet'));
    return;
  }
  const prev = { to: ($('#wTo') || {}).value || '', amt: ($('#wAmt') || {}).value || '', note: ($('#wNote') || {}).value || '' };
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl">Send</div><span style="width:44px"></span></div>
    <div class="sbody">
      <div class="achips">${ASSETS.map(x => `<button class="achip ${x.id === a.id ? 'on' : ''}" data-a="${x.id}">${assetIcon(x, 26)}<b>${x.n}</b><i>${wfmt(spendOf(x), x.d)}</i></button>`).join('')}</div>
      <div class="wf"><label>To</label><div class="wfi"><input id="wTo" placeholder="@username or TON address" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(prev.to)}"><button class="wfb" data-paste>Paste</button></div></div>
      <div class="wf"><label>Amount</label><div class="wfi"><input id="wAmt" inputmode="decimal" placeholder="0" value="${esc(prev.amt)}"><span class="wfu">${a.n}</span><button class="wfb" data-max>Max</button></div></div>
      <div class="wf"><label>Comment</label><div class="wfi"><input id="wNote" maxlength="120" placeholder="Optional" value="${esc(prev.note)}"></div></div>
      <div class="wnote" id="wMsg">${a.id === 'TON' ? 'Network fee is under 0.01 TON.' : 'About 0.02 TON pays the network; the rest of what is attached comes back.'}${a.id !== 'TON' && claimables().some(c => c.a.id === a.id) ? ' What you earned but did not get yet is claimed in the same request.' : ''}</div>
    </div>
    <div class="sfoot"><button class="btn" id="wGo">Send</button></div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('wSendSheet');
  sh.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { hap.sel(); W.asset = isNaN(+b.dataset.a) ? b.dataset.a : +b.dataset.a; $('#wAmt').value = ''; renderWSend(); });
  sh.querySelector('[data-paste]').onclick = async () => { try { $('#wTo').value = (await navigator.clipboard.readText()).trim(); } catch (_) { toast('Paste is blocked here: type or long-press'); } };
  sh.querySelector('[data-max]').onclick = () => { hap.sel(); $('#wAmt').value = exact(spendOf(a), a.d); };
  $('#wGo').onclick = () => wSend(a);
}
async function wSend(a) {
  if (W.busy) return;
  const to = $('#wTo').value.trim(), amount = $('#wAmt').value.trim().replace(',', '.'), comment = $('#wNote').value.trim();
  const msg = t => { const m = $('#wMsg'); m.textContent = t; m.classList.add('bad'); };
  if (!to) return msg('Who gets it? A @username or a TON address.');
  if (!/^\d+(\.\d+)?$/.test(amount) || +amount <= 0) return msg('Enter an amount.');
  W.busy = true; const go = $('#wGo'); go.disabled = true; go.textContent = 'Sending…';
  try {
    const r = await EW().send({ asset: a.id, to, amount, comment });
    hap.ok(); renderWSend({ amount, to: r.to });
  } catch (e) { msg(werr(e)); go.disabled = false; go.textContent = 'Send'; }
  finally { W.busy = false; }
}

/* ---- Receive / Get eggs ---- */
async function openRecv() {
  hap.tap();
  if (!LIVE) return toast('Your wallet opens inside Telegram');
  if (!W.st || W.st.phase !== 'ready') return toast('Your wallet is starting, one moment…');
  renderRecv(); openSheet('wRecvSheet');
  try { const svg = await EW().qr(`ton://transfer/${W.st.address}`); const q = $('#wQr'); if (q) q.innerHTML = svg; } catch (_) {}
}
function renderRecv() {
  const sh = $('#wRecvSheet'), st = W.st; if (!st) return;
  const qr = ($('#wQr') || {}).innerHTML || '';
  const cl = claimables(), pe = pendings();
  sh.innerHTML = `<div class="sh"><button class="gbtn" data-x aria-label="Close">${X}</button><div class="ttl">Receive</div><span style="width:44px"></span></div>
    <div class="sbody">
      <div class="hdr" style="padding-top:8px">Get your eggs</div>
      <div class="card" style="margin:0 16px">${cl.length ? cl.map(c => `<div class="row" style="cursor:default">${assetIcon(c.a, 30)}<div class="main"><div class="t">${c.a.k === 'egg' ? 'EGG' : TYPES[c.a.k].n}</div><div class="s">Earned, ready to move into your wallet</div></div><div class="earn" style="color:var(--green)">+${wfmt(c.v, c.a.d)}</div></div>`).join('')
        : `<div class="row" style="cursor:default"><div class="main"><div class="s">${pe.length ? 'Your newest eggs are being written to the blockchain. They are ready in a minute.' : 'Everything you earned is already in your wallet. Hatch more eggs!'}</div></div></div>`}
        ${pe.length && cl.length ? `<div class="row" style="cursor:default"><div class="main"><div class="s">${pe.map(p => `+${wfmt(p.v, p.a.d)} ${p.a.n}`).join(', ')} more in a minute</div></div></div>` : ''}</div>
      <div style="padding:12px 16px 0"><button class="btn yolk" id="wClaim" style="width:100%" ${cl.length ? '' : 'disabled'}>Get eggs</button></div>
      <div class="wnote" id="wRMsg" style="text-align:center"></div>
      <div class="hdr">Your address</div>
      <div class="card wqr" style="margin:0 16px"><div id="wQr">${qr}</div><div class="num waddr">${esc(st.address)}</div></div>
      <div class="cta" style="margin-top:12px"><button class="btn sec" data-copy>Copy</button><button class="btn sec" data-share>Share</button></div>
      <div class="ftr">Send only EGG, rare eggs and TON on the TON network to this address.</div>
    </div>`;
  sh.querySelector('[data-x]').onclick = () => closeSheet('wRecvSheet');
  sh.querySelector('[data-copy]').onclick = () => { hap.tap(); try { navigator.clipboard.writeText(st.address); } catch (_) {} toast('Address copied'); };
  sh.querySelector('[data-share]').onclick = () => { hap.tap(); EL.openLink(`https://t.me/share/url?url=${encodeURIComponent(st.explorer || st.address)}&text=${encodeURIComponent('My Egg wallet: ' + st.address)}`); };
  $('#wClaim').onclick = async () => {
    if (W.busy) return; W.busy = true; const b = $('#wClaim'); b.disabled = true; b.textContent = 'Getting your eggs…';
    try { await EW().claim(); hap.ok(); confetti($('#confetti')); $('#wRMsg').classList.remove('bad'); $('#wRMsg').textContent = 'Done! They land in your wallet in a few seconds.'; b.textContent = 'On the way'; }
    catch (e) { $('#wRMsg').classList.add('bad'); $('#wRMsg').textContent = werr(e); b.disabled = false; b.textContent = 'Get eggs'; }
    finally { W.busy = false; }
  };
}
$('#bWSend').addEventListener('click', () => openWSend());
$('#bWRecv').addEventListener('click', () => openRecv());
// links from the bot: ?w=recv opens Receive, ?w=send (with send=@user&amount=5) opens Send prefilled, once the wallet is ready
{
  const q = new URLSearchParams(location.search), want = q.get('w');
  if (LIVE && want) {
    let opened = false;
    const go = () => {
      if (opened || !W.st || W.st.phase !== 'ready') return; opened = true;
      setTimeout(() => {
        if (want === 'send') { openWSend('EGG'); if (q.get('send')) $('#wTo').value = q.get('send'); if (/^\d+(\.\d+)?$/.test(q.get('amount') || '')) $('#wAmt').value = q.get('amount'); }
        else openRecv();
      }, 300);
    };
    const ready = go;
    window.addEventListener('eggwallet', go);
    ready();
  }
}
if (LIVE) import('/game/bridge.js?v=1').catch(() => { const el = $('#wallet'); if (el) el.innerHTML = '<div class="row"><div class="main"><div class="t">Wallet could not load</div><div class="s">Check your connection and reopen the app</div></div></div>'; });
renderWallet(); renderHistory();

/* ================= Telegram ================= */
function tgInsets() { const sa = TG.safeAreaInset || {}, ca = TG.contentSafeAreaInset || {}; screen.style.setProperty('--safeTop', (sa.top || 0) + 'px'); screen.style.setProperty('--chromeH', (ca.top || 0) + 'px'); screen.style.setProperty('--safeBottom', ((sa.bottom || 0) + (ca.bottom || 0)) + 'px'); }
function initTG() {
  document.body.classList.add('tg', 'panel-hidden');
  try { TG.ready(); TG.expand(); } catch (_) {}
  try { TG.disableVerticalSwipes && TG.disableVerticalSwipes(); } catch (_) {}
  // fullscreen only on phones: on a computer it would stretch the app over the whole screen
  try { const mobile = /^(android|ios)$/.test(TG.platform || ''); mobile && TG.isVersionAtLeast('8.0') && TG.requestFullscreen(); } catch (_) {}
  const apply = () => { const dark = TG.colorScheme !== 'light'; setTheme(dark); const c = dark ? '#000000' : '#efeff4'; try { TG.setHeaderColor(c); TG.setBackgroundColor(c); TG.setBottomBarColor && TG.setBottomBarColor(c); } catch (_) {} };
  apply(); TG.onEvent('themeChanged', apply);
  ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged'].forEach(ev => { try { TG.onEvent(ev, tgInsets); } catch (_) {} });
  tgInsets();
}

/* ================= live loading ================= */
function applyKinds(kinds) {
  if (!kinds) return; LV.kinds = kinds;
  for (const k of kinds) {
    if (!TYPES[k.kind]) continue;
    const r = fmtK(k.reward, k.kind), u = k.kind === 'egg' ? 'EGG' : '';
    TYPES[k.kind].odds = k.odds;
    TYPES[k.kind].d = k.kind === 'egg' ? `+${r} EGG each · new friends` : `+${r} ${TYPES[k.kind].n} token each`;
    void u;
  }
}
async function loadEggs() {
  try {
    const st = await EL.call('eggs', { action: 'state' });
    applyKinds(st.kinds);
    S.unlimited = st.unlimited; S.maxEggs = st.max + (st.unlimited ? 1 : 0); S.nextEgg = st.next;
    const cur = S.tray[S.sel];
    const t = []; if (st.unlimited) t.push('egg');
    for (const k of TYPE_KEYS) for (let i = 0; i < (st.tray[k] || 0); i++) t.push(k);
    S.tray.splice(0, S.tray.length, ...t); const ci = t.indexOf(cur); S.sel = ci >= 0 ? ci : 0;
    LV.balances = st.balances; if (!W || !W.st || W.st.phase !== 'ready' || W.st.loading) { S.bal = EL.units(st.balances[1]); roll($('#balV'), fmt(S.bal)); } renderMeta(); renderTray();
    PENDING = st.pending.map(e => ({ who: 'me', kind: e.kind, sent: ago(e.at), left: e.backIn }));
    HATCHED = st.hatched.map(h => ({ who: person(h.who, h.username, h.name, h.photo), when: ago(h.at), amt: fmtK(h.amount, h.kind), k: h.kind, at: h.at }));
    renderLists();
    // a friend hatched one of my eggs since the last look: crack the egg on the Nest
    const newest = st.hatched[0];
    if (LV.seenHatch != null && newest && newest.at > LV.seenHatch) liveHatched(newest);
    LV.seenHatch = newest ? newest.at : (LV.seenHatch || 0);
    const rare = (st.dropped || []).filter(k => k !== 'egg');
    if (rare.length) toast(`Lucky! ${rare.length > 1 ? rare.length + ' rare eggs' : 'A ' + lname(rare[0])} landed in your tray`, rare[0]);
    else if ((st.dropped || []).length) toast('A new egg landed in your tray');
  } catch (e) { void e; }
}
async function liveHatched(h) {
  if (hatching) return; hatching = true; const k = h.kind; if (tab !== 'pNest') setTab('pNest');
  EGG.setSkin(k); await wait(250); await EGG.hatch(K); hap.ok();
  const amt = fmtK(h.amount, k), who = P[person(h.who, h.username)].f;
  $('#hatchRw').innerHTML = `${eggImg(64, true, k)}+${amt}`;
  $('#hatchRs').innerHTML = `${who} hatched your ${lname(k)}.<br>You both got <b style="color:var(--yolk)">+${amt} ${KIND_UNIT[k]}</b>.`;
  $('#hatch').classList.add('on'); confetti($('#confetti'));
}
async function loadSquad() {
  try {
    const r = await EL.call('squad', {}); LV.squad = r;
    const marks = Object.keys(MARK), grads = AV;
    const map = x => ({ id: 's' + x.id, rid: x.id, n: x.name, m: marks[x.id % marks.length], g: grads[x.id % grads.length], mem: x.members, eggs: EL.units(x.score), link: x.link || '' });
    const list = r.board.map(map); if (r.me && !list.some(x => x.rid === r.me.id)) list.push(map(r.me));
    SQUADS.splice(0, SQUADS.length, ...list);
    RECRUIT.splice(0, RECRUIT.length, ...list.slice(0, 8).map(x => x.id));
    S.squad = r.me ? 's' + r.me.id : null;
  } catch (_) {}
}
async function loadAll() {
  await loadEggs();
  const [t, lb, st] = await Promise.allSettled([EL.call('tasks', {}), EL.call('leaderboard', { scope: 'week' }), EL.call('stats', {})]);
  if (t.status === 'fulfilled') LV.tasks = t.value;
  if (lb.status === 'fulfilled' && lb.value && lb.value.me) { LV.lb = lb.value; LV.rank = lb.value.me.rank; }
  if (st.status === 'fulfilled') LV.stats = st.value;
  await loadSquad();
  renderMe(); renderMeta(); renderTasks(); renderSquad(); if (tab === 'pStats') renderStats();
}

/* ================= init ================= */
if (IN_TG) initTG();
initEgg();
if (LIVE) {
  // no demo numbers inside Telegram: empty until the bot answers
  S.bal = 0; S.today = 0; S.tray.splice(0, S.tray.length); S.squad = null; PENDING = []; HATCHED = []; SQUADS.splice(0, SQUADS.length); RECRUIT.splice(0, RECRUIT.length);
  const sp = new URLSearchParams(location.search).get('tgWebAppStartParam') || (TG.initDataUnsafe && TG.initDataUnsafe.start_param) || '';
  const sq = /^squad_(\d{1,9})$/.exec(sp) || /^(\d{1,9})$/.exec(new URLSearchParams(location.search).get('squad') || '');
  loadAll().then(() => { if (sq) { const id = 's' + sq[1]; if (!sqById(id)) SQUADS.push({ id, rid: +sq[1], n: 'Squad', m: 'hex', g: ['#53d6ff', '#3e5ff0'], mem: 0, eggs: 0, link: '' }); setTab('pSquad'); openSquad(id); } });
  setInterval(() => { if (!document.hidden) loadEggs(); }, 20000);
}
renderMe(); roll($('#balV'), fmt(S.bal)); renderMeta(); renderTray(); renderInlineHint(); renderLists(); renderTasks(); renderSquad();
$('#iBal').value = S.bal;
fit(); placeTab();
document.fonts && document.fonts.ready.then(() => { placeTab(); });
{ const b = document.getElementById('boot'); const t0 = window.__bootAt || 0; if (b) setTimeout(() => { b.classList.add('gone'); setTimeout(() => b.remove(), 500); }, Math.max(0, 900 - (performance.now() - t0))); }
})();
