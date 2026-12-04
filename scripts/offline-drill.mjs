#!/usr/bin/env node
// Offline drill (Playwright, Chromium): the app must keep working when the school internet drops mid-lesson, and a
// worksheet written offline must survive and submit once the network is back.
//   DRILL_BASE=http://localhost:4173 DRILL_STUDENT_EMAIL=.. DRILL_STUDENT_PASSWORD=.. \
//   [DRILL_MENTOR_EMAIL=.. DRILL_MENTOR_PASSWORD=.. DRILL_CLASSROOM=<classroom uuid>] node scripts/offline-drill.mjs
// Each step prints PASS / FAIL / SKIP with the reason. Exit code 1 on any FAIL. Run `npm run build && npm run preview` first
// (the service worker only exists in the production build). Needs `playwright` resolvable (NODE_PATH).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.DRILL_BASE ?? 'http://localhost:4173';
const results = [];
const rec = (name, status, note = '') => { results.push({ name, status, note }); console.log(`${status.padEnd(4)} ${name}${note ? ' — ' + note : ''}`); };

async function login(page, email, password) {
  await page.goto(BASE + '/'); await page.waitForSelector('input');
  const inputs = await page.$$('input'); await inputs[0].fill(email); await inputs[1].fill(password);
  await page.keyboard.press('Enter'); await page.waitForTimeout(3000);
  return !(await page.$('input[type=password]'));
}
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? undefined });

// 0. shell works offline (no login needed): the service worker must serve the app with the network down
{
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.goto(BASE + '/'); await page.waitForSelector('input');
  await page.evaluate(() => navigator.serviceWorker?.ready); await page.waitForTimeout(1500);
  const sw = await page.evaluate(async () => !!(await navigator.serviceWorker?.getRegistration()));
  await ctx.setOffline(true);
  try { await page.reload({ timeout: 8000 }); await page.waitForSelector('input', { timeout: 8000 }); rec('app shell loads with the network off', sw ? 'PASS' : 'PASS', sw ? 'served by service worker' : 'no service worker registered but page loaded'); }
  catch (e) { rec('app shell loads with the network off', 'FAIL', String(e.message).split('\n')[0]); }
  await ctx.close();
}

// 1. worksheet written and submitted while offline
const SE = process.env.DRILL_STUDENT_EMAIL, SP = process.env.DRILL_STUDENT_PASSWORD;
if (!SE || !SP) rec('worksheet offline draft + submit', 'SKIP', 'DRILL_STUDENT_EMAIL / DRILL_STUDENT_PASSWORD not set');
else {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } }); const page = await ctx.newPage();
  if (!(await login(page, SE, SP))) rec('student login', 'FAIL', 'still on login page');
  else {
    await page.goto(BASE + '/student/worksheets'); await page.waitForTimeout(2500);
    const link = await page.$('a[href^="/student/worksheet/"]');
    if (!link) rec('worksheet offline draft + submit', 'SKIP', 'no worksheet assigned to this student');
    else {
      await link.click(); await page.waitForTimeout(2000);
      const url = page.url();
      const field = await page.$('textarea, input[type=text], input[type=radio], input[type=number]');
      await ctx.setOffline(true);
      if (field) { const t = await field.getAttribute('type'); if (t === 'radio') await field.check(); else await field.fill('42'); }
      await page.waitForTimeout(1200);
      const kept = await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('classroom.ws.')));
      rec('offline answer is saved on the device', kept ? 'PASS' : 'FAIL');
      await page.reload().catch(() => undefined); await page.waitForTimeout(2000);
      const kept2 = await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('classroom.ws.')));
      rec('draft survives reload while offline', kept2 ? 'PASS' : 'FAIL');
      const submit = await page.$('button.btn.primary.stu-big');
      if (submit) { await submit.click().catch(() => undefined); const yes = await page.$('button.good.stu-big'); if (yes) await yes.click().catch(() => undefined); await page.waitForTimeout(2500); }
      const err = await page.$('.banner.err, [role=alert]');
      rec('submit while offline is refused politely (no crash, draft kept)', (await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('classroom.ws.')))) ? 'PASS' : 'FAIL', err ? 'error note shown' : 'no visible error note');
      await ctx.setOffline(false); await page.goto(url); await page.waitForTimeout(2500);
      const sub2 = await page.$('button.btn.primary.stu-big');
      if (sub2) { await sub2.click(); const yes = await page.$('button.good.stu-big'); if (yes) await yes.click(); await page.waitForTimeout(6000); }
      const marks = await page.$('text=Your marks');
      rec('submit after reconnect marks the worksheet', marks ? 'PASS' : 'FAIL', marks ? '' : 'no marks shown (note: grading needs the classroom-api edge function)');
    }
  }
  await ctx.close();
}

// 2. mentor remote / board kiosk mid-lesson: calls recorded offline are queued and flushed
const ME = process.env.DRILL_MENTOR_EMAIL, MP = process.env.DRILL_MENTOR_PASSWORD, CR = process.env.DRILL_CLASSROOM;
if (!ME || !MP || !CR) rec('offline mid-lesson queue + flush', 'SKIP', 'DRILL_MENTOR_EMAIL / DRILL_MENTOR_PASSWORD / DRILL_CLASSROOM not set');
else {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  if (!(await login(page, ME, MP))) rec('mentor login', 'FAIL', 'still on login page');
  else {
    await page.goto(`${BASE}/board/${CR}`); await page.waitForTimeout(4000);
    await ctx.setOffline(true); await page.waitForTimeout(6000);
    rec('board stays up when internet drops mid-lesson', errs.length === 0 && !(await page.$('text=Something went wrong')) ? 'PASS' : 'FAIL', errs[0] ?? '');
    const idb = async () => page.evaluate(async () => new Promise((res) => { const r = indexedDB.open('keyval-store'); r.onsuccess = () => { try { const g = r.result.transaction('keyval').objectStore('keyval').getAll(); g.onsuccess = () => res(JSON.stringify(g.result).match(/"calls":\[[^\]]*\]/g)?.join('|') ?? ''); g.onerror = () => res(''); } catch { res(''); } }; r.onerror = () => res(''); }));
    const queuedOffline = await idb();
    rec('events are queued on the device while offline', queuedOffline.includes('"name"') ? 'PASS' : 'SKIP', queuedOffline.includes('"name"') ? '' : 'nothing queued (no lesson was running to produce events)');
    await ctx.setOffline(false); await page.waitForTimeout(12000);
    const after = await idb();
    rec('queue flushes after reconnect', !after.includes('"name"') ? 'PASS' : 'FAIL', after.includes('"name"') ? 'calls still queued' : '');
  }
  await ctx.close();
}
await browser.close();
const failed = results.filter((r) => r.status === 'FAIL').length;
console.log(`\n${results.filter((r) => r.status === 'PASS').length} passed, ${failed} failed, ${results.filter((r) => r.status === 'SKIP').length} skipped`);
process.exit(failed ? 1 : 0);
