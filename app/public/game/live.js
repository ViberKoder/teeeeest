// Live data for the Egg game: the bot's endpoints through Telegram's own Serverless bridge (no server of ours in between).
// Outside Telegram (a browser preview) EggLive.on is false and the page keeps its built-in demo data.
(function () {
  const TG = window.Telegram && window.Telegram.WebApp;
  const bridge = TG && TG.initData && TG.Serverless;
  // the bot sends maps keyed by kind id as { k2: … } (Serverless refuses numeric keys, see tgcloud/lib/wire.js): put them back
  const unwire = (x) => Array.isArray(x) ? x.map(unwire) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [/^k\d+$/.test(k) ? k.slice(1) : k, unwire(v)])) : x;
  const call = (name, input = {}) => new Promise((resolve, reject) => {
    if (!bridge) return reject(new Error('offline'));
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; reject(new Error('timeout')); } }, 12000);
    TG.Serverless.call(name, input, (err, res) => {
      if (done) return;
      done = true; clearTimeout(t);
      if (err) { const e = new Error((err.parameters && err.parameters.code) || err.message || 'request-failed'); e.code = e.message; return reject(e); }
      resolve(unwire(res));
    });
  });
  // amounts arrive as exact strings in a kind's units (EGG, golden, diamond: 9 decimals; Cocoon: 0)
  const units = (s, d = 9) => { try { const v = BigInt(s || '0'); const one = 10n ** BigInt(d); return Number(v / one) + Number(v % one) / Number(one); } catch (_) { return 0; } };
  const me = (TG && TG.initDataUnsafe && TG.initDataUnsafe.user) || null;
  const BOT = 'hatchapp';

  /** Sends a real egg: a prepared inline message the player shares into any chat with Telegram's own chooser. */
  async function send(kind) {
    if (TG && TG.shareMessage && TG.isVersionAtLeast && TG.isVersionAtLeast('8.0')) {
      const p = await call('eggs', { action: 'prepare', kind });
      return new Promise((resolve) => {
        let settled = false;
        const finish = async (sent) => {
          if (settled) return; settled = true;
          if (!sent && p.reserved) { try { await call('eggs', { action: 'cancel', key: p.key }); } catch (_) {} }
          resolve({ sent: !!sent, key: p.key });
        };
        try { TG.shareMessage(p.id, (ok) => finish(ok)); } catch (_) { finish(false); }
      });
    }
    // an older Telegram: the inline mode with the kind typed in (the egg leaves the tray when it is picked or first hatched)
    TG.switchInlineQuery(kind === 'egg' ? '' : kind, ['users', 'groups']);
    return { sent: true, inline: true };
  }

  function openLink(url) {
    if (!TG) return void window.open(url, '_blank');
    if (/^https:\/\/t\.me\//.test(url)) TG.openTelegramLink(url); else TG.openLink(url);
  }
  const chatUrl = (target) => (target.startsWith('@') ? `https://t.me/${target.slice(1)}` : null);
  const boostUrl = (target) => (target.startsWith('@') ? `https://t.me/boost/${target.slice(1)}` : null);

  window.EggLive = { on: !!bridge, call, units, me, BOT, send, openLink, chatUrl, boostUrl };
})();
