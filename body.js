'use strict';
/* 身体页：读数、目标进度、趋势、照片对比。依赖 app.js 里的 S、ui、ACT、VIEWS 等。
   数据：body.json 的 entries（体重等一律存公斤）；照片存在浏览器 IndexedDB，连了私有仓库时同步到 body/photos/。 */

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
  if (tgt != null) s += `<line x1="${Lm}" x2="${W - R}" y1="${y(tgt)}" y2="${y(tgt)}" stroke="var(--s3)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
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
const phPath = d => `body/photos/${d}.jpg`;
async function syncPhotos(list) { // 只往确认是私有的仓库传
  if (S.local.gh.private !== true) return;
  await phRefresh();
  const remote = new Map(list.filter(f => /^\d{4}-\d\d-\d\d\.jpg$/.test(f.name)).map(f => [f.name.slice(0, 10), f]));
  for (const d of S.photoDel || []) { const f = remote.get(d); if (f) { await ghReq('DELETE', f.path, { message: `app: 删除照片 ${d}`, sha: f.sha }); remote.delete(d); } }
  S.photoDel = [];
  for (const [d, f] of remote) if (!PH.dates.includes(d)) { const j = await ghReq('GET', f.path); if (j?.content) await phPut(d, 'data:image/jpeg;base64,' + j.content.replace(/\s/g, '')); }
  for (const d of PH.dates) if (!remote.has(d) || S.photoDirty?.[d]) { const data = await phGet(d); if (data) await ghPut(phPath(d), data.split(',')[1], remote.get(d)?.sha, `app: 对比照 ${d}`); delete S.photoDirty[d]; }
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
  const where = ghOn() && S.local.gh.private === true ? '照片存在这台手机和你的私有仓库里。' : '照片只存在这台手机的浏览器里。';
  return `<section class="cy-panel"><div class="cy-h"><h2>照片对比</h2><button class="link" data-act="phAdd">加一张</button></div>${inner}<p class="cy-dim" style="margin:8px 0 0">${where}</p></section>`;
}

/* ---------- 页面 ---------- */
const FIG = `<svg viewBox="0 0 200 300" fill="rgba(25,230,255,.07)" stroke="#19e6ff" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
  <g fill="none" stroke-width="1"><circle class="spin" cx="100" cy="150" r="96" stroke-dasharray="3 9" opacity=".5"/><circle cx="100" cy="150" r="80" stroke-width=".6" opacity=".3"/><path d="M100 44v12M100 244v12M0 150h12M188 150h12" opacity=".7"/></g>
  <ellipse cx="100" cy="30" rx="15" ry="18"/><path d="M93 47h14v9H93z"/>
  <path d="M66 58h68l10 14-9 40-7 40H72l-7-40-9-40z"/><path d="M72 152h56l5 20-33 9-33-9z"/>
  <path d="M56 72l-12 46-5 52h9l8-50 9-34z"/><path d="M144 72l12 46 5 52h-9l-8-50-9-34z"/>
  <path d="M68 174l31 8-5 56-3 54H77l-2-54z"/><path d="M132 174l-31 8 5 56 3 54h14l2-54z"/>
  <g stroke-width=".8" opacity=".75" fill="none"><path d="M60 80h80M62 96h76M65 112h70M68 128h64M71 144h58M100 58v124M80 196h14M106 196h14M79 222h13M108 222h13M79 252h12M109 252h12"/></g>
  <g fill="#19e6ff" stroke="none"><circle cx="63" cy="64" r="3"/><circle cx="137" cy="64" r="3"/><circle cx="44" cy="118" r="2.6"/><circle cx="156" cy="118" r="2.6"/><circle cx="76" cy="172" r="3"/><circle cx="124" cy="172" r="3"/><circle cx="93" cy="238" r="2.6"/><circle cx="107" cy="238" r="2.6"/></g>
  <g stroke="#ff2a6d" stroke-width="1.2" fill="none"><circle cx="100" cy="118" r="11"/><path d="M100 102v8M100 126v8M84 118h8M108 118h8"/></g></svg>`;
function readout(key, alt) {
  const m = BMK[key], e = lastWith(key); if (!e) return `<div class="ro ${alt ? 'alt' : ''}" data-act="bodyEntry" role="button" tabindex="0"><span class="l">${m[1]}<i></i></span><span class="v">–</span><span class="d">没有读数</span></div>`;
  const p = lastWith(key, e.date), dlt = p ? bVal(m, e[key]) - bVal(m, p[key]) : null;
  return `<div class="ro ${alt ? 'alt' : ''}" data-act="bodyEntry" role="button" tabindex="0"><span class="l">${m[1]}<i></i></span><span class="v ${bFmt(m, e[key]).length > 4 ? 'long' : ''}">${bFmt(m, e[key])}</span><span class="u">${bU(m)}</span><span class="d">${dlt == null ? '首次读数' : `较上次 ${signed(dlt, m[3])}`}</span></div>`;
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
    <div class="cy-top"><span class="cy-mono">体征扫描 // ${last ? `${last.date} ${src[last.source] || (String(last.source || '').startsWith('ai') ? 'AI 读截图' : '')}` : '等待第一次读数'}</span>${stale > 0 ? `<b>${stale} 天前</b>` : last ? '<b>今天</b>' : ''}</div>
    <div class="cy-mani"><i aria-hidden="true"></i><p>AI 时代，身体是你唯一能控制的变量和本钱。</p></div>
    <div class="cy-hero"><span class="cn tl"></span><span class="cn tr"></span><span class="cn bl"></span><span class="cn br"></span>
      <section class="cy-scan"><div class="cy-col">${readout('weight')}${readout('muscle', true)}</div><div class="cy-fig">${FIG}</div><div class="cy-col r">${readout('bodyFat')}${readout('visceral', true)}</div></section></div>
    <div class="cy-doc"><span class="w">医嘱</span><p>${esc(docLine())}</p></div>
    <div class="cy-acts"><button class="cy-btn pri" data-act="bodyEntry">录入读数</button><label class="cy-btn">传体脂秤截图<input type="file" accept="image/*" data-in="shot" hidden></label></div>
    ${S.bodyInboxN ? `<div class="cy-inbox">${S.bodyInboxN} 张截图在仓库里等 AI 读取。对任意 AI 说“按 AGENTS.md 读体脂秤截图”。</div>` : ''}
    ${varsBlock()}
    <section class="cy-panel"><div class="cy-h"><h2>目标</h2><button class="link" data-act="bodyGoals">${hasGoal ? '改目标' : '设目标'}</button></div>
      ${hasGoal ? goalBlock('weight') + goalBlock('bodyFat') : `<p class="cy-dim">定一个体重或体脂率的目标和日期，这里会显示走了多少、比计划快还是慢。</p>`}</section>
    ${capitalBlock()}
    <section class="cy-panel"><div class="cy-h"><h2>变化</h2><div class="chips" style="margin:0">${[[30, '30 天'], [90, '90 天'], [0, '全部']].map(([n, t]) => `<button class="chip ${(ui.bRange ?? 30) === n ? 'on' : ''}" style="min-height:32px;padding:0 10px;font-size:12px" data-act="bRange" data-n="${n}">${t}</button>`).join('')}</div></div>
      <div class="cy-sub"><i style="background:var(--s1)"></i>体重（${bUnit()}）</div>
      <div class="cy-legend"><span><i style="border-top:1.2px solid var(--s1);opacity:.7"></i>每次读数</span><span><i style="border-top:3px solid var(--s1)"></i>七天均值</span>${g.weight?.target != null ? '<span><i style="border-top:2px dashed var(--s3)"></i>目标</span>' : ''}</div>
      ${bodyChart('weight', 'var(--s1)')}
      <div class="cy-sub"><i style="background:var(--s2)"></i>体脂率（%）</div>
      ${g.bodyFat?.target != null ? '<div class="cy-legend"><span><i style="border-top:2px dashed var(--s3)"></i>目标</span></div>' : ''}
      ${bodyChart('bodyFat', 'var(--s2)')}</section>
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
    ui.phDelArm = null; await phDel(d); (S.photoDel ||= []).push(d); delete S.photoDirty[d]; save(); scheduleSync(); render(); toast('删掉了');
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
    try { await phPut(d, await shrinkImg(el.files[0], 1400, 0.82)); (S.photoDirty ||= {})[d] = true; save(); scheduleSync(); ui.phB = d; closeSheet(); render(); toast('照片存好了'); }
    catch { toast('照片读不出来，换一张试试'); }
  }
});
phRefresh().then(() => { afterRender(); if (ui.tab === 'body') render(); });
