import assert from 'node:assert/strict';
import { dueEntry, validate, render, parseFeed, rankNews, weekStart } from '../src/consumer-news.js';

const e = {
  id: 'test', status: 'verified', date: '2027-01-03', expires: '2027-01-04', verifiedAt: '2027-01-03',
  title: 'כותרת', news: 'חדשות & מחירים', tips: ['טיפ'],
  source: { name: 'גלובס', url: 'https://www.globes.co.il/test' },
  products: [{ label: 'מוצר ראשון' }, { label: 'מוצר שני' }],
};
const at = s => new Date(s);
const sun = at('2027-01-03T12:30:00Z'); // 14:30 Israel winter
assert.equal(dueEntry([e], [], sun)?.id, 'test');
assert.equal(dueEntry([e], [], at('2027-01-03T11:30:00Z')), null);
assert.equal(dueEntry([e], [], at('2027-01-04T13:00:00Z')), null); // Monday
assert.equal(dueEntry([e], [{ id: 'test', date: '2027-01-03' }], sun), null);
assert.equal(dueEntry([{ ...e, status: 'draft' }], [], sun), null);
assert.equal(dueEntry([{ ...e, expires: '2027-01-02' }], [], sun), null);
assert.equal(dueEntry([e], ['a','b','c'].map(id => ({ id, date: '2027-01-03' })), sun), null);
assert.equal(weekStart('2027-01-07'), '2027-01-03');
const summer = { ...e, date: '2027-07-01', expires: '2027-07-01', verifiedAt: '2027-07-01' };
assert.equal(dueEntry([summer], [], at('2027-07-01T11:05:00Z'))?.id, 'test'); // 14:05 summer Thursday

validate(e, sun);
assert.throws(() => validate({ ...e, title: 'a ' + String.fromCharCode(0x2014) + ' b' }, sun));
assert.throws(() => validate({ ...e, verifiedAt: '2026-12-20' }, sun));
assert.throws(() => validate({ ...e, source: { name: 'x', url: 'javascript:alert(1)' } }, sun));

const products = [
  { label: 'מוצר ראשון', emoji: '💡', price: 12.5, url: 'https://s.click.aliexpress.com/e/test' },
  { label: 'מוצר שני', emoji: '🚿', price: 8, url: 'https://s.click.aliexpress.com/e/test2' },
];
const text = render(e, products, sun);
assert.ok(text.includes('₪12.50') && text.includes('&amp;') && text.includes(e.source.url));

const now = at('2027-01-03T10:00:00Z');
const feed = '<rss><item><title><![CDATA[התייקרות במחירי החשמל]]></title><link>https://example.com/a</link><pubDate>Sat, 02 Jan 2027 10:00:00 GMT</pubDate></item>' +
  '<item><title>התייקרות ישנה</title><link>https://example.com/b</link><pubDate>Sat, 01 Jan 2020 10:00:00 GMT</pubDate></item></rss>';
assert.equal(rankNews(parseFeed(feed, 'test'), [], now).length, 1);
assert.equal(rankNews(parseFeed(feed, 'test'), [{ sourceUrl: 'https://example.com/a' }], now).length, 0);
console.log('consumer-news tests passed');
