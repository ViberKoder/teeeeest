// Telegram Serverless can not return an object whose keys look like array indexes ({ 2: "…" } fails with "v8::Object key is not
// a string"). Endpoints that return maps keyed by kind id pass them through wire(): "2" becomes "k2". The Mini App's two callers
// (src/api/server.ts and public/game/live.js) undo it, so the code on both sides keeps using numeric keys.
const walk = (x, key) => {
  if (Array.isArray(x)) return x.map((v) => walk(v, key));
  if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
    const out = {};
    for (const [k, v] of Object.entries(x)) out[key(k)] = walk(v, key);
    return out;
  }
  return x;
};
export const wire = (x) => walk(x, (k) => (/^\d+$/.test(k) ? `k${k}` : k));
export const unwire = (x) => walk(x, (k) => (/^k\d+$/.test(k) ? k.slice(1) : k));
