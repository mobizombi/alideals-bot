import 'dotenv/config';

function req(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(
      `Missing required env var ${name}. Copy .env.example to .env and fill it in.`
    );
  }
  return v.trim();
}

function opt(name, fallback = '') {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

function list(name) {
  return opt(name)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function num(name, fallback = null) {
  const v = opt(name);
  if (v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function parseSlots(spec) {
  return spec
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = x.match(/^(\d{1,2})-(\d{1,2}):(\d{1,2})$/);
      if (!m) throw new Error(`Bad POST_SLOTS entry "${x}" (want start-end:quota)`);
      return { start: +m[1], end: +m[2], quota: +m[3] };
    });
}

export const config = {
  ali: {
    get appKey() {
      return req('ALI_APP_KEY');
    },
    get appSecret() {
      return req('ALI_APP_SECRET');
    },
    get trackingId() {
      return req('ALI_TRACKING_ID');
    },
    gateway: opt('ALI_GATEWAY', 'https://api-sg.aliexpress.com/sync'),
  },
  amazon: {
    // Associates tag (Store ID). Every link carries ?tag=<this> to earn commission.
    tag: opt('AMAZON_TAG', 'cheapadeal-20'),
    // Storefront domain the tag belongs to (a "-20" tag is amazon.com / US).
    domain: opt('AMAZON_DOMAIN', 'www.amazon.com'),
  },
  telegram: {
    get token() {
      return req('TG_BOT_TOKEN');
    },
    get channel() {
      return req('TG_CHANNEL');
    },
  },
  // Optional Facebook Page cross-posting. When both are set, every deal that
  // goes to Telegram is also published to the Page. Leave unset to disable.
  facebook: {
    pageId: opt('FB_PAGE_ID'),
    token: opt('FB_PAGE_TOKEN'),
  },
  targeting: {
    language: opt('TARGET_LANGUAGE', 'EN'),
    currency: opt('TARGET_CURRENCY', 'USD'),
    shipTo: opt('SHIP_TO_COUNTRY', 'US'),
    keywords: list('KEYWORDS'),
    categoryIds: list('CATEGORY_IDS'),
    maxPrice: num('MAX_PRICE'),
    minDiscount: num('MIN_DISCOUNT'),
    minRating: num('MIN_RATING'),
    minOrders: num('MIN_ORDERS'),
    // When true, drop products whose title did not come back in the target
    // language (e.g. no Hebrew letters while TARGET_LANGUAGE=HE).
    requireLocalTitle: opt('REQUIRE_LOCAL_TITLE', 'false') === 'true',
  },
  posting: {
    perRun: num('POSTS_PER_RUN', 1),
    cron: opt('POST_CRON', '0 */3 * * *'),
    captionLang: opt('CAPTION_LANG', 'he').toLowerCase(),
    delaySeconds: num('POST_DELAY_SECONDS', 8),
    imagesPerPost: Math.max(1, Math.min(4, num('IMAGES_PER_POST', 3))),
    // Peak-time slots for the `slots` command: "startHour-endHour:quota,..."
    // in POST_TZ. e.g. "12-14:3,20-23:6" = 3 deals over lunch, 6 in the evening.
    slots: parseSlots(opt('POST_SLOTS', '')),
    minGapMinutes: num('POST_MIN_GAP_MINUTES', 20),
    // If a run starts before the next slot, wait up to this many minutes
    // for it to open, then post the remaining quota. Covers GitHub cron
    // firing early (or the only tick of the day landing just before a slot).
    slotWaitMinutes: num('POST_SLOT_WAIT_MINUTES', 150),
    // Max unposted deals carried over from the previous slot (0 = off).
    catchupMax: num('POST_CATCHUP_MAX', 0),
  },
  // Active hours, evaluated in POST_TZ so it stays correct across DST. Posts
  // only go out when the local hour is in [start, end). end=24 means through 23:59.
  window: {
    start: num('POST_WINDOW_START', 0),
    end: num('POST_WINDOW_END', 24),
    tz: opt('POST_TZ', 'Asia/Jerusalem'),
  },
};
