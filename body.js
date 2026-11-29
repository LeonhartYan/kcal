'use strict';
/* 身体页：读数、目标进度、趋势、照片对比。依赖 app.js 里的 S、ui、ACT、VIEWS 等。
   数据：body.json 的 entries（体重等一律存公斤）。对比照只存在这台设备的浏览器里（IndexedDB），不上传、不同步。 */

const LB = 2.20462;
const BM = [ // 键, 名称, 单位, 小数位, 是否重量
  ['weight', '体重', 'kg', 1, 1], ['bodyFat', '体脂率', '%', 1, 0], ['muscle', '肌肉量', 'kg', 1, 1], ['lean', '去脂体重', 'kg', 1, 1],
  ['bmi', 'BMI', '', 1, 0], ['water', '水分', '%', 1, 0], ['visceral', '内脏脂肪', '级', 0, 0], ['bone', '骨量', 'kg', 2, 1],
  ['bmr', '基础代谢', '千卡', 0, 0], ['protein', '蛋白质', '%', 1, 0], ['bodyAge', '身体年龄', '岁', 0, 0]];
const BMK = Object.fromEntries(BM.map(m => [m[0], m]));
const bUnit = () => S.settings.unit === 'lb' ? 'lb' : 'kg';
const wOut = kg => kg == null ? null : (bUnit() === 'lb' ? kg * LB : kg);
const wIn = v => v == null ? null : (bUnit() === 'lb' ? v / LB : v);
const bVal = (m, v) => v == null ? null : (m[4] ? wOut(v) : v);
const bFmt = (m, v) => v == null ? '–' : bVal(m, v).toFixed(m[3]);
const bU = m => m[4] ? bUnit() : m[2];
const bodyList = () => S.body.filter(e => e && e.date && !e.del).sort((a, b) => a.date.localeCompare(b.date));
const dayDiff = (a, b) => { const p = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((p(b) - p(a)) / 864e5); };
const clamp01 = x => Math.max(0, Math.min(1, x));
const md = s => { const [, m, d] = s.split('-').map(Number); return `${m}/${d}`; };
const lastWith = (key, before) => bodyList().filter(e => e[key] != null && (!before || e.date < before)).pop() || null;
function avgWin(key, end, days = 7) { const from = addDays(end, -(days - 1)), v = bodyList().filter(e => e.date >= from && e.date <= end && e[key] != null).map(e => e[key]); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; }
const signed = (x, dp = 1) => { const t = Math.abs(x).toFixed(dp); return +t === 0 ? '±0' : (x > 0 ? '+' : '−') + t; };

function upsertBody(date, fields, source) {
  let e = S.body.find(x => x.date === date);
  if (!e) { e = { date }; S.body.push(e); }
  Object.assign(e, fields, { source, updated: nowISO() }); delete e.del;
  S.body.sort((a, b) => a.date.localeCompare(b.date)); markDirty(P.body);
}
function bodyFromShortcut(date, x) { // 快捷指令从 Apple 健康带来的读数：只补空缺，不覆盖手动或 AI 填的
  const lb = String(x.weightUnit || bUnit()).toLowerCase() === 'lb', kg = v => v == null ? null : r2(lb ? v / LB : v);
  let bf = num(x.bodyFat); if (bf != null && bf <= 1) bf = bf * 100;
  const got = { weight: kg(num(x.weight)), bodyFat: bf == null ? null : r2(bf), lean: kg(num(x.lean)), bmi: num(x.bmi) == null ? null : r2(num(x.bmi)) };
  let e = S.body.find(q => q.date === date), hit = false;
  if (!e) { e = { date, source: 'shortcut' }; }
  for (const [k, v] of Object.entries(got)) if (v != null && (e[k] == null || e.source === 'shortcut') && e[k] !== v) { e[k] = v; hit = true; }
  if (!hit) return;
  if (!S.body.includes(e)) S.body.push(e);
  e.updated = nowISO(); delete e.del; S.body.sort((a, b) => a.date.localeCompare(b.date)); S.dirty[P.body] = true;
}

/* ---------- 目标 ---------- */
function goalInfo(key) {
  const g = S.settings.goals?.[key]; if (!g || g.target == null || g.start == null || !g.date || !g.startDate) return null;
  const last = lastWith(key); if (!last) return { g, cur: null };
  const cur = key === 'weight' ? (avgWin('weight', last.date) ?? last.weight) : last.bodyFat;
  const span = g.target - g.start, total = dayDiff(g.startDate, g.date), left = dayDiff(dstr(), g.date);
  const prog = span === 0 ? 1 : clamp01((cur - g.start) / span), tp = total > 0 ? clamp01(dayDiff(g.startDate, dstr()) / total) : 1;
  const expected = g.start + span * tp, ahead = (cur - expected) * Math.sign(span || 1);
  const remain = cur - g.target, perWeek = left > 0 ? remain / (left / 7) : null;
  const pct = key === 'weight' && perWeek != null && span < 0 && perWeek > 0 ? perWeek / cur * 100 : null;
  return { g, cur, prog, tp, ahead, remain, left, perWeek, pct, done: span !== 0 && (cur - g.target) * Math.sign(span) >= 0 };
}
function goalBlock(key) {
  const m = BMK[key], I = goalInfo(key); if (!I) return '';
  const f = v => bFmt(m, v), u = bU(m), g = I.g;
  if (I.cur == null) return `<div class="cy-goal"><div class="g-h"><b>${m[1]}目标 ${f(g.target)} ${u}</b><span class="cy-mono">${g.date}</span></div><p class="cy-dim">还没有${m[1]}读数，录一次就能看到进度。</p></div>`;
  const absR = Math.abs(bVal(m, I.remain) ?? 0), dp = m[3];
  const st = I.done ? '已经到目标了。' : `还差 ${absR.toFixed(dp)} ${u}，${I.left > 0 ? `还剩 ${I.left} 天` : I.left === 0 ? '今天是目标日' : `目标日已经过了 ${-I.left} 天`}。${Math.abs(bVal(m, I.ahead)) < (key === 'weight' ? 0.1 : 0.1) ? '和计划基本同步。' : `比计划${I.ahead > 0 ? '快' : '慢'} ${Math.abs(bVal(m, I.ahead)).toFixed(dp)} ${u}。`}`;
  const pace = !I.done && I.perWeek != null && I.perWeek * Math.sign(g.start - g.target || 1) > 0 ? `<div class="g-note">按这个日期，之后每周要${g.target < g.start ? '降' : '升'} ${Math.abs(bVal(m, I.perWeek)).toFixed(2)} ${u}${I.pct != null ? `，约体重的 ${I.pct.toFixed(1)}%` : ''}。</div>` : '';
  const warn = !I.done && I.pct != null && I.pct > 1 ? `<div class="g-warn">每周超过体重的 1%，掉的就不只是脂肪，肌肉也会跟着掉。把目标日期往后放一放更稳。</div>` : '';
  return `<div class="cy-goal">
    <div class="g-h"><span><b>${m[1]}</b> <span class="cy-mono">目标日 ${g.date}</span></span><span class="g-pct">${Math.round(I.prog * 100)}%</span></div>
    <div class="g-bar" role="img" aria-label="${m[1]}目标完成 ${Math.round(I.prog * 100)}%，按时间应完成 ${Math.round(I.tp * 100)}%"><i style="width:${(I.prog * 100).toFixed(1)}%"></i><em class="${I.tp > 0.8 ? 'flip' : ''}" style="left:${(I.tp * 100).toFixed(1)}%"></em></div>
    <div class="g-nums"><span>起点 ${f(g.start)}</span><span class="now">现在 ${f(I.cur)}${key === 'weight' ? '（七天均值）' : ''}</span><span>目标 ${f(g.target)}</span></div>
    <div class="g-st">${st}</div>${pace}${warn}</div>`;
}

/* ---------- 医嘱：根据数据挑一句 ---------- */
function docLine() {
  const L = bodyList().filter(e => e.weight != null), u = bUnit(), w = v => Math.abs(wOut(v)).toFixed(1);
  if (!L.length) return '先上秤。没有读数，我什么都看不了。';
  const last = L[L.length - 1], prev = L[L.length - 2], stale = dayDiff(last.date, dstr());
  if (stale >= 3) return `${stale} 天没上秤了。不用补，今天称一次就行。`;
  const a1 = avgWin('weight', last.date), a0 = avgWin('weight', addDays(last.date, -7)), gi = goalInfo('weight');
  if (gi?.done) return '到目标了。接下来的任务是守住它，这比减下来难。';
  if (a0 != null && a1 != null && (a0 - a1) / a0 > 0.01)
    return `一周掉了 ${w(a0 - a1)} ${u}，太快了。义体坏了我能换，饿掉的肌肉我换不了。今天吃够。`;
  if (prev && last.weight > prev.weight && a0 != null && a1 < a0) return `今天比上次重 ${w(last.weight - prev.weight)} ${u}。别理它，水和盐会骗人，七天均值还在往下走。`;
  let streak = 1; for (let i = L.length - 1; i > 0 && dayDiff(L[i - 1].date, L[i].date) === 1; i--) streak++;
  const pool = [];
  if (streak >= 7) pool.push(`连续 ${streak} 天上秤。能坚持记录的人，我这儿见得不多。`);
  else if (streak >= 3) pool.push(`连续 ${streak} 天上秤。数据连得上，我才看得准。`);
  if (a0 != null && a1 != null) pool.push(a1 < a0 - 0.05 ? `七天均值比前一周低 ${w(a0 - a1)} ${u}。方向是对的，照旧就行。` : '这一周没怎么动。正常，身体不走直线。睡够，再看一周。');
  if (gi && gi.prog >= 0.25 && !gi.done) pool.push(`目标已经走完 ${Math.round(gi.prog * 100)}%。剩下的路你知道怎么走。`);
  pool.push('模型每个月都在换代，你的身体只有你能升级。', '别的变量轮不到你定，这一个归你。', '本钱不怕涨得慢，怕的是不记账。', '你不用每天都赢，别连着输两天就行。', '慢一点没关系，停下来才要紧。');
  const [y, m, d] = dstr().split('-').map(Number);
  return pool[(y + m * 31 + d) % pool.length];
}

/* ---------- 图表 ---------- */
function bodyChart(key, color) {
  const m = BMK[key], rng = ui.bRange ?? 30, from = rng ? addDays(dstr(), -rng + 1) : '0', E = bodyList().filter(e => e[key] != null && e.date >= from);
  if (!E.length) return `<p class="cy-dim">这段时间没有${m[1]}读数。</p>`;
  const val = e => bVal(m, e[key]), g = S.settings.goals?.[key], tgt = g?.target != null ? bVal(m, g.target) : null;
  const avg = key === 'weight' ? E.map(e => wOut(avgWin('weight', e.date))) : null;
  let lo = Math.min(...E.map(val), ...(tgt != null ? [tgt] : [])), hi = Math.max(...E.map(val), ...(tgt != null ? [tgt] : []));
  const padv = Math.max((hi - lo) * 0.12, key === 'weight' ? 0.5 : 0.3); lo -= padv; hi += padv;
  const W = 360, H = 176, Lm = 36, R = 10, T = 10, B = 22, span = Math.max(1, dayDiff(E[0].date, E[E.length - 1].date));
  const x = e => E.length === 1 ? (Lm + W - R) / 2 : Lm + (W - Lm - R) * dayDiff(E[0].date, e.date) / span, y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const sel = E.find(e => e.date === ui.bSel) || E[E.length - 1], si = E.indexOf(sel);
  let s = '';
  for (let i = 0; i <= 3; i++) { const v = lo + (hi - lo) * i / 3; s += `<line x1="${Lm}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${Lm - 5}" y="${y(v) + 3.5}" text-anchor="end" font-size="10" fill="var(--ink2)">${v.toFixed(key === 'weight' ? 1 : 1)}</text>`; }
  if (tgt != null) s += `<line x1="${Lm}" x2="${W - R}" y1="${y(tgt)}" y2="${y(tgt)}" stroke="var(--ink2)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  const pts = a => E.map((e, i) => `${x(e).toFixed(1)},${y(a ? a[i] : val(e)).toFixed(1)}`).join(' ');
  s += `<polyline points="${pts()}" fill="none" stroke="${color}" stroke-width="${avg ? 1.2 : 2}" opacity="${avg ? .55 : 1}" stroke-linejoin="round"/>`;
  if (E.length <= 45) s += E.map(e => `<circle cx="${x(e).toFixed(1)}" cy="${y(val(e)).toFixed(1)}" r="${avg ? 2 : 2.6}" fill="${color}" opacity="${avg ? .7 : 1}"/>`).join('');
  if (avg) s += `<polyline points="${pts(avg)}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`;
  s += `<line x1="${x(sel)}" x2="${x(sel)}" y1="${T}" y2="${H - B}" stroke="var(--ink2)" stroke-dasharray="2 3"/><circle cx="${x(sel)}" cy="${y(avg ? avg[si] : val(sel))}" r="5" fill="var(--bg)" stroke="${color}" stroke-width="2"/>`;
  for (const e of [E[0], E[Math.floor((E.length - 1) / 2)], E[E.length - 1]].filter((e, i, a) => a.indexOf(e) === i)) s += `<text x="${x(e)}" y="${H - 6}" text-anchor="${e === E[0] && E.length > 1 ? 'start' : e === E[E.length - 1] && E.length > 1 ? 'end' : 'middle'}" font-size="10" fill="var(--ink2)">${md(e.date)}</text>`;
  E.forEach((e, i) => { const a = i ? (x(E[i - 1]) + x(e)) / 2 : Lm, b = i < E.length - 1 ? (x(e) + x(E[i + 1])) / 2 : W; s += `<rect x="${a}" y="0" width="${Math.max(1, b - a)}" height="${H}" fill="transparent" data-act="bSel" data-d="${e.date}"><title>${e.date}</title></rect>`; });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${m[1]}变化，数值见下方读数">${s}</svg>
    <div class="cy-read">${sel.date}　${m[1]} ${val(sel).toFixed(m[3])} ${bU(m)}${avg ? `　七天均值 ${avg[si].toFixed(1)}` : ''}</div>`;
}

/* ---------- 照片：IndexedDB ---------- */
const PH = { dates: [], cache: new Map(), db: null };
const idb = () => PH.db ||= new Promise((res, rej) => { const r = indexedDB.open('kcal-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const phTx = async (mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('p', mode), q = fn(t.objectStore('p')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
async function phRefresh() { try { PH.dates = (await phTx('readonly', s => s.getAllKeys())).map(String).sort(); } catch { PH.dates = []; } }
async function phGet(d) { if (PH.cache.has(d)) return PH.cache.get(d); const v = await phTx('readonly', s => s.get(d)); if (v) { if (PH.cache.size > 6) PH.cache.clear(); PH.cache.set(d, v); } return v; }
async function phPut(d, data) { await phTx('readwrite', s => s.put(data, d)); PH.cache.set(d, data); await phRefresh(); }
async function phDel(d) { await phTx('readwrite', s => s.delete(d)); PH.cache.delete(d); await phRefresh(); }
function shrinkImg(file, max, q) {
  return new Promise((res, rej) => { const img = new Image(), url = URL.createObjectURL(file); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q)); }; img.onerror = rej; img.src = url; });
}
async function uploadShot(file) {
  if (!ghOn()) return toast('先在“更多”里连上数据仓库，AI 才拿得到截图');
  if (S.local.gh.private !== true) return toast(S.local.gh.private === false ? '数据仓库是公开的，截图不上传' : '还没确认仓库是私有的，先同步一次');
  toast('正在上传…');
  try { const data = await shrinkImg(file, 1800, 0.88), t = new Date(); await ghPut(`body/inbox/${dstr()}_${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}.jpg`, data.split(',')[1], undefined, 'app: 体脂秤截图'); S.bodyInboxN = (S.bodyInboxN || 0) + 1; save(); render(); toast('传好了，等 AI 读取'); }
  catch (e) { toast('上传失败：' + (e.conflict ? '文件冲突' : e.message || '网络问题')); }
}
function nearBody(d) { const e = bodyList().filter(x => x.date <= d && dayDiff(x.date, d) <= 3).pop(); return e || null; }
function photoBlock() {
  const D = PH.dates; let inner;
  if (!D.length) inner = `<p class="cy-dim">还没有照片。同样的光线、同样的姿势、同样的距离，每周拍一张，对比才看得出来。</p>`;
  else {
    const A = D.includes(ui.phA) ? ui.phA : D[0], B = D.includes(ui.phB) ? ui.phB : D[D.length - 1]; ui.phA = A; ui.phB = B;
    const opt = sel => D.map(d => `<option value="${d}" ${d === sel ? 'selected' : ''}>${d}</option>`).join('');
    const ea = nearBody(A), eb = nearBody(B), diff = k => ea?.[k] != null && eb?.[k] != null ? signed(bVal(BMK[k], eb[k]) - bVal(BMK[k], ea[k])) : '–';
    const view = D.length < 2 ? `<div class="cmp"><img data-ph="${A}" alt="${A} 的照片"><span class="tag l">${A}</span></div><p class="cy-dim">再拍一张，就能左右对比了。</p>`
      : ui.phMode === 'side' ? `<div class="cmp2"><div><img data-ph="${A}" alt="${A} 的照片"><span class="tag l">${A}</span></div><div><img data-ph="${B}" alt="${B} 的照片"><span class="tag l">${B}</span></div></div>`
        : `<div class="cmp"><img data-ph="${B}" alt="${B} 的照片"><div class="a" id="cmpA" style="clip-path:inset(0 50% 0 0)"><img data-ph="${A}" alt="${A} 的照片"></div><div class="bar" id="cmpBar" style="left:50%"></div><span class="tag l">${A}</span><span class="tag r">${B}</span><input type="range" min="0" max="100" value="50" data-in="cmp" aria-label="左右拖动对比两张照片"></div>`;
    inner = `${D.length >= 2 ? `<div class="cmp-sel"><select class="inp" data-in="phA" aria-label="左边的照片">${opt(A)}</select><select class="inp" data-in="phB" aria-label="右边的照片">${opt(B)}</select></div>` : ''}${view}
      ${D.length >= 2 ? `<div class="cmp-diff"><div><b>${dayDiff(A, B)}</b><span>相隔天数</span></div><div><b>${diff('weight')}</b><span>体重 ${bUnit()}</span></div><div><b>${diff('bodyFat')}</b><span>体脂率 %</span></div></div>
      <div class="cy-row"><div class="chips" style="margin:0"><button class="chip ${ui.phMode !== 'side' ? 'on' : ''}" data-act="phMode" data-m="slide">滑动</button><button class="chip ${ui.phMode === 'side' ? 'on' : ''}" data-act="phMode" data-m="side">并排</button></div><button class="link" style="color:var(--ink2)" data-act="phDel" data-d="${B}">${ui.phDelArm === B ? '再点一次，删掉 ' + B : '删掉右边这张'}</button></div>` : `<div class="cy-row"><span></span><button class="link" style="color:var(--ink2)" data-act="phDel" data-d="${A}">${ui.phDelArm === A ? '再点一次确认删除' : '删掉这张'}</button></div>`}`;
  }
  const where = '照片只存在这台手机的浏览器里，不上传、不同步。清掉网站数据或删掉主屏幕图标，照片也会一起没，重要的自己在相册里留一份。';
  return `<section class="cy-panel"><div class="cy-h"><h2>照片对比</h2><button class="link" data-act="phAdd">加一张</button></div>${inner}<p class="cy-dim" style="margin:8px 0 0">${where}</p></section>`;
}

/* ---------- 页面 ---------- */
const FIG = `<svg viewBox="0 -30 400 412" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><defs><path id="vArm" d="M165.5,99.3 C162,97 157,95.6 152,96.2 C148,96.8 145,98.4 142,98.6 C137,97.2 130,98 126,99.6 C124,100.4 122.5,101 121,101.4 C116,99.6 108,99.4 101,100.6 C94,101.8 86,103.6 79,104.8 C76,104.6 74,103.6 72.5,102.4 C69,99.6 65.5,97 63,96 C61.6,95.6 60.8,96.8 61.8,98 C63.4,100 65,101.6 65.6,102.6 C63,102.4 61,102.2 59.6,102.2 L44.5,103.4 C42.6,103.6 42.6,106 44.5,106.1 L42.4,106.4 C40.2,106.6 40.2,109.2 42.4,109.4 L43.6,109.7 C41.8,109.9 41.8,112.3 43.6,112.5 L47,112.8 C45.4,113 45.4,115.2 47,115.4 L59.6,115.6 C64,116.4 70,115.6 74,114.2 C76,113.4 77.6,112.8 79,112.6 C88,115.4 100,118.8 110,118.4 C114,118.2 118,116.6 121,115.2 C128,119.4 140,122 150,121.2 C156,120.6 161,119 163.4,118.4 C165,118.2 165.8,119 166,120"/><path id="vLeg" d="M168.5,202 C167,216 168.5,240 173,262 C174.5,270 175,276 175,282 C173,292 173,306 176.5,322 C178.4,333 180,341 180.4,346.4 C180.6,350 177,353.6 173.6,356 C171.6,357.4 170.6,359.6 172.6,360.6 C174,361.6 176.4,361.6 177.2,360.4 C178,361.8 180.6,361.8 181.4,360.6 C182.2,362 185,362 185.8,360.8 C186.8,362.2 190,362.2 190.8,360.8 C192,362.4 196.6,362.2 197,359.6 C197.4,357 196.2,353 195.4,350 C194.4,346.6 193.5,343.6 193.5,340 C194.5,322 196.5,306 194.5,292 C193.5,286 194,278 194.5,272 C196,250 198.5,226 199.6,206"/><path id="vSil" d="M200,36.4 C194,35.8 188.4,38.4 185.6,43 C182.6,45 181.2,49 182.4,52.6 C180.2,55.6 180.4,59.6 182.6,62.2 C181.2,65.2 182.2,69 184.8,70.8 C184.6,74 186.6,77 189.2,77.8 C189.6,80.4 189.6,83.6 189.2,86.4 C187.6,91.6 180,94.6 172.4,96.4 C169.8,97 167.4,98 165.5,99.3 C162,97 157,95.6 152,96.2 C148,96.8 145,98.4 142,98.6 C137,97.2 130,98 126,99.6 C124,100.4 122.5,101 121,101.4 C116,99.6 108,99.4 101,100.6 C94,101.8 86,103.6 79,104.8 C76,104.6 74,103.6 72.5,102.4 C69,99.6 65.5,97 63,96 C61.6,95.6 60.8,96.8 61.8,98 C63.4,100 65,101.6 65.6,102.6 C63,102.4 61,102.2 59.6,102.2 L44.5,103.4 C42.6,103.6 42.6,106 44.5,106.1 L42.4,106.4 C40.2,106.6 40.2,109.2 42.4,109.4 L43.6,109.7 C41.8,109.9 41.8,112.3 43.6,112.5 L47,112.8 C45.4,113 45.4,115.2 47,115.4 L59.6,115.6 C64,116.4 70,115.6 74,114.2 C76,113.4 77.6,112.8 79,112.6 C88,115.4 100,118.8 110,118.4 C114,118.2 118,116.6 121,115.2 C128,119.4 140,122 150,121.2 C156,120.6 161,119 163.4,118.4 C165,118.2 165.8,119 166,120 C168.4,127 170.6,138 172.4,149 C174,159 175.4,167.6 175,176 C174.2,184 170.2,192 168.5,202 C167,216 168.5,240 173,262 C174.5,270 175,276 175,282 C173,292 173,306 176.5,322 C178.4,333 180,341 180.4,346.4 C180.6,350 177,353.6 173.6,356 C171.6,357.4 170.6,359.6 172.6,360.6 C174,361.6 176.4,361.6 177.2,360.4 C178,361.8 180.6,361.8 181.4,360.6 C182.2,362 185,362 185.8,360.8 C186.8,362.2 190,362.2 190.8,360.8 C192,362.4 196.6,362.2 197,359.6 C197.4,357 196.2,353 195.4,350 C194.4,346.6 193.5,343.6 193.5,340 C194.5,322 196.5,306 194.5,292 C193.5,286 194,278 194.5,272 C196,250 198.5,226 199.6,206"/><g id="vDet" stroke-width=".55"><path d="M200,45.4 C194.4,45 190,48.6 188.6,55.4 C188,62.6 189.2,70.6 193.4,76.2 C195.4,78.6 198,80 200,80"/><path d="M190.6,59.4 q3,-1.8 6.2,-.2 M191.6,61.3 q2.2,1 4.2,0 M190.2,57 q3.4,-2 7.2,-.6 M193.7,60.3 a.7,.7 0 1 0 .1,0"/><path d="M198.5,59.6 C198.1,63.6 197.2,66.4 197.5,67.8 C198.3,68.9 199.4,69.2 200,69.2 M196.3,72.8 C197.7,73.7 199.2,73.5 200,73.5 M197.6,75.8 q1.2,.5 2.4,.5"/><path d="M196.6,38.6 c-4,1.2 -7.4,4 -8.6,8.2 M191.4,40.6 c-3.4,2.4 -5.6,6 -5.8,10 M187,46.4 c-1.6,2.4 -2,5 -1.2,7.4 M184.4,56 c-1,2.4 -.6,5 .8,7 M184.2,64.6 c-.6,2.4 .2,4.6 1.8,6.2 M186.6,72 c0,2 .8,3.8 2.2,5 M193.6,41.6 c-2.2,2 -3.4,4.2 -3.8,6.8 M186.2,60 c-.6,1.6 -.4,3.4 .4,5"/><path d="M190.2,80 C192.8,86.2 196.8,92.8 199.2,96 M199,97.2 C192,96.2 182,97.6 170.4,98.2 M192.6,90.4 c2,2.4 4,4.4 6,5.6 M189.4,84 c-3,5 -9,8.4 -15,10.6"/><path d="M166.4,120.6 C172,127.2 186,131.2 199.4,128.2 M167.4,104 C170,110 170.4,116 168.6,121"/><circle cx="182.4" cy="121.8" r="1.1"/><path d="M172.4,133.6 q3,1.6 5,5 M173.4,141.6 q3,1.6 5,5 M174.4,149.6 q3,1.6 4.6,5 M175.6,158 q2.4,1.4 3.6,4"/><path d="M186,131.6 C184.8,146 186,162 189.4,178 M187,140.4 q6,-1.6 12.6,-1 M187.2,152.6 q6,-1.4 12.4,-.6 M188,164.6 q6,-1 11.6,-.4"/><path d="M174.6,178.4 C180,190 190,199.4 198.6,204.2 M171.4,196 q4,3 7,8"/><path d="M178,207 C184,230 190,254 191.6,268.6 M171.4,236 C172.4,252 175,263 178.4,270 M196.6,232 c-1,12 -2.4,24 -4,34"/><path d="M178.4,275 C179,269.6 189.4,269.6 190.2,275 C190,281.6 179,281.6 178.4,275 M180.6,283.6 q4,2 7.6,.2 M176.6,271 q-1,4 -.6,9"/><path d="M186.2,286 C187.2,305 187.6,325 188,340 M192.6,297 C191.6,306 190.8,316 191,326 M177.4,300 c.6,8 2.2,16 4,24"/><path d="M181.2,345.6 q3,-2.4 4.6,1 M192.6,344.6 q-2.4,-1.6 -3.6,1 M183,352 q4,-2 8,0"/><path d="M165.6,99.6 C158,104 150,110.4 146.4,120.4 M147,103.6 C140,102.4 130,104 122.4,106.6 M121,102.4 l-.6,12 M150,112 c-8,3 -18,4.4 -27,3.6"/><path d="M118,105 C106,103.8 92,105.8 80.4,108.4 M79.2,105.2 l.4,7.2 M112,112 c-10,2 -22,2 -31,.6"/><path d="M59.6,102.2 c-.6,4 -.6,9 0,13.4 M59.4,105.9 L44.5,106.1 M59.4,109.2 L43.6,109.6 M59.4,112.5 L47,112.8 M65.6,102.6 c2,2.4 4.2,3.8 6.6,4.2 M62,104.4 c4,2.6 8,6 10.6,9.4 M51.6,103 v2.9 M51,106.5 v2.8 M51.6,109.9 v2.6 M53,113 v2.4"/></g></defs><circle cx="200" cy="168" r="192" stroke-width=".7"/><rect x="40" y="40" width="320" height="320" stroke-width=".7"/><path stroke-width=".55" d="M40,372 H360 M40,367 v10 M120,368 v8 M200,366 v12 M280,368 v8 M360,367 v10 M60,370 v4 M80,370 v4 M100,370 v4 M140,370 v4 M160,370 v4 M180,370 v4 M220,370 v4 M240,370 v4 M260,370 v4 M300,370 v4 M320,370 v4 M340,370 v4 M36,120 h8 M36,200 h8 M36,280 h8 M356,120 h8 M356,200 h8 M356,280 h8 M200,-24 v6"/><g opacity=".42" stroke-width=".8"><use href="#vArm" transform="rotate(30 165 106)"/><use href="#vLeg" transform="rotate(25 186 198)"/><g transform="translate(400 0) scale(-1 1)"><use href="#vArm" transform="rotate(30 165 106)"/><use href="#vLeg" transform="rotate(25 186 198)"/></g></g><path fill="var(--fig-paper,#f4f1e8)" stroke="none" d="M200,36.4 C194,35.8 188.4,38.4 185.6,43 C182.6,45 181.2,49 182.4,52.6 C180.2,55.6 180.4,59.6 182.6,62.2 C181.2,65.2 182.2,69 184.8,70.8 C184.6,74 186.6,77 189.2,77.8 C189.6,80.4 189.6,83.6 189.2,86.4 C187.6,91.6 180,94.6 172.4,96.4 C169.8,97 167.4,98 165.5,99.3 C162,97 157,95.6 152,96.2 C148,96.8 145,98.4 142,98.6 C137,97.2 130,98 126,99.6 C124,100.4 122.5,101 121,101.4 C116,99.6 108,99.4 101,100.6 C94,101.8 86,103.6 79,104.8 C76,104.6 74,103.6 72.5,102.4 C69,99.6 65.5,97 63,96 C61.6,95.6 60.8,96.8 61.8,98 C63.4,100 65,101.6 65.6,102.6 C63,102.4 61,102.2 59.6,102.2 L44.5,103.4 C42.6,103.6 42.6,106 44.5,106.1 L42.4,106.4 C40.2,106.6 40.2,109.2 42.4,109.4 L43.6,109.7 C41.8,109.9 41.8,112.3 43.6,112.5 L47,112.8 C45.4,113 45.4,115.2 47,115.4 L59.6,115.6 C64,116.4 70,115.6 74,114.2 C76,113.4 77.6,112.8 79,112.6 C88,115.4 100,118.8 110,118.4 C114,118.2 118,116.6 121,115.2 C128,119.4 140,122 150,121.2 C156,120.6 161,119 163.4,118.4 C165,118.2 165.8,119 166,120 C168.4,127 170.6,138 172.4,149 C174,159 175.4,167.6 175,176 C174.2,184 170.2,192 168.5,202 C167,216 168.5,240 173,262 C174.5,270 175,276 175,282 C173,292 173,306 176.5,322 C178.4,333 180,341 180.4,346.4 C180.6,350 177,353.6 173.6,356 C171.6,357.4 170.6,359.6 172.6,360.6 C174,361.6 176.4,361.6 177.2,360.4 C178,361.8 180.6,361.8 181.4,360.6 C182.2,362 185,362 185.8,360.8 C186.8,362.2 190,362.2 190.8,360.8 C192,362.4 196.6,362.2 197,359.6 C197.4,357 196.2,353 195.4,350 C194.4,346.6 193.5,343.6 193.5,340 C194.5,322 196.5,306 194.5,292 C193.5,286 194,278 194.5,272 C196,250 198.5,226 199.6,206 L200.6,206 L200.6,36.4 Z"/><path fill="var(--fig-paper,#f4f1e8)" stroke="none" transform="translate(400 0) scale(-1 1)" d="M200,36.4 C194,35.8 188.4,38.4 185.6,43 C182.6,45 181.2,49 182.4,52.6 C180.2,55.6 180.4,59.6 182.6,62.2 C181.2,65.2 182.2,69 184.8,70.8 C184.6,74 186.6,77 189.2,77.8 C189.6,80.4 189.6,83.6 189.2,86.4 C187.6,91.6 180,94.6 172.4,96.4 C169.8,97 167.4,98 165.5,99.3 C162,97 157,95.6 152,96.2 C148,96.8 145,98.4 142,98.6 C137,97.2 130,98 126,99.6 C124,100.4 122.5,101 121,101.4 C116,99.6 108,99.4 101,100.6 C94,101.8 86,103.6 79,104.8 C76,104.6 74,103.6 72.5,102.4 C69,99.6 65.5,97 63,96 C61.6,95.6 60.8,96.8 61.8,98 C63.4,100 65,101.6 65.6,102.6 C63,102.4 61,102.2 59.6,102.2 L44.5,103.4 C42.6,103.6 42.6,106 44.5,106.1 L42.4,106.4 C40.2,106.6 40.2,109.2 42.4,109.4 L43.6,109.7 C41.8,109.9 41.8,112.3 43.6,112.5 L47,112.8 C45.4,113 45.4,115.2 47,115.4 L59.6,115.6 C64,116.4 70,115.6 74,114.2 C76,113.4 77.6,112.8 79,112.6 C88,115.4 100,118.8 110,118.4 C114,118.2 118,116.6 121,115.2 C128,119.4 140,122 150,121.2 C156,120.6 161,119 163.4,118.4 C165,118.2 165.8,119 166,120 C168.4,127 170.6,138 172.4,149 C174,159 175.4,167.6 175,176 C174.2,184 170.2,192 168.5,202 C167,216 168.5,240 173,262 C174.5,270 175,276 175,282 C173,292 173,306 176.5,322 C178.4,333 180,341 180.4,346.4 C180.6,350 177,353.6 173.6,356 C171.6,357.4 170.6,359.6 172.6,360.6 C174,361.6 176.4,361.6 177.2,360.4 C178,361.8 180.6,361.8 181.4,360.6 C182.2,362 185,362 185.8,360.8 C186.8,362.2 190,362.2 190.8,360.8 C192,362.4 196.6,362.2 197,359.6 C197.4,357 196.2,353 195.4,350 C194.4,346.6 193.5,343.6 193.5,340 C194.5,322 196.5,306 194.5,292 C193.5,286 194,278 194.5,272 C196,250 198.5,226 199.6,206 L200.6,206 L200.6,36.4 Z"/><path stroke-width=".32" opacity=".7" d="M233.0,123.0l-6.4,-4.4M232.6,125.1l-2.7,-1.9M232.1,127.3l-6.6,-4.6M231.7,129.4l-2.7,-1.9M231.3,131.6l-6.4,-4.4M230.9,133.7l-3.1,-2.1M230.4,135.9l-5.8,-4.0M230.0,138.0l-3.8,-2.6M229.6,140.0l-4.5,-3.1M229.1,142.0l-5.6,-3.9M228.7,144.0l-2.9,-2.0M228.3,146.0l-6.6,-4.6M227.8,148.0l-2.8,-1.9M227.4,150.0l-5.9,-4.1M227.1,152.0l-3.7,-2.6M226.8,154.0l-5.1,-3.5M226.5,156.0l-4.6,-3.2M226.3,158.0l-4.2,-2.9M226.0,160.0l-5.4,-3.8M225.7,162.0l-3.4,-2.3M225.4,164.0l-6.1,-4.3M225.3,166.0l-3.2,-2.3M225.3,168.0l-5.7,-4.0M225.2,170.0l-3.7,-2.6M225.1,172.0l-5.2,-3.6M225.1,174.0l-4.3,-3.0M225.0,176.0l-4.6,-3.2M225.4,178.0l-6.1,-4.3M225.8,180.0l-2.7,-1.9M226.2,182.0l-5.3,-3.7M226.6,184.0l-5.7,-3.9M227.0,186.0l-2.6,-1.8M227.6,188.0l-5.2,-3.6M228.2,190.0l-6.2,-4.3M228.8,192.0l-3.0,-2.1M229.4,194.0l-3.9,-2.7M230.0,196.0l-6.6,-4.6M231.6,204.0l-2.5,-1.7M231.7,206.0l-4.5,-3.1M231.8,208.0l-3.7,-2.6M231.9,210.0l-3.1,-2.2M232.0,212.0l-4.9,-3.4M232.1,214.0l-2.2,-1.5M232.2,216.0l-5.3,-3.7M232.3,218.0l-2.4,-1.6M232.4,220.0l-4.6,-3.2M232.3,222.0l-2.8,-2.0M232.1,224.0l-4.6,-3.2M232.0,226.0l-2.9,-2.0M231.8,228.0l-4.5,-3.2M231.7,230.0l-3.0,-2.1M231.6,232.0l-4.5,-3.1M231.4,234.0l-3.0,-2.1M231.3,236.0l-4.4,-3.1M231.1,238.0l-3.1,-2.1M231.0,240.0l-4.4,-3.0M230.6,242.0l-2.6,-1.8M230.3,244.0l-5.2,-3.6M229.9,246.0l-2.1,-1.5M229.6,248.0l-5.3,-3.7M229.2,250.0l-2.4,-1.7M228.8,252.0l-4.7,-3.2M228.5,254.0l-3.3,-2.3M228.1,256.0l-3.6,-2.5M227.8,258.0l-4.4,-3.1M227.4,260.0l-2.6,-1.8M227.1,262.0l-5.1,-3.5M226.8,264.0l-2.2,-1.6M226.6,266.0l-5.3,-3.7M226.3,268.0l-2.1,-1.5M226.0,270.0l-5.3,-3.7M225.8,272.0l-2.3,-1.6M225.5,274.0l-5.0,-3.4M225.2,276.0l-2.7,-1.9M225.3,278.0l-5.2,-3.6M225.4,280.0l-2.1,-1.5M225.5,282.0l-5.2,-3.6M225.7,284.0l-2.7,-1.9M225.8,286.0l-4.1,-2.8M225.9,288.0l-4.1,-2.9M226.0,290.0l-2.7,-1.9M226.0,292.0l-5.0,-3.5M226.0,294.0l-2.2,-1.6M226.0,296.0l-5.3,-3.7M226.0,298.0l-2.2,-1.5M226.0,300.0l-5.2,-3.6M226.0,302.0l-2.5,-1.7M226.0,304.0l-4.7,-3.3M226.0,306.0l-3.1,-2.2M225.7,308.0l-4.7,-3.3M225.3,310.0l-2.4,-1.7M225.0,312.0l-5.3,-3.7M224.7,314.0l-2.1,-1.5M224.4,316.0l-5.3,-3.7M224.1,318.0l-2.4,-1.7M223.7,320.0l-4.8,-3.3M223.4,322.0l-3.1,-2.2M223.1,324.0l-3.9,-2.7M222.7,326.0l-4.1,-2.8M222.4,328.0l-2.9,-2.0M222.1,330.0l-4.9,-3.4M221.7,332.0l-2.3,-1.6M221.4,334.0l-5.3,-3.7M221.1,336.0l-2.2,-1.5M220.7,338.0l-5.1,-3.6M199.0,212.0l-4.0,-2.8M198.9,214.0l-1.7,-1.2M198.7,216.0l-4.1,-2.8M198.6,218.0l-1.7,-1.2M198.4,220.0l-4.1,-2.8M198.3,222.0l-1.7,-1.2M198.2,224.0l-4.1,-2.8M198.0,226.0l-1.7,-1.2M197.9,228.0l-4.1,-2.8M197.7,230.0l-1.6,-1.1M197.6,232.0l-4.1,-2.8M197.4,234.0l-1.6,-1.1M197.3,236.0l-4.1,-2.8M197.1,238.0l-1.7,-1.1M197.0,240.0l-4.1,-2.8M196.8,242.0l-1.7,-1.2M196.6,244.0l-4.1,-2.8M196.5,246.0l-1.7,-1.2M196.3,248.0l-4.1,-2.8M196.2,250.0l-1.7,-1.2M196.0,252.0l-4.1,-2.8M195.8,254.0l-1.7,-1.2M195.7,256.0l-4.1,-2.8M195.5,258.0l-1.7,-1.2M195.4,260.0l-4.1,-2.8M195.2,262.0l-1.7,-1.2M195.1,264.0l-4.1,-2.8M194.9,266.0l-1.7,-1.2M194.8,268.0l-4.1,-2.8M194.6,270.0l-1.7,-1.2M194.6,272.0l-4.1,-2.8M194.6,274.0l-1.7,-1.1M194.5,276.0l-4.0,-2.8M194.5,278.0l-1.8,-1.3M194.5,280.0l-3.7,-2.6M194.4,282.0l-2.2,-1.5M194.4,284.0l-3.3,-2.3M194.4,286.0l-2.7,-1.9M194.5,288.0l-2.4,-1.7M194.7,290.0l-3.8,-2.6M194.8,292.0l-1.7,-1.2M194.9,294.0l-4.1,-2.8M195.1,296.0l-1.9,-1.4M195.2,298.0l-3.3,-2.3M195.3,300.0l-3.0,-2.1M195.5,302.0l-2.2,-1.5M195.6,304.0l-4.0,-2.8M195.5,306.0l-1.7,-1.2M195.4,308.0l-4.0,-2.8M195.3,310.0l-1.7,-1.2M195.2,312.0l-4.1,-2.8M195.0,314.0l-1.7,-1.1M194.9,316.0l-4.1,-2.8M194.8,318.0l-1.6,-1.1M194.7,320.0l-4.1,-2.8M194.6,322.0l-1.7,-1.1M194.5,324.0l-4.1,-2.8M194.3,326.0l-1.7,-1.2M194.2,328.0l-4.1,-2.8M194.1,330.0l-1.7,-1.2M194.0,332.0l-4.0,-2.8M193.8,334.0l-1.7,-1.2M193.7,336.0l-4.0,-2.8M162.0,118.4l-1.8,-1.2M160.0,118.8l-3.0,-2.1M158.0,119.3l-2.8,-1.9M156.0,119.7l-2.0,-1.4M154.0,120.1l-3.6,-2.5M152.0,120.6l-1.5,-1.0M150.0,121.0l-3.7,-2.5M148.0,121.0l-1.5,-1.1M146.0,121.1l-3.8,-2.6M144.0,121.1l-1.5,-1.1M142.0,121.2l-3.7,-2.6M140.0,121.2l-1.6,-1.1M138.0,120.9l-2.9,-2.0M136.0,120.6l-3.2,-2.2M134.0,120.2l-1.5,-1.1M132.0,119.9l-3.6,-2.5M130.0,119.6l-2.4,-1.7M128.0,118.6l-1.5,-1.1M126.0,117.6l-2.0,-1.4M124.0,116.6l-3.3,-2.3M122.0,115.6l-3.7,-2.6M120.0,116.0l-1.8,-1.2M118.0,116.5l-3.1,-2.1M116.0,116.9l-2.7,-1.9M114.0,117.3l-2.0,-1.4M112.0,117.8l-3.6,-2.5M110.0,118.2l-1.5,-1.0M108.0,118.2l-3.7,-2.6M106.0,118.2l-1.7,-1.2M104.0,118.2l-3.4,-2.4M102.0,118.2l-2.1,-1.5M100.0,118.2l-2.9,-2.0M98.0,117.7l-3.5,-2.4M96.0,117.2l-1.6,-1.1M94.0,116.8l-2.8,-2.0M92.0,116.3l-3.5,-2.5M90.0,115.8l-1.6,-1.1M87.8,115.1l-1.9,-1.3M85.5,114.4l-3.2,-2.2M83.2,113.7l-3.7,-2.6M319.0,113.0l-1.9,-1.3M316.8,113.7l-2.9,-2.0M314.5,114.4l-3.0,-2.1M312.2,115.1l-1.8,-1.3M310.0,115.8l-3.7,-2.6M308.0,116.3l-1.6,-1.1M306.0,116.8l-3.4,-2.4M304.0,117.2l-2.4,-1.7M302.0,117.7l-2.2,-1.5M300.0,118.2l-3.6,-2.5M298.0,118.2l-1.9,-1.3M296.0,118.2l-3.1,-2.2M294.0,118.2l-2.5,-1.7M292.0,118.2l-2.5,-1.8M290.0,118.2l-3.0,-2.1M288.0,117.8l-1.5,-1.1M286.0,117.3l-3.5,-2.4M284.0,116.9l-2.9,-2.0M282.0,116.5l-1.6,-1.1M280.0,116.0l-3.6,-2.5M278.0,115.6l-2.7,-1.9M276.0,116.6l-3.8,-2.6M274.0,117.6l-2.3,-1.6M272.0,118.6l-1.6,-1.1M270.0,119.6l-3.2,-2.3M268.0,119.9l-2.3,-1.6M266.0,120.2l-2.6,-1.8M264.0,120.6l-3.0,-2.1M262.0,120.9l-2.0,-1.4M260.0,121.2l-3.5,-2.4M258.0,121.2l-2.1,-1.4M256.0,121.1l-2.9,-2.0M254.0,121.1l-2.8,-1.9M252.0,121.0l-2.2,-1.5M250.0,121.0l-3.4,-2.4M248.0,120.6l-1.5,-1.1M246.0,120.1l-3.1,-2.1M244.0,119.7l-3.3,-2.3M242.0,119.3l-1.5,-1.0M240.0,118.8l-3.2,-2.2M170.0,125.0l0.5,1.5M172.0,126.1l0.5,1.5M174.0,127.3l0.7,2.3M176.0,128.4l1.0,3.2M178.3,129.0l1.0,3.2M180.7,129.6l0.6,2.1M183.0,130.2l0.4,1.4M185.3,130.2l1.0,3.1M187.7,130.2l0.8,2.4M190.0,130.2l0.5,1.6M192.7,129.7l1.1,3.4M195.3,129.1l0.4,1.4M230.0,125.0l0.9,2.7M228.0,126.1l0.5,1.5M226.0,127.3l0.6,1.9M224.0,128.4l1.0,3.2M221.7,129.0l0.5,1.7M219.3,129.6l0.9,3.0M217.0,130.2l0.6,2.0M214.7,130.2l1.1,3.4M212.3,130.2l0.5,1.5M210.0,130.2l0.8,2.7M207.3,129.7l1.0,3.3M204.7,129.1l1.1,3.3M191.6,79.4l0.9,3.4M193.3,80.5l0.8,3.0M195.0,81.6l0.4,1.6M196.7,81.9l0.8,3.2M198.3,82.1l0.5,1.7M200.0,82.4l0.8,3.0M201.7,82.1l0.4,1.4M203.3,81.9l0.9,3.3M205.0,81.6l0.6,2.2M206.7,80.5l0.4,1.4M188.6,56.0l2.3,0.8M188.6,57.6l1.2,0.4M188.5,59.2l1.7,0.6M188.5,60.8l1.9,0.6M188.4,62.4l1.1,0.4M188.4,64.0l2.3,0.8M188.8,65.6l1.0,0.3M189.2,67.2l2.1,0.7M189.6,68.8l1.3,0.4M190.0,70.4l1.8,0.6M210.6,178.0l-2.9,-0.6M210.1,180.4l-1.4,-0.3M209.6,182.8l-2.9,-0.6M209.0,185.2l-1.3,-0.3M208.5,187.6l-3.0,-0.7M208.0,190.0l-1.3,-0.3M207.0,192.2l-2.2,-0.5M206.0,194.4l-2.9,-0.7M205.0,196.6l-1.4,-0.3M204.0,198.8l-2.0,-0.5"/><use href="#vSil"/><use href="#vSil" transform="translate(400 0) scale(-1 1)"/><use href="#vDet"/><use href="#vDet" transform="translate(400 0) scale(-1 1)"/><path stroke-width=".55" d="M200,100 V127 M200,130.6 V165.2 M198.5,167.6 a1.6,1.6 0 1 0 3,0 M200,171.4 V187"/></svg>`;
function readout(key, alt) {
  const m = BMK[key], e = lastWith(key); if (!e) return `<div class="ro ${alt ? 'alt' : ''}" data-act="bodyEntry" role="button" tabindex="0"><span class="l">${m[1]}</span><span class="v">–</span><span class="d">没有读数</span></div>`;
  const p = lastWith(key, e.date), dlt = p ? bVal(m, e[key]) - bVal(m, p[key]) : null;
  return `<div class="ro ${alt ? 'alt' : ''}" data-act="bodyEntry" role="button" tabindex="0"><span class="l">${m[1]}</span><span class="v ${bFmt(m, e[key]).length > 4 ? 'long' : ''}">${bFmt(m, e[key])}</span><span class="u">${bU(m)}</span><span class="d">${dlt == null ? '首次读数' : `较上次 ${signed(dlt, m[3])}`}</span></div>`;
}
function varsBlock() { // 今天能控制的：只看做没做，不评好坏
  const t = dstr(), T = dayTotals(t), n = dayItems(t).length, tg = S.settings.targets, burn = burnOf(t), W = bodyList().filter(e => e.weight != null), tw = W.find(e => e.date === t);
  const cell = (on, name, val, sub, attrs) => `<button class="var ${on ? 'on' : ''}" ${attrs}><span class="lamp" aria-hidden="true"></span><span class="n">${name}</span><span class="v">${val}</span><span class="s">${sub}</span></button>`;
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13)), have = new Set(W.map(e => e.date)), cnt = days.filter(d => have.has(d)).length;
  let streak = 0; for (let d = have.has(t) ? t : addDays(t, -1); have.has(d); d = addDays(d, -1)) streak++;
  return `<section class="cy-panel"><div class="cy-h"><h2>今天能控制的</h2><span class="cy-mono">${dlabel(t)}</span></div>
    <div class="vars">
      ${cell(!!tw, '上秤', tw ? bFmt(BMK.weight, tw.weight) : '未称', tw ? bUnit() : '点这里录入', 'data-act="bodyEntry"')}
      ${cell(n > 0, '吃进去的', n ? kc(T.kcal) : '未记', n ? (tg.kcal ? `/ ${kc(tg.kcal)} 千卡` : '千卡') : '去记一笔', 'data-act="tab" data-tab="today"')}
      ${cell(T.protein > 0, '蛋白质', n ? g1(T.protein) : '–', tg.protein ? `/ ${g1(tg.protein)} g` : 'g', 'data-act="tab" data-tab="today"')}
      ${cell(burn != null, '消耗掉的', burn != null ? kc(burn) : '没数据', burn != null ? '千卡' : '点这里填', 'data-act="bodyBurn"')}
    </div>
    <div class="strip" role="img" aria-label="最近 14 天里有 ${cnt} 天上秤">${days.map(d => `<i class="${have.has(d) ? 'on' : ''} ${d === t ? 'today' : ''}"></i>`).join('')}</div>
    <div class="cy-dim">最近 14 天上秤 ${cnt} 天${streak > 1 ? `，连续 ${streak} 天` : ''}。最右一格是今天。</div></section>`;
}
function capitalBlock() { // 本钱：体重拆成去脂体重和脂肪，看减掉的是哪一部分
  const L = bodyList().filter(e => e.weight != null && e.bodyFat != null), head = `<div class="cy-h"><h2>本钱</h2><span class="cy-mono">体重 = 去脂体重 + 脂肪</span></div>`;
  if (!L.length) return `<section class="cy-panel">${head}<p class="cy-dim">有了体重和体脂率，这里会把体重拆开，看减掉的是脂肪还是肌肉。</p></section>`;
  const at = d => { const w = avgWin('weight', d), f = avgWin('bodyFat', d); return w != null && f != null ? { w, fat: w * f / 100, lean: w * (1 - f / 100) } : null; };
  const last = L[L.length - 1], gs = S.settings.goals?.weight?.startDate, first = (L.find(e => gs && e.date >= gs) || L[0]).date, now = at(last.date), u = bUnit(), o = v => wOut(v).toFixed(1);
  const base = dayDiff(first, last.date) >= 13 ? at(addDays(first, 6)) : null;
  let delta = `<p class="cy-dim">记满两周后，这里会显示脂肪和去脂体重各变了多少。</p>`;
  if (base) {
    const dW = now.w - base.w, dF = now.fat - base.fat, dL = now.lean - base.lean, share = dW < -0.3 ? Math.round(clamp01(dF / dW) * 100) : null;
    delta = `<div class="cmp-diff"><div><b>${signed(wOut(dW))}</b><span>体重 ${u}</span></div><div><b>${signed(wOut(dF))}</b><span>脂肪 ${u}</span></div><div><b>${signed(wOut(dL))}</b><span>去脂体重 ${u}</span></div></div>
      <div class="g-st">自 ${md(first)} 以来${share != null ? `，减掉的 ${Math.abs(wOut(dW)).toFixed(1)} ${u} 里约 ${share}% 是脂肪。` : '的变化。'}</div>`;
  }
  const lp = now.lean / now.w * 100;
  return `<section class="cy-panel">${head}
    <div class="cap-bar" role="img" aria-label="去脂体重 ${o(now.lean)} ${u}，脂肪 ${o(now.fat)} ${u}"><span class="lean" style="flex:${lp.toFixed(1)}"></span><span class="fat" style="flex:${(100 - lp).toFixed(1)}"></span></div>
    <div class="cap-k"><span><i class="lean"></i>去脂体重 <b>${o(now.lean)}</b> ${u}　${lp.toFixed(1)}%</span><span><i class="fat"></i>脂肪 <b>${o(now.fat)}</b> ${u}　${(100 - lp).toFixed(1)}%</span></div>
    ${delta}<p class="cy-dim" style="margin:8px 0 0">体脂秤靠电流估算，单次读数会飘，这里用的都是七天均值。</p></section>`;
}
function viewBody() {
  const L = bodyList(), last = L[L.length - 1], g = S.settings.goals || {}, hasGoal = goalInfo('weight') || goalInfo('bodyFat');
  const src = { shortcut: 'Apple 健康', manual: '手动录入' }, stale = last ? dayDiff(last.date, dstr()) : null;
  const more = BM.filter(m => !['weight', 'bodyFat'].includes(m[0])).map(m => { const e = lastWith(m[0]); return `<div><span class="l">${m[1]}</span><span class="v">${e ? bFmt(m, e[m[0]]) : '–'}</span><span class="u">${e ? bU(m) : ''}</span></div>`; }).join('');
  const fw = lastWith('bodyFat'), fat = fw && fw.weight != null ? `<div><span class="l">脂肪重量</span><span class="v">${wOut(fw.weight * fw.bodyFat / 100).toFixed(1)}</span><span class="u">${bUnit()}</span></div>` : `<div><span class="l">脂肪重量</span><span class="v">–</span></div>`;
  return `<div class="cy">
    <div class="cy-top"><span class="cy-mono">最近读数　${last ? `${last.date} ${src[last.source] || (String(last.source || '').startsWith('ai') ? 'AI 读截图' : '')}` : '等待第一次读数'}</span>${stale > 0 ? `<b>${stale} 天前</b>` : last ? '<b>今天</b>' : ''}</div>
    <div class="cy-band" aria-hidden="true"><i></i><i></i><i></i></div>
    <h2 class="cy-mani">AI 时代，身体是你唯一能控制的变量和本钱。</h2>
    <section class="cy-scan"><div class="cy-fig">${FIG}</div><div class="cy-col">${readout('weight')}${readout('bodyFat')}${readout('muscle', true)}${readout('visceral', true)}</div></section>
    <div class="cy-doc"><span class="w">医嘱</span><p>${esc(docLine())}</p></div>
    <div class="cy-acts"><button class="btn pri" data-act="bodyEntry">录入读数</button><label class="btn">传体脂秤截图<input type="file" accept="image/*" data-in="shot" hidden></label></div>
    ${S.bodyInboxN ? `<div class="cy-inbox">${S.bodyInboxN} 张截图在仓库里等 AI 读取。对任意 AI 说“按 AGENTS.md 读体脂秤截图”。</div>` : ''}
    ${varsBlock()}
    <section class="cy-panel"><div class="cy-h"><h2>目标</h2><button class="link" data-act="bodyGoals">${hasGoal ? '改目标' : '设目标'}</button></div>
      ${hasGoal ? goalBlock('weight') + goalBlock('bodyFat') : `<p class="cy-dim">定一个体重或体脂率的目标和日期，这里会显示走了多少、比计划快还是慢。</p>`}</section>
    ${capitalBlock()}
    <section class="cy-panel"><div class="cy-h"><h2>变化</h2><div class="chips" style="margin:0">${[[30, '30 天'], [90, '90 天'], [0, '全部']].map(([n, t]) => `<button class="chip ${(ui.bRange ?? 30) === n ? 'on' : ''}" style="min-height:32px;padding:0 10px;font-size:12px" data-act="bRange" data-n="${n}">${t}</button>`).join('')}</div></div>
      <div class="cy-sub"><i style="background:var(--c)"></i>体重（${bUnit()}）</div>
      <div class="cy-legend"><span><i style="border-top:1.2px solid var(--c);opacity:.7"></i>每次读数</span><span><i style="border-top:3px solid var(--c)"></i>七天均值</span>${g.weight?.target != null ? '<span><i style="border-top:2px dashed var(--ink2)"></i>目标</span>' : ''}</div>
      ${bodyChart('weight', 'var(--c)')}
      <div class="cy-sub"><i style="background:var(--f)"></i>体脂率（%）</div>
      ${g.bodyFat?.target != null ? '<div class="cy-legend"><span><i style="border-top:2px dashed var(--ink2)"></i>目标</span></div>' : ''}
      ${bodyChart('bodyFat', 'var(--f)')}</section>
    <section class="cy-panel"><div class="cy-h"><h2>全部读数</h2><span class="cy-mono">各项取最近一次</span></div><div class="cy-grid">${fat}${more}</div>
      <div class="cy-row"><span class="cy-dim">单位</span><div class="chips" style="margin:0">${['kg', 'lb'].map(x => `<button class="chip ${bUnit() === x ? 'on' : ''}" style="min-height:32px;padding:0 12px;font-size:12px" data-act="bUnit" data-u="${x}">${x}</button>`).join('')}</div></div></section>
    ${photoBlock()}
  </div>`;
}
VIEWS.body = viewBody;
function afterRender() {
  document.body.classList.toggle('cy-on', ui.tab === 'body');
  for (const img of document.querySelectorAll('img[data-ph]')) phGet(img.dataset.ph).then(v => { if (v) img.src = v; }).catch(() => { });
}

/* ---------- 抽屉 ---------- */
function sheetBody(date) {
  const d = date || dstr(), e = S.body.find(x => x.date === d && !x.del) || {};
  const f = m => `<div><label class="f" for="b_${m[0]}">${m[1]}${bU(m) ? ' ' + bU(m) : ''}</label><input class="inp" id="b_${m[0]}" inputmode="decimal" value="${e[m[0]] != null ? trim(bVal(m, e[m[0]])) : ''}"></div>`;
  openSheet(`${shHead('录入读数')}
    <label class="f" for="b_date">日期</label><input class="inp" type="date" id="b_date" data-in="bDate" value="${d}" max="${dstr()}">
    <div class="grid2">${BM.slice(0, 2).map(f).join('')}</div>
    <div class="sec">秤上的其他项（有就填）</div><div class="grid2">${BM.slice(2).map(f).join('')}</div>
    <p></p><button class="btn pri wide" data-act="saveBody">保存</button>
    ${e.date ? `<div class="center"><button class="link" data-act="delBody">删掉这天的读数</button></div>` : ''}`);
}
function sheetGoals() {
  const g = S.settings.goals || {}, part = key => {
    const m = BMK[key], x = g[key] || {}, last = lastWith(key), v = k => x[k] != null ? trim(bVal(m, x[k])) : '';
    return `<div class="sec">${m[1]}（${bU(m)}）</div><div class="grid2">
      <div><label class="f" for="g_${key}_start">起点</label><input class="inp" id="g_${key}_start" inputmode="decimal" value="${v('start') || (last ? trim(bVal(m, last[key])) : '')}"></div>
      <div><label class="f" for="g_${key}_startDate">起点日期</label><input class="inp" type="date" id="g_${key}_startDate" value="${x.startDate || (last ? last.date : dstr())}"></div>
      <div><label class="f" for="g_${key}_target">目标</label><input class="inp" id="g_${key}_target" inputmode="decimal" value="${v('target')}" placeholder="不设就留空"></div>
      <div><label class="f" for="g_${key}_date">目标日期</label><input class="inp" type="date" id="g_${key}_date" value="${x.date || ''}"></div></div>`;
  };
  openSheet(`${shHead('目标')}<p class="sub">数字和日期由你定。只想设一项，另一项的目标留空。</p>${part('weight')}${part('bodyFat')}<p></p><button class="btn pri wide" data-act="saveGoals">保存</button>`);
}
function sheetPhoto() {
  openSheet(`${shHead('加一张对比照')}<p class="sub">每次用同样的光线、姿势和距离，对比才准。同一天再加一张会替换掉原来的。</p>
    <label class="f" for="ph_date">这张是哪天拍的</label><input class="inp" type="date" id="ph_date" value="${dstr()}" max="${dstr()}">
    <p></p><label class="btn pri wide">拍照或从相册选<input type="file" accept="image/*" data-in="phFile" hidden></label>`);
}

/* ---------- 动作 ---------- */
Object.assign(ACT, {
  bodyEntry() { sheetBody(); },
  bodyBurn() { ui.tab = 'today'; ui.date = dstr(); render(); window.scrollTo(0, 0); sheetHealth(); },
  saveBody() {
    const d = $('#b_date').value; if (!/^\d{4}-\d\d-\d\d$/.test(d)) return toast('选一下日期');
    const f = {}; for (const m of BM) { const v = num($('#b_' + m[0]).value); f[m[0]] = v == null ? null : r2(m[4] ? wIn(v) : v); }
    if (Object.values(f).every(v => v == null)) return toast('至少填一项');
    for (const k of Object.keys(f)) if (f[k] == null) delete f[k];
    const e = S.body.find(x => x.date === d); if (e) for (const m of BM) if (!(m[0] in f)) delete e[m[0]];
    upsertBody(d, f, 'manual'); closeSheet(); render(); toast('记下了');
  },
  delBody() { const e = S.body.find(x => x.date === $('#b_date').value); if (e) { e.del = true; e.updated = nowISO(); markDirty(P.body); } closeSheet(); render(); toast('删掉了'); },
  bodyGoals: sheetGoals,
  saveGoals() {
    const out = {};
    for (const key of ['weight', 'bodyFat']) {
      const m = BMK[key], n = k => { const v = num($(`#g_${key}_${k}`).value); return v == null ? null : r2(m[4] ? wIn(v) : v); }, target = n('target');
      if (target == null) { out[key] = null; continue; }
      const start = n('start'), startDate = $(`#g_${key}_startDate`).value, date = $(`#g_${key}_date`).value;
      if (start == null || !startDate || !date) return toast(`${m[1]}：起点、起点日期、目标日期都要填`);
      if (date <= startDate) return toast(`${m[1]}：目标日期要晚于起点日期`);
      out[key] = { start, startDate, target, date };
    }
    S.settings.goals = out; S.settings.updated = nowISO(); markDirty(P.settings); closeSheet(); render(); toast('目标存好了');
  },
  bRange(el) { ui.bRange = +el.dataset.n; render(); },
  bSel(el) { ui.bSel = el.dataset.d; render(); },
  bUnit(el) { S.settings.unit = el.dataset.u; S.settings.updated = nowISO(); markDirty(P.settings); render(); },
  phAdd: sheetPhoto,
  phMode(el) { ui.phMode = el.dataset.m; render(); },
  async phDel(el) {
    const d = el.dataset.d; if (ui.phDelArm !== d) { ui.phDelArm = d; render(); return; }
    ui.phDelArm = null; await phDel(d); render(); toast('删掉了');
  },
});
document.addEventListener('input', e => {
  const el = e.target, k = el.dataset.in;
  if (k === 'cmp') { const v = +el.value; $('#cmpA').style.clipPath = `inset(0 ${100 - v}% 0 0)`; $('#cmpBar').style.left = v + '%'; }
  else if (k === 'bDate' && /^\d{4}-\d\d-\d\d$/.test(el.value)) sheetBody(el.value);
});
document.addEventListener('change', async e => {
  const el = e.target, k = el.dataset.in;
  if (k === 'phA' || k === 'phB') { ui[k] = el.value; ui.phDelArm = null; render(); }
  else if (k === 'shot' && el.files[0]) { const f = el.files[0]; el.value = ''; uploadShot(f); }
  else if (k === 'phFile' && el.files[0]) {
    const d = $('#ph_date').value || dstr();
    try { await phPut(d, await shrinkImg(el.files[0], 1400, 0.82)); navigator.storage?.persist?.().catch(() => { }); ui.phB = d; closeSheet(); render(); toast('照片存在本机了'); }
    catch { toast('照片读不出来，换一张试试'); }
  }
});
phRefresh().then(() => { afterRender(); if (ui.tab === 'body') render(); });
