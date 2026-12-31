// Offline tests: near-duplicate guard and the minimum gap across runs. No credentials or network.
import assert from 'node:assert';
import fs from 'node:fs';
Object.assign(process.env, { POST_MIN_GAP_MINUTES: '20', POST_SLOTS: '12-14:3,20-23:6', POST_TZ: 'Asia/Jerusalem' });
const { looksLikeRecent } = await import('../src/store.js');
const { gapSinceLastPost } = await import('../src/run.js');
const now = new Date('2026-12-24T19:30:00Z');
const T = 'מכירה חמה מחזיק טלפון תמנון יציב דמות אנימה חמודה קישוט מצחיק';
const old = { id: '1', title: T, image: 'https://a/kf/S1.jpg', postedAt: '2026-12-23T20:42:00Z' };
const dup = (p, o = old) => looksLikeRecent({ id: '2', image: 'https://a/kf/S2.jpg', ...p }, { now, deals: [o] });
assert.ok(dup({ title: T }), 'same title, other seller');
assert.ok(dup({ title: 'something else entirely new here', image: 'https://b/x/S1.jpg?q=1' }), 'same photo');
assert.ok(!dup({ title: 'מנורת לילה חמודה של בובת ויניל בסגנון קוואי' }), 'different product');
assert.ok(!dup({ title: T }, { ...old, postedAt: '2026-10-01T00:00:00Z' }), 'older than 60 days may return');
assert.ok(!dup({ title: 'LED light' }, { ...old, title: 'LED light' }), 'too few words to judge');
const at = (m) => gapSinceLastPost(now, [{ postedAt: new Date(now - m * 60000).toISOString() }]);
assert.strictEqual(at(1), 19); assert.strictEqual(at(20), 0); assert.strictEqual(at(300), 0);
assert.strictEqual(gapSinceLastPost(now, []), 0);
// Replay the real history: how much would the guard have blocked since the stricter curation of 28 Nov?
const all = JSON.parse(fs.readFileSync(new URL('../data/deals.json', import.meta.url), 'utf8')).deals;
let n = 0, blocked = [];
all.forEach((d, i) => { if (d.postedAt < '2026-11-28T18') return; n += 1; if (looksLikeRecent(d, { now: new Date(d.postedAt), deals: all.slice(0, i) })) blocked.push(d.title.slice(0, 40)); });
console.log(`guards: all passed. Replay: ${blocked.length} of ${n} posts since 28 Nov would have been blocked`);
blocked.forEach((t) => console.log('  -', t));
