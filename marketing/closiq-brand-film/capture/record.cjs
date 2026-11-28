#!/usr/bin/env node
/**
 * Closiq screen-capture harness (Playwright).
 *
 * Why this exists: macOS Screen Recording permission was unavailable, and
 * per-frame DevTools captures are far too slow to look like video. Playwright
 * records the page itself at real frame rate, needs no OS permission, and
 * produces deterministic, re-runnable takes at an exact viewport.
 *
 * Usage (playwright must be resolvable):
 *   NODE_PATH=/tmp/pw-capture/node_modules node record.cjs login
 *   NODE_PATH=/tmp/pw-capture/node_modules node record.cjs capture [takeIds]
 *
 * Output: /tmp/closiq-video/<take>.webm  -> encode with encode.sh
 *
 * Rules honoured from 04-capture-runbook.md:
 *  - always enter at `/` and use in-app nav (deep links 400 on GitHub Pages)
 *  - dismiss the first-run intro before anything else
 *  - never show the account email (viewport only, header excluded by scroll)
 *  - hold still 2-3s on every reveal so the editor has handles
 */

const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://closiq.me/';
const STATE = '/tmp/closiq-session.json';
const VIDEO_DIR = '/tmp/closiq-video';
const VIEWPORT = { width: 1600, height: 1000 };

const mode = (process.argv[2] || 'login').toLowerCase();
const only = process.argv.slice(3).map((s) => s.toLowerCase());

const log = (...a) => console.log('[capture]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Dismiss the once-per-session intro overlay, which swallows nav clicks. */
async function dismissIntro(page) {
  for (const name of ['Close intro', 'Dismiss getting started guide', 'Dismiss wardrobe flow tip']) {
    const b = page.getByRole('button', { name });
    try {
      if (await b.count()) {
        await b.first().click({ timeout: 1500 });
        await sleep(250);
      }
    } catch {
      /* overlay already gone */
    }
  }
}

async function gotoApp(page, route) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await dismissIntro(page);
  if (route && route !== '/') {
    const label = { '/wardrobe': 'Wardrobe', '/insights': 'Insights', '/week': 'Week Planner', '/history': 'History' }[route];
    await page.getByRole('link', { name: label, exact: true }).first().click();
    await page.waitForTimeout(1500);
  }
}

/**
 * Wardrobe cards have no stable test ids, so identify a card by walking up from
 * its "Use X in outfit" button until an ancestor carries the description text.
 */
async function selectByDescription(page, needle) {
  const buttons = page.getByRole('button', { name: /^Use .+ in outfit$/ });
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    let text = '';
    try {
      text = await b.evaluate((el) => {
        let p = el.parentElement;
        for (let k = 0; k < 8 && p; k++) {
          const t = p.innerText || '';
          if (t.length > 120) return t;
          p = p.parentElement;
        }
        return el.parentElement ? el.parentElement.innerText || '' : '';
      });
    } catch {
      continue;
    }
    if (text.replace(/\s+/g, ' ').toLowerCase().includes(needle.toLowerCase())) {
      await b.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await b.click();
      await page.waitForTimeout(700);
      return true;
    }
  }
  return false;
}

async function searchWardrobe(page, term) {
  const box = page.getByRole('textbox', { name: /Search description, color, name/i });
  await box.click();
  await box.fill(term);
  await page.getByRole('button', { name: /Search/ }).first().click();
  await page.waitForTimeout(2600); // list re-renders asynchronously
}

async function openWardrobe(page) {
  await gotoApp(page, '/');
  await page.getByRole('link', { name: 'Wardrobe', exact: true }).first().click();
  await page.waitForTimeout(2500);
  await dismissIntro(page);
  // Counts paint as 0 first; wait for the real total.
  await page.getByRole('button', { name: /^All \(/ }).first().waitFor({ timeout: 15000 });
  await page.waitForFunction(
    () => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => /^All \(\s*\d+\s*\)$/.test((x.textContent || '').trim()));
      if (!b) return false;
      const m = (b.textContent || '').match(/\((\d+)\)/);
      return m && Number(m[1]) > 0;
    },
    null,
    { timeout: 20000 },
  );
}

// ---------------------------------------------------------------- takes

const TAKES = {
  async t01_suggest_landing(page) {
    await gotoApp(page, '/');
    await page.waitForTimeout(1000);
    await page.mouse.wheel(0, 240);
    await sleep(2600);
  },

  async t02_wardrobe_select(page) {
    await openWardrobe(page);
    await sleep(1600);

    await searchWardrobe(page, 'navy');
    if (!(await selectByDescription(page, 'classic collar. Formal style, solid color'))) {
      throw new Error('navy solid dress shirt not found');
    }

    await searchWardrobe(page, 'gray');
    if (!(await selectByDescription(page, 'flat front design. Formal style, solid color'))) {
      throw new Error('light gray formal trousers not found');
    }
    await page.mouse.wheel(0, 380);
    await sleep(500);
    if (!(await selectByDescription(page, 'contrasting black trim'))) {
      throw new Error('light gray blazer not found');
    }

    await searchWardrobe(page, 'chocolate');
    if (!(await selectByDescription(page, 'penny loafers with a sleek, polished finish'))) {
      throw new Error('chocolate penny loafers not found');
    }

    await sleep(1500);
  },

  async t03_generate(page) {
    await openWardrobe(page);
    await searchWardrobe(page, 'navy');
    await selectByDescription(page, 'classic collar. Formal style, solid color');
    await searchWardrobe(page, 'gray');
    await selectByDescription(page, 'flat front design. Formal style, solid color');
    await page.mouse.wheel(0, 380);
    await selectByDescription(page, 'contrasting black trim');
    await searchWardrobe(page, 'chocolate');
    await selectByDescription(page, 'penny loafers with a sleek, polished finish');

    // Occasion = Work, so the storyboard's work beat is what gets filmed.
    try {
      const occ = page.getByRole('combobox', { name: /Select occasion/i }).first();
      await occ.selectOption('work');
      await sleep(600);
    } catch {
      log('occasion select skipped');
    }

    const go = page.getByRole('button', { name: /Complete outfit with AI/i }).first();
    await go.scrollIntoViewIfNeeded();
    await sleep(600);
    await go.click();

    // Real generation: ~24s. Hold the progress panel, then the reveal.
    await page.getByRole('heading', { name: 'Your Styled Look' }).waitFor({ timeout: 90000 });
    await sleep(1200);
    await page.mouse.wheel(0, 300);
    await sleep(3000);
  },

  async t04_refine(page) {
    // A fresh context has no result, so build the look first — Refine only
    // exists once something has been generated on this page.
    await TAKES.t03_generate(page);

    // The DOM holds several copies of the Refine control; only one is painted.
    // Clicking .first() hits a hidden one and the menu never opens.
    const visRefine = page.locator('button:visible').filter({ hasText: /^Refine$/ }).first();
    await visRefine.scrollIntoViewIfNeeded();
    await sleep(900);
    await visRefine.click();
    await page
      .locator('button:visible')
      .filter({ hasText: /Make it more formal/ })
      .first()
      .waitFor({ timeout: 15000 });
    await sleep(2200);
    await page
      .locator('button:visible')
      .filter({ hasText: /Make it more formal/ })
      .first()
      .hover();
    await sleep(2200);
  },

  async t05_insights(page) {
    await gotoApp(page, '/insights');
    await page.waitForTimeout(1200);
    const run = page.getByRole('button', { name: /Analyze My Wardrobe/i }).first();
    await run.scrollIntoViewIfNeeded();
    await sleep(600);
    await run.click();
    await sleep(1200);
    const deep = page.getByRole('button', { name: /AI Stylist Review/i }).first();
    if (await deep.count()) await deep.click();
    await page.getByRole('heading', { name: /Wardrobe gap score/i }).waitFor({ timeout: 120000 });
    await sleep(2500);
    await page.mouse.wheel(0, 420);
    await sleep(2500);
  },

  async t06_planner(page) {
    await gotoApp(page, '/week');
    await page.waitForTimeout(2000);
    await page.mouse.wheel(0, 300);
    await sleep(2600);
  },

  /**
   * Populated week + day detail + Change Blazer.
   *
   * The plan here is the owner's real saved week, so this take deliberately
   * ends on Cancel: opening the picker proves the capability without
   * rewriting what the owner actually planned. Thursday's blazer is the hero
   * light-gray piece and must stay put.
   *
   * Every beat holds for several seconds after any scroll. Playwright's video
   * recorder samples the compositor mid-scroll and produces garbled, apparently
   * overlapping tiles for a second or two afterwards, and the glass picker
   * panel needs ~4s to finish its entrance before it stops looking blurred.
   * The DOM is stable throughout — verified 6/6 identical layouts and crisp
   * settled screenshots — so these are capture artifacts, not app bugs.
   * Short settles are what put the garbage in earlier takes.
   */
  async t08_planner_day(page) {
    const thu = page.getByRole('heading', { name: 'Thursday' }).first();

    /** Put the Thursday heading just under the sticky nav, then let it settle. */
    const frameDay = async (ms, offset = 110) => {
      const y = await thu.evaluate(
        (el) => el.getBoundingClientRect().top + window.scrollY
      );
      await page.evaluate((v) => window.scrollTo(0, v), Math.round(y) - offset);
      await sleep(ms);
    };

    await gotoApp(page, '/week');
    // Days render from a saved plan; wait for the real badges, not the first paint.
    await page
      .locator('button:visible')
      .filter({ hasText: /^Mon/ })
      .first()
      .waitFor({ timeout: 25000 });

    // The full planned week: seven days, each with an occasion and a Planned badge.
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(3400);
    await page.evaluate(() => window.scrollTo(0, 340));
    await sleep(3000);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(2200);

    // Open Thursday — a work day with a real planned outfit.
    await page
      .locator('button:visible')
      .filter({ hasText: /^Thu/ })
      .first()
      .click();
    await sleep(3600);

    // Four hero garments: Pinned checkered shirt, slate trousers, loafers, blazer.
    await frameDay(4200);

    // Open the blazer picker.
    await page.getByRole('button', { name: 'Change Blazer', exact: true }).first().click();
    await page
      .locator('button:visible')
      .filter({ hasText: /Select for week plan/ })
      .first()
      .waitFor({ timeout: 20000 });

    // Blazer-scoped picker: "Blazer (7)" / "Select Blazer for week plan".
    // Long hold: the panel is translucent glass and blurs until its entrance
    // finishes, so the readable frame starts around 4s in.
    await sleep(6000);

    // Back out without committing, so the owner's saved plan is untouched.
    const cancel = page.locator('button:visible').filter({ hasText: /^Cancel$/ }).first();
    if (await cancel.count()) {
      await cancel.click();
      await sleep(3000);
    }

    // Closing frame: back in the day detail, fully settled, plan intact.
    await frameDay(4200);
  },

  async t07_history(page) {
    await gotoApp(page, '/history');
    await page.waitForTimeout(2400);
    await page.mouse.wheel(0, 320);
    await sleep(2400);
  },
};

// ---------------------------------------------------------------- modes

async function login() {
  log('opening a headed browser — sign in, then it closes itself');
  const ctx = await chromium.launchPersistentContext('/tmp/closiq-profile', {
    headless: false,
    viewport: VIEWPORT,
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });

  const deadline = Date.now() + 300000;
  let ok = false;
  while (Date.now() < deadline) {
    if ((await page.getByRole('button', { name: 'Logout' }).count()) > 0) {
      ok = true;
      break;
    }
    await sleep(1500);
  }
  if (!ok) throw new Error('timed out waiting for sign-in (5 min)');

  await sleep(1500);
  await ctx.storageState({ path: STATE });
  log('signed in; session saved to', STATE);
  await ctx.close();
}

async function capture() {
  if (!fs.existsSync(STATE)) throw new Error(`no session at ${STATE} — run "login" first`);
  // Never wipe: a targeted re-take must not destroy the other takes.
  fs.mkdirSync(VIDEO_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const names = Object.keys(TAKES).filter((k) => only.length === 0 || only.some((o) => k.includes(o)));
  const results = [];

  for (const name of names) {
    log('take:', name);
    const ctx = await browser.newContext({
      viewport: VIEWPORT,
      storageState: STATE,
      recordVideo: { dir: VIDEO_DIR, size: VIEWPORT },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
    });
    const page = await ctx.newPage();
    let status = 'ok';
    try {
      await TAKES[name](page);
    } catch (e) {
      status = `FAILED: ${e.message}`;
      log('  !!', e.message);
    }
    const video = page.video();
    await page.close();
    await ctx.close();
    let out = null;
    if (video) {
      const tmp = await video.path();
      out = path.join(VIDEO_DIR, `${name}.webm`);
      try {
        fs.renameSync(tmp, out);
      } catch {
        fs.copyFileSync(tmp, out);
      }
    }
    results.push({ take: name, status, file: out });
  }

  await browser.close();
  console.log('\n=== capture summary ===');
  for (const r of results) console.log(`${r.status === 'ok' ? 'OK ' : 'ERR'}  ${r.take}  ${r.file || ''}`);
  const bad = results.filter((r) => r.status !== 'ok');
  if (bad.length) process.exitCode = 1;
}

(async () => {
  try {
    if (mode === 'login') await login();
    else if (mode === 'capture') await capture();
    else {
      console.error('usage: record.cjs login | capture [takeIds...]');
      process.exit(2);
    }
  } catch (e) {
    console.error('[capture] fatal:', e.message);
    process.exit(1);
  }
})();
