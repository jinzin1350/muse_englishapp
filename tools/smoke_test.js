/* Smoke test for the app (Claude, 2026-11-12). Run by .github/workflows/app-check.yml.
   Starts no server itself: expects the repo served at BASE (default http://localhost:8765).
   Demo mode: js/config.js is replaced with placeholder keys so the demo buttons appear.
   Fails (exit 1) on any page error or when a key screen does not render.
   Also checks the staff split: learners never download js/staff.js; the admin page loads it once. */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const DEMO_CONFIG = 'const APP_CONFIG={SUPABASE_URL:"https://YOUR-PROJECT.supabase.co",SUPABASE_ANON_KEY:"x",ADMIN_EMAILS:[]};';

const fails = [];
function check(ok, msg) { if (!ok) fails.push(msg); console.log((ok ? 'ok   ' : 'FAIL ') + msg); }

async function run(browser, lang) {
  const tag = lang ? '[ui=' + lang + '] ' : '[default] ';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('**/js/config.js*', r => r.fulfill({ contentType: 'application/javascript', body: DEMO_CONFIG }));
  await ctx.route(/jsdelivr|onesignal|hotjar|googletagmanager|google-analytics|clarity|doubleclick/i, r => r.abort());
  if (lang) await ctx.addInitScript(l => { try { localStorage.setItem('muse_ui_lang', l); } catch (e) {} }, lang);
  /* Ask Muse server mocked: enabled, and a short streamed answer with an app link */
  await ctx.route('**/api/assistant', r => r.request().method() === 'GET'
    ? r.fulfill({ contentType: 'application/json', body: '{"enabled":true}' })
    : r.fulfill({ contentType: 'text/event-stream', body: ['{"type":"start","remaining":9,"limit":10}',
        '{"type":"delta","t":"**went** is the past of go.\\n[[grammar:past-simple]]"}', '{"type":"done","remaining":9,"limit":10}']
        .map(function (e) { return 'data: ' + e + '\n\n'; }).join('') }));
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(8000);
  const errors = [];
  let staffReqs = 0;
  pg.on('pageerror', e => errors.push(e.message));
  pg.on('request', r => { if (r.url().includes('/js/staff.js')) staffReqs++; });
  const go = async (hash, wait) => { await pg.evaluate(h => { location.hash = h; }, hash); await pg.waitForTimeout(wait || 1800); };
  const has = sel => pg.$(sel).then(Boolean);

  await pg.goto(BASE + '/#/preview', { waitUntil: 'load' });
  await pg.waitForTimeout(3000);
  check(await has('.pv-hero') && await has('.pv-word'), tag + 'sample lesson page (#/preview) renders (signed out)');
  await go('#/signin', 1500);
  check(await has('[data-action="demo-learner"]'), tag + 'sign-in screen renders');
  await pg.click('[data-action="demo-learner"]');
  await pg.waitForTimeout(2500);
  check(await has('#tabbar .tab-label'), tag + 'home renders with tab bar');
  if (lang === 'fa') check((await pg.textContent('#tabbar .tab-label')).trim() === 'خانه', tag + 'tab bar is Persian');
  if (lang === 'en') check((await pg.textContent('#tabbar .tab-label')).trim() === 'Home', tag + 'tab bar is English');

  await go('#/lesson', 2200);
  check(await has('.lesson-tab'), tag + 'lesson view renders');
  /* Quiz door + end-of-words pop-up (src/app/18b-quiz-door.js, 2026-11-25) */
  check(await has('.qz-door-btn[data-action="quiz-start"]') && !(await has('#card-pron')), tag + 'quiz door after the words, no pronunciation card');
  await pg.evaluate(function () { var c = document.querySelectorAll('.word-card'); if (c.length) c[c.length - 1].scrollIntoView({ block: 'center' }); });
  await pg.waitForTimeout(2200);
  check(await has('#qz-nudge .qz-nudge-go'), tag + 'quiz pop-up appears at the last word');
  if (await has('#qz-nudge')) { await pg.click('#qz-nudge .qz-nudge-later'); await pg.waitForTimeout(500); }
  check(!(await has('#qz-nudge')), tag + 'quiz pop-up closes with Later');
  await pg.click('.qz-door-btn'); await pg.waitForTimeout(1500);
  check(await has('[data-action="duo-opt"], [data-action="duo-pick"], [data-action="duo-check"], .duo-q'), tag + 'word quiz starts from the door');
  /* Podcast & shadowing library (src/app/18c-library.js, 2026-11-25) */
  await go('#/home', 1800);
  check(await has('#home-library-wrap a[href="#/podcasts"]') && await has('#home-library-wrap a[href="#/shadowings"]'), tag + 'home shows the podcast and shadowing banners');
  await go('#/podcasts/b1', 1800);
  check((await pg.$$('.lib-row')).length > 10, tag + 'podcast library lists episodes');
  await pg.click('.lib-row'); await pg.waitForTimeout(2000);
  check(await has('.lesson-tab[data-tab="podcast"][aria-selected="true"]') && await has('.lib-more[href="#/podcasts"]'), tag + 'library opens the lesson on its Podcast tab');
  await go('#/shadowings/a1', 1800);
  check((await pg.$$('.lib-row')).length > 10, tag + 'shadowing library lists stories');
  await go('#/grammar/past-simple', 2200);
  check(await has('.gt3-topic, .g-topic'), tag + 'grammar guide renders');
  await go('#/profile');
  check(await has('.ui-lang-card, [data-action="ui-lang"]'), tag + 'profile renders with App language switch');   /* pf2 profile (2026-12-13) */
  await go('#/review');
  check((await pg.textContent('#view')).trim().length > 50, tag + 'review renders');

  /* Ask Muse (src/app/17-ask-muse.js) */
  await go('#/home', 1500);
  check(await has('#askm-fab:not([hidden])'), tag + 'Ask Muse button shows on home');
  await pg.click('#askm-fab'); await pg.waitForTimeout(500);
  check(await has('#askm:not([hidden]) .askm-chip'), tag + 'Ask Muse chat opens with suggestions');
  await pg.click('.askm-chip'); await pg.waitForTimeout(1000);
  check(await has('.askm-msg.muse b') && await has('.askm-link[data-askm-arg="past-simple"]'), tag + 'Ask Muse shows the streamed answer and the app link');
  /* previous chats (2026-12-01): opens (empty in demo), hides the composer, and goes back */
  await pg.click('#askm-hist'); await pg.waitForTimeout(400);
  check(await has('#askm .askm-hempty') && await pg.$eval('#askm-form', function (f) { return getComputedStyle(f).display === 'none'; }), tag + 'Ask Muse previous chats opens');
  await pg.click('#askm .askm-hback'); await pg.waitForTimeout(300);
  check(await pg.$eval('#askm-form', function (f) { return getComputedStyle(f).display !== 'none'; }), tag + 'Ask Muse goes back to today\'s chat');
  await pg.click('#askm-x'); await pg.waitForTimeout(400);
  check(await pg.$eval('#askm', function (e) { return e.hidden; }), tag + 'Ask Muse chat closes');

  check(staffReqs === 0, tag + 'learner never downloads js/staff.js (requests: ' + staffReqs + ')');
  check(errors.length === 0, tag + 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

async function runAdmin(browser) {
  const tag = '[admin] ';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('**/js/config.js*', r => r.fulfill({ contentType: 'application/javascript', body: DEMO_CONFIG }));
  await ctx.route(/jsdelivr|onesignal|hotjar|googletagmanager|google-analytics|clarity|doubleclick/i, r => r.abort());
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(8000);
  const errors = [];
  let staffReqs = 0;
  pg.on('pageerror', e => errors.push(e.message));
  pg.on('dialog', d => d.dismiss());
  pg.on('request', r => { if (r.url().includes('/js/staff.js')) staffReqs++; });
  await pg.goto(BASE + '/#/signin', { waitUntil: 'load' });
  await pg.waitForTimeout(2000);
  await pg.click('[data-action="demo-admin"]');
  await pg.waitForTimeout(2500);
  check(staffReqs === 0, tag + 'js/staff.js not loaded before a staff page is opened');
  await pg.evaluate(() => { location.hash = '#/admin'; });
  await pg.waitForTimeout(3000);
  check(await pg.$('#admin-daily').then(Boolean), tag + 'admin page renders (loads js/staff.js on demand)');
  check(staffReqs === 1, tag + 'js/staff.js downloaded once (requests: ' + staffReqs + ')');
  await pg.evaluate(() => { location.hash = '#/home'; });
  await pg.waitForTimeout(1500);
  await pg.evaluate(() => { location.hash = '#/admin'; });
  await pg.waitForTimeout(1500);
  check(staffReqs === 1, tag + 'second visit uses the loaded code (requests: ' + staffReqs + ')');
  check(errors.length === 0, tag + 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, null);
    await run(browser, 'fa');
    await run(browser, 'en');
    await runAdmin(browser);
  } catch (e) {
    fails.push('smoke test crashed: ' + e.message.split('\n')[0]);
    console.log('FAIL ' + e.message);
  }
  await browser.close();
  if (fails.length) { console.log('\nsmoke test: ' + fails.length + ' failure(s)'); process.exit(1); }
  console.log('\nsmoke test: all passed');
})();
