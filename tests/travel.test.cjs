// node --test tests/travel.test.cjs   (Node 22+, no network or browser profile)
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const src = name => readFileSync(__dirname + '/../' + name, 'utf8');
const NY = 'America/New_York', BJ = 'Asia/Shanghai', original = process.env.TZ;
const D = '2026-12-27', next = '2026-12-28', path = 'log/' + D + '.json';
let now;
beforeEach(() => { process.env.TZ = NY; now = Date.parse('2026-12-28T04:58:00Z'); });
after(() => { if (original == null) delete process.env.TZ; else process.env.TZ = original; });
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
const tick = () => new Promise(resolve => setImmediate(resolve));

// In-memory GitHub Contents API. Only simulated requests can enter here.
function repo() {
  const files = new Map();
  let rev = 0;
  function put(p, data) { files.set(p, { sha: String(++rev), data }); }
  const api = { files, put, async fetch(url, opts) {
    if (api.offline) throw new TypeError('offline');
    const prefix = 'https://api.github.com/repos/mock/trip/contents/';
    assert.ok(url.startsWith(prefix));
    assert.equal(opts.cache, 'no-store');
    const p = new URL(url).pathname.slice(new URL(prefix).pathname.length);
    const reply = (data, status = 200) => ({ status, ok: status === 200, json: async () => data });
    if (opts.method === 'GET') {
      const f = files.get(p);
      if (f) return reply({ sha: f.sha, content: Buffer.from(JSON.stringify(f.data)).toString('base64') });
      if (p.endsWith('.json')) return reply(null, 404);
      return reply([...files].flatMap(([path, x]) => {
        const parts = path.split('/'), name = parts.pop();
        return parts.join('/') === p ? [{ path, name, sha: x.sha, type: 'file' }] : [];
      }));
    }
    const body = JSON.parse(opts.body);
    if (opts.method === 'PUT') await api.onPut?.(p);
    if (body.sha !== files.get(p)?.sha) return reply(null, 409);
    if (opts.method === 'DELETE') { files.delete(p); return reply({}); }
    put(p, JSON.parse(Buffer.from(body.content, 'base64').toString()));
    return reply({ content: { sha: files.get(p).sha } });
  }};
  return api;
}

function device(api = repo(), store = new Map()) {
  const nodes = {}, events = {}, on = (key, fn) => events[key] = fn;
  const node = id => nodes[id] ||= { hidden: true, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {} };
  const ctx = vm.createContext({
    Date: Clock, URLSearchParams, TextEncoder, TextDecoder, atob, btoa, fetch: api.fetch,
    setTimeout(fn, ms) { if (ms >= 5000) events.retry = fn; }, clearTimeout() {}, setInterval(fn) { events.timer = fn; },
    localStorage: { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v), removeItem: k => store.delete(k) },
    location: { origin: 'https://example.invalid', pathname: '/kcal/', search: '' }, history: { replaceState() {} },
    window: { addEventListener: on }, navigator: { clipboard: { readText: async () => 'active: 345' } },
    matchMedia: () => ({ matches: false }), confirm: () => true,
    document: { visibilityState: 'visible', body: node('body'), addEventListener: on, querySelector: node, querySelectorAll: () => [] }
  });
  const run = code => vm.runInContext(code, ctx);
  run(src('i18n.js')); run(src('app.js')); run(src('body.js'));
  const a = run('({ S, ui, ACT, sync, dstr, dayTotals, addItem, touchLog, hkUrl, hkCallback, hkApply })');
  a.S.local.gh = { owner: 'mock', repo: 'trip', token: 'fake', private: true };
  const add = () => a.addItem(a.ui.date, 'lunch', { id: 'test', name: '模拟餐', base: 100, unit: 'g', n: { kcal: 200, sodium: 300 } }, 100);
  return { ...a, ctx, events, node, add };
}

test('same instant NY 27 → Beijing 28, idle midnight 29, preserve history', () => {
  const a = device();
  assert.equal(a.ui.date, D); a.add();
  process.env.TZ = BJ;
  assert.equal(a.dstr(), next); a.events.visibilitychange();
  assert.equal(a.ui.date, next); a.add();
  assert.equal(a.dayTotals(D).sodium, 300);
  assert.equal(a.dayTotals(next).sodium, 300);
  now = Date.parse('2026-12-28T16:01:00Z'); a.events.timer?.();
  assert.equal(a.ui.date, '2026-12-29');
  a.ACT.day({ dataset: { d: '-1' } });
  now += 86400000; a.events.visibilitychange();
  assert.equal(a.ui.date, next);
});

test('open form stays pinned until closed', () => {
  const a = device(); a.node('#sheet').hidden = false;
  process.env.TZ = BJ; a.events.visibilitychange(); a.add();
  assert.equal(a.ui.date, D); assert.equal(a.dayTotals(D).kcal, 200);
  a.node('#sheet').hidden = true; a.events.timer?.();
  assert.equal(a.ui.date, next);
});

test('Safari callback in fresh document after midnight uses launch date for energy and body', () => {
  const url = new URL(new URL(device().hkUrl()).searchParams.get('x-success'));
  now += 300000; process.env.TZ = BJ;
  const b = device();
  url.searchParams.set('result', JSON.stringify({ active: 123, weight: '65 kg' }));
  b.ctx.location.search = url.search; b.hkCallback();
  assert.equal(b.S.health[D]?.active, 123); assert.equal(b.S.body[0].date, D);
  assert.ok(b.S.dirty['health/' + D + '.json']); assert.equal(b.S.health[next], undefined);
});

test('standalone clipboard after relaunch retains launch date', async () => {
  const api = repo(), store = new Map(), a = device(api, store);
  a.ctx.navigator.standalone = true; a.ACT.healthPull();
  process.env.TZ = BJ;
  const b = device(api, store); b.ctx.navigator.standalone = true;
  await b.ACT.healthPaste(); assert.equal(b.S.health[D]?.active, 345);
});

test('explicit sample day wins, invalid calendar days never write', () => {
  const a = device();
  a.hkApply('{"date":"2026-12-26","active":99}', D);
  assert.equal(a.S.health['2026-12-26']?.active, 99);
  a.hkApply('{"date":"2026-02-30","active":77}', D);
  assert.equal(Object.keys(a.S.health).length, 1);
});

test('offline add, failed sync, reload across zones, online event and repeated sync', async () => {
  const api = repo(), store = new Map(); api.offline = true;
  const a = device(api, store); a.add(); await a.sync();
  assert.ok(a.S.lastErr && a.S.dirty[path]); assert.equal(api.files.size, 0);
  process.env.TZ = BJ;
  const b = device(api, store); await tick();
  assert.equal(b.dayTotals(D).sodium, 300); b.add();
  api.offline = false; b.events.online?.(); await tick();
  assert.equal(api.files.get(path)?.data.totals.kcal, 200);
  assert.equal(api.files.get('log/' + next + '.json').data.totals.sodium, 300);
  assert.equal(b.S.lastErr, null); assert.deepEqual(Object.keys(b.S.dirty), []);
  await b.sync(); assert.equal(b.dayTotals(D).kcal, 200);
});

test('edit during PUT stays dirty until second upload', async () => {
  const api = repo(), a = device(api); a.add();
  api.onPut = p => { if (p === path) { api.onPut = null; a.add(); } };
  await a.sync(); assert.ok(a.S.dirty[path]);
  await a.sync(); assert.equal(api.files.get(path).data.totals.kcal, 400);
});

test('two devices racing on first log PUT merge on 409 and converge', async () => {
  const api = repo(), a = device(api), b = device(api); a.add(); b.add();
  api.onPut = async p => { if (p === path) { api.onPut = null; await b.sync(); } };
  await a.sync(); await b.sync();
  for (const d of [a,b]) { assert.equal(d.S.lastErr, null); assert.equal(d.dayTotals(D).kcal, 400); }
});

test('meal move vs concurrent addition does not duplicate old ID or revive deletion', async () => {
  const api = repo(), a = device(api), b = device(api);
  a.add(); a.add(); await a.sync(); await b.sync();
  now += 60000;
  const meals = a.S.logs[D].meals, moved = meals.lunch.shift();
  moved.t = new Clock().toISOString(); meals.dinner.push(moved);
  Object.assign(meals.lunch[0], { del: true, t: moved.t }); a.touchLog(D);
  b.add(); await b.sync(); await a.sync(); await b.sync();
  assert.equal(b.dayTotals(D).kcal, 400); assert.equal(b.S.logs[D].meals.dinner[0].id, moved.id);
});

test('service worker never caches GitHub or sends callback URL to static hosting', async () => {
  const events = {}, sent = [], cached = [];
  const origin = 'https://example.invalid';
  vm.runInNewContext(src('sw.js'), { URL, location: { origin }, self: { addEventListener: (k,f) => events[k] = f },
    fetch: async url => { sent.push(String(url)); throw new Error('offline'); },
    caches: { match: async key => { cached.push(String(key)); return key === './' ? 'shell' : null; } }
  });
  let response;
  const visit = (url, mode) => events.fetch({ request: { url, method: 'GET', mode }, respondWith(p) { response = p; } });
  visit('https://api.github.com/repos/mock/trip/contents/log', 'cors');
  assert.equal(response, undefined);
  visit(origin + '/kcal/?hk=ok&result=active%3A123', 'navigate');
  assert.equal(await response, 'shell'); assert.ok(!sent.concat(cached).join().includes('result'));
});

test('Beijing → NY on pageshow keeps Beijing records under their original key', () => {
  process.env.TZ = BJ;
  const a = device(); a.add();
  process.env.TZ = NY; a.events.pageshow?.({ persisted: true });
  assert.equal(a.ui.date, D); assert.equal(a.dayTotals(next).kcal, 200);
});

test('cancel, error, invalid day and rejected legacy undated callback do not write', () => {
  const a = device(); a.ctx.confirm = () => false;
  for (const query of ['hk=cancel', 'hk=error', 'hk=ok&day=2026-02-30', 'hk=ok']) {
    a.ctx.location.search = '?' + query + '&result=active%3A222';
    a.hkCallback();
  }
  assert.deepEqual(Object.keys(a.S.dirty), []);
});

test('independent partial Health callbacks on two devices retain both values', async () => {
  const api = repo(), a = device(api), b = device(api);
  a.hkApply('active: 400', D); now += 60000;
  b.hkApply('basal: 1500', D);
  await b.sync(); await a.sync(); await b.sync();
  for (const d of [a,b]) {
    assert.equal(d.S.health[D].active, 400);
    assert.equal(d.S.health[D].basal, 1500);
  }
});

test('connection drops during inbox upload: keep source until confirmed, preserve partial data', async () => {
  const api = repo(), a = device(api), inbox = 'health/inbox/test.json';
  a.hkApply('basal: 1234', D); await a.sync();
  api.put(inbox, { date: D, active: 456 });
  api.onPut = () => { throw new TypeError('network lost'); };
  await a.sync(); assert.ok(a.S.lastErr); assert.ok(api.files.has(inbox));
  api.onPut = null; await a.sync(); await tick();
  assert.equal(a.S.lastErr, null); assert.ok(!api.files.has(inbox));
  const result = api.files.get('health/' + D + '.json').data;
  assert.equal(result.active, 456); assert.equal(result.basal, 1234);
});

test('server commits then response is lost: retry is idempotent', async () => {
  const api = repo(), send = api.fetch;
  let drop = true;
  api.fetch = async (url, opts) => {
    const response = await send(url, opts);
    if (drop && url.endsWith(path) && opts.method === 'PUT') {
      drop = false; throw new TypeError('lost response');
    }
    return response;
  };
  const a = device(api); a.add(); await a.sync();
  assert.ok(a.S.dirty[path]); await a.sync();
  assert.equal(a.S.lastErr, null);
  assert.equal(api.files.get(path).data.totals.sodium, 300);
});

test('temporary connection failure retries without a second online event', async () => {
  const api = repo(), a = device(api); api.offline = true;
  a.add(); await a.sync(); api.offline = false;
  await a.events.retry?.();
  assert.equal(api.files.get(path)?.data.totals.sodium, 300);
  assert.equal(a.S.lastErr, null);
});

test('never acknowledge invalid inbox samples or delete based on a v25 receipt', async () => {
  const api = repo(), a = device(api);
  api.put('health/inbox/bad.json', { date: '2026-02-30', active: 123 });
  api.put('health/inbox/old.json', { note: 'not an import' });
  a.S.inboxSeen.push(api.files.get('health/inbox/old.json').sha);
  await a.sync();
  assert.equal(a.S.lastErr, null);
  assert.ok(api.files.has('health/inbox/bad.json') && api.files.has('health/inbox/old.json'));
  assert.deepEqual(Object.keys(a.S.health), []);
});

test('offline shell references existing files and one consistent cache version', () => {
  const ctx = vm.createContext({ self: { addEventListener() {} } });
  const { VER, SHELL } = vm.runInContext(src('sw.js') + '\n({ VER, SHELL })', ctx);
  assert.ok(src('app.js').includes("APP_V = '" + VER + "'"));
  assert.ok(src('index.html').includes('KCAL_V="' + VER + '"'));
  for (const file of SHELL) {
    assert.ok(src(file === './' ? 'index.html' : file.split('?')[0]).length);
    if (file.includes('?v=')) assert.ok(src('index.html').includes(file));
  }
});

test('Dec 27–29 combined flight: offline meals, late return, landing, second device', async () => {
  const api = repo(), store = new Map(), phone = device(api, store), tablet = device(api);
  api.offline = true;
  const callback = new URL(new URL(phone.hkUrl()).searchParams.get('x-success'));
  phone.add(); await phone.sync();
  now += 5 * 60000;
  process.env.TZ = BJ;
  const resumed = device(api, store); await tick();
  callback.searchParams.set('result', 'active: 305');
  resumed.ctx.location.search = callback.search; resumed.hkCallback();
  resumed.add(); await resumed.sync();
  assert.equal(resumed.S.health[D]?.active, 305);
  now = Date.parse('2026-12-28T16:15:00Z');
  resumed.events.visibilitychange(); await tick(); resumed.add();
  api.offline = false;
  tablet.events.visibilitychange(); await tick();
  tablet.ACT.day({ dataset: { d: '-1' } });
  tablet.ACT.day({ dataset: { d: '-1' } });
  tablet.add(); await tablet.sync();
  resumed.events.online?.(); await tick(); await tablet.sync();
  for (const client of [tablet, resumed]) {
    assert.equal(client.S.lastErr, null);
    assert.equal(client.dayTotals(D).kcal, 400);
    assert.equal(client.dayTotals(next).kcal, 200);
    assert.equal(client.dayTotals('2026-12-29').kcal, 200);
    assert.equal(client.S.health[D].active, 305);
    assert.equal(client.S.health[next], undefined);
    assert.deepEqual(Object.keys(client.S.dirty), []);
  }
});
