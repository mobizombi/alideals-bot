// Consumer-news posts for Israel Finds. News text is written and verified by the
// team (data/consumer-news/queue.json); this script discovers candidates and
// publishes due, verified entries with live AliExpress prices and affiliate links.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from './config.js';
import * as aliApi from './aliexpress.js';

// The AliExpress API occasionally rate-limits requests for a short time.
function retrying(fn) {
  return async (...args) => {
    for (let attempt = 0; ; attempt++) {
      try { return await fn(...args); }
      catch (e) {
        if (attempt >= 3 || !/ApiCallLimit|frequency exceeds|limit/i.test(e.message)) throw e;
        await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  };
}
const queryProducts = retrying(aliApi.queryProducts);
const queryHotProducts = retrying(aliApi.queryHotProducts);
const queryProductDetails = retrying(aliApi.queryProductDetails);
const generateAffiliateLink = retrying(aliApi.generateAffiliateLink);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'consumer-news');
const PREPARED = '/tmp/consumer-news-prepared.json';

function load(name, fallback) {
  const f = path.join(dir, name);
  if (!fs.existsSync(f)) return fallback;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}
function save(name, data) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(data, null, 2) + '\n');
}

export function local(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, hour: +p.hour, weekday: p.weekday };
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const esc = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isUrl = u => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const summary = text => { if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n'); };

export function weekStart(date) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

export function dueEntry(queue, history, now = new Date()) {
  const l = local(now);
  if (l.hour < 14 || l.hour >= 22) return null;
  if (!['Sun', 'Tue', 'Thu'].includes(l.weekday)) return null;
  if (history.some(h => h.date === l.date)) return null;
  if (history.filter(h => h.date >= weekStart(l.date) && h.date <= l.date).length >= 3) return null;
  return queue
    .filter(e => e.status === 'verified' && e.date <= l.date && e.expires >= l.date)
    .filter(e => !history.some(h => h.id === e.id || (h.sourceUrl && h.sourceUrl === e.source?.url)))
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

export function validate(e, now = new Date()) {
  if (!e) throw new Error('Queue entry not found.');
  const today = local(now).date;
  if (e.status !== 'verified') throw new Error('Entry ' + e.id + ' is not verified.');
  for (const k of ['id', 'date', 'expires', 'verifiedAt', 'title', 'news']) {
    if (!e[k]) throw new Error('Missing ' + k + ' in queue entry.');
  }
  if (e.date > today || e.expires < today) throw new Error('Entry ' + e.id + ' is outside its publishing dates.');
  const age = daysBetween(e.verifiedAt, today);
  if (!(age >= 0 && age <= 3)) throw new Error('Entry ' + e.id + ' needs a fresh verification.');
  if (!e.source?.name || !isUrl(e.source.url)) throw new Error('A HTTPS news source is required.');
  if (!Array.isArray(e.tips) || e.tips.length < 1 || e.tips.length > 4) throw new Error('Use 1-4 saving tips.');
  if (!Array.isArray(e.products) || e.products.length < 2 || e.products.length > 4) throw new Error('Use 2-4 products.');
  const all = [e.title, e.news, ...e.tips, e.source.name, ...e.products.map(p => p.label)].join('\n');
  if (all.includes('\u2014') || all.includes('\u2013')) throw new Error('Use regular hyphens, not long dashes.');
}

export function good(p) {
  return !!p && !!p.id && p.id !== 'undefined' && !!p.title && p.currency === 'ILS' &&
    p.price > 0 && p.price <= 120 && p.rating >= 90 && p.orders >= 100;
}

async function search(keyword) {
  const batches = await Promise.all([
    queryProducts({ keywords: keyword, pageSize: 50 }).catch(e => { console.warn('search:', e.message); return []; }),
    queryHotProducts({ keywords: keyword, pageSize: 30 }).catch(e => { console.warn('hot:', e.message); return []; }),
  ]);
  const seen = new Set();
  return batches.flat().filter(p => {
    if (!p.id || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}

const score = p => Math.log10(1 + p.orders) * 10 + (p.rating - 90);
const matches = (p, spec) => {
  const inc = spec.include ? new RegExp(spec.include, 'i') : null;
  const exc = spec.exclude ? new RegExp(spec.exclude, 'i') : null;
  return good(p) && (!inc || inc.test(p.title)) && (!exc || !exc.test(p.title));
};

async function candidatesFor(spec) {
  let found = [];
  for (const k of spec.keywords || []) {
    found.push(...await search(k));
    if (found.filter(p => matches(p, spec)).length >= 3) break;
  }
  const seen = new Set();
  return found.filter(p => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return matches(p, spec);
  }).sort((a, b) => score(b) - score(a));
}

async function chooseProducts(entry, history) {
  const chosen = [];
  const ids = entry.products.flatMap(p => p.ids || (p.id ? [p.id] : [])).map(String);
  let details = [];
  if (ids.length) {
    try { details = await queryProductDetails(ids); }
    catch (e) { console.warn('Product details failed:', e.message); }
  }
  const recent = new Set(history.slice(-8).flatMap(h => (h.products || []).map(p => String(p.id))));
  for (const spec of entry.products) {
    let list = [];
    const pinned = (spec.ids || (spec.id ? [spec.id] : [])).map(String);
    if (pinned.length) {
      // Reviewed products only: never silently replace them with a different item.
      for (const id of pinned) {
        let p = details.find(d => d.id === id);
        if (!p) {
          for (const k of spec.keywords || []) {
            p = (await search(k)).find(d => d.id === id);
            if (p) break;
          }
        }
        if (p && good(p)) { list = [p]; break; }
      }
    } else {
      list = (await candidatesFor(spec)).sort((a, b) => Number(recent.has(a.id)) - Number(recent.has(b.id)));
    }
    for (const p of list) {
      if (chosen.some(c => c.id === p.id)) continue;
      let link = null;
      const clean = (p.detailUrl || ('https://www.aliexpress.com/item/' + p.id + '.html')).split('?')[0];
      try { link = await generateAffiliateLink(clean); }
      catch (e) { console.warn('Affiliate link generation failed for ' + p.id); }
      if (!link && p.promotionLink && /^https:\/\/s\.click\.aliexpress\.com\//.test(p.promotionLink)) link = p.promotionLink;
      if (!link || !isUrl(link)) continue; // only tracked affiliate links
      chosen.push({
        id: p.id, label: spec.label, emoji: spec.emoji || '🛒', title: p.title,
        price: p.price, currency: p.currency, rating: p.rating, orders: p.orders, url: link,
      });
      break;
    }
  }
  if (entry.requireAllProducts && chosen.length !== entry.products.length) throw new Error('Not all reviewed products are available; nothing published.');
  if (chosen.length < 2) throw new Error('Fewer than 2 suitable products with affiliate links; nothing published.');
  return chosen;
}

export function render(e, products, now = new Date()) {
  const l = local(now);
  const [, m, d] = l.date.split('-');
  const y = l.date.slice(0, 4);
  const lines = ['<b>' + esc(e.title) + '</b>', '', esc(e.news), '', '<b>איך אפשר לחסוך?</b>'];
  for (const t of e.tips) lines.push('• ' + esc(t));
  lines.push('', '<b>כמה מוצרים שיכולים לעזור:</b>');
  for (const p of products) {
    lines.push(p.emoji + ' <a href="' + esc(p.url) + '">' + esc(p.label) + '</a>: <b>₪' + Number(p.price).toFixed(2) + '</b>');
  }
  lines.push('', 'שתפו עם מי שצריך לחסוך.');
  lines.push('https://t.me/israelfinds');
  lines.push('', '📰 <a href="' + esc(e.source.url) + '">לכתבה המלאה ב' + esc(e.source.name) + '</a>');
  lines.push('<i>המחירים נבדקו ב-' + d + '.' + m + '.' + y + ' ועשויים להשתנות לפי הדגם והזמן. ייתכנו עלויות משלוח. קישורי המוצרים הם קישורי שותפים.</i>');
  const text = lines.join('\n');
  const visible = text.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot);/g, 'x');
  if (visible.length > 4096) throw new Error('Post is too long for Telegram.');
  return text;
}

const google = (q) => 'https://news.google.com/rss/search?' + new URLSearchParams({ q, hl: 'iw', gl: 'IL', ceid: 'IL:iw' });
const TERMS = '(התייקרויות OR התייקרות OR צרכנים OR צרכנות OR "יוקר המחיה" OR הוזלות OR מחירים)';
const FEEDS = [
  ['Globes', 'https://www.globes.co.il/webservice/rss/rssfeeder.asmx/FeederNode?iID=2'],
  ['Ynet', 'https://www.ynet.co.il/Integration/StoryRss6.xml'],
  ['Globes news search', google('site:globes.co.il ' + TERMS + ' when:3d')],
  ['Ynet news search', google('site:ynet.co.il ' + TERMS + ' when:3d')],
  ['TheMarker', google('site:themarker.com ' + TERMS + ' when:3d')],
  ['Calcalist', google('site:calcalist.co.il ' + TERMS + ' when:3d')],
  ['gov.il', google('site:gov.il ' + TERMS + ' when:3d')],
];

export const TOPICS = {
  energy: /חשמל|אנרגיה|חימום|מיזוג|תעריף/,
  water: /תעריף המים|מחירי המים|מחיר המים|ביוב|נזיל/,
  food: /מזון|סופר|התייק|הוזל|קוטג|חלב|קניות/,
  transport: /דלק|תחבורה|רכב|אוטובוס|חניה/,
  shopping: /צרכנ|יבוא|מכס|מע״מ|מע"מ|משלוח|עליאקספרס|אמזון|מבצע/,
  bills: /ארנונה|עמל|סלולר|אינטרנט|ביטוח|חשבונ|יוקר המחיה/,
};
const CONSUMER = /צרכנ|התייק|יתייקר|מתייקר|הוזל|יוקר המחיה|תעריף|תעריפ|מחירי|מחיר|ארנונה|עמלו|עמלת|קופו|מבצע|מע"מ|מע״מ|מכס|רשות התחרות/;
const SENSITIVE = /נהרג|הרוג|רצח|פיגוע|מלחמה|תקיפה|חטופ|נפצע|התאבד|מוות|נפטר|טילים/;

function decode(s = '') {
  return String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
function tag(xml, name) {
  const m = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'));
  return m ? decode(m[1]) : '';
}

export function parseFeed(xml, feed) {
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m => {
    const x = m[1];
    return {
      title: tag(x, 'title'), url: tag(x, 'link'),
      description: tag(x, 'description').slice(0, 400),
      publishedAt: tag(x, 'pubDate'), source: tag(x, 'source') || feed, feed,
    };
  });
}

export function rankNews(items, history, now = new Date()) {
  const seen = new Set();
  const used = new Set(history.map(h => h.sourceUrl));
  const out = [];
  for (const it of items) {
    const t = Date.parse(it.publishedAt);
    if (!Number.isFinite(t) || now.getTime() - t > 3 * 86400000 || t - now.getTime() > 3600000) continue;
    if (!it.title || !isUrl(it.url) || used.has(it.url)) continue;
    const text = it.title + ' ' + it.description;
    if (!CONSUMER.test(text) || SENSITIVE.test(text)) continue;
    const key = it.title.replace(/\s+-\s+[^-]+$/, '').replace(/[^\p{L}\p{N}]/gu, '');
    if (seen.has(key) || seen.has(it.url)) continue;
    seen.add(key); seen.add(it.url);
    const topics = Object.entries(TOPICS).filter(([, re]) => re.test(it.title)).map(([k]) => k);
    const priority = (/התייק|יתייקר|מתייקר|הוזל|יוקר המחיה|צרכנ|תעריף/.test(it.title) ? 3 : 0) + Math.min(topics.length, 2);
    out.push({ ...it, publishedAt: new Date(t).toISOString(), topics, priority });
  }
  return out.sort((a, b) => b.priority - a.priority || b.publishedAt.localeCompare(a.publishedAt)).slice(0, 25);
}

async function discover(history) {
  const results = await Promise.all(FEEDS.map(async ([name, url]) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return { name, items: await r.text().then(t => parseFeed(t, name)) };
    } catch (e) {
      console.warn('Feed ' + name + ': ' + e.message);
      return { name, items: [], error: e.message };
    }
  }));
  const candidates = rankNews(results.flatMap(r => r.items), history);
  save('candidates.json', {
    date: local().date, collectedAt: new Date().toISOString(),
    note: 'Unverified discovery list. Open and verify the original article before writing a post.',
    feeds: results.map(r => ({ name: r.name, count: r.items.length, ...(r.error ? { error: r.error } : {}) })),
    candidates,
  });
  console.log('News candidates: ' + candidates.length);
  summary('## Consumer news candidates (unverified)\n');
  for (const c of candidates) summary('- ' + c.source + ': ' + c.title + ' ' + c.url);
}

async function productSearch() {
  const raw = process.env.KEYWORDS_INPUT || 'electricity consumption monitor|LED bulb E27|water saving shower head|faucet aerator|smart timer plug';
  const keywords = raw.split('|').map(s => s.trim()).filter(Boolean).slice(0, 8);
  for (const k of keywords) {
    const list = (await search(k)).filter(good).sort((a, b) => score(b) - score(a)).slice(0, 10);
    console.log('### ' + k);
    for (const p of list) console.log(JSON.stringify({ id: p.id, title: p.title, price: p.price, rating: p.rating, orders: p.orders }));
    if (list.length && process.env.DETAIL_TEST && k === keywords[0]) {
      try {
        const d = await queryProductDetails([list[0].id]);
        console.log('Product detail check:', JSON.stringify(d.map(p => ({ id: p.id, price: p.price, currency: p.currency, title: p.title }))));
      } catch (e) { console.warn('Product detail check failed:', e.message); }
    }
  }
}

async function prepare(mode) {
  fs.rmSync(PREPARED, { force: true });
  const history = load('history.json', []);
  const queue = load('queue.json', []);
  let entry;
  if (mode === 'auto') {
    const l = local();
    if (['Sun', 'Tue', 'Thu'].includes(l.weekday) && load('candidates.json', {}).date !== l.date) await discover(history);
    entry = dueEntry(queue, history);
    if (!entry) { console.log('No verified consumer-news post is due. Nothing published.'); return; }
  } else {
    const id = process.env.POST_ID || '';
    entry = queue.find(e => e.id === id);
  }
  // Preview allows a future queued entry, validating as if it were its first day.
  const checkTime = mode === 'preview' && entry?.date > local().date
    ? new Date(entry.date + 'T12:00:00Z') : new Date();
  validate(entry, checkTime);
  if (history.some(h => h.id === entry.id || h.sourceUrl === entry.source.url)) {
    throw new Error('Already published or reserved: ' + entry.id + '. Check history before retrying.');
  }
  const products = await chooseProducts(entry, history);
  const text = render(entry, products);
  console.log(text);
  if (mode === 'preview') return;
  fs.writeFileSync(PREPARED, JSON.stringify({ entry, products, text }));
  history.push({
    id: entry.id, date: local().date, status: 'pending', sourceUrl: entry.source.url,
    reservedAt: new Date().toISOString(),
    products: products.map(p => ({ id: p.id, label: p.label, price: p.price, url: p.url })),
  });
  save('history.json', history);
}

async function send() {
  if (!fs.existsSync(PREPARED)) { console.log('Nothing to send.'); return; }
  const { entry, text } = JSON.parse(fs.readFileSync(PREPARED, 'utf8'));
  const history = load('history.json', []);
  const h = history.find(x => x.id === entry.id);
  let res;
  try {
    const r = await fetch('https://api.telegram.org/bot' + config.telegram.token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.telegram.channel, text, parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      }),
      signal: AbortSignal.timeout(30000),
    });
    res = await r.json();
  } catch {
    throw new Error('Telegram delivery is uncertain. Entry remains reserved; check the channel before retrying.');
  }
  if (!res.ok) {
    save('history.json', history.filter(x => x !== h));
    throw new Error('Telegram rejected the post: [' + res.error_code + '] ' + res.description);
  }
  const username = res.result.chat?.username || 'israelfinds';
  h.status = 'published';
  h.publishedAt = new Date().toISOString();
  h.messageId = res.result.message_id;
  h.url = 'https://t.me/' + username + '/' + res.result.message_id;
  h.text = text;
  save('history.json', history);
  console.log('Published: ' + h.url);
  summary('Published: ' + h.url);
}

async function main() {
  const mode = process.argv[2] || 'discover';
  if (mode === 'discover') return discover(load('history.json', []));
  if (mode === 'products') return productSearch();
  if (mode === 'preview' || mode === 'publish' || mode === 'auto') return prepare(mode);
  if (mode === 'send') return send();
  throw new Error('Unknown mode: ' + mode);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error('Error: ' + e.message); process.exitCode = 1; });
}
