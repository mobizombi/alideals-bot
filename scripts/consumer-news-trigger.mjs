// Backup trigger: GitHub cron is unreliable, so existing deal runs also start
// the consumer-news workflow when needed. Does not interfere with normal deals.
import { execFileSync } from 'node:child_process';

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

const l = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23', weekday: 'short',
}).formatToParts(new Date()).map(x => [x.type, x.value]));
const date = l.year + '-' + l.month + '-' + l.day;
const hour = +l.hour;

function main() {
  if (process.env.GITHUB_REF_NAME !== 'master') return;
  if (!['Sun', 'Tue', 'Thu'].includes(l.weekday) || hour < 8 || hour >= 22) return;
  git('fetch', '-q', 'origin', 'master');
  const read = (f, fallback) => {
    try { return JSON.parse(git('show', 'origin/master:data/consumer-news/' + f)); }
    catch { return fallback; }
  };
  const history = read('history.json', []);
  const queue = read('queue.json', []);
  const candidates = read('candidates.json', {});
  const pending = queue.some(e => e.status === 'verified' && e.date <= date && e.expires >= date &&
    !history.some(h => h.id === e.id || h.sourceUrl === e.source?.url));
  const needNews = candidates.date !== date;
  const needPost = hour >= 14 && pending && !history.some(h => h.date === date);
  if (!needNews && !needPost) return;

  const repo = process.env.GITHUB_REPOSITORY;
  const runs = JSON.parse(gh('run', 'list', '-R', repo, '-w', 'consumer-news.yml', '-L', '20',
    '--json', 'status,createdAt'));
  if (runs.some(r => r.status !== 'completed')) return;
  // Avoid a loop if a source or product search keeps failing.
  if (runs.some(r => Date.now() - Date.parse(r.createdAt) < 30 * 60000)) return;
  gh('workflow', 'run', 'consumer-news.yml', '-R', repo, '--ref', 'master', '-f', 'mode=auto');
  console.log('Consumer news workflow started.');
}
main();
