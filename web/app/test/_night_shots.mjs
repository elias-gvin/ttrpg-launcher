// Throwaway: screenshots for the night features. STEP=nav|name|report, THEME=dark|light, OUT=dir.
import puppeteer from 'puppeteer-core';
import { execSync } from 'node:child_process';
const BASE = process.env.BASE ?? 'http://127.0.0.1:5181/';
const THEME = process.env.THEME ?? 'dark';
const STEP = process.env.STEP ?? 'nav';
const OUT = process.env.OUT;
const W = +(process.env.W ?? 1400), H = +(process.env.H ?? 900);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, t = 45000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return; } catch {} await sleep(200); } throw new Error('timed out: ' + what); }
const browser = await puppeteer.launch({ executablePath: execSync('command -v chromium', { encoding: 'utf8' }).trim(), headless: true, args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage();
await p.setViewport({ width: W, height: H });
await p.evaluateOnNewDocument((x) => { const o = JSON.parse(localStorage.getItem('table.prefs.v1') ?? '{}'); localStorage.setItem('table.prefs.v1', JSON.stringify({ ...o, theme: x })); }, THEME);
p.on('pageerror', (e) => console.log('pageerror', e.message));
const click = (s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
const has = (s) => p.evaluate((s) => !!document.querySelector(s), s);
const fill = (s, v) => p.evaluate((s, v) => { const el = document.querySelector(s); const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }, s, v);
const submit = (s) => p.evaluate((s) => document.querySelector(s).closest('form').requestSubmit(), s);
const shot = (n) => p.screenshot({ path: `${OUT}/${STEP}-${THEME}-${n}.png` });
await p.goto(`${BASE}#store=test&fake=1&auto=1`);
await until('form', () => has('[data-section=new-game] input'));
await fill('[data-section=new-game] input', 'Night ' + THEME);
await submit('[data-section=new-game] input');
await until('game', () => has('[data-section=players] form input'));
for (const n of ['Ann', 'Bob']) { await fill('[data-section=players] form input', n); await submit('[data-section=players] form input'); await until(n, () => has(`[data-player="${n}"]`)); }
const step = await import(`./_night_${STEP}.mjs`).catch(() => null);
if (step) await step.default({ p, click, has, fill, submit, shot, sleep, until });
await browser.close();
