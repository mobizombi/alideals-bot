// Offline tests for peak-slot timing: current / next slot and the early-wait
// decision. No credentials or network.
import assert from 'node:assert';

process.env.ALI_APP_KEY = 'testkey';
process.env.ALI_APP_SECRET = 'testsecret';
process.env.ALI_TRACKING_ID = 'testpid';
process.env.TG_BOT_TOKEN = '123:abc';
process.env.TG_CHANNEL = '@test';
process.env.POST_SLOTS = '12-14:3,20-23:6';
process.env.POST_SLOT_WAIT_MINUTES = '150';
process.env.POST_TZ = 'Asia/Jerusalem';
process.env.POST_CATCHUP_MAX = '3';

const { currentSlot, nextSlot, minutesUntilHour, missedFromPreviousSlot } = await import('../src/run.js');
const { config } = await import('../src/config.js');

let pass = 0;
const ok = (name) => {
  pass += 1;
  console.log(`  ✓ ${name}`);
};

// Helper: a UTC instant that is this wall time in Asia/Jerusalem.
// Winter 2026 (UTC+2): 19:28 IST = 17:28 UTC on 28 Nov.
function atIST(isoLocal) {
  // isoLocal like '2026-11-28T19:28:00' meaning Israel wall time.
  // Nov is standard time (UTC+2).
  return new Date(isoLocal + '+02:00');
}

{
  assert.deepStrictEqual(
    config.posting.slots,
    [{ start: 12, end: 14, quota: 3 }, { start: 20, end: 23, quota: 6 }]
  );
  assert.strictEqual(config.posting.slotWaitMinutes, 150);
  ok('config: POST_SLOTS and wait cap parsed');
}

{
  const early = atIST('2026-11-28T19:28:00');
  assert.strictEqual(currentSlot(early), null, '19:28 is not yet in the evening slot');
  const upcoming = nextSlot(early);
  assert.ok(upcoming, 'next slot exists');
  assert.strictEqual(upcoming.start, 20);
  assert.strictEqual(upcoming.end, 23);
  assert.strictEqual(upcoming.quota, 6);
  const wait = minutesUntilHour(upcoming.start, early);
  assert.strictEqual(wait, 32);
  assert.ok(wait <= config.posting.slotWaitMinutes, '32 min is within the wait cap');
  ok('19:28 IST: 32 min early for evening slot, would wait (today’s missed run)');
}

{
  const inSlot = atIST('2026-11-28T20:07:00');
  const slot = currentSlot(inSlot);
  assert.ok(slot);
  assert.strictEqual(slot.start, 20);
  assert.strictEqual(nextSlot(inSlot), null, 'no later slot after evening has started');
  ok('20:07 IST: already in the evening slot, no wait');
}

{
  const lunch = atIST('2026-11-28T12:13:00');
  const slot = currentSlot(lunch);
  assert.ok(slot);
  assert.strictEqual(slot.start, 12);
  assert.strictEqual(slot.quota, 3);
  const upcoming = nextSlot(lunch);
  assert.ok(upcoming);
  assert.strictEqual(upcoming.start, 20);
  ok('12:13 IST: inside lunch, next slot is evening');
}

{
  const morning = atIST('2026-11-28T10:19:00');
  assert.strictEqual(currentSlot(morning), null);
  const upcoming = nextSlot(morning);
  assert.strictEqual(upcoming.start, 12);
  const wait = minutesUntilHour(upcoming.start, morning);
  assert.strictEqual(wait, 101);
  assert.ok(wait <= config.posting.slotWaitMinutes, 'pre-lunch wait is within cap');
  ok('10:19 IST: 101 min early for lunch, would wait');
}

{
  const tooEarly = atIST('2026-11-28T08:00:00');
  const upcoming = nextSlot(tooEarly);
  assert.strictEqual(upcoming.start, 12);
  const wait = minutesUntilHour(upcoming.start, tooEarly);
  assert.strictEqual(wait, 240);
  assert.ok(wait > config.posting.slotWaitMinutes, '4h early is over the cap');
  ok('08:00 IST: lunch is 240 min away, would skip (over cap)');
}

{
  const late = atIST('2026-11-28T23:10:00');
  assert.strictEqual(currentSlot(late), null);
  assert.ok(!nextSlot(late), 'no slot left after 23:00; does not wrap to tomorrow');
  ok('23:10 IST: no slot now or later today, would skip');
}

{
  // Summer DST check: 19:28 IDT (UTC+3) on 28 Jun is still 32 min before 20:00.
  const summer = new Date('2026-06-28T19:28:00+03:00');
  assert.strictEqual(currentSlot(summer), null);
  const upcoming = nextSlot(summer);
  assert.strictEqual(upcoming.start, 20);
  assert.strictEqual(minutesUntilHour(upcoming.start, summer), 32);
  ok('summer DST: 19:28 IDT is still 32 min early for evening');
}

{
  // Catch-up (POST_CATCHUP_MAX=3). Slots: lunch 12-14:3, evening 20-23:6.
  const [lunch, evening] = config.posting.slots;
  const d = (iso) => ({ id: iso, postedAt: new Date(iso + '+02:00').toISOString() });
  assert.strictEqual(config.posting.catchupMax, 3);
  // Evening 13 Dec: lunch posted only 1 of 3 -> carry 2.
  assert.strictEqual(missedFromPreviousSlot(evening, atIST('2026-12-13T20:30:00'), [d('2026-12-13T12:30:00')]), 2);
  // Evening: lunch fully posted -> 0.
  assert.strictEqual(missedFromPreviousSlot(evening, atIST('2026-12-13T20:30:00'),
    [d('2026-12-13T12:05:00'), d('2026-12-13T12:40:00'), d('2026-12-13T13:20:00')]), 0);
  // Lunch 13 Dec: yesterday's evening posted nothing -> 6 missed, capped at 3.
  assert.strictEqual(missedFromPreviousSlot(lunch, atIST('2026-12-13T12:10:00'), []), 3);
  // Lunch: yesterday's evening posted 4 of 6 -> 2. Today's posts do not count.
  assert.strictEqual(missedFromPreviousSlot(lunch, atIST('2026-12-13T12:10:00'),
    [d('2026-12-12T20:10:00'), d('2026-12-12T20:50:00'), d('2026-12-12T21:30:00'), d('2026-12-12T22:10:00'), d('2026-12-13T12:05:00')]), 2);
  // Posts outside the previous slot's hours are ignored (19:59 is not evening).
  assert.strictEqual(missedFromPreviousSlot(evening, atIST('2026-12-13T20:30:00'), [d('2026-12-13T11:59:00'), d('2026-12-13T14:00:00')]), 3);
  ok('catch-up: carries unposted quota of the previous slot, capped at 3');
}

console.log(`\nAll ${pass} slot tests passed.`);
