'use strict';
/* 千卡账本 —— 单文件逻辑，无构建步骤。数据格式见数据仓库里的 AGENTS.md。 */

const APP_V = '26'; // 发新版时和 index.html、sw.js 里的版本号一起加一

/* ---------- 小工具 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const dstr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); return dstr(new Date(y, m - 1, d + n)); };
const nowISO = () => new Date().toISOString();
const num = v => { if (v == null || v === '') return null; const x = parseFloat(String(v).replace(/,/g, '').replace(/[^\d.\-]/g, '')); return Number.isFinite(x) ? x : null; };
const r2 = x => Math.round(x * 100) / 100;
const kc = x => x == null ? '–' : Math.round(x).toLocaleString('en-US');
const g1 = x => x == null ? '–' : String(Math.round(x * 10) / 10);
const trim = x => x == null ? '' : String(r2(x));
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const dlabel = s => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${m}月${d}日 ${WEEK[dt.getDay()]}`; };

const NK = ['kcal', 'fat', 'satFat', 'carb', 'sugar', 'fiber', 'protein', 'sodium'];
const NNAME = { kcal: '热量', fat: '脂肪', satFat: '饱和脂肪', carb: '碳水', sugar: '糖', fiber: '膳食纤维', protein: '蛋白质', sodium: '钠' };
const MEALS = [['breakfast', '早餐'], ['lunch', '午餐'], ['dinner', '晚餐'], ['snack', '加餐']];
const MNAME = Object.fromEntries(MEALS);
const SRC = { 'cn-barcode-api': '中国条码接口', openfoodfacts: 'Open Food Facts（网友录入）', 'usda-fdc': 'USDA FoodData Central', 'label-manual': '按包装手动录入' };
const srcName = s => !s ? '未知' : SRC[s] || (s.startsWith('ai') ? `AI 补全${s.includes(':') ? '（' + s.split(':')[1] + '）' : ''}` : s);

const SEED = [
  ['oil:olive', '橄榄油', ['olive oil'], 13.8, 2, 'Oil, olive, salad or cooking'],
  ['oil:avocado', '牛油果油', ['avocado oil'], 11.6, 0, 'Oil, avocado'],
  ['oil:canola', '菜籽油', ['canola oil', '芥花油'], 7.4, 0, 'Oil, canola'],
  ['oil:sesame', '芝麻油', ['sesame oil', '香油'], 14.2, 0, 'Oil, sesame, salad or cooking'],
].map(([id, name, aliases, sat, na, note]) => ({
  id, name, brand: '', aliases, unit: 'g', base: 100, oil: true,
  n: { kcal: 884, fat: 100, satFat: sat, carb: 0, sugar: 0, fiber: 0, protein: 0, sodium: na },
  serving: null, source: 'usda-fdc', sourceNote: 'USDA SR Legacy：' + note, verified: true, updated: '2026-01-01T00:00:00.000Z',
}));

/* ---------- 状态 ---------- */
const KEY = 'kcal.v1';
const P = { body: 'body.json', foods: 'foods.json', pending: 'pending.json', dishes: 'dishes.json', settings: 'settings.json', log: d => `log/${d}.json`, health: d => `health/${d}.json` };
const blank = () => ({
  v: 1,
  settings: { targets: { kcal: null, protein: null, fat: null, carb: null, carbPerKg: 2 }, sprayG: null, sprayOil: 'oil:olive', goals: { weight: null, bodyFat: null }, unit: 'kg', updated: null },
  local: { gh: { owner: '', repo: '', branch: 'main', token: '', private: null }, usdaKey: '', cnUrl: '' }, // 只留在这台手机，不会同步出去
  foods: {}, dishes: [], pending: [], logs: {}, health: {}, body: [], bodyInboxN: 0, shas: {}, dirty: {}, inboxSeen: [], lastSync: null, lastErr: null,
});
let S = load();
function load() {
  let s = blank();
  try { const raw = localStorage.getItem(KEY); if (raw) s = Object.assign(s, JSON.parse(raw)); } catch { }
  s.settings = Object.assign(blank().settings, s.settings); s.settings.goals = Object.assign({ weight: null, bodyFat: null }, s.settings.goals);
  for (const f of SEED) if (!s.foods[f.id]) s.foods[f.id] = f;
  return s;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('手机存储空间不够，这次改动没存上'); } }
function markDirty(path) { S.dirty[path] = true; save(); scheduleSync(); }

const emptyMeals = () => ({ breakfast: [], lunch: [], dinner: [], snack: [] });
function normLog(l, d) { l = l || {}; l.date = l.date || d; l.meals = Object.assign(emptyMeals(), l.meals || {}); return l; }
const getLog = d => S.logs[d] || normLog(null, d);
const ensureLog = d => (S.logs[d] ||= normLog(null, d));
const live = a => (a || []).filter(i => !i.del);
function touchLog(d) { const l = ensureLog(d); l.updated = nowISO(); markDirty(P.log(d)); }

/* ---------- 营养计算 ---------- */
function calcN(food, amount) {
  if (!food || !food.n) return null;
  const k = amount / (food.base || 100), o = {};
  for (const key of NK) if (food.n[key] != null) o[key] = r2(food.n[key] * k);
  return o;
}
function sum(items) {
  const t = { pending: 0 }; for (const k of NK) t[k] = 0;
  for (const it of live(items)) { if (!it.n) { t.pending++; continue; } for (const k of NK) t[k] += it.n[k] || 0; }
  for (const k of NK) t[k] = r2(t[k]);
  return t;
}
const dayItems = d => MEALS.flatMap(([m]) => live(getLog(d).meals[m]));
const dayTotals = d => sum(dayItems(d));
function energyOf(d) {
  const h = S.health[d] || {}, primary = [num(h.active), num(h.basal)], fromObserved = primary.every(v => v == null);
  const [active, basal] = fromObserved ? [num(h.observed?.active), num(h.observed?.basal)] : primary;
  const burn = active == null && basal == null ? null : (active ?? 0) + (basal ?? 0);
  const wholeDay = d < dstr() && active != null && basal != null &&
    (h.energyWindow === 'day' || (h.energyWindow == null && !fromObserved && h.complete !== false));
  return { active, basal, burn, wholeDay };
}
const isDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && addDays(d, 0) === d;
/* 累计：已经过完、有全天消耗（wholeDay）的日子，消耗加在一起；其中能算估算赤字的日子，赤字加在一起。
   只有部分消耗的日子（查询窗口不是整天、或者不知道）单独记个数和总数，不算进总消耗。 */
function energyTotals(from = null, to = addDays(dstr(), -1)) {
  const out = { burn: 0, nBurn: 0, partBurn: 0, nPart: 0, gap: 0, nGap: 0, first: null, last: null };
  for (const d of Object.keys(S.health).filter(isDay).sort()) {
    if (d > to || (from && d < from)) continue;
    const e = energyOf(d); if (e.burn == null) continue;
    if (!e.wholeDay) { out.partBurn += e.burn; out.nPart++; continue; }
    out.burn += e.burn; out.nBurn++; out.first = out.first || d; out.last = d;
    const items = dayItems(d), g = energyGap(d, items, sum(items), e); if (g != null) { out.gap += g; out.nGap++; }
  }
  return out;
}
function energyGap(d, items, totals, energy = energyOf(d)) {
  return energy.wholeDay && items.length > totals.pending ? energy.burn - totals.kcal : null;
}
function autoMeal() { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 10.5 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snack'; }
function recentFoods(limit = 12) {
  const seen = new Map(); let d = dstr();
  for (let i = 0; i < 30 && seen.size < limit; i++, d = addDays(d, -1))
    for (const it of dayItems(d).reverse()) if (!seen.has(it.foodId) && S.foods[it.foodId] && !S.foods[it.foodId].del) seen.set(it.foodId, it.amount);
  return [...seen].slice(0, limit).map(([id, amount]) => ({ food: S.foods[id], amount }));
}
function lastAmount(foodId) { let d = dstr(); for (let i = 0; i < 60; i++, d = addDays(d, -1)) { const it = dayItems(d).reverse().find(x => x.foodId === foodId && !x.sprays && !x.group); if (it) return it.amount; } return null; }

/* ---------- 条码 ---------- */
function gtinOk(c) {
  if (!/^(\d{8}|\d{12,14})$/.test(c)) return false;
  const d = c.split('').map(Number), chk = d.pop(); let s = 0;
  d.reverse().forEach((x, i) => { s += x * (i % 2 === 0 ? 3 : 1); });
  return (10 - s % 10) % 10 === chk;
}
function upceToA(e) {
  if (!/^\d{8}$/.test(e)) return null;
  const [ns, a, b, c, d, f, last, chk] = e.split('');
  let body;
  if ('012'.includes(last)) body = a + b + last + '0000' + c + d + f;
  else if (last === '3') body = a + b + c + '00000' + d + f;
  else if (last === '4') body = a + b + c + d + '00000' + f;
  else body = a + b + c + d + f + '0000' + last;
  return ns + body + chk;
}
function normCode(raw, format) {
  let c = String(raw || '').replace(/\D/g, '');
  if (c.length === 8 && (format === 'upc_e' || !gtinOk(c))) { const a = upceToA(c); if (a && gtinOk(a)) c = a; }
  return c;
}
const stripZ = c => String(c || '').replace(/\D/g, '').replace(/^0+/, '');
const isRandomWeight = c => (c.length === 12 && c[0] === '2') || (c.length === 13 && (c.startsWith('02') || c[0] === '2'));

/* ---------- 外部数据库 ---------- */
async function getJSON(url, ms = 10000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
function parsePack(str, unit) {
  str = String(str || '').replace(/千克|公斤/g, 'kg').replace(/毫升/g, 'ml').replace(/克/g, 'g').replace(/升/g, 'l');
  const m = /([\d.,]+)\s*(kg|g|ml|cl|l|fl\.?\s*oz|oz|lb)(?![a-z])/i.exec(str); if (!m) return null;
  const v = num(m[1]), u = m[2].toLowerCase().replace(/[.\s]/g, ''); if (v == null) return null;
  const mass = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 }, vol = { ml: 1, cl: 10, l: 1000, floz: 29.5735 };
  if (unit === 'g' && mass[u]) return r2(v * mass[u]);
  if (unit === 'ml' && vol[u]) return r2(v * vol[u]);
  return null;
}
function offToFood(code, p) {
  const m = p.nutriments || {}, su = String(p.serving_quantity_unit || '').toLowerCase();
  const isMl = ['ml', 'l', 'cl'].includes(su) || (!su && /\d\s*(ml|cl|l|fl\.? ?oz)\b/i.test(p.quantity || ''));
  const sq = num(p.serving_quantity);
  const map = { kcal: 'energy-kcal', fat: 'fat', satFat: 'saturated-fat', carb: 'carbohydrates', sugar: 'sugars', fiber: 'fiber', protein: 'proteins', sodium: 'sodium' };
  const scale = k => k === 'sodium' ? 1000 : 1; // OFF 的钠单位是克
  let n = {}, unit = isMl ? 'ml' : 'g', base = 100;
  for (const k of NK) {
    let v = num(m[map[k] + '_100g']);
    if (v == null && sq > 0 && num(m[map[k] + '_serving']) != null) v = num(m[map[k] + '_serving']) / sq * 100;
    if (v != null) n[k] = r2(v * scale(k));
  }
  if (n.kcal == null && num(m['energy_100g']) != null) n.kcal = r2(num(m['energy_100g']) / 4.184);
  if (n.kcal == null && num(m['energy-kcal_serving']) != null && !(sq > 0)) { // 只有“每份”且不知道一份多重
    unit = '份'; base = 1; n = {};
    for (const k of NK) { const v = num(m[map[k] + '_serving']); if (v != null) n[k] = r2(v * scale(k)); }
  }
  const complete = n.kcal != null && n.fat != null;
  return {
    complete,
    food: {
      id: 'upc:' + code, name: p.product_name_zh || p.product_name || p.product_name_en || '', brand: String(p.brands || '').split(',')[0].trim(), aliases: [],
      barcode: code, unit, base, n: complete ? n : null, partial: complete ? undefined : n,
      serving: unit !== '份' && sq > 0 ? { size: sq, label: p.serving_size || '' } : null, pack: unit !== '份' ? parsePack(p.quantity, unit) : null,
      source: 'openfoodfacts', sourceUrl: 'https://world.openfoodfacts.org/product/' + code, verified: false, updated: nowISO(),
    },
  };
}
async function lookupOFF(code) {
  const j = await getJSON(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=code,product_name,product_name_en,product_name_zh,brands,quantity,serving_size,serving_quantity,serving_quantity_unit,nutriments`);
  if (!j || !j.product || j.status === 0) return null;
  return offToFood(code, j.product);
}
const usdaKey = () => S.local.usdaKey || 'DEMO_KEY';
const title = s => String(s || '').toLowerCase().replace(/(^|[\s(\/-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
function usdaToFood(f) {
  const get = (...ids) => { for (const id of ids) { const x = (f.foodNutrients || []).find(q => (q.nutrientId ?? q.nutrient?.id) === id); const v = x && num(x.value ?? x.amount); if (v != null) return v; } return null; };
  const n = { kcal: get(1008, 2048, 2047), fat: get(1004), satFat: get(1258), carb: get(1005), sugar: get(2000, 1063), fiber: get(1079), protein: get(1003), sodium: get(1093) };
  let est = false;
  if (n.kcal == null && n.fat != null && n.carb != null && n.protein != null) { n.kcal = r2(4 * n.protein + 4 * n.carb + 9 * n.fat); est = true; }
  for (const k of NK) if (n[k] == null) delete n[k];
  const unit = /ml|MLT/i.test(f.servingSizeUnit || '') ? 'ml' : 'g', ss = num(f.servingSize), branded = f.dataType === 'Branded';
  return {
    id: 'fdc:' + f.fdcId, name: branded ? title(f.description) : f.description, brand: branded ? (f.brandName || f.brandOwner || '') : '', aliases: [],
    barcode: f.gtinUpc ? String(f.gtinUpc).replace(/\D/g, '') : '', unit, base: 100, n: n.kcal != null ? n : null,
    serving: ss > 0 ? { size: ss, label: f.householdServingFullText || '' } : null, pack: parsePack(f.packageWeight, unit),
    source: 'usda-fdc', sourceNote: `${f.dataType || ''}${est ? '；热量按 4/4/9 推算' : ''}`, sourceUrl: `https://fdc.nal.usda.gov/food-details/${f.fdcId}/nutrients`,
    verified: false, updated: nowISO(),
  };
}
async function lookupUSDA(code) {
  const j = await getJSON(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(usdaKey())}&query=${code}&dataType=Branded&pageSize=10`);
  const hit = (j?.foods || []).filter(f => stripZ(f.gtinUpc) === stripZ(code)).sort((a, b) => String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')))[0];
  if (!hit) return null;
  const food = usdaToFood(hit); food.id = 'upc:' + code; food.barcode = code;
  return { food, complete: !!food.n && food.n.fat != null };
}
async function searchUSDA(q, branded) {
  const types = branded ? 'Branded' : 'Foundation,SR%20Legacy';
  const j = await getJSON(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(usdaKey())}&query=${encodeURIComponent(q)}&dataType=${types}&pageSize=20`);
  return (j?.foods || []).map(usdaToFood).filter(f => f.n);
}
/* 中国条码接口（可选，地址和密钥由用户在设置里填）。只有接口明确写了“每 100 克/毫升”才当作完整数据，否则只取商品名。 */
function cnToFood(code, j, host) {
  let d = j?.data ?? j?.result ?? j?.showapi_res_body ?? j; if (Array.isArray(d)) d = d[0];
  if (!d || typeof d !== 'object') return null;
  const name = d.goods_name || d.goodsName || d.name || d.title || d.product_name || ''; if (!name) return null;
  const arr = [d.nutrition, d.nutrients, d.nutrition_list, d.ingredient?.nutrition].find(Array.isArray) || [], vals = {};
  for (const x of arr) {
    const nm = String(x.name ?? x.key ?? '').replace(/\s|（.*?）|\(.*?\)/g, ''), m = /(-?[\d.]+)\s*(千焦|kj|千卡|大卡|kcal|毫克|mg|微克|克|g)?/i.exec(String(x.content ?? x.value ?? '')); if (!m) continue;
    let v = parseFloat(m[1]); const u = (m[2] || '').toLowerCase(); if (!Number.isFinite(v)) continue;
    const mass = () => (u === '毫克' || u === 'mg') ? v / 1000 : v;
    if (/^能量|^热量/.test(nm)) vals.kcal = r2((u === '千焦' || u === 'kj' || !u) ? v / 4.184 : v);
    else if (/^蛋白质/.test(nm)) vals.protein = r2(mass());
    else if (/^脂肪$/.test(nm)) vals.fat = r2(mass());
    else if (/饱和脂肪/.test(nm) && !/不饱和/.test(nm)) vals.satFat = r2(mass());
    else if (/^碳水/.test(nm)) vals.carb = r2(mass());
    else if (/^糖$|^糖类$|^总糖/.test(nm)) vals.sugar = r2(mass());
    else if (/膳食纤维/.test(nm)) vals.fiber = r2(mass());
    else if (/^钠/.test(nm)) vals.sodium = r2((u === '克' || u === 'g') ? v * 1000 : v);
  }
  const basis = [d.heat, d.per, d.unit, d.nutrition_unit, d.nutrition_basis].filter(x => typeof x === 'string').join(' '), bm = /(?:\/|每)\s*100\s*(克|g|毫升|ml)/i.exec(basis);
  const unit = bm && /毫升|ml/i.test(bm[1]) ? 'ml' : 'g', complete = !!bm && vals.kcal != null && vals.fat != null, spec = [d.spec, d.standard, d.net_weight].find(x => typeof x === 'string' && x) || '';
  return { complete, food: { id: 'upc:' + code, name, brand: d.brand || d.trademark || '', aliases: [], barcode: code, unit, base: 100, n: complete ? vals : null, partial: complete || !Object.keys(vals).length ? undefined : vals, serving: null, pack: parsePack(spec, unit),
    source: 'cn-barcode-api', sourceNote: host + (spec ? '，规格 ' + spec : ''), verified: false, updated: nowISO() } };
}
async function lookupCN(code) {
  const tpl = (S.local.cnUrl || '').trim(); if (!tpl.includes('{code}')) return null;
  let host = ''; try { host = new URL(tpl).hostname; } catch { return null; }
  return cnToFood(code, await getJSON(tpl.replace('{code}', code)), host);
}
const localByCode = code => Object.values(S.foods).find(f => !f.del && f.barcode && stripZ(f.barcode) === stripZ(code));

/* ---------- GitHub 同步 ---------- */
const ghOn = () => { const g = S.local.gh; return !!(g.owner && g.repo && g.token); };
const b64e = s => { const b = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); };
const b64d = s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0)));
async function ghReq(method, path, body, raw) {
  const g = S.local.gh;
  let url = `https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  if (method === 'GET') url += `?ref=${encodeURIComponent(g.branch || 'main')}`;
  const r = await fetch(url, {
    method, cache: 'no-store',
    headers: { Authorization: 'Bearer ' + g.token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify({ ...body, branch: g.branch || 'main' }) : undefined,
  });
  if (r.status === 404) return null;
  if (r.status === 409 || r.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e; }
  if (r.status === 401) throw new Error('令牌无效或已过期');
  if (r.status === 403) throw new Error('令牌没有这个仓库的权限，或请求太频繁');
  if (!r.ok) throw new Error('GitHub 返回 ' + r.status);
  return raw ? r.text() : r.json();
}
const ghList = async dir => { const j = await ghReq('GET', dir); return Array.isArray(j) ? j.filter(x => x.type === 'file') : []; };
async function ghGet(path) {
  const j = await ghReq('GET', path); if (!j) return null;
  const text = j.content ? b64d(j.content) : await ghReq('GET', path, null, true);
  return { sha: j.sha, data: JSON.parse(text) };
}
async function ghPut(path, b64, sha, msg) {
  const j = await ghReq('PUT', path, { message: msg || `app: 更新 ${path}`, content: b64, ...(sha ? { sha } : {}) });
  if (!j) throw new Error('找不到仓库，或令牌没有写权限');
  return j.content.sha;
}
const stamp = x => Date.parse(x.updated || x.t || '') || 0;
function mergeById(a, b, prefer) {
  const m = new Map();
  for (const x of [...(a || []), ...(b || [])]) {
    if (!x || !x.id) continue; const o = m.get(x.id);
    if (!o || (prefer ? prefer(x, o) : stamp(x) > stamp(o))) m.set(x.id, x);
  }
  return [...m.values()].sort((p, q) => String(p.id).localeCompare(String(q.id)));
}
const foodBetter = (x, o) => (!!x.n !== !!o.n) ? !!x.n : stamp(x) > stamp(o); // 有营养数据的一方优先，再比时间
// 同一条记录可以换餐，按全天 ID 合并后再放回获胜版本所在的餐。
function mergeMeals(local, remote) {
  const byId = new Map(), meals = emptyMeals();
  for (const source of [local, remote]) for (const [meal] of MEALS) {
    for (const item of source[meal]) {
      if (!item?.id) continue;
      const old = byId.get(item.id)?.item;
      if (!old || stamp(item) > stamp(old) || (stamp(item) === stamp(old) && item.del))
        byId.set(item.id, { meal, item });
    }
  }
  for (const { meal, item } of byId.values()) meals[meal].push(item);
  return meals;
}
function serialize(path) {
  const out = o => JSON.stringify(o, null, 2) + '\n';
  if (path === P.foods) return out({ version: 1, foods: Object.values(S.foods).sort((a, b) => a.id.localeCompare(b.id)) });
  if (path === P.pending) return out({ version: 1, items: S.pending.map(({ photoData, ...x }) => x) });
  if (path === P.dishes) return out({ version: 1, dishes: S.dishes });
  if (path === P.settings) return out({ version: 1, ...S.settings });
  if (path === P.body) return out({ version: 1, entries: S.body });
  let m = /^log\/(\d{4}-\d\d-\d\d)\.json$/.exec(path);
  if (m) { const l = S.logs[m[1]]; if (!l) return null; const { date, meals, updated, totals, version, ...rest } = l; return out({ version: 1, date: m[1], totals: dayTotals(m[1]), meals, updated, ...rest }); } // rest：保留别的 AI 写的额外字段，比如 complete
  m = /^health\/(\d{4}-\d\d-\d\d)\.json$/.exec(path);
  if (m) return S.health[m[1]] ? out(S.health[m[1]]) : null;
  return null;
}
function applyRemote(path, data) {
  const mine = !!S.dirty[path];
  if (path === P.foods) {
    const list = Array.isArray(data.foods) ? data.foods : Object.values(data.foods || {});
    const merged = mine ? mergeById(Object.values(S.foods), list, foodBetter) : list.filter(f => f && f.id);
    S.foods = Object.fromEntries(merged.map(f => [f.id, f]));
    for (const f of SEED) if (!S.foods[f.id]) { S.foods[f.id] = f; S.dirty[path] = true; }
  } else if (path === P.pending) {
    const keep = Object.fromEntries(S.pending.filter(x => x.photoData).map(x => [x.id, x.photoData]));
    S.pending = mine ? mergeById(S.pending, data.items) : (data.items || []);
    for (const x of S.pending) if (keep[x.id] && !x.photo) x.photoData = keep[x.id];
  } else if (path === P.dishes) S.dishes = mine ? mergeById(S.dishes, data.dishes) : (data.dishes || []);
  else if (path === P.body) {
    const m = new Map(); for (const x of [...(mine ? S.body : []), ...(data.entries || [])]) { if (!x?.date) continue; const o = m.get(x.date); if (!o || stamp(x) >= stamp(o)) m.set(x.date, x); }
    S.body = [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  else if (path === P.settings) { const { version, ...rest } = data; if (!mine || stamp(rest) > stamp(S.settings)) {
      const pick = x => JSON.stringify([x.targets, x.goals]), before = pick(S.settings);
      S.settings = Object.assign(blank().settings, rest); S.settings.goals = Object.assign({ weight: null, bodyFat: null }, S.settings.goals);
      // 别的 AI 在仓库里改了目标：留一条提示，让用户知道是谁、为什么改的
      if (pick(S.settings) !== before && rest.updatedBy && rest.updatedBy !== 'app') S.notice = { by: String(rest.updatedBy), note: String(rest.note || ''), at: rest.updated || nowISO() };
    } }
  else if (path.startsWith('log/')) {
    const d = path.slice(4, 14), r = normLog(data, d);
    if (mine && S.logs[d]) { r.meals = mergeMeals(S.logs[d].meals, r.meals); r.updated = nowISO(); }
    delete r.totals; delete r.version; S.logs[d] = r;
  } else if (path.startsWith('health/')) {
    const d = path.slice(7, 17);
    if (!isDay(d) || path !== P.health(d)) return;
    const local = S.health[d];
    if (!mine || !local) { S.health[d] = data; return; }
    const [latest, other] = stamp(data) > stamp(local) ? [data, local] : [local, data];
    // 快捷指令可能只读取一个指标，缺项不应清空另一台设备的读数。手动清空仍生效。
    S.health[d] = latest.source === 'shortcut'
      ? { ...other, ...latest, active: latest.active ?? other.active, basal: latest.basal ?? other.basal }
      : latest;
  }
}
function backfill() { // AI 把营养数据补上之后，回填之前记下的“待补全”条目
  for (const [d, l] of Object.entries(S.logs)) {
    let hit = false;
    for (const [m] of MEALS) for (const it of l.meals[m] || []) if (it.pending && S.foods[it.foodId]?.n) { it.n = calcN(S.foods[it.foodId], it.amount); it.name = S.foods[it.foodId].name || it.name; delete it.pending; it.t = nowISO(); hit = true; }
    if (hit) { l.updated = nowISO(); S.dirty[P.log(d)] = true; }
  }
  const before = S.pending.length;
  S.pending = S.pending.filter(x => !S.foods[x.foodId]?.n);
  if (S.pending.length !== before) S.dirty[P.pending] = true;
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }
let syncing = false, again = false, syncTimer = null, retries = 0;
function scheduleSync() { if (!ghOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(sync, 2500); }
async function pushOne(path) {
  if (path === P.pending) for (const x of S.pending) if (x.photoData && !x.photo) { // 标签照片单独存成文件，AI 可以直接看图
    const p = `pending/photos/${x.id}.jpg`; await ghPut(p, x.photoData.split(',')[1], S.shas[p], `app: 标签照片 ${x.name || x.barcode || x.id}`).then(sha => { S.shas[p] = sha; x.photo = p; delete x.photoData; }).catch(e => { if (!e.conflict) throw e; x.photo = p; delete x.photoData; });
  }
  let text = serialize(path); if (text == null) { delete S.dirty[path]; return; }
  try { S.shas[path] = await ghPut(path, b64e(text), S.shas[path]); }
  catch (e) {
    if (!e.conflict) throw e;
    const r = await ghGet(path); if (r) { applyRemote(path, r.data); S.shas[path] = r.sha; } else delete S.shas[path];
    text = serialize(path);
    S.shas[path] = await ghPut(path, b64e(text), S.shas[path]);
  }
  // PUT 等待期间可能又记了一餐，只确认实际上传的快照。
  if (serialize(path) === text) delete S.dirty[path];
  else again = true;
}
async function sync() {
  if (!ghOn()) return; if (syncing) { again = true; return; }
  clearTimeout(syncTimer); syncing = true; renderTop();
  try {
    if (S.local.gh.private == null) { // 公开仓库不上传照片和截图
      const g = S.local.gh, r = await fetch(`https://api.github.com/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + g.token, Accept: 'application/vnd.github+json' } });
      if (r.ok) { const j = await r.json(); if (typeof j.private === 'boolean') g.private = j.private; }
    }
    const [root, logs, health, inbox, bodyInbox] = await Promise.all([ghList(''), ghList('log'), ghList('health'), ghList('health/inbox'), ghList('body/inbox')]);
    S.bodyInboxN = bodyInbox.filter(f => /\.(jpe?g|png)$/i.test(f.name)).length;
    const dated = /^\d{4}-\d\d-\d\d\.json$/, want = [];
    for (const f of root) if ([P.foods, P.pending, P.dishes, P.settings, P.body].includes(f.name) && S.shas[f.path] !== f.sha) want.push(f.path);
    for (const f of [...logs, ...health]) if (dated.test(f.name) && S.shas[f.path] !== f.sha) want.push(f.path);
    await pool(want, 6, async p => { const r = await ghGet(p); if (r) { applyRemote(p, r.data); S.shas[p] = r.sha; } });
    const imported = [];
    for (const f of inbox.sort((a, b) => a.name.localeCompare(b.name))) { // 快捷指令投进来的健康数据
      if (!/\.json$/.test(f.name)) continue;
      // v25 曾把无效输入也标为已读，不能据此删除旧文件。
      if (S.inboxSeen.includes(f.sha)) continue;
      const receipt = f.path + '@' + f.sha;
      if (S.inboxSeen.includes(receipt)) { imported.push(f); continue; }
      let r = null; try { r = await ghGet(f.path); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      if (!r || r.sha !== f.sha || !r.data) continue;
      const rows = Array.isArray(r.data) ? r.data : r.data.days || [r.data];
      if (!Array.isArray(rows) || !rows.length || !rows.every(x => isDay(String(x?.date || '').slice(0, 10)) &&
          ['active', 'basal', 'weight', 'bodyFat', 'lean', 'bmi'].some(k => num(x[k]) != null))) continue;
      for (const x of rows) {
        const d = String(x.date).slice(0, 10);
        applyEnergy(d, { active: num(x.active), basal: num(x.basal) });
        if (typeof bodyFromShortcut === 'function') bodyFromShortcut(d, x);
      }
      imported.push(f);
      S.inboxSeen = [...S.inboxSeen, receipt].slice(-300);
    }
    backfill();
    for (const p of Object.keys(S.dirty)) await pushOne(p);
    // 所有目标都上传成功后才按原 SHA 清理收件箱；中断时保留源文件。
    if (!Object.keys(S.dirty).length) for (const f of imported) {
      await ghReq('DELETE', f.path, { message: `app: 已读入 ${f.name}`, sha: f.sha }).catch(() => {});
    }
    retries = 0; S.lastSync = nowISO(); S.lastErr = null;
  } catch (e) {
    S.lastErr = e.name === 'TypeError' ? '连不上 GitHub，稍后会再试' : e.message;
    // Wi-Fi 已连接但暂时不能访问 GitHub 时，恢复不一定有 online 事件。
    if (e.name === 'TypeError' && navigator.onLine !== false && retries < 3)
      syncTimer = setTimeout(sync, 5000 * 2 ** retries++);
  }
  finally { syncing = false; save(); softRender(); if (again) { again = false; scheduleSync(); } }
}

/* ---------- 界面 ---------- */
const ui = { tab: 'today', date: dstr(), range: 14, sel: null, foodQ: '' };
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
let sheetT;
function openSheet(html) { // 新开：从下滑入；已经开着：只淡入新内容。弹窗只要不是 hidden 就看得见，动画只是加上去的
  clearTimeout(sheetT); const sh = $('#sheet'), v = $('#veil'), box = $('#sheetIn'), was = !sh.hidden && !sh.classList.contains('out');
  box.innerHTML = html; sh.hidden = false; v.hidden = false; sh.scrollTop = 0; sh.classList.remove('out'); v.classList.remove('out');
  if (was) { box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap'); } else { sh.classList.remove('in'); v.classList.remove('in'); void sh.offsetWidth; sh.classList.add('in'); v.classList.add('in'); }
}
function closeSheet() {
  const sh = $('#sheet'), v = $('#veil'); if (sh.hidden) return;
  sh.classList.remove('in'); v.classList.remove('in'); sh.classList.add('out'); v.classList.add('out'); clearTimeout(sheetT);
  sheetT = setTimeout(() => { sh.hidden = true; v.hidden = true; sh.classList.remove('out'); v.classList.remove('out'); $('#sheetIn').innerHTML = ''; }, 270);
}
/* 删除这类不能撤销的操作：第一下只把按钮变成“再点一次确认”，三秒内再点才真的执行 */
function confirmTap(el, label = '再点一次，确认删除') {
  if (!el || el.dataset.armed) return true;
  el.dataset.armed = '1'; const old = el.textContent; el.textContent = label; el.classList.add('armed');
  setTimeout(() => { if (el.isConnected && el.dataset.armed) { delete el.dataset.armed; el.textContent = old; el.classList.remove('armed'); } }, 3000);
  return false;
}
const shHead = t => `<div class="sh-h"><h3>${t}</h3><button class="x" data-act="closeSheet" aria-label="关闭">×</button></div>`;

const SUB = { foods: '食物库', theme: '外观' }; // 从“更多”里点进去的子页，左上角有返回
function renderTop() {
  const st = !ghOn() ? ['', '只存在本机'] : syncing ? ['busy', '同步中'] : S.lastErr ? ['err', '同步失败'] : Object.keys(S.dirty).length ? ['busy', '待同步'] : ['ok', '已同步'];
  const syncBtn = `<button id="sync" class="${st[0]}" data-act="syncNow"><i></i>${st[1]}</button>`;
  const titles = { trend: '趋势', foods: '食物库', settings: '更多', body: '身体' };
  $('#top').innerHTML = ui.tab === 'today'
    ? `<div class="datenav"><button data-act="day" data-d="-1" aria-label="前一天">‹</button><button class="d" data-act="day" data-d="0">${ui.date === dstr() ? '今天 ' + dlabel(ui.date).split(' ')[0] : dlabel(ui.date)}</button><button data-act="day" data-d="1" aria-label="后一天" ${ui.date >= dstr() ? 'disabled style="opacity:.25"' : ''}>›</button></div>${syncBtn}`
    : SUB[ui.tab] ? `<div class="tl"><button class="back" data-act="tab" data-tab="settings" aria-label="返回更多">‹</button><h1>${SUB[ui.tab]}</h1></div>${syncBtn}`
      : `<h1>${titles[ui.tab]}</h1>${syncBtn}`;
  for (const b of document.querySelectorAll('#tabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === ui.tab || (!!SUB[ui.tab] && b.dataset.tab === 'settings')); // 第二个参数必须是布尔值：传 undefined 会变成“来回切换”
}
const VIEWS = {};
function softRender() { const a = document.activeElement; if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName) && $('#view').contains(a)) renderTop(); else render(); }
function render() {
  renderTop();
  $('#view').className = 'wrap v-' + ui.tab + (ui.tab !== ui.lastTab ? ' enter' : ''); ui.lastTab = ui.tab;
  $('#view').innerHTML = VIEWS[ui.tab]();
  if (typeof afterRender === 'function') afterRender();
}

/* 今天 */
function macroShare(t) { const p = 4 * t.protein, f = 9 * t.fat, c = 4 * t.carb, s = p + f + c; return s > 0 ? { p: p / s * 100, f: f / s * 100, c: c / s * 100 } : null; }
function stackBar(t) {
  const s = macroShare(t); if (!s) return '';
  return `<div class="stack" role="img" aria-label="热量来源：脂肪 ${Math.round(s.f)}%，碳水 ${Math.round(s.c)}%，蛋白质 ${Math.round(s.p)}%">${['f', 'c', 'p'].map(k => s[k] > 0.5 ? `<span class="${k}" style="flex:${s[k].toFixed(1)}"></span>` : '').join('')}</div>`;
}
/* ---------- 实际生效的每日目标 ----------
   碳水有三种设法，存在 settings.targets 里：
   - 固定克数：carb 是数字
   - 按体重：carb 为 null，carbPerKg 是每公斤体重多少克（没有这个键时按 2 算，这是默认）
   - 不设：carb 和 carbPerKg 都是 null
   按体重时，用当天或之前最近一次的体重读数（公斤）来算。 */
const CARB_PER_KG = 2;
const carbMode = t => t.carb != null ? 'fixed' : t.carbPerKg === null ? 'none' : 'kg';
const carbPerKg = t => num(t.carbPerKg) ?? CARB_PER_KG;
function weightOn(d) { // 当天或之前最近一次的体重；那之前都没有，就用最早的一次
  const W = (S.body || []).filter(e => e && e.date && !e.del && num(e.weight) != null).sort((a, b) => a.date.localeCompare(b.date)); if (!W.length) return null; // 不借用 body.js 的函数：第一次画页面时它还没加载
  return W.filter(e => e.date <= d).pop() || W[0];
}
function targetsNow(d = dstr()) {
  const t = S.settings.targets || {}, mode = carbMode(t), out = { kcal: num(t.kcal), fat: num(t.fat), protein: num(t.protein), carb: null, carbMode: mode, carbPerKg: carbPerKg(t), carbW: null };
  if (mode === 'fixed') out.carb = num(t.carb);
  else if (mode === 'kg') { const w = weightOn(d); if (w) { out.carbW = w; out.carb = Math.round(out.carbPerKg * num(w.weight)); } }
  return out;
}
const carbDesc = t => t.carbMode === 'fixed' ? `固定 ${trim(t.carb)} g` : t.carbMode === 'none' ? '不设' : `按体重每公斤 ${trim(t.carbPerKg)} g`;
function macroKcalNote(t) { // 三大营养素目标加起来是多少千卡，和热量目标差多少。只陈述算术，不评判
  if (t.kcal == null || t.fat == null || t.carb == null || t.protein == null) return '';
  const m = 4 * t.protein + 4 * t.carb + 9 * t.fat, d = m - t.kcal;
  return `按这几项目标，三大营养素合计约 ${kc(m)} 千卡（蛋白质、碳水每克 4 千卡，脂肪 9 千卡）${Math.abs(d) <= t.kcal * .05 ? '，和热量目标基本一致。' : `，比热量目标${d > 0 ? '多' : '少'} ${kc(Math.abs(d))} 千卡。`}`;
}
function setCarb(mode, val) { // 改碳水的设法，有变化才留痕
  ui.carbUI = null;
  const t = S.settings.targets, before = carbDesc(targetsNow()), was = [t.carb ?? null, t.carbPerKg === undefined ? CARB_PER_KG : t.carbPerKg];
  if (mode === 'fixed') { t.carb = val; }
  else if (mode === 'kg') { t.carb = null; t.carbPerKg = val ?? carbPerKg(t); }
  else { t.carb = null; t.carbPerKg = null; }
  if (was[0] === (t.carb ?? null) && was[1] === t.carbPerKg) return false;
  logSetting(`targets.carb ${before} → ${carbDesc(targetsNow())}`); markDirty(P.settings); return true;
}
function logSetting(change) { // 目标的改动留痕，和 AI 写的 history 用同一个格式
  const st = S.settings; st.updated = nowISO(); st.updatedBy = 'app'; delete st.note;
  st.history = [...(Array.isArray(st.history) ? st.history : []), { at: st.updated, by: 'app', change }].slice(-30);
}
function noticeHtml() {
  const n = S.notice; if (!n) return '';
  return `<div class="note" style="margin:0 0 12px"><b>目标被改过</b>　${esc(n.by)} 于 ${new Date(n.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 更新了每日目标或长期目标。${n.note ? '理由：' + esc(n.note) : '没有写理由。'}<div class="chips"><button class="chip" data-act="noticeOk">知道了</button><button class="chip" data-act="tab" data-tab="settings">去看每日目标</button></div></div>`;
}
const SODIUM_LIMIT_MG = 2300; // USDA/HHS 2025–2030, ages 14+: https://cdn.realfood.gov/DGA.pdf#page=6
function sodiumRow(mg) {
  const limit = SODIUM_LIMIT_MG, reached = mg >= limit;
  const percent = Math.max(0, Math.min(100, mg / limit * 100));
  const amount = mg !== limit && Math.round(mg) === limit ? mg.toLocaleString('en-US') : kc(mg);
  const status = mg > limit ? '已超上限' : reached ? '已达上限' : '每日上限';
  return `<div class="macro">
      <span class="k"><i class="sw na"></i>${NNAME.sodium}</span>
      <div class="track${reached ? ' over' : ''}"><span style="width:${percent}%"></span></div>
      <span class="v"><b>${amount}</b> mg</span>
      <span class="sub na-limit${reached ? ' warn' : ''}">${status} · ${kc(limit)} mg</span>
    </div>`;
}
function viewToday() {
  const d = ui.date, itemsToday = dayItems(d), T = sum(itemsToday), tg = targetsNow(d), energy = energyOf(d), { active, basal, burn, wholeDay } = energy;
  const pct = tg.kcal ? Math.min(100, T.kcal / tg.kcal * 100) : 0, over = tg.kcal && T.kcal > tg.kcal;
  const macro = (k, cls) => `<div class="macro"><span class="k"><i class="sw ${cls}"></i>${NNAME[k]}</span>${tg[k] ? `<div class="track ${cls}"><span style="width:${Math.min(100, T[k] / tg[k] * 100).toFixed(1)}%"></span></div>` : '<span></span>'}<span class="v"><b>${g1(T[k])}</b>${tg[k] ? ' / ' + g1(tg[k]) : ''} g</span></div>`;
  const gap = energyGap(d, itemsToday, T, energy);
  let html = `${noticeHtml()}<section class="label">
    <h2>已摄入</h2><div class="bar8"></div>
    <div class="big"><span class="n">${kc(T.kcal)}</span><span class="u">千卡</span></div>
    ${tg.kcal ? `<div class="track ${over ? 'over' : ''}"><span style="width:${pct.toFixed(1)}%"></span></div>
      <div class="row"><span>目标 <b>${kc(tg.kcal)}</b></span><span class="v">${over ? `超出 <b>${kc(T.kcal - tg.kcal)}</b>` : `还剩 <b>${kc(tg.kcal - T.kcal)}</b>`}</span></div>`
      : `<button class="tapline" data-act="tab" data-tab="settings"><span>还没设每日目标</span><span class="go">去设置</span></button>`}
    <div class="bar4"></div>
    ${macro('fat', 'f')}${macro('carb', 'c')}${macro('protein', 'p')}
    ${sodiumRow(T.sodium)}
    <div class="row"><span class="sub">其中 饱和脂肪 ${g1(T.satFat)} g　糖 ${g1(T.sugar)} g　纤维 ${g1(T.fiber)} g</span></div>
    <div class="bar4"></div>
    <button class="tapline" data-act="health"><span><b>消耗</b> <span class="sub">${burn != null ? `活动 ${kc(active)} + 静息 ${kc(basal)}` : '来自 Apple 健康'}</span></span><span class="v">${burn == null ? '<span class="go">还没有数据，点这里</span>' : `<b>${kc(burn)}</b> 千卡`}</span></button>
    ${gap == null ? '' : `<div class="row"><b>${gap >= 0 ? '估算赤字' : '估算盈余'}</b><span class="v"><b style="font-size:22px">${kc(Math.abs(gap))}</b> 千卡</span></div>`}
    ${burn != null && !wholeDay ? `<div class="sub">仅显示已记录消耗，不计全天赤字。</div>` : ''}
    ${T.pending ? `<div class="note bad">有 ${T.pending} 样食物还没有营养数据，没算进上面的数字。补全后会自动加上。</div>` : ''}
  </section>`;
  for (const [m, name] of MEALS) {
    const items = live(getLog(d).meals[m]), t = sum(items);
    html += `<section class="meal"><div class="meal-h"><span class="t">${name}</span><span class="k">${items.length ? kc(t.kcal) + ' 千卡' : ''}</span></div>`;
    if (items.length) html += `${stackBar(t)}<div class="mm">脂肪 ${g1(t.fat)} g　碳水 ${g1(t.carb)} g　蛋白质 ${g1(t.protein)} g</div>` + items.map(it => itemRow(it, m)).join('');
    html += `<div class="meal-f"><button class="btn" data-act="add" data-meal="${m}">＋ 记一样</button>${items.length ? `<button class="btn quiet" data-act="saveDish" data-meal="${m}">存为常做菜</button>` : ''}</div></section>`;
  }
  return html;
}
function amtText(it) { return it.sprays ? `喷 ${it.sprays} 下 = ${g1(it.amount)} g` : `${it.foodId === POPCORNERS_ID && it.reportedUnit === '片' && Number.isFinite(it.reportedAmount) ? `${trim(it.reportedAmount)} 片（约 ${trim(it.amount)} g）` : `${trim(it.amount)} ${it.unit}`}`; }
function itemRow(it, m) {
  return `<button class="item" data-act="editItem" data-meal="${m}" data-id="${it.id}"><span><span class="nm">${it.pending ? '<span class="tag wait">待补全</span>' : ''}${it.group ? `<span class="tag">${esc(it.group)}</span>` : ''}${esc(it.name || '未命名')}</span><span class="sub">${amtText(it)}${it.brand ? '　' + esc(it.brand) : ''}</span></span>
    <span class="r">${it.n ? `<b>${kc(it.n.kcal)}</b> 千卡<br><span class="sub">脂肪 ${g1(it.n.fat)} g</span>` : '<span class="sub">等数据</span>'}</span></button>`;
}

/* 记一样 */
function sheetAdd(meal) {
  ui.addMeal = meal || autoMeal(); ui.q = ''; ui.remote = null; ui.remoteBusy = false;
  const y = live(getLog(addDays(ui.date, -1)).meals[ui.addMeal]), cur = live(getLog(ui.date).meals[ui.addMeal]);
  openSheet(`${shHead('记到' + MNAME[ui.addMeal])}
    <input class="inp" id="q" data-in="q" placeholder="搜食物库，或输入英文名查 USDA" autocomplete="off" autocapitalize="off">
    <div class="qa"><button class="btn" data-act="scan">扫码</button><button class="btn" data-act="oil">喷油</button><button class="btn" data-act="dishes">常做菜</button><button class="btn" data-act="newFood">新建</button></div>
    ${y.length && !cur.length ? `<button class="btn wide quiet" data-act="copyYesterday">照抄昨天的${MNAME[ui.addMeal]}（${y.length} 样，${kc(sum(y).kcal)} 千卡）</button>` : ''}
    <div id="results"></div>`);
  renderResults();
}
function foodLine(f) { if (!f.n) return '等 AI 补全'; return f.unit === '份' ? `每份 ${kc(f.n.kcal)} 千卡，脂肪 ${g1(f.n.fat)} g` : `每 100 ${f.unit}：${kc(f.n.kcal)} 千卡，脂肪 ${g1(f.n.fat)} g`; }
function foodRow(f, act, extra = '') { return `<button class="item" data-act="${act}" data-id="${esc(f.id)}"><span><span class="nm">${esc(f.name || f.barcode || '未命名')}</span><span class="sub">${foodLine(f)}${f.brand ? '　' + esc(f.brand) : ''}</span></span><span class="r sub">${extra}</span></button>`; }
function matchFoods(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const hay = f => [f.name, f.brand, ...(f.aliases || []), f.barcode].filter(Boolean).join(' ').toLowerCase();
  return Object.values(S.foods).filter(f => !f.del && hay(f).includes(q)).sort((a, b) => (hay(a).startsWith(q) ? 0 : 1) - (hay(b).startsWith(q) ? 0 : 1) || (a.name || '').localeCompare(b.name || '', 'zh')).slice(0, 30);
}
function renderResults() {
  const el = $('#results'); if (!el) return; const q = (ui.q || '').trim();
  let html = '';
  if (!q) { const rec = recentFoods(); html = rec.length ? `<div class="sec">最近吃过</div><div class="list">${rec.map(r => foodRow(r.food, 'pickFood', `上次 ${trim(r.amount)} ${r.food.unit}`)).join('')}</div>` : `<p class="sub">还没有记录。扫一个条码，或者搜一样食物开始。</p>`; }
  else {
    const loc = matchFoods(q), ascii = /^[\x00-\x7F]+$/.test(q);
    html += loc.length ? `<div class="sec">食物库</div><div class="list">${loc.map(f => foodRow(f, 'pickFood')).join('')}</div>` : `<p class="sub">食物库里没有“${esc(q)}”。</p>`;
    html += `<div class="sec">USDA 数据库</div>`;
    if (ui.remoteBusy) html += `<p class="sub">正在查…</p>`;
    else if (ui.remote) html += ui.remote.length ? `<div class="list">${ui.remote.map((f, i) => `<button class="item" data-act="pickRemote" data-i="${i}"><span><span class="nm">${esc(f.name)}</span><span class="sub">${foodLine(f)}${f.brand ? '　' + esc(f.brand) : ''}</span></span></button>`).join('')}</div>` : `<p class="sub">USDA 里没查到。可以点上面的“新建”，按包装录入，或者交给 AI 补全。</p>`;
    else html += (ascii ? '' : `<p class="sub">USDA 只认英文。散装菜输入英文名，比如 broccoli raw、chicken breast raw。</p>`) + `<div class="chips"><button class="chip" data-act="usda" ${ascii ? '' : 'disabled'}>查生鲜和原料</button><button class="chip" data-act="usda" data-branded="1" ${ascii ? '' : 'disabled'}>查带品牌的商品</button></div>`;
  }
  el.innerHTML = html;
}

/* 填份量 */
/* ---------- 录入份量时可以换单位 ----------
   存下来的永远是食物自己的单位（克或毫升），换单位只影响输入框里显示和输入的数。
   每样食物记住上次用的单位（只存在这台设备上），没用过就是克 / 毫升。 */
const AMT_U = { // [单位, 合多少克或毫升, 显示几位小数]
  g: [['g', 1, 1], ['oz', 28.349523125, 2], ['lb', 453.59237, 3], ['kg', 1000, 3]],
  ml: [['ml', 1, 1], ['fl oz', 29.5735295625, 2], ['L', 1000, 3]],
};
// US Sea Salt label: about 21 crisps per 28 g. Legacy count rows have a different ID.
const POPCORNERS_ID = 'custom:popcorners-sea-salt-grams';
const amtUnits = f => f.id === POPCORNERS_ID && f.unit === 'g'
  ? [AMT_U.g[0], ['片', 28 / 21, 2], ...AMT_U.g.slice(1)] : AMT_U[f.unit] || null;
function portionCount(a) {
  return a.food.id === POPCORNERS_ID && a.u === '片'
    ? { reportedAmount: r2(a.amount / amtUOf(a.food, '片')[1]), reportedUnit: '片' } : {};
}
const amtUOf = (f, u) => (amtUnits(f) || []).find(q => q[0] === u) || null;
const amtMemo = (() => { try { return JSON.parse(localStorage.getItem('kcal.amtU') || '{}') || {}; } catch { return {}; } })();
function amtRemember(id, u) {
  if (u === 'g' || u === 'ml') delete amtMemo[id]; else amtMemo[id] = u;
  const k = Object.keys(amtMemo); if (k.length > 300) delete amtMemo[k[0]]; // 只留最近 300 样
  try { localStorage.setItem('kcal.amtU', JSON.stringify(amtMemo)); } catch { }
}
const amtFmt = (base, U) => { const v = base / U[1], p = 10 ** U[2]; return String(Math.round(v * p) / p); }; // 食物单位的数 → 显示用的数
function amtParse(s) { // “0.5”“.5”“1,5”（逗号当小数点）“1,250”（千分位）都认
  s = String(s || '').trim().replace(/\s/g, ''); if (/^\d*,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  return num(s);
}
function sheetAmount(food, o = {}) {
  const preferred = o.item?.reportedUnit || amtMemo[food.id];
  ui.amt = { food, u: amtUOf(food, preferred) ? preferred : food.unit, meal: o.meal || ui.addMeal || autoMeal(), item: o.item || null, isNew: !S.foods[food.id], banner: o.banner || '', amount: o.item ? o.item.amount : (lastAmount(food.id) ?? food.serving?.size ?? (food.unit === '份' ? 1 : 100)) };
  renderAmount();
}
function renderAmount() {
  const a = ui.amt, f = a.food, sv = f.serving?.size;
  const chips = [];
  if (f.unit === '份') [0.5, 1, 2].forEach(v => chips.push([v, v + ' 份']));
  else { if (sv) chips.push([sv, `1 份 ${trim(sv)}${f.unit}`], [r2(sv / 2), '半份'], [r2(sv * 2), '2 份']); chips.push([100, '100 ' + f.unit]); if (f.pack && f.pack !== sv) chips.push([f.pack, `整包 ${Math.round(f.pack)}${f.unit}`]); }
  const chk = f.n && !f.verified ? (() => { const base = f.unit === '份' ? 1 : (sv || 100), n = calcN(f, base); return `<div class="note">和包装对一下：每${f.unit === '份' ? '份' : (sv ? `份 ${trim(sv)} ${f.unit}` : ` 100 ${f.unit}`)} = <b>${kc(n.kcal)} 千卡</b>，脂肪 ${g1(n.fat)} g，碳水 ${g1(n.carb)} g，蛋白质 ${g1(n.protein)} g。<div class="chips"><button class="chip" data-act="verify">对得上</button><button class="chip" data-act="editFoodFromAmt">数字不对，改一下</button></div></div>`; })() : '';
  openSheet(`${shHead(f.name || f.barcode ? `<span class="nm">${esc(f.name || f.barcode)}</span>` : '未命名')}
    <div class="kv">${f.brand ? esc(f.brand) + '　' : ''}来源：${esc(srcName(f.source))}${f.verified ? '，已核对' : ''}${f.sourceNote ? '　' + esc(f.sourceNote) : ''}</div>
    ${a.banner ? `<div class="note">${a.banner}</div>` : ''}
    ${!f.n ? `<div class="note bad">这样食物还没有营养数据。可以先记下吃了多少，数据补全后自动算进去。</div>` : ''}
    ${amtBox(a)}
    <div class="chips">${chips.map(([v, t]) => `<button class="chip" data-act="amtChip" data-v="${v}">${t}</button>`).join('')}</div>
    <div class="prev" id="prev"></div>
    ${chk}
    ${a.isNew && f.source === 'usda-fdc' ? `<label class="f" for="alias">起个中文名，下次直接搜（可不填）</label><input class="inp" id="alias" placeholder="比如 西兰花">` : ''}
    <div class="chips" id="mealChips">${MEALS.map(([m, n]) => `<button class="chip ${m === a.meal ? 'on' : ''}" data-act="amtMeal" data-meal="${m}">${n}</button>`).join('')}</div>
    <button class="btn pri wide" data-act="commitAmt" id="commit"></button>
    <div class="center">${a.item ? `<button class="link" data-act="delItem">删掉这条</button>` : ''}${S.foods[f.id] ? `<button class="link" data-act="editFoodFromAmt">改这样食物的数据</button>` : ''}</div>`);
  renderPrev();
}
function amtBox(a) {
  const f = a.food, list = amtUnits(f), U = amtUOf(f, a.u);
  if (!list || !U) return `<div class="amt"><input class="inp" id="amt" data-in="amt" inputmode="decimal" value="${trim(a.amount)}" aria-label="吃了多少"><span class="u">${f.unit}</span></div>`;
  return `<div class="amt"><input class="inp" id="amt" data-in="amt" inputmode="decimal" value="${a.amount ? amtFmt(a.amount, U) : ''}" aria-label="吃了多少" aria-describedby="amtConv"><span class="u" id="amtU">${U[0]}</span></div>
    <div class="amt-u"><div class="seg" role="group" aria-label="单位">${list.map(([u]) => `<button class="${u === a.u ? 'on' : ''}" data-act="amtUnit" data-u="${u}" aria-pressed="${u === a.u}">${u}</button>`).join('')}</div>
    <span class="conv" id="amtConv" aria-live="polite"></span></div>`;
}
function renderConv() { // 输入框下面那行：同一个量换成其他单位是多少
  const a = ui.amt, el = document.getElementById('amtConv'), list = amtUnits(a.food); if (!el || !list) return;
  el.innerHTML = a.amount > 0 ? '= ' + list.filter(q => q[0] !== a.u).map(q => `<span>${amtFmt(a.amount, q)} ${q[0]}</span>`).join(' / ') : ''; // 每一项不拆开换行
}
function renderPrev() {
  const a = ui.amt, n = calcN(a.food, a.amount || 0) || {};
  $('#prev').innerHTML = [['kcal', '千卡', kc], ['fat', '脂肪 g', g1], ['carb', '碳水 g', g1], ['protein', '蛋白质 g', g1]].map(([k, l, f]) => `<div><b>${a.food.n ? f(n[k] ?? 0) : '–'}</b><span>${l}</span></div>`).join('');
  $('#commit').textContent = a.item ? '保存修改' : `记到${MNAME[a.meal]}`;
  $('#commit').disabled = !(a.amount > 0);
  renderConv();
}
function addItem(date, meal, food, amount, extra = {}) {
  if (!S.foods[food.id]) { S.foods[food.id] = food; markDirty(P.foods); }
  const it = { id: uid(), foodId: food.id, name: food.name, brand: food.brand || '', amount: r2(amount), unit: food.unit, n: calcN(food, amount), t: nowISO(), ...extra };
  if (!it.n) it.pending = true;
  ensureLog(date).meals[meal].push(it); touchLog(date); return it;
}

/* 喷油 */
function sheetOil(forceCal) {
  ui.oil = ui.oil || { sprays: 4 }; ui.oil.meal = ui.addMeal || autoMeal();
  const g = S.settings.sprayG, oils = Object.values(S.foods).filter(f => f.oil && !f.del), cur = S.foods[S.settings.sprayOil] || oils[0];
  if (forceCal !== true) ui.calFrom = 'oil';
  if (!g || forceCal === true) return openSheet(`${shHead('先校准喷壶')}
    <p>每个喷壶一下喷出的油量差得很远，不校准就没法算准。把小碗放在厨房秤上归零，对着碗喷若干下，再读数。喷得越多，误差越小。</p>
    <div class="grid2"><div><label class="f" for="calN">喷了几下</label><input class="inp" id="calN" inputmode="numeric" value="20"></div><div><label class="f" for="calG">秤上是多少克</label><input class="inp" id="calG" inputmode="decimal" placeholder="比如 5.2"></div></div>
    <p></p><button class="btn pri wide" data-act="saveCal">保存校准</button>`);
  const grams = r2(ui.oil.sprays * g), n = calcN(cur, grams);
  openSheet(`${shHead('喷了几下油')}
    <div class="chips">${oils.map(f => `<button class="chip ${f.id === cur.id ? 'on' : ''}" data-act="oilPick" data-id="${f.id}">${esc(f.name)}</button>`).join('')}</div>
    <div class="step"><button data-act="oilStep" data-d="-1" aria-label="少一下">−</button><span class="n">${ui.oil.sprays}</span><button data-act="oilStep" data-d="1" aria-label="多一下">＋</button></div>
    <div class="center"><b>${g1(grams)} g</b>　${kc(n.kcal)} 千卡　脂肪 ${g1(n.fat)} g</div>
    <p class="sub center">每下 ${trim(g)} g <button class="link" data-act="recal">重新校准</button></p>
    <button class="btn pri wide" data-act="commitOil">记到${MNAME[ui.oil.meal]}</button>`);
}

/* 常做菜 */
function sheetDishes() {
  const list = S.dishes.filter(x => !x.del);
  openSheet(`${shHead('常做菜')}${list.length ? `<div class="list">${list.map(x => `<button class="item" data-act="pickDish" data-id="${x.id}"><span><span class="nm">${esc(x.name)}</span><span class="sub">${x.items.length} 样食材</span></span><span class="r"><b>${kc(sum(x.items).kcal)}</b> 千卡<br><span class="sub">整份</span></span></button>`).join('')}</div>` : `<p class="sub">还没有。把一餐的食材和油都记好之后，点那一餐下面的“存为常做菜”，下次一键带出。</p>`}`);
}
function sheetDish(id) {
  const x = S.dishes.find(q => q.id === id); if (!x) return; ui.dish = { id, part: ui.dish?.id === id ? ui.dish.part : 1 };
  const t = sum(x.items), k = ui.dish.part;
  openSheet(`${shHead(`<span class="nm">${esc(x.name)}</span>`)}
    <div class="list">${x.items.map(it => `<div class="item"><span><span class="nm">${esc(it.name)}</span><span class="sub">${amtText(it)}</span></span><span class="r">${it.n ? kc(it.n.kcal) + ' 千卡' : '等数据'}</span></div>`).join('')}</div>
    <div class="sec">这次吃了多少</div>
    <div class="chips">${[[1, '整份'], [0.5, '一半'], [1 / 3, '三分之一'], [0.25, '四分之一']].map(([v, n]) => `<button class="chip ${Math.abs(v - k) < 1e-6 ? 'on' : ''}" data-act="dishPart" data-v="${v}">${n}</button>`).join('')}</div>
    <div class="prev">${[['kcal', '千卡', kc], ['fat', '脂肪 g', g1], ['carb', '碳水 g', g1], ['protein', '蛋白质 g', g1]].map(([key, l, f]) => `<div><b>${f(t[key] * k)}</b><span>${l}</span></div>`).join('')}</div>
    <button class="btn pri wide" data-act="commitDish">记到${MNAME[ui.addMeal || autoMeal()]}</button>
    <div class="center"><button class="link" data-act="delDish">删掉这道菜</button></div>`);
}

/* 新建 / 修改食物 */
function sheetFood(food, o = {}) {
  const f = food || { id: 'custom:' + uid(), name: '', brand: '', barcode: o.barcode || '', unit: 'g', base: 100, n: null, serving: null, aliases: [] };
  ui.form = { food: f, isNew: !S.foods[f.id], then: o.then || null };
  const basis = f.unit === '份' ? 'piece' : (f.serving?.size ? 'serving' : (f.n ? 'per100' : 'serving'));
  const src = f.n || f.partial || {}, k = basis === 'serving' && f.serving?.size ? f.serving.size / 100 : 1;
  const fld = (key, label, ph = '') => `<div><label class="f" for="n_${key}">${label}</label><input class="inp" id="n_${key}" inputmode="decimal" value="${src[key] != null ? trim(src[key] * k) : ''}" placeholder="${ph}"></div>`;
  openSheet(`${shHead(ui.form.isNew ? '新建食物' : '修改食物')}
    ${o.banner ? `<div class="note">${o.banner}</div>` : ''}
    <label class="f" for="f_name">名字</label><input class="inp" id="f_name" value="${esc(f.name)}" placeholder="比如 海底捞番茄火锅底料">
    <div class="grid2"><div><label class="f" for="f_brand">品牌（可不填）</label><input class="inp" id="f_brand" value="${esc(f.brand)}"></div><div><label class="f" for="f_code">条码（可不填）</label><input class="inp" id="f_code" inputmode="numeric" value="${esc(f.barcode || '')}"></div></div>
    <label class="f" for="f_alias">别名，方便搜索（逗号隔开）</label><input class="inp" id="f_alias" value="${esc((f.aliases || []).join('，'))}">
    <div class="sec">懒得填数字？交给 AI</div>
    <p class="sub">拍一张营养成分表，这样食物会进“待补全”队列。任何能读写数据仓库的 AI 都可以照着照片把数字填上，填好后这里自动更新。</p>
    <label class="btn wide quiet" id="photoBtn">拍营养成分表<input type="file" accept="image/*" capture="environment" id="f_photo" data-in="photo" hidden></label>
    <label class="f" for="f_note">给 AI 的备注（可不填）</label><input class="inp" id="f_note" placeholder="比如 在 H Mart 买的，红色袋子">
    <p></p><button class="btn wide" data-act="sendPending">先不填，交给 AI 补全</button>
    <div class="sec">自己照着包装填</div>
    <label class="f" for="f_basis">下面的数字是按什么写的</label>
    <select class="inp" id="f_basis" data-in="basis"><option value="serving" ${basis === 'serving' ? 'selected' : ''}>包装上的一份（知道一份多少克）</option><option value="per100" ${basis === 'per100' ? 'selected' : ''}>每 100 克或毫升</option><option value="piece" ${basis === 'piece' ? 'selected' : ''}>一份，不知道多少克（按份记）</option></select>
    <div class="grid2" id="f_sizeRow"><div><label class="f" for="f_size">一份多少</label><input class="inp" id="f_size" inputmode="decimal" value="${f.serving?.size ? trim(f.serving.size) : ''}" placeholder="比如 30"></div><div><label class="f" for="f_unit">单位</label><select class="inp" id="f_unit"><option value="g" ${f.unit !== 'ml' ? 'selected' : ''}>克 g</option><option value="ml" ${f.unit === 'ml' ? 'selected' : ''}>毫升 ml</option></select></div></div>
    <div class="grid2">${fld('kcal', '热量 千卡')}${fld('fat', '脂肪 g')}${fld('carb', '碳水 g')}${fld('protein', '蛋白质 g')}${fld('satFat', '饱和脂肪 g', '可不填')}${fld('sugar', '糖 g', '可不填')}${fld('fiber', '膳食纤维 g', '可不填')}${fld('sodium', '钠 mg', '可不填')}</div>
    <p></p><button class="btn pri wide" data-act="saveFood">保存</button>
    ${ui.form.isNew ? '' : `<div class="center"><button class="link" data-act="delFood">删掉这样食物</button></div>`}`);
  syncBasis();
}
function syncBasis() { const b = $('#f_basis')?.value; if (b) $('#f_sizeRow').hidden = b === 'piece'; }
function readFoodForm() {
  const f = ui.form.food, basis = $('#f_basis').value, size = num($('#f_size').value);
  const out = { ...f, name: $('#f_name').value.trim(), brand: $('#f_brand').value.trim(), barcode: $('#f_code').value.replace(/\D/g, ''), aliases: $('#f_alias').value.split(/[,，]/).map(s => s.trim()).filter(Boolean), updated: nowISO() };
  delete out.partial;
  const vals = {}; for (const k of NK) { const v = num($('#n_' + k).value); if (v != null) vals[k] = v; }
  if (basis === 'piece') { out.unit = '份'; out.base = 1; out.serving = null; out.n = vals; }
  else {
    out.unit = $('#f_unit').value; out.base = 100;
    if (basis === 'serving') { if (!(size > 0)) return { err: '填一下一份是多少克或毫升' }; out.serving = { size, label: f.serving?.label || '' }; out.n = Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, r2(v / size * 100)])); }
    else { out.serving = size > 0 ? { size, label: f.serving?.label || '' } : null; out.n = vals; }
  }
  return { food: out, hasCore: vals.kcal != null && vals.fat != null };
}
function shrinkPhoto(file) {
  return new Promise((res, rej) => { const img = new Image(), url = URL.createObjectURL(file); img.onload = () => { const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8)); }; img.onerror = rej; img.src = url; });
}

/* 健康数据 */
/* ---------- Apple 健康 ----------
   网页读不了 HealthKit（苹果只给原生 App 和“快捷指令”开了口子）。能做到的最直接的办法：
   页面里点一下 → 用 shortcuts:// 运行名叫“千卡账本”的快捷指令 → 它去读健康数据 → 把结果作为文字交回页面。
   Safari 里：结果通过 x-callback 的 result 参数回到这个页面。
   从主屏幕图标打开时：回调会跑到 Safari 去，所以改成快捷指令把结果拷到剪贴板，回来点“粘贴”。 */
const HK_NAME = '千卡账本';
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const fmt0 = v => Math.round(v).toLocaleString('en-US');
const hkBase = () => location.origin + location.pathname;
function hkUrl(day = dstr()) {
  const n = encodeURIComponent(HK_NAME);
  if (isStandalone()) return `shortcuts://run-shortcut?name=${n}`;
  const cb = s => encodeURIComponent(`${hkBase()}?hk=${s}&day=${day}`);
  return `shortcuts://x-callback-url/run-shortcut?name=${n}&x-success=${cb('ok')}&x-cancel=${cb('cancel')}&x-error=${cb('error')}`;
}
function hkNum(s) { // “1,702.5”“1.702,5”“75,2 kg”“512 千卡” 都认
  const m = String(s ?? '').replace(/[\s ]/g, '').match(/\d[\d.,]*/); if (!m) return null;
  let v = m[0].replace(/[.,]+$/, ''); const lc = v.lastIndexOf(','), ld = v.lastIndexOf('.');
  v = lc > ld && v.length - lc - 1 !== 3 ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  const n = parseFloat(v); return Number.isFinite(n) ? n : null;
}
function hkParse(txt) { // 快捷指令交回来的文字：词典（JSON），或者一行一个“名字: 数字”
  let o = null; try { o = JSON.parse(txt); } catch { }
  if (!o || typeof o !== 'object') { o = {}; for (const m of String(txt || '').matchAll(/([A-Za-z]+)["']?\s*[:=：]\s*["']?([^"'\n;}]+)/g)) o[m[1]] = m[2]; }
  const KEY = { active: 'active', activeenergy: 'active', basal: 'basal', resting: 'basal', restingenergy: 'basal', weight: 'weight', bodyfat: 'bodyFat', lean: 'lean', bmi: 'bmi' }, x = {};
  if (Object.hasOwn(o, 'date')) x.date = String(o.date).trim();
  for (const [k, v] of Object.entries(o)) {
    const key = KEY[k.toLowerCase().replace(/[^a-z]/g, '')], n = hkNum(v); if (!key || n == null || !(n > 0)) continue;
    x[key] = n; if (key === 'weight') { const u = String(v).toLowerCase(); if (/lb|磅/.test(u)) x.weightUnit = 'lb'; else if (/kg|公斤|千克/.test(u)) x.weightUnit = 'kg'; }
  }
  return x;
}
function applyEnergy(date, x) {
  if (x.active == null && x.basal == null) return;
  const old = S.health[date] || {};
  S.health[date] = { ...old, date, active: x.active ?? num(old.active), basal: x.basal ?? num(old.basal), source: 'shortcut', updated: nowISO() };
  S.dirty[P.health(date)] = true;
}
function hkApply(txt, launchDay) {
  const x = hkParse(txt), got = [];
  // 优先用采样日期，其次用启动日期。旧版无日期结果需要确认。
  let date = x.date ?? launchDay;
  if (date == null) {
    date = dstr();
    if (!confirm(I18N.lang === 'en' ? 'No sample date. Save to ' + date + '?' : '没有采样日期，记到 ' + date + ' 吗？')) return [];
  }
  if (!isDay(date)) return [];
  if (x.active != null || x.basal != null) {
    applyEnergy(date, x);
    if (x.active != null) got.push(`活动 ${fmt0(x.active)}`); if (x.basal != null) got.push(`静息 ${fmt0(x.basal)}`);
  }
  if (typeof bodyFromShortcut === 'function' && (x.weight != null || x.bodyFat != null)) { bodyFromShortcut(date, x); if (x.weight != null) got.push(`体重 ${trim(r2(x.weight))}${x.weightUnit ? ' ' + x.weightUnit : ''}`); if (x.bodyFat != null) got.push(`体脂率 ${trim(r2(x.bodyFat <= 1 ? x.bodyFat * 100 : x.bodyFat))}%`); }
  if (got.length) { save(); scheduleSync(); }
  return got;
}
function hkCallback() { // 快捷指令跑完，把结果带回这个页面
  const q = new URLSearchParams(location.search), st = q.get('hk'); if (!st && !q.has('result')) return;
  try { history.replaceState(null, '', location.pathname); } catch { }
  if (st === 'cancel') return setTimeout(() => toast('没有读取：快捷指令被取消了'), 300);
  if (st === 'error') return setTimeout(() => toast('快捷指令出错：' + (q.get('errorMessage') || '看看有没有名叫“千卡账本”的快捷指令')), 300);
  const got = hkApply(q.get('result') || '', q.get('day'));
  if (got.length) render();
  setTimeout(() => toast(got.length ? '从苹果健康读到：' + got.join('，') : '快捷指令没有带回数字。检查它最后一步是不是“停止并输出”词典'), 300);
}
const hkBlock = () => isIOS()
  ? `<button class="btn wide" data-act="healthPull">从苹果健康读取今天的数据</button>
     <div class="center"><button class="link" data-act="healthPaste">${isStandalone() ? '读完回来，点这里粘贴' : '没自动填上？粘贴'}</button>　<button class="link" data-act="healthSetup">第一次用：怎么设置</button></div>`
  : `<p class="kv">在 iPhone 上打开这个页面，可以用快捷指令从苹果健康读取。<button class="link" data-act="healthSetup" style="min-height:0">怎么设置</button></p>`;
function sheetHealth() {
  const h = S.health[ui.date] || {};
  openSheet(`${shHead(dlabel(ui.date) + ' 的消耗')}
    <p class="sub">网页不能直接读苹果健康，要靠快捷指令转一下：点下面的按钮，它读完把数字交回来。也可以手动填。</p>
    ${ui.date === dstr() ? hkBlock() : ''}
    <div class="grid2"><div><label class="f" for="h_active">活动能量 千卡</label><input class="inp" id="h_active" inputmode="decimal" value="${trim(num(h.active))}"></div><div><label class="f" for="h_basal">静息能量 千卡</label><input class="inp" id="h_basal" inputmode="decimal" value="${trim(num(h.basal))}"></div></div>
    <p class="kv">${h.source ? `当前数据来自${h.source === 'shortcut' ? '快捷指令' : '手动填写'}，${new Date(h.updated).toLocaleString('zh-CN')}` : ''}</p>
    <button class="btn pri wide" data-act="saveHealth">保存</button>`);
}
function sheetHealthSetup() {
  const li = s => `<li>${s}</li>`;
  openSheet(`${shHead('用快捷指令读苹果健康')}
    <p class="sub">只用设置一次，大约五分钟。操作的名字以你手机上“快捷指令”App 里显示的为准，不同系统版本叫法可能略有出入。</p>
    <ol class="steps">
      ${li(`打开“快捷指令”App，点右上角的 +，新建一个快捷指令，名字改成 <b data-noi18n>${HK_NAME}</b>（要一字不差）。`)}
      ${li('添加操作“查找健康样本”：类型选“活动能量”，再加一个过滤条件“开始日期 是 今天”。')}
      ${li('添加操作“计算统计数据”：对上一步的结果求“总和”。这就是今天的活动能量。')}
      ${li('把上面两步再做一遍，类型换成“静息能量”。')}
      ${li('想顺便读体重：再加一个“查找健康样本”，类型选“体重”，按开始日期“最新在前”排序，限制 1 个。体脂率同理。')}
      ${li('添加操作“词典”，加几项文本：<b data-noi18n>active</b>、<b data-noi18n>basal</b>、<b data-noi18n>weight</b>、<b data-noi18n>bodyFat</b>，值分别选前面几步的结果。没做的项不用加。')}
      ${li('添加操作“拷贝到剪贴板”，内容选这个词典。')}
      ${li('最后添加操作“停止并输出”，输出选这个词典。')}
    </ol>
    <p class="sub">第一次运行，系统会问是否允许读取健康数据，选允许。${isStandalone() ? '你是从主屏幕图标打开的：读完要自己切回来，再点“粘贴”。' : '在 Safari 里用，读完会自动回到这个页面。'}</p>
    <button class="btn pri wide" data-act="health">知道了</button>`);
}

/* 趋势 */
const TK = [['kcal', '热量', '千卡'], ['fat', '脂肪', 'g'], ['carb', '碳水', 'g'], ['protein', '蛋白质', 'g']]; // 趋势图可以看的四样
function viewTrend() {
  const N = ui.range, today = dstr(), K = ui.tk || 'kcal', [, KN, KU] = TK.find(q => q[0] === K), isK = K === 'kcal', tgAll = targetsNow(today), tg = tgAll[K];
  const days = Array.from({ length: N }, (_, i) => { const d = addDays(today, i - N + 1), items = dayItems(d), t = sum(items), e = energyOf(d); return { ...t, d, has: items.length > 0, burn: e.burn, partial: e.burn != null && !e.wholeDay, gap: energyGap(d, items, t, e) }; });
  const sel = days.find(x => x.d === ui.sel) || days[N - 1];
  const logged = days.filter(x => x.has), both = days.filter(x => x.gap != null && x.d !== today);
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null, fmt = isK ? kc : g1;
  const max = Math.max(isK ? 500 : 20, tg || 0, ...days.map(x => Math.max(x.has ? x[K] : 0, isK ? x.burn || 0 : 0)));
  const step = isK ? (max > 3000 ? 1000 : 500) : max > 300 ? 100 : max > 120 ? 50 : max > 50 ? 20 : 10, top = Math.ceil(max * 1.05 / step) * step;
  const W = 360, H = 200, L = 36, R = 6, T = 10, B = 24, pw = (W - L - R) / N, y = v => T + (H - T - B) * (1 - v / top), bw = Math.max(3, Math.min(22, pw - 2));
  const col = isK ? 'var(--c)' : `var(--${K[0]})`;
  let svg = '';
  for (let v = 0; v <= top; v += step) svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="var(--ink2)">${v}</text>`;
  days.forEach((x, i) => {
    const cx = L + pw * i + pw / 2, on = x.d === sel.d;
    if (on) svg += `<rect x="${cx - pw / 2}" y="${T}" width="${pw}" height="${H - T - B}" fill="var(--field)"/>`;
    if (x.has && x[K] > 0) { const yy = y(x[K]), hh = H - B - yy, rr = Math.min(3, bw / 2, hh); svg += `<path d="M${cx - bw / 2},${H - B} v${-(hh - rr)} q0,${-rr} ${rr},${-rr} h${bw - 2 * rr} q${rr},0 ${rr},${rr} v${hh - rr} z" fill="${col}" opacity="${on ? 1 : .6}"/>`; }
    if (isK && x.burn != null) svg += `<line x1="${cx - pw / 2 + 1}" x2="${cx + pw / 2 - 1}" y1="${y(x.burn)}" y2="${y(x.burn)}" stroke="var(--ink)" stroke-width="3"/>`;
    const [, m, dd] = x.d.split('-').map(Number), every = N > 14 ? 5 : N > 7 ? 2 : 1;
    if ((N - 1 - i) % every === 0) svg += `<text x="${cx}" y="${H - 7}" text-anchor="middle" font-size="10" fill="var(--ink2)" font-weight="${on ? 800 : 400}">${dd === 1 || i === 0 ? m + '/' + dd : dd}</text>`;
    svg += `<rect x="${cx - pw / 2}" y="0" width="${pw}" height="${H}" fill="transparent" data-act="selDay" data-d="${x.d}"><title>${x.d}</title></rect>`;
  });
  if (tg) svg += `<line x1="${L}" x2="${W - R}" y1="${y(tg)}" y2="${y(tg)}" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
  const row = (a, b) => `<div class="row"><span>${a}</span><span class="v">${b}</span></div>`;
  const tgNote = !isK && tg && K === 'carb' && tgAll.carbMode === 'kg' ? `<div class="sub" style="padding:2px 0 6px">目标线按最近的体重算：${trim(r2(num(tgAll.carbW.weight)))} kg × ${trim(tgAll.carbPerKg)} = ${kc(tg)} g。</div>` : '';
  const vs = k => tgAll[k] ? `　<span class="sub">目标 ${k === 'kcal' ? kc(tgAll[k]) : g1(tgAll[k])}</span>` : '';
  return `<div class="chips">${[7, 14, 30].map(n => `<button class="chip ${n === N ? 'on' : ''}" data-act="range" data-n="${n}">${n} 天</button>`).join('')}</div>
  <div class="chips" role="group" aria-label="图上看哪一样">${TK.map(([k, n]) => `<button class="chip ${k === K ? 'on' : ''}" data-act="trendK" data-k="${k}" aria-pressed="${k === K}">${k === 'kcal' ? '热量' : `<i class="sw ${k[0]}" aria-hidden="true"></i>${n}`}</button>`).join('')}</div>
  <section class="label"><h2>${isK ? '每天摄入和消耗（千卡）' : `每天${KN}（g）`}</h2><div class="bar4"></div>
    <div class="legend">${isK ? '<span><i class="lg-bar"></i>摄入</span><span><i class="lg-tick"></i>消耗</span>' : `<span><i class="lg-bar ${K[0]}"></i>${KN}</span>`}${tg ? '<span><i class="lg-dash"></i>目标</span>' : ''}</div>
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${isK ? `最近 ${N} 天每天的摄入和消耗` : `最近 ${N} 天每天的${KN}`}，数值见下方表格">${svg}</svg>
    ${tgNote}<div class="bar4"></div>
    <div class="row"><b>${dlabel(sel.d)}</b><span class="v sub">点柱子换一天</span></div>
    ${row('摄入', sel.has ? `<b>${kc(sel.kcal)}</b> 千卡${sel.pending ? `（${sel.pending} 样待补全）` : ''}` : '没有记录')}
    ${sel.has ? row('脂肪', `<b>${g1(sel.fat)}</b> g${vs('fat')}`) + row('碳水', `<b>${g1(sel.carb)}</b> g${vs('carb')}`) + row('蛋白质', `<b>${g1(sel.protein)}</b> g${vs('protein')}`) : ''}
    ${row('消耗', sel.burn != null ? `<b>${kc(sel.burn)}</b> 千卡${sel.partial ? '（部分）' : ''}` : '没有数据')}
    ${row(sel.gap != null && sel.gap < 0 ? '估算盈余' : '估算赤字', sel.gap != null ? `<b>${kc(Math.abs(sel.gap))}</b> 千卡` : '–')}
  </section>
  <section class="meal"><div class="meal-h"><span class="t">这 ${N} 天</span><span class="k sub">记了 ${logged.length} 天</span></div>
    ${row('平均每天摄入', logged.length ? `<b>${kc(avg(logged.map(x => x.kcal)))}</b> 千卡` : '–')}
    ${row('平均每天脂肪', logged.length ? `<b>${g1(avg(logged.map(x => x.fat)))}</b> g` : '–')}
    ${row('平均每天碳水', logged.length ? `<b>${g1(avg(logged.map(x => x.carb)))}</b> g` : '–')}
    ${row('平均每天蛋白质', logged.length ? `<b>${g1(avg(logged.map(x => x.protein)))}</b> g` : '–')}
    ${(t => row('累计全天消耗', t.nBurn ? `<b>${kc(t.burn)}</b> 千卡` : '–'))(energyTotals(days[0].d))}
    ${row('平均每天赤字', both.length ? `<b>${kc(avg(both.map(x => x.gap)))}</b> 千卡` : '–')}
    ${row('累计赤字', both.length ? `<b>${kc(both.reduce((s, x) => s + x.gap, 0))}</b> 千卡` : '–')}
    <div class="sub" style="padding:6px 0">按 ${both.length} 天的全天消耗减已记摄入。未记入或未补齐的食物不计。</div>
  </section>
  <section class="meal"><div class="meal-h"><span class="t">逐日</span></div>
    <table class="t wide"><thead><tr><th>日期</th><th>摄入</th><th>脂肪</th><th>碳水</th><th>蛋白质</th><th>消耗</th><th>估算赤字</th></tr></thead><tbody>
    ${days.slice().reverse().map(x => `<tr><td>${x.d.slice(5)}</td><td>${x.has ? kc(x.kcal) : '–'}</td><td>${x.has ? g1(x.fat) : '–'}</td><td>${x.has ? g1(x.carb) : '–'}</td><td>${x.has ? g1(x.protein) : '–'}</td><td>${x.burn != null ? kc(x.burn) + (x.partial ? '*' : '') : '–'}</td><td>${x.gap != null ? kc(x.gap) : '–'}</td></tr>`).join('')}</tbody></table>
    <div class="sub" style="padding:6px 0">摄入、消耗、赤字的单位是千卡，脂肪、碳水、蛋白质是克。 * 表示仅有部分消耗，不计赤字。</div>
  </section>`;
}

/* 食物库 */
function viewFoods() {
  const q = ui.foodQ.trim(), all = q ? matchFoods(q) : Object.values(S.foods).filter(f => !f.del).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh'));
  const pend = S.pending;
  return `${pend.length ? `<section class="label"><h2>待补全 ${pend.length} 样</h2><div class="bar4"></div>
      <p class="sub">在数据仓库里对任意 AI 说“按 AGENTS.md 把 pending.json 补全”。补好后这里会自动清空。</p>
      ${pend.map(x => `<div class="row"><span><b class="nm">${esc(x.name || '未命名')}</b><br><span class="sub">${x.barcode ? '条码 ' + esc(x.barcode) + '　' : ''}${x.photo || x.photoData ? '有标签照片' : '没有照片'}${x.note ? '　' + esc(x.note) : ''}</span></span><button class="link" data-act="fillPending" data-id="${esc(x.foodId)}">自己填</button></div>`).join('')}</section><p></p>` : ''}
    <input class="inp" data-in="foodQ" placeholder="搜食物库" value="${esc(ui.foodQ)}" autocomplete="off">
    <p></p><section class="label"><div class="row"><h2>共 ${all.length} 样</h2><button class="link" data-act="newFood" style="min-height:0">新建</button></div><div class="bar4"></div>
    <div class="list" id="foodList">${all.map(f => foodRow(f, 'editFood', f.verified ? '已核对' : (f.n ? '未核对' : '待补全'))).join('') || '<p class="sub">没有匹配的食物。</p>'}</div></section>`;
}

/* 设置 */
function carbBlock(inp) { // 碳水目标：按体重 / 固定克数 / 不设
  const t = S.settings.targets, now = targetsNow(), mode = ui.carbUI || now.carbMode, w = now.carbW; // ui.carbUI：选了“固定”但还没有数字可填时，先只把输入框露出来
  const kgLine = !w ? '还没有体重读数，暂时算不出来。上秤之后会自动算。'
    : `最近体重 ${trim(r2(num(w.weight)))} kg（${md(w.date)}）× ${trim(now.carbPerKg)} = <b>${kc(now.carb)}</b> g。体重变了会跟着变。`;
  return `<div class="carb-t"><label class="f">碳水</label>
      <div class="chips" role="group" aria-label="碳水目标怎么定">${[['kg', '按体重'], ['fixed', '固定克数'], ['none', '不设']].map(([v, n]) => `<button class="chip ${mode === v ? 'on' : ''}" data-act="carbMode" data-v="${v}" aria-pressed="${mode === v}">${n}</button>`).join('')}</div>
      ${mode === 'kg' ? `<div class="grid2">${inp('t.carbPerKg', '每公斤体重 g', trim(now.carbPerKg), { mode: 'decimal', ph: String(CARB_PER_KG) })}<div></div></div><p class="kv" id="carbKg">${kgLine}</p>`
      : mode === 'fixed' ? `<div class="grid2">${inp('t.carb', '每天 g', trim(t.carb), { mode: 'decimal' })}<div></div></div>`
      : '<p class="kv">不设碳水目标：照样记录，只是不画进度条。</p>'}</div>`;
}
function viewSettings() {
  const s = S.settings, g = S.local.gh, t = s.targets;
  const inp = (key, label, val, o = {}) => `<div><label class="f" for="s_${key}">${label}</label><input class="inp" id="s_${key}" data-set="${key}" value="${esc(val ?? '')}" ${o.type ? `type="${o.type}"` : ''} ${o.mode ? `inputmode="${o.mode}"` : ''} placeholder="${o.ph || ''}" autocomplete="off" autocapitalize="off" spellcheck="false"></div>`;
  return `<section class="label"><button class="tapline" style="border-top:0" data-act="tab" data-tab="foods"><span><b>食物库</b> <span class="sub">${Object.values(S.foods).filter(f => !f.del).length} 样${S.pending.length ? '，' + S.pending.length + ' 样待补全' : ''}</span></span><span class="go">打开</span></button>
      <button class="tapline" data-act="tab" data-tab="tag"><span><b>抄价签</b> <span class="sub">把价签上的字认出来，复制给 AI</span></span><span class="go">打开</span></button></section><p></p>
    ${typeof fxSettingsHtml === 'function' ? fxSettingsHtml() : ''}
    <section class="label"><h2>每日目标</h2><div class="bar4"></div>
      <p class="sub">数字由你自己定，也可以让 AI 按数据仓库里的 AGENTS.md 来改，改了这里会有提示。不填的那一项只记录，不画进度条。</p>
      ${s.updatedBy && s.updatedBy !== 'app' ? `<p class="kv">上次由 ${esc(s.updatedBy)} 修改${s.updated ? '，' + new Date(s.updated).toLocaleDateString('zh-CN') : ''}${s.note ? '。理由：' + esc(s.note) : ''}</p>` : ''}
      <div class="grid2">${inp('t.kcal', '热量 千卡', trim(t.kcal), { mode: 'decimal' })}${inp('t.fat', '脂肪 g', trim(t.fat), { mode: 'decimal' })}${inp('t.protein', '蛋白质 g', trim(t.protein), { mode: 'decimal' })}</div>
      ${carbBlock(inp)}
      ${(n => n ? `<p class="kv" id="macroNote">${n}</p>` : '')(macroKcalNote(targetsNow()))}
      <p></p><button class="btn pri wide" data-act="saveTargets">保存目标</button></section><p></p>
    <section class="label"><h2>喷壶</h2><div class="bar4"></div>
      <div class="row"><span>${s.sprayG ? `每下 <b>${trim(s.sprayG)} g</b>` : '还没校准'}</span><button class="link" data-act="recal" style="min-height:0">${s.sprayG ? '重新校准' : '去校准'}</button></div></section><p></p>
    <section class="label"><h2>数据仓库（GitHub）</h2><div class="bar4"></div>
      <p class="sub">填好之后，记录会存成仓库里的 JSON 文件，任何 AI 都能读写。令牌只留在这台手机上。</p>
      <div class="grid2">${inp('gh.owner', '用户名', g.owner)}${inp('gh.repo', '仓库名', g.repo, { ph: 'kcal-data' })}</div>
      ${inp('gh.token', '访问令牌', g.token, { type: 'password', ph: 'github_pat_…' })}
      ${g.private === false ? '<div class="note bad">这个仓库是公开的，里面的饮食和身体记录任何人都能看到。体脂秤截图不会上传。请换成私有仓库。</div>' : ''}
      <p></p><button class="btn pri wide" data-act="connect">保存并同步</button>
      <p class="kv">${!ghOn() ? '现在只存在这台手机的浏览器里。' : S.lastErr ? '上次同步失败：' + esc(S.lastErr) : S.lastSync ? '上次同步：' + new Date(S.lastSync).toLocaleString('zh-CN') : '还没同步过'}</p></section><p></p>
    <section class="label"><h2>USDA 密钥</h2><div class="bar4"></div>
      <p class="sub">不填也能用，但共用的演示密钥每小时只能查 30 次。免费申请：fdc.nal.usda.gov/api-key-signup</p>
      ${inp('usdaKey', '密钥', S.local.usdaKey, { ph: 'DEMO_KEY' })}
      <p></p><button class="btn wide" data-act="saveKeys">保存密钥</button></section><p></p>
    <section class="label"><h2>中国条码接口（可选）</h2><div class="bar4"></div>
      <p class="sub">Open Food Facts 和 USDA 查不到时，再用这个地址查一次，主要用来认出 69 开头的国内商品。地址里用 {code} 代表条码，密钥写在地址里，只存在这台手机。</p>
      ${inp('cnUrl', '接口地址', S.local.cnUrl, { ph: 'https://…?key=…&barcode={code}' })}
      <div class="chips"><button class="chip" data-act="cnPreset">填入探数 API 的地址</button></div>
      <p></p><button class="btn wide" data-act="saveKeys">保存地址</button></section><p></p>
    <section class="label"><h2>语言 Language</h2><div class="bar4"></div>
      <div class="chips">${[['auto', '跟随系统'], ['zh', '中文'], ['en', 'English']].map(([v, t]) => `<button class="chip ${I18N.pref === v ? 'on' : ''}" data-act="lang" data-v="${v}" ${v === 'auto' ? '' : 'data-noi18n'}>${t}</button>`).join('')}</div></section><p></p>
    <section class="label"><h2>备份</h2><div class="bar4"></div>
      <div class="meal-f" style="border:0"><button class="btn" data-act="export">导出全部数据</button><label class="btn">导入<input type="file" accept="application/json,.json" data-in="import" hidden></label></div></section>
    <div class="ver"><span>版本 ${APP_V}${window.KCAL_V && window.KCAL_V !== APP_V ? '（页面是 ' + esc(window.KCAL_V) + '，没对上）' : ''}</span><button class="link" data-act="update" style="min-height:0">检查更新</button></div>`;
}

Object.assign(VIEWS, { today: viewToday, trend: viewTrend, foods: viewFoods, settings: viewSettings });

/* ---------- 扫码 ---------- */
const scan = { stream: null, on: false, last: '', raf: 0 };
let detectorP = null;
function getDetector() {
  return detectorP ||= (async () => {
    const fm = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
    if ('BarcodeDetector' in window) { try { const sup = await window.BarcodeDetector.getSupportedFormats(); if (fm.every(f => sup.includes(f))) return new window.BarcodeDetector({ formats: fm }); } catch { } }
    const m = await import('https://cdn.jsdelivr.net/npm/barcode-detector@3/dist/es/ponyfill.min.js'); // iPhone 的 Safari 没有原生识别，用这个库
    return new m.BarcodeDetector({ formats: fm });
  })().catch(e => { detectorP = null; throw e; });
}
const scanMsg = t => { $('#scanMsg').textContent = t; };
const scanDone = code => (scan.then || onBarcode)(code); // 一般是去查这个商品；“抄价签”打开扫码时只要这串数字
async function scanOpen(then = null) {
  scan.then = typeof then === 'function' ? then : null;
  closeSheet(); $('#scanner').hidden = false; $('#scanCode').value = ''; scan.on = true; scan.last = ''; scanMsg('正在打开摄像头…');
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('这个浏览器不给网页用摄像头');
    scan.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!scan.on) return scanStop();
    const v = $('#scanner video'); v.srcObject = scan.stream; await v.play().catch(() => { });
    scanMsg('正在准备识别…'); const det = await getDetector(); scanMsg('对准条码，保持不动');
    let busy = false, lastT = 0;
    const tick = async ts => {
      if (!scan.on) return; scan.raf = requestAnimationFrame(tick);
      if (busy || ts - lastT < 140 || v.readyState < 2) return; busy = true; lastT = ts;
      try {
        const hit = (await det.detect(v)).map(r => normCode(r.rawValue, r.format)).find(gtinOk);
        if (hit) { if (hit === scan.last) { scanClose(); scanDone(hit); return; } scan.last = hit; } // 连续两帧读到同一个码才算数
      } catch { } finally { busy = false; }
    };
    scan.raf = requestAnimationFrame(tick);
  } catch (e) { scanMsg(`摄像头打不开（${e.name === 'NotAllowedError' ? '没有授权' : e.message || e.name}）。可以手动输入条码，或者拍一张照片。`); }
}
function scanStop() { cancelAnimationFrame(scan.raf); scan.stream?.getTracks().forEach(t => t.stop()); scan.stream = null; const v = $('#scanner video'); if (v) v.srcObject = null; }
function scanClose() { scan.on = false; scanStop(); $('#scanner').hidden = true; }
async function scanFromPhoto(file) {
  scanMsg('正在识别照片…');
  try { const det = await getDetector(), bmp = await createImageBitmap(file), hit = (await det.detect(bmp)).map(r => normCode(r.rawValue, r.format)).find(gtinOk); if (hit) { scanClose(); scanDone(hit); } else scanMsg('照片里没认出条码。靠近一点、别反光，再拍一次，或者手动输入。'); }
  catch (e) { scanMsg('识别失败：' + (e.message || e.name)); }
}
async function onBarcode(code) {
  const meal = ui.addMeal || autoMeal();
  if (isRandomWeight(code)) return openSheet(`${shHead('这是超市的称重标签')}<p>条码 ${esc(code)} 里编的是这一包的重量和价格，每次都不一样，对不上固定的商品。散装菜直接搜名字，重量用厨房秤称。</p><button class="btn pri wide" data-act="add" data-meal="${meal}">去搜索</button>`);
  const local = localByCode(code); if (local) return sheetAmount(local, { meal });
  openSheet(`${shHead('正在查 ' + esc(code))}<p class="sub" id="lk">先查 Open Food Facts…</p>`);
  let res = null, errs = [];
  try { res = await lookupOFF(code); } catch (e) { errs.push('Open Food Facts 没连上'); }
  if (!res?.complete) { if ($('#lk')) $('#lk').textContent = '再查 USDA…'; try { const u = await lookupUSDA(code); if (u && (u.complete || !res)) res = u; } catch (e) { errs.push('USDA 没连上或查询次数用完'); } }
  if (!res?.complete && (S.local.cnUrl || '').includes('{code}')) {
    if ($('#lk')) $('#lk').textContent = '再查中国条码接口…';
    try { const c = await lookupCN(code); if (c) { if (c.complete || !res) res = c; else if (!res.food.name) { res.food.name = c.food.name; res.food.brand ||= c.food.brand; res.food.pack ??= c.food.pack; } } }
    catch (e) { errs.push(e.name === 'TypeError' ? '中国条码接口连不上，或者它不允许网页直接调用' : '中国条码接口出错'); }
  }
  if (res?.complete) return sheetAmount(res.food, { meal, banner: '查到了，数据还没和包装核对过。' });
  const draft = res?.food || { id: 'upc:' + code, name: '', brand: '', barcode: code, unit: 'g', base: 100, n: null, serving: null, aliases: [], source: 'label-manual' };
  sheetFood(draft, { then: meal, banner: `${errs.length ? errs.join('，') + '。' : ''}${res ? (res.food.name ? '查到了商品名，' : '数据库里有这个条码，') + '但没有完整可靠的营养数据。' : '几个数据库都没有条码 ' + esc(code) + '。'}拍标签交给 AI，或者照着包装填。` });
}

/* ---------- 动作 ---------- */
const ACT = {
  tab(el) { ui.tab = el.dataset.tab; closeSheet(); render(); window.scrollTo(0, 0); },
  day(el) { const k = +el.dataset.d; ui.date = k === 0 ? dstr() : addDays(ui.date, k); if (ui.date > dstr()) ui.date = dstr(); render(); },
  closeSheet,
  lang(el) { I18N.set(el.dataset.v); },
  noticeOk() { delete S.notice; save(); render(); },
  syncNow() { if (!ghOn()) { ui.tab = 'settings'; render(); return; } if (S.lastErr) toast(S.lastErr); sync(); },
  add(el) { sheetAdd(el.dataset.meal); },
  scan() { if ($('#sheet').hidden) ui.addMeal = autoMeal(); scanOpen(); },
  scanClose,
  oil: sheetOil, dishes: sheetDishes,
  newFood() { sheetFood(null, { then: $('#results') ? ui.addMeal : null }); },
  pickFood(el) { const f = S.foods[el.dataset.id]; if (f) sheetAmount(f); },
  pickRemote(el) { const f = ui.remote?.[+el.dataset.i]; if (f) sheetAmount(S.foods[f.id] || f); },
  async usda(el) { ui.remoteBusy = true; renderResults(); try { ui.remote = await searchUSDA(ui.q.trim(), !!el.dataset.branded); } catch (e) { ui.remote = []; toast('USDA 没连上，或者查询次数用完了'); } ui.remoteBusy = false; renderResults(); },
  copyYesterday() { const y = live(getLog(addDays(ui.date, -1)).meals[ui.addMeal]); for (const it of y) ensureLog(ui.date).meals[ui.addMeal].push({ ...it, id: uid(), t: nowISO() }); touchLog(ui.date); closeSheet(); render(); toast(`照抄了 ${y.length} 样`); },
  amtChip(el) { const a = ui.amt, U = amtUOf(a.food, a.u); a.amount = +el.dataset.v; $('#amt').value = U ? amtFmt(a.amount, U) : trim(a.amount); renderPrev(); },
  amtUnit(el) { // 换单位：量不变，只是输入框里换成新单位的数
    const a = ui.amt, U = amtUOf(a.food, el.dataset.u); if (!U || U[0] === a.u) return;
    a.u = U[0]; amtRemember(a.food.id, a.u);
    const i = $('#amt'); i.value = a.amount > 0 ? amtFmt(a.amount, U) : ''; $('#amtU').textContent = U[0];
    for (const b of document.querySelectorAll('[data-act="amtUnit"]')) { const on = b.dataset.u === a.u; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    renderConv();
  },
  amtMeal(el) { ui.amt.meal = el.dataset.meal; for (const c of document.querySelectorAll('#mealChips .chip')) c.classList.toggle('on', c.dataset.meal === ui.amt.meal); renderPrev(); },
  verify() { const f = ui.amt.food; f.verified = true; f.updated = nowISO(); if (S.foods[f.id]) { S.foods[f.id] = f; markDirty(P.foods); } renderAmount(); toast('标成已核对'); },
  editFoodFromAmt() { sheetFood(ui.amt.food, { then: ui.amt.item ? null : ui.amt.meal }); },
  commitAmt() {
    const a = ui.amt, alias = $('#alias')?.value.trim(); if (!(a.amount > 0)) return;
    if (alias) a.food.aliases = [...new Set([...(a.food.aliases || []), alias])];
    if (a.item) {
      const l = ensureLog(ui.date); let it;
      for (const [m] of MEALS) { const i = l.meals[m].findIndex(x => x.id === a.item.id); if (i >= 0) { it = l.meals[m][i]; if (m !== a.meal) { l.meals[m].splice(i, 1); l.meals[a.meal].push(it); } break; } }
      if (it) { if (it.sprays && S.settings.sprayG) it.sprays = Math.round(a.amount / S.settings.sprayG); it.amount = r2(a.amount); if (a.food.id === POPCORNERS_ID) { delete it.reportedAmount; delete it.reportedUnit; Object.assign(it, portionCount(a)); } it.n = calcN(S.foods[it.foodId] || a.food, a.amount) || (it.pending ? null : it.n); it.t = nowISO(); touchLog(ui.date); toast('改好了'); }
    } else { addItem(ui.date, a.meal, a.food, a.amount, portionCount(a)); ui.tab = 'today'; toast(`记到${MNAME[a.meal]}了`); }
    closeSheet(); render();
  },
  editItem(el) { const it = getLog(ui.date).meals[el.dataset.meal].find(x => x.id === el.dataset.id); if (!it) return; const f = S.foods[it.foodId] || { id: it.foodId, name: it.name, brand: it.brand, unit: it.unit, base: it.amount, n: it.n, source: '', verified: true }; sheetAmount(f, { meal: el.dataset.meal, item: it }); },
  delItem(el) { if (!confirmTap(el)) return; const a = ui.amt, l = ensureLog(ui.date); for (const [m] of MEALS) { const it = l.meals[m].find(x => x.id === a.item.id); if (it) { it.del = true; it.t = nowISO(); } } touchLog(ui.date); closeSheet(); render(); toast('删掉了'); },
  saveCal() { const n = num($('#calN').value), g = num($('#calG').value); if (!(n > 0) || !(g > 0)) return toast('两个数字都要填'); S.settings.sprayG = Math.round(g / n * 1000) / 1000; S.settings.updated = nowISO(); markDirty(P.settings); toast(`每下 ${trim(S.settings.sprayG)} g`); if (ui.calFrom === 'settings') { closeSheet(); render(); } else sheetOil(); },
  recal() { ui.calFrom = ui.tab === 'settings' ? 'settings' : 'oil'; sheetOil(true); },
  oilPick(el) { S.settings.sprayOil = el.dataset.id; S.settings.updated = nowISO(); markDirty(P.settings); sheetOil(); },
  oilStep(el) { ui.oil.sprays = Math.max(1, ui.oil.sprays + +el.dataset.d); sheetOil(); },
  commitOil() { const f = S.foods[S.settings.sprayOil] || S.foods['oil:olive'], g = r2(ui.oil.sprays * S.settings.sprayG); addItem(ui.date, ui.oil.meal, f, g, { sprays: ui.oil.sprays }); closeSheet(); render(); toast(`记了 ${g1(g)} g ${f.name}`); },
  saveDish(el) {
    const m = el.dataset.meal; ui.dishFrom = m;
    openSheet(`${shHead('存为常做菜')}<p class="sub">把${MNAME[m]}里现在的 ${live(getLog(ui.date).meals[m]).length} 样食材（含油）存成一道菜。</p><label class="f" for="dishName">这道菜叫什么</label><input class="inp" id="dishName" placeholder="比如 鸡胸肉炒西兰花"><p></p><button class="btn pri wide" data-act="commitSaveDish">保存</button>`);
  },
  commitSaveDish() { const name = $('#dishName').value.trim(); if (!name) return toast('起个名字'); const items = live(getLog(ui.date).meals[ui.dishFrom]).map(({ id, t, group, ...x }) => x); S.dishes.push({ id: uid(), name, items, updated: nowISO() }); markDirty(P.dishes); closeSheet(); toast('存好了，下次在“常做菜”里一键带出'); },
  pickDish(el) { sheetDish(el.dataset.id); },
  dishPart(el) { ui.dish.part = +el.dataset.v; sheetDish(ui.dish.id); },
  commitDish() {
    const x = S.dishes.find(q => q.id === ui.dish.id), k = ui.dish.part, meal = ui.addMeal || autoMeal(), l = ensureLog(ui.date);
    for (const it of x.items) { const amount = r2(it.amount * k), f = S.foods[it.foodId]; l.meals[meal].push({ ...it, id: uid(), amount, n: f?.n ? calcN(f, amount) : (it.n ? Object.fromEntries(Object.entries(it.n).map(([key, v]) => [key, r2(v * k)])) : null), sprays: it.sprays ? r2(it.sprays * k) : undefined, group: x.name, t: nowISO() }); }
    touchLog(ui.date); closeSheet(); render(); toast(`记到${MNAME[meal]}了`);
  },
  delDish(el) { if (!confirmTap(el)) return; const x = S.dishes.find(q => q.id === ui.dish.id); if (x) { x.del = true; x.updated = nowISO(); markDirty(P.dishes); } sheetDishes(); toast('删掉了'); },
  editFood(el) { const f = S.foods[el.dataset.id]; if (f) sheetFood(f); },
  fillPending(el) { const f = S.foods[el.dataset.id]; if (f) sheetFood(f); },
  saveFood() {
    const r = readFoodForm(); if (r.err) return toast(r.err);
    if (!r.food.name) return toast('填一下名字'); if (!r.hasCore) return toast('至少填热量和脂肪');
    r.food.source = 'label-manual'; r.food.verified = true; delete r.food.sourceNote; delete r.food.sourceUrl;
    S.foods[r.food.id] = r.food; markDirty(P.foods); backfill(); save();
    const then = ui.form.then; if (then) sheetAmount(r.food, { meal: then }); else { closeSheet(); render(); toast('保存了'); }
  },
  async sendPending() {
    const r = readFoodForm(); const f = r.food || { ...ui.form.food, name: $('#f_name').value.trim(), barcode: $('#f_code').value.replace(/\D/g, ''), brand: $('#f_brand').value.trim() };
    if (!f.name && !f.barcode && !ui.form.photo) return toast('名字、条码、照片至少给一样');
    f.n = null; f.source = ''; f.verified = false; f.updated = nowISO(); delete f.partial;
    S.foods[f.id] = f; markDirty(P.foods);
    S.pending = S.pending.filter(x => x.foodId !== f.id);
    S.pending.push({ id: uid(), foodId: f.id, name: f.name, brand: f.brand, barcode: f.barcode, note: $('#f_note').value.trim(), ...(ui.form.photo ? { photoData: ui.form.photo } : {}), created: nowISO(), updated: nowISO() });
    markDirty(P.pending);
    const then = ui.form.then; if (then) sheetAmount(f, { meal: then }); else { closeSheet(); render(); } toast('进了待补全队列');
  },
  delFood(el) { if (!confirmTap(el)) return; const f = S.foods[ui.form.food.id]; if (f) { f.del = true; f.updated = nowISO(); markDirty(P.foods); S.pending = S.pending.filter(x => x.foodId !== f.id); markDirty(P.pending); } closeSheet(); render(); toast('删掉了，已经记过的不受影响'); },
  health: sheetHealth, healthSetup: sheetHealthSetup,
  healthPull() {
    const day = dstr();
    if (isStandalone()) {
      S.local.hkDay = day; save();
      toast('读完切回来，点“粘贴”');
    }
    location.href = hkUrl(day);
  },
  async healthPaste() {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch { return toast('读不到剪贴板。系统弹出“粘贴”时点允许'); }
    const day = isStandalone() ? S.local.hkDay : null;
    if (day && day !== dstr() && !hkParse(t).date &&
        !confirm(I18N.lang === 'en' ? 'Save to shortcut start date ' + day + '?' : '已跨日，记到快捷指令启动日 ' + day + ' 吗？')) return;
    const got = hkApply(t, day); if (!got.length) return toast('剪贴板里没有快捷指令带回的数字');
    delete S.local.hkDay; save();
    closeSheet(); render(); toast('从苹果健康读到：' + got.join('，'));
  },
  saveHealth() { const a = num($('#h_active').value), b = num($('#h_basal').value); S.health[ui.date] = { ...(S.health[ui.date] || {}), date: ui.date, active: a, basal: b, source: 'manual', updated: nowISO() }; markDirty(P.health(ui.date)); closeSheet(); render(); toast('记下了'); },
  selDay(el) { ui.sel = el.dataset.d; render(); },
  range(el) { ui.range = +el.dataset.n; render(); },
  trendK(el) { ui.tk = el.dataset.k; render(); },
  async connect(el) { // 直接读输入框：手机上点按钮时输入框不一定先失焦，change 事件可能还没触发
    for (const k of ['owner', 'repo', 'token']) { const i = document.getElementById('s_gh.' + k); if (i) S.local.gh[k] = i.value.trim(); }
    save(); document.activeElement?.blur?.();
    if (!ghOn()) return toast('用户名、仓库名、令牌都要填');
    for (const p of [P.foods, P.pending, P.dishes, P.settings, P.body]) S.dirty[p] = true; S.local.gh.private = null;
    for (const d of Object.keys(S.logs)) S.dirty[P.log(d)] = true; for (const d of Object.keys(S.health)) S.dirty[P.health(d)] = true;
    S.shas = {}; save();
    if (el) { el.classList.add('busy'); el.textContent = '同步中…'; } toast('已保存，正在同步…');
    await sync(); render(); toast(S.lastErr ? '同步失败：' + S.lastErr : '同步完成');
  },
  saveTargets() {
    const t = S.settings.targets, ch = []; let edited = false; // 输入框失焦时可能已经自动存过一次，所以“有没有改”看的是输入框和刚打开页面时比
    for (const k of ['kcal', 'fat', 'protein']) { const i = document.getElementById('s_t.' + k); if (!i) continue; if (i.value.trim() !== i.defaultValue.trim()) edited = true; const v = num(i.value.trim()) ?? null, old = t[k] ?? null; if (v !== old) { ch.push(`targets.${k} ${old ?? '空'} → ${v ?? '空'}`); t[k] = v; } }
    if (ch.length) { logSetting(ch.join('，')); markDirty(P.settings); }
    const ci = document.getElementById('s_t.carb'), pi = document.getElementById('s_t.carbPerKg'); let cOk = true;
    if (ci) { if (ci.value.trim() !== ci.defaultValue.trim()) edited = true; const v = num(ci.value.trim()); if (v != null && v > 0) { if (setCarb('fixed', v)) ch.push('carb'); } else if (ci.value.trim()) cOk = false; }
    if (pi) { if (pi.value.trim() !== pi.defaultValue.trim()) edited = true; const v = num(pi.value.trim()); if (v != null && v > 0 && v <= 15) { if (setCarb('kg', v)) ch.push('carb'); } else if (pi.value.trim()) cOk = false; }
    document.activeElement?.blur?.(); render(); toast(!cOk ? '碳水那一项不是有效的数字，没有改' : ch.length || edited ? '目标存好了' : '目标没有变化');
  },
  carbMode(el) { // 换设法时就存：换成“固定”时，先填上现在按体重算出来的数，免得目标一下子没了
    const v = el.dataset.v, now = targetsNow(); ui.carbUI = null; if (v === now.carbMode) return render();
    if (v === 'fixed' && now.carb == null) { ui.carbUI = 'fixed'; render(); document.getElementById('s_t.carb')?.focus(); return toast('改成固定克数，填个数字再保存'); }
    const changed = v === 'fixed' ? setCarb('fixed', now.carb) : setCarb(v);
    render(); if (changed) toast(v === 'fixed' ? (now.carb != null ? `改成固定 ${kc(now.carb)} g，可以再改数字` : '改成固定克数，填个数字再保存') : v === 'kg' ? '改成按体重算' : '不设碳水目标了');
  },
  saveKeys() {
    const u = document.getElementById('s_usdaKey'), c = document.getElementById('s_cnUrl'); if (u) S.local.usdaKey = u.value.trim(); if (c) S.local.cnUrl = c.value.trim();
    save(); document.activeElement?.blur?.(); toast('存好了，只留在这台设备上');
  },
  async update(el) { // 清掉离线缓存，重新向服务器要一遍全部文件。记录在 localStorage 里，不受影响
    if (el) el.textContent = '正在更新…';
    try { for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.unregister(); for (const k of await caches?.keys?.() || []) await caches.delete(k); } catch { }
    location.replace(location.pathname + '?r=' + Date.now());
  },
  cnPreset() { S.local.cnUrl = 'https://api.tanshuapi.com/api/barcode/v1/index?key=把这里换成你的key&barcode={code}'; save(); render(); toast('把地址里的 key 换成你自己的'); },
  export() { const { local, shas, dirty, inboxSeen, bodyInboxN, ...data } = S; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = `kcal-backup-${dstr()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('备份文件已导出'); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; const fn = ACT[el.dataset.act]; if (!fn) return;
  if (['add', 'scan', 'health'].includes(el.dataset.act)) refreshDay();
  try { const r = fn(el, e); if (r && r.catch) r.catch(err => toast('出错了：' + (err?.message || err))); } catch (err) { toast('出错了：' + (err?.message || err)); throw err; }
});
document.addEventListener('input', e => {
  const el = e.target, k = el.dataset.in;
  if (k === 'q') { ui.q = el.value; ui.remote = null; renderResults(); }
  else if (k === 'amt') { const U = amtUOf(ui.amt.food, ui.amt.u), v = amtParse(el.value); ui.amt.amount = v > 0 ? v * (U ? U[1] : 1) : 0; renderPrev(); }
  else if (k === 'foodQ') { ui.foodQ = el.value; const all = matchFoods(ui.foodQ); const list = ui.foodQ.trim() ? all : Object.values(S.foods).filter(f => !f.del).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'zh')); $('#foodList').innerHTML = list.map(f => foodRow(f, 'editFood', f.verified ? '已核对' : (f.n ? '未核对' : '待补全'))).join('') || '<p class="sub">没有匹配的食物。</p>'; }
  else if (k === 'basis') syncBasis();
});
function refreshCarbLine() { // 不重画整页（输入框会丢焦点），只更新算出来的那两行字
  const now = targetsNow(), a = document.getElementById('carbKg'), b = document.getElementById('macroNote'), n = macroKcalNote(now);
  if (a && now.carbW) a.innerHTML = `最近体重 ${trim(r2(num(now.carbW.weight)))} kg（${md(now.carbW.date)}）× ${trim(now.carbPerKg)} = <b>${kc(now.carb)}</b> g。体重变了会跟着变。`;
  if (b) b.textContent = n;
}
document.addEventListener('change', async e => {
  const el = e.target, set = el.dataset.set;
  if (set) {
    const v = el.value.trim();
    if (set === 't.carb' || set === 't.carbPerKg') { const nv = num(v); if (nv != null && nv > 0 && (set === 't.carb' || nv <= 15)) { setCarb(set === 't.carb' ? 'fixed' : 'kg', nv); refreshCarbLine(); } }
    else if (set.startsWith('t.')) { const k = set.slice(2), old = S.settings.targets[k] ?? null, nv = num(v) ?? null; if (nv !== old) { S.settings.targets[k] = nv; logSetting(`targets.${k} ${old ?? '空'} → ${nv ?? '空'}`); markDirty(P.settings); } refreshCarbLine(); }
    else if (set.startsWith('gh.')) { S.local.gh[set.slice(3)] = v; save(); }
    else if (set === 'usdaKey') { S.local.usdaKey = v; save(); }
    else if (set === 'cnUrl') { S.local.cnUrl = v; save(); }
  }
  if (el.id === 'scanPhoto' && el.files[0]) { scanFromPhoto(el.files[0]); el.value = ''; }
  if (el.dataset.in === 'photo' && el.files[0]) { try { ui.form.photo = await shrinkPhoto(el.files[0]); $('#photoBtn').firstChild.textContent = '已拍好，点这里重拍'; } catch { toast('照片读不出来'); } }
  if (el.dataset.in === 'import' && el.files[0]) { try { const d = JSON.parse(await el.files[0].text()); if (!d.logs || !d.foods) throw 0; S = Object.assign(blank(), d, { local: S.local }); for (const f of SEED) if (!S.foods[f.id]) S.foods[f.id] = f; save(); render(); toast('导入完成'); } catch { toast('这不是本应用导出的备份文件'); } }
});
$('#scanForm').addEventListener('submit', e => { e.preventDefault(); const c = normCode($('#scanCode').value); if (c.length < 8) return scanMsg('条码至少 8 位数字'); if (!gtinOk(c)) return scanMsg('这串数字的校验位不对，可能输错了一位，再看一眼'); scanClose(); scanDone(c); });
// “今天”跟随设备日历。正在录入的表单和手选的历史日期保持原归属。
let lastToday = ui.date;
function refreshDay() {
  const today = dstr();
  if (today === lastToday || !$('#sheet').hidden || !$('#scanner').hidden) return;
  if (ui.date === lastToday) ui.date = today;
  lastToday = today;
  softRender();
}
setInterval(() => { if (document.visibilityState === 'visible') refreshDay(); }, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { refreshDay(); if (ghOn()) sync(); else softRender(); }
});
window.addEventListener('pageshow', e => { if (e.persisted) { refreshDay(); sync(); } });
window.addEventListener('online', () => { retries = 0; sync(); });

// Keep the existing Body tab compatible with the energy refactor.
const burnOf = d => energyOf(d).burn;

/* ---------- 启动 ---------- */
document.addEventListener('DOMContentLoaded', hkCallback); // 等 body.js 也加载完，体重才有地方放
$('#toast').addEventListener('click', () => { $('#toast').hidden = true; });
render();
if (ghOn()) sync();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => { });
