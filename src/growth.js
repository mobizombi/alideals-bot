// Channel growth helpers for Israel Finds. Never prints bot tokens.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'growth');

async function tg(method, payload = {}) {
  const res = await fetch('https://api.telegram.org/bot' + config.telegram.token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json();
  if (!json.ok) {
    const err = new Error(method + ' failed: [' + json.error_code + '] ' + json.description);
    err.code = json.error_code;
    throw err;
  }
  return json.result;
}

function localDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

function saveJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function summary(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function audit() {
  const me = await tg('getMe');
  const chat = await tg('getChat', { chat_id: config.telegram.channel });
  const count = await tg('getChatMemberCount', { chat_id: config.telegram.channel });
  const admins = await tg('getChatAdministrators', { chat_id: config.telegram.channel });
  const bot = admins.find(a => a.user?.id === me.id);
  const pinned = chat.pinned_message ? {
    message_id: chat.pinned_message.message_id,
    date: chat.pinned_message.date,
    text: (chat.pinned_message.text || chat.pinned_message.caption || '').slice(0, 500),
  } : null;
  const report = {
    checkedAt: new Date().toISOString(),
    localDate: localDate(),
    bot: { id: me.id, username: me.username },
    channel: {
      id: chat.id,
      type: chat.type,
      title: chat.title,
      username: chat.username,
      description: chat.description || '',
      memberCount: count,
    },
    pinned,
    botAdmin: bot ? {
      status: bot.status,
      can_change_info: !!bot.can_change_info,
      can_post_messages: !!bot.can_post_messages,
      can_edit_messages: !!bot.can_edit_messages,
      can_pin_messages: !!bot.can_pin_messages,
      can_delete_messages: !!bot.can_delete_messages,
    } : { status: 'not-admin' },
    admins: admins.map(a => ({
      status: a.status,
      username: a.user?.username || null,
      is_bot: !!a.user?.is_bot,
      can_change_info: !!a.can_change_info,
      can_pin_messages: !!a.can_pin_messages,
    })),
  };
  summary('## Channel audit');
  summary(JSON.stringify(report, null, 2));
  fs.writeFileSync('/tmp/channel-audit.json', JSON.stringify(report, null, 2));
}

async function logMembers() {
  const count = await tg('getChatMemberCount', { chat_id: config.telegram.channel });
  const file = path.join(dir, 'members.json');
  const data = loadJson(file, { channel: 'israelfinds', log: [] });
  const date = localDate();
  const prev = [...data.log].reverse().find(x => x.date !== date);
  const row = { date, members: count, checkedAt: new Date().toISOString() };
  data.log = data.log.filter(x => x.date !== date);
  data.log.push(row);
  data.log.sort((a, b) => a.date.localeCompare(b.date));
  saveJson(file, data);
  const delta = prev ? count - prev.members : null;
  summary('## Member count');
  summary(date + ': ' + count + ' members' + (delta == null ? '' : ' (' + (delta >= 0 ? '+' : '') + delta + ' since ' + prev.date + ')'));
}

const WELCOME = [
  '<b>ברוכים הבאים למציאון</b>',
  '',
  'כאן תמצאו דילים, מבצעים ורעיונות לחיסכון מאליאקספרס ומאמזון, עם משלוח לישראל.',
  '',
  'מה עולה בערוץ:',
  '• דילים שנבחרו לפי הנחה, דירוג ומספר הזמנות',
  '• חדשות צרכנות וטיפים קצרים לחיסכון בבית',
  '• פעם בשבוע: 5 הדילים הבולטים',
  '',
  'הצטרפו, והעבירו את הערוץ למי שאוהב למצוא מחיר טוב.',
  'https://t.me/israelfinds',
  '',
  '<i>חלק מהקישורים הם קישורי שותפים.</i>',
].join('\n');

async function improve({ apply }) {
  const me = await tg('getMe');
  const admins = await tg('getChatAdministrators', { chat_id: config.telegram.channel });
  const bot = admins.find(a => a.user?.id === me.id);
  const chat = await tg('getChat', { chat_id: config.telegram.channel });
  const title = 'מציאון | דילים, מבצעים וחיסכון';
  const description = 'דילים, מבצעים וחיסכון מאליאקספרס ומאמזון, עם משלוח לישראל. מבחר מסונן כל יום, וגם חדשות צרכנות. הצטרפו בחינם. I earn from qualifying purchases through Amazon Associates.';
  summary('Current title: ' + chat.title);
  summary('Current description: ' + (chat.description || '(empty)'));
  summary('Proposed title: ' + title);
  summary('Proposed description: ' + description);
  summary('Bot rights: ' + JSON.stringify(bot ? {
    status: bot.status,
    can_change_info: !!bot.can_change_info,
    can_post_messages: !!bot.can_post_messages,
    can_pin_messages: !!bot.can_pin_messages,
  } : { status: 'not-admin' }));
  if (!apply) return;
  if (!bot || !bot.can_change_info) throw new Error('Bot cannot change channel info.');
  if (chat.title !== title) await tg('setChatTitle', { chat_id: config.telegram.channel, title });
  if ((chat.description || '') !== description) await tg('setChatDescription', { chat_id: config.telegram.channel, description });
  summary('Title and description updated.');

  const file = path.join(dir, 'welcome.json');
  const saved = loadJson(file, {});
  if (saved.messageId) {
    summary('Welcome post already recorded: ' + saved.messageId);
    if (bot.can_pin_messages) {
      await tg('pinChatMessage', { chat_id: config.telegram.channel, message_id: saved.messageId, disable_notification: true });
      summary('Pinned welcome post ' + saved.messageId);
    }
    return;
  }
  if (!bot.can_post_messages) throw new Error('Bot cannot post.');
  const msg = await tg('sendMessage', {
    chat_id: config.telegram.channel,
    text: WELCOME,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
  saveJson(file, { messageId: msg.message_id, postedAt: new Date().toISOString() });
  summary('Welcome post: https://t.me/israelfinds/' + msg.message_id);
  if (bot.can_pin_messages) {
    await tg('pinChatMessage', { chat_id: config.telegram.channel, message_id: msg.message_id, disable_notification: true });
    summary('Pinned welcome post.');
  } else {
    summary('Bot cannot pin messages.');
  }
}

function viewsNumber(s) {
  const t = String(s || '').trim().toUpperCase();
  if (t.endsWith('K')) return Math.round(parseFloat(t) * 1000);
  return parseInt(t, 10) || 0;
}

async function topDeals({ apply }) {
  const deals = loadJson(path.join(root, 'data', 'deals.json'), { deals: [] }).deals || [];
  const since = Date.now() - 7 * 86400000;
  const skip = /דנטל|שיניים|ילדים|נוער|תינוק|ילד /;
  const week = deals.filter(d => d.postedAt && Date.parse(d.postedAt) >= since && d.source !== 'amazon' && d.url && d.title && d.price > 0 && !skip.test(d.title));
  const score = d => (d.discount || 0) * 2 + Math.min(d.orders || 0, 20000) / 400 + ((d.rating || 0) >= 95 ? 15 : 0);
  const picked = [...week].sort((a, b) => score(b) - score(a)).slice(0, 5);
  if (picked.length < 3) throw new Error('Not enough deals from the last 7 days for a top 5.');
  const lines = ['<b>5 הדילים הבולטים של השבוע</b>', '', 'ריכזנו את הדילים שבלטו השבוע במציאון:', ''];
  picked.forEach((d, i) => {
    const raw = String(d.title).replace(/\s+/g, ' ').trim();
    const cut = raw.length > 68 ? raw.slice(0, 68) : raw;
    const sp = cut.lastIndexOf(' ');
    const title = (raw.length > 68 ? (sp > 40 ? cut.slice(0, sp) : cut) : cut).replace(/[\s,.;:]+$/, '') + (raw.length > 68 ? '…' : '');
    const disc = d.discount ? ' (-' + d.discount + '%)' : '';
    lines.push((i + 1) + '. <a href="' + d.url + '">' + title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</a>');
    lines.push('₪' + Number(d.price).toFixed(2) + disc);
    lines.push('');
  });
  lines.push('שתפו עם מי שצריך לחסוך.');
  lines.push('https://t.me/israelfinds');
  lines.push('');
  lines.push('<i>המחירים נכונים לזמן הפרסום ועשויים להשתנות. קישורי המוצרים הם קישורי שותפים.</i>');
  const text = lines.join('\n');
  summary(text);
  if (!apply) return;
  const file = path.join(dir, 'top-deals.json');
  const hist = loadJson(file, []);
  const date = localDate();
  if (hist.some(h => h.date === date)) {
    summary('Top deals already posted today.');
    return;
  }
  const msg = await tg('sendMessage', {
    chat_id: config.telegram.channel,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
  hist.push({ date, messageId: msg.message_id, url: 'https://t.me/israelfinds/' + msg.message_id, products: picked.map(d => d.id) });
  saveJson(file, hist);
  summary('Published top deals: https://t.me/israelfinds/' + msg.message_id);
}

const mode = process.argv[2] || 'audit';
const apply = process.argv.includes('--apply');
const run = {
  audit,
  members: logMembers,
  'channel-preview': () => improve({ apply: false }),
  'channel-apply': () => improve({ apply: true }),
  'top-preview': () => topDeals({ apply: false }),
  'top-publish': () => topDeals({ apply: true }),
}[mode];
if (!run) {
  console.error('Unknown mode');
  process.exit(1);
}
run().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
