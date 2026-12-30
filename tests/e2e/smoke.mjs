// End-to-end check in a real browser: boot, drive with the keyboard, drive with touch, map, GPS, menu.
// Usage: npm run build && npm run test:e2e        (needs Playwright with Chromium; set SHOTS=dir to keep pictures)
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import assert from 'node:assert/strict';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = createRequire('/opt/node22/lib/node_modules/')('playwright'); }
const PORT = +(process.env.PORT || 4199), url = process.env.URL_BASE || `http://localhost:${PORT}/`/* URL_BASE reuses a running server */, only = process.argv[2], shots = process.env.SHOTS;
const srv = process.env.URL_BASE ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { if (srv) process.kill(-srv.pid); } catch { } }; process.on('exit', stop);
for (let i = 0; i < 150; i++) { try { if ((await fetch(url)).ok) break; } catch { } await new Promise(r => setTimeout(r, 200)); }
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
async function open(opts, query) {
  const c = await browser.newContext({ serviceWorkers: 'block', ...opts }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await p.goto(url + '?fixed=1&q=low&' + query); await p.waitForFunction('window.__game?.ready', null, { timeout: 60000 }); return { p, errors, c };
}
const steps = (p, n) => p.evaluate(n => new Promise(r => { const g = window.__game, e = g.step + n; const f = () => g.step >= e ? r() : setTimeout(f, 10); f(); }), n);
const state = p => p.evaluate(() => { const j = window.__game.jeep; return { x: j.cur[0].x, z: j.cur[0].z, v: j.v, steer: j.steer, mode: j.dt.mode }; });
const tests = {
  async keyboard() {
    const { p, errors, c } = await open({ viewport: { width: 400, height: 225 } }, 'at=Charikot'); await p.click('#go'); await steps(p, 8); const a = await state(p);
    await p.keyboard.down('w'); await steps(p, 45); const b = await state(p); assert.ok(b.v > 2, `throttle should move the jeep, speed ${b.v}`); assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 3, 'jeep should cover ground');
    await p.keyboard.down('d'); await steps(p, 8); assert.ok(Math.abs((await state(p)).steer) > .05, 'D should steer'); await p.keyboard.up('d'); await p.keyboard.up('w'); await p.keyboard.down('s'); await steps(p, 12); await p.keyboard.up('s'); assert.ok((await state(p)).v < b.v, 'S should brake');
    await p.keyboard.down('Space'); await steps(p, 25); await p.keyboard.press('f'); await steps(p, 2); assert.equal((await state(p)).mode, '4H'); await p.keyboard.up('Space');
    await p.keyboard.press('c'); await steps(p, 3); if (shots) await p.screenshot({ path: shots + '/e-seat.png' });
    assert.deepEqual(errors, []); await c.close();
  },
  async gps() {
    const { p, errors, c } = await open({ viewport: { width: 400, height: 225 } }, 'at=Charikot&auto=1');
    await p.keyboard.press('m'); await p.waitForSelector('#gdest button'); await p.locator('#gdest button', { hasText: 'Kuri' }).first().click(); await steps(p, 15); assert.match(await p.textContent('#gpsname'), /Kuri/); if (shots) await p.screenshot({ path: shots + '/e-gps.png' });
    assert.deepEqual(errors, []); await c.close();
  },
  async touch() {
    const { p, errors, c } = await open({ viewport: { width: 667, height: 330 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, 'at=Jiri'); await p.tap('#go'); await steps(p, 8); const a = await state(p); if (shots) await p.screenshot({ path: shots + '/e-land.png' });
    const at = id => p.evaluate(id => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; }, id), cdp = await c.newCDPSession(p), gas = await at('pgas'), wh = await at('wheel');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x, y: gas.y, id: 1 }] }); await steps(p, 40); const b = await state(p); assert.ok(b.v > 1.5, `gas pedal should move the jeep, speed ${b.v}`); assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 2);
    const R = wh.w * .38; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gas.x, y: gas.y, id: 1 }, { x: wh.x, y: wh.y - R, id: 2 }] }); for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: gas.x, y: gas.y, id: 1 }, { x: wh.x + R * Math.sin(i * .25), y: wh.y - R * Math.cos(i * .25), id: 2 }] }); await steps(p, 6);
    assert.ok(Math.abs((await state(p)).steer) > .05, 'turning the on-screen wheel should steer'); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.deepEqual(errors, []); await c.close();
  },
  async portrait() {
    const { p, errors, c } = await open({ viewport: { width: 360, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }, 'at=Kuri Village&auto=1'); await steps(p, 6); if (shots) await p.screenshot({ path: shots + '/e-port.png' });
    const out = await p.evaluate(() => ['pgas', 'pbrk', 'wheel', 'mini', 'bmenu', 'mode'].filter(id => { const r = document.getElementById(id).getBoundingClientRect(); return !r.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; })); assert.deepEqual(out, [], 'controls off screen');
    assert.deepEqual(errors, []); await c.close();
  },
};
let bad = 0; for (const [n, f] of Object.entries(tests)) { if (only && only !== n) continue; const t = Date.now(); try { await f(); console.log('ok  ', n, ((Date.now() - t) / 1000).toFixed(0) + 's'); } catch (e) { bad++; console.log('FAIL', n, e.message); } }
await browser.close(); stop(); process.exit(bad ? 1 : 0);
