'use strict';
/* 外观：主题切换、背景图案、面板透明度。这几项设置只存在这台设备上（localStorage）。 */
const FX = (() => {
  const THEMES = [['auto', '跟随系统'], ['manual', '制图手册'], ['lunar', '月面图'], ['pluto', '冥王星'], ['sun', '太阳'], ['saturn', '土星'], ['signal', '信号橙'], ['mars', '火星'], ['kosmos', '宇宙海报'], ['earth', '地球'], ['neptune', '海王星'], ['andromeda', '仙女座'], ['blueprint', '蓝图'], ['googie', '原子时代'], ['paperback', '平装封面'], ['braun', '铝壳'], ['graph', '方格纸'], ['console', '控制台'], ['amber', '琥珀屏'], ['phosphor', '绿荧屏'], ['blackhole', '黑洞']];
  const PAT = { 'manual': 'crosses', 'lunar': 'contour', 'pluto': 'stars', 'sun': 'rings', 'saturn': 'waves', 'signal': 'ticks', 'mars': 'contour', 'kosmos': 'diagonal', 'earth': 'waves', 'neptune': 'hex', 'andromeda': 'stars', 'blueprint': 'blueprint', 'googie': 'orbits', 'paperback': 'iso', 'braun': 'dots', 'graph': 'grid', 'console': 'radar', 'amber': 'scanlines', 'phosphor': 'dots', 'blackhole': 'rings' }, AUTO_L = 'manual', AUTO_D = 'console'; // 由主题表生成
  const SW = { 'manual': ['#f4f1e8', '#1a1a1a'], 'lunar': ['#d4d5d6', '#16191d'], 'pluto': ['#cfd6ea', '#141a2e'], 'sun': ['#f4c430', '#1c1404'], 'saturn': ['#f0a35e', '#23140a'], 'signal': ['#f26a21', '#160a03'], 'mars': ['#b8452e', '#fff6f1'], 'kosmos': ['#c8102e', '#ffffff'], 'earth': ['#2a9d8f', '#04201c'], 'neptune': ['#2f6fd0', '#ffffff'], 'andromeda': ['#6f55cf', '#ffffff'], 'blueprint': ['#1d4f91', '#f4f8ff'], 'googie': ['#8fd8cf', '#062a27'], 'paperback': ['#c23a86', '#ffffff'], 'braun': ['#b4b8ba', '#111314'], 'graph': ['#d3ecdf', '#0c2419'], 'console': ['#13213a', '#e6edf5'], 'amber': ['#1f1206', '#ffb347'], 'phosphor': ['#04261a', '#7dffa8'], 'blackhole': ['#000000', '#f2f2f2'] }; // 主题色 / 字色
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const st = { theme: get('kcal.theme', 'auto'), topo: Math.max(0, Math.min(100, +get('kcal.topo', '35') || 0)), scale: Math.max(.1, Math.min(1, +get('kcal.pscale', '0.2') || .2)), glass: Math.max(0, Math.min(80, +(get('kcal.glass', '25') ?? 25) || 0)), pattern: get('kcal.pattern', 'auto') };
  const PATS = [['auto', '跟随颜色'], ['contour', '等高线'], ['grid', '方格'], ['dots', '点阵'], ['crosses', '十字标'], ['ticks', '角标'], ['diagonal', '斜线'], ['scanlines', '扫描线'], ['iso', '等轴网格'], ['hex', '蜂窝'], ['waves', '波纹'], ['rings', '同心环'], ['radar', '雷达'], ['orbits', '轨道'], ['stars', '星图'], ['blueprint', '制图']];
  if (!PATS.some(p => p[0] === st.pattern)) st.pattern = 'auto';
  const OLD = { paper: 'manual', deep: 'console' }; // 旧版本的主题名
  if (OLD[st.theme]) { st.theme = OLD[st.theme]; put('kcal.theme', st.theme); }
  if (!THEMES.some(t => t[0] === st.theme)) st.theme = 'auto';
  const mq = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement;
  function applyTheme(anim) {
    if (anim) { root.classList.add('theming'); setTimeout(() => root.classList.remove('theming'), 450); }
    root.dataset.theme = st.theme === 'auto' ? (mq.matches ? AUTO_D : AUTO_L) : st.theme;
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.removeAttribute('media'); m.content = bg; });
  }
  mq.addEventListener?.('change', () => { applyTheme(true); applyTopo(); });
  /* ---------- 背景图案 ----------
     每种图案都是一块可以无缝平铺的小图，单位是屏幕像素。m 是缩放（1 = 默认大小，也就是旧版的 0.2 倍）。
     太细的图案（点阵、扫描线这类）有个下限，再小就糊成一片了。 */
  const P = (d, w = .7, x = '') => `<path fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" ${x} d="${d}"/>`;
  const n1 = v => +v.toFixed(1), rnd = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const ring = (cx, cy, r) => `M${n1(cx + r)} ${n1(cy)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0`;
  function contourTile(m) { // 周期性的起伏函数 + marching squares，上下左右都接得上
    const lam = 46 * m, T = Math.round(Math.min(900, Math.max(330, lam * 8))), R = rnd(11), base = T / lam, modes = [];
    for (let i = 0; i < 7; i++) { const a = R() * 6.283, f = base * (.55 + R() * 1.1); let mx = Math.round(f * Math.cos(a)), my = Math.round(f * Math.sin(a)); if (!mx && !my) mx = 1; modes.push([mx, my, R() * 6.283, 1 / Math.hypot(mx, my)]); }
    const n = Math.round(T / Math.max(3.2, lam / 7)), cs = T / n, g = new Float32Array((n + 1) * (n + 1)); let lo = 1e9, hi = -1e9;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { let v = 0; for (const [mx, my, ph, am] of modes) v += am * Math.sin(6.2832 * (mx * (i % n) + my * (j % n)) / n + ph); g[j * (n + 1) + i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const LV = 8, out = ['', ''], mids = [];
    for (let k = 0; k < LV; k++) {
      const lv = lo + (k + .5) * (hi - lo) / LV, idx = k % 3 === 1; let d = '';
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = g[j * (n + 1) + i], b = g[j * (n + 1) + i + 1], c = g[(j + 1) * (n + 1) + i + 1], e = g[(j + 1) * (n + 1) + i], id = (a > lv) | (b > lv) << 1 | (c > lv) << 2 | (e > lv) << 3;
        if (!id || id === 15) continue;
        const x = i * cs, y = j * cs, tp = [x + cs * (lv - a) / (b - a), y], rt = [x + cs, y + cs * (lv - b) / (c - b)], bt = [x + cs * (lv - e) / (c - e), y + cs], lf = [x, y + cs * (lv - a) / (e - a)];
        const L = (p, q) => { d += `M${n1(p[0])} ${n1(p[1])}L${n1(q[0])} ${n1(q[1])}`; if (idx) mids.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, k]); };
        switch (id) { case 1: case 14: L(lf, tp); break; case 2: case 13: L(tp, rt); break; case 3: case 12: L(lf, rt); break; case 4: case 11: L(rt, bt); break; case 6: case 9: L(tp, bt); break; case 7: case 8: L(lf, bt); break; case 5: L(lf, tp); L(rt, bt); break; default: L(tp, rt); L(lf, bt); }
      }
      out[idx ? 1 : 0] += d;
    }
    const lab = []; let tx = ''; // 高度数字：只放在加粗的那几条线上，彼此隔开，不贴着小图的边
    for (let t = 0; t < 400 && lab.length < 5; t++) { const q = mids[Math.floor(R() * mids.length)]; if (!q || q[0] < 16 || q[0] > T - 16 || q[1] < 8 || q[1] > T - 8 || lab.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < T / 3.2)) continue; lab.push(q); tx += `<text x="${n1(q[0])}" y="${n1(q[1])}">${1200 + q[2] * 40}</text>`; }
    return { w: T, h: T, body: P(out[0], .6) + P(out[1], 1.1) + tx };
  }
  const PATTERNS = {
    contour: contourTile,
    grid(m) { const a = Math.max(5, 8 * m), T = a * 5; let d = ''; for (let i = 1; i < 5; i++) d += `M${n1(i * a)} 0V${T}M0 ${n1(i * a)}H${T}`; return { w: T, h: T, body: P(d, .5, 'opacity=".55"') + P(`M.5 0V${T}M0 .5H${T}`, 1) }; },
    blueprint(m) {
      const a = Math.max(5, 7 * m), T = a * 30; let d = '', D = ''; for (let i = 1; i < 30; i++) (i % 5 ? d += `M${n1(i * a)} 0V${T}M0 ${n1(i * a)}H${T}` : D += `M${n1(i * a)} 0V${T}M0 ${n1(i * a)}H${T}`);
      return { w: T, h: T, body: P(d, .4, 'opacity=".5"') + P(D + `M.5 0V${T}M0 .5H${T}`, .7) + P(ring(18 * a, 12 * a, 7 * a) + ring(18 * a, 12 * a, 3.5 * a), 1.1) + P(`M${9 * a} ${12 * a}H${27 * a}M${18 * a} ${3 * a}V${21 * a}`, .8, 'stroke-dasharray="9 3 2 3"') + P(`M${5 * a} ${25 * a}H${17 * a}M${5 * a} ${24.3 * a}v${1.4 * a}M${17 * a} ${24.3 * a}v${1.4 * a}M${21 * a} ${23 * a}h${6 * a}v${4 * a}h${-6 * a}zM${21 * a} ${27 * a}l${6 * a} ${-4 * a}`, 1) + `<text x="${11 * a}" y="${24 * a}">${Math.round(12 * a)}</text>` };
    },
    dots(m) { const a = Math.max(6, 8 * m); return { w: a, h: a, body: `<circle cx="${a / 2}" cy="${a / 2}" r="${n1(Math.max(.7, .75 * Math.sqrt(m)))}" fill="currentColor"/>` }; },
    crosses(m) { const a = Math.max(16, 24 * m), k = Math.max(2.5, 3 * m), c = a / 2; return { w: a, h: a, body: P(`M${c} ${c - k}v${2 * k}M${c - k} ${c}h${2 * k}`, .8) }; },
    ticks(m) { const a = Math.max(22, 32 * m), c = n1(a * .16), k = n1(a * .07), h = a / 2, e = a - .5; return { w: a, h: a, body: P(`M.5 ${c}V.5H${c}M${a - c} .5H${e}V${c}M${e} ${a - c}V${e}H${a - c}M${c} ${e}H.5V${a - c}`, .8) + P(`M${h} ${h - k}v${2 * k}M${h - k} ${h}h${2 * k}`, .6) }; },
    scanlines(m) { const a = Math.max(3, Math.round(3 * m)); return { w: 8, h: a, body: `<rect width="8" height="1" fill="currentColor" opacity=".7"/>` }; },
    diagonal(m) { const a = Math.max(6, 8 * m); return { w: a, h: a, body: P(`M0 ${a}L${a} 0M-1 1L1 -1M${a - 1} ${a + 1}L${a + 1} ${a - 1}`, .7) }; },
    iso(m) { const a = Math.max(10, 14 * m), h = n1(a * 1.7321); return { w: a, h, body: P(`M0 0H${a}M0 ${h / 2}H${a}M0 ${h}H${a}M0 0L${a} ${h}M${a} 0L0 ${h}`, .5) }; },
    hex(m) { const a = Math.max(7, 9 * m), w = n1(a * 1.7321); return { w, h: 3 * a, body: P(`M${w / 2} 0L${w} ${a / 2}V${1.5 * a}L${w / 2} ${2 * a}L0 ${1.5 * a}V${a / 2}zM${w / 2} ${2 * a}V${3 * a}`, .6) }; },
    waves(m) { const w = Math.max(24, 40 * m), h = Math.max(9, 12 * m); return { w, h, body: P(`M0 ${h / 2}q${w / 4} ${n1(-h * .45)} ${w / 2} 0t${w / 2} 0`, .7) }; },
    rings(m) { const T = Math.max(90, 150 * m), s = T / 18, c = T / 2; let d = '', D = ''; for (let k = 1; k <= 8; k++) (k % 4 ? d += ring(c, c, s * k) : D += ring(c, c, s * k)); for (const [x, y] of [[0, 0], [T, 0], [0, T], [T, T]]) for (let k = 1; k <= 4; k++) (k % 4 ? d += ring(x, y, s * k) : D += ring(x, y, s * k)); return { w: T, h: T, body: P(d, .6) + P(D, 1.5) }; },
    radar(m) { const T = Math.max(120, 200 * m), c = T / 2, s = T * .09; let d = '', sp = ''; for (let k = 1; k <= 5; k++) d += ring(c, c, s * k); for (let a = 0; a < 360; a += 15) { const t = a * Math.PI / 180, r0 = a % 45 ? 2 * s : s; sp += `M${n1(c + r0 * Math.cos(t))} ${n1(c + r0 * Math.sin(t))}L${n1(c + 5.2 * s * Math.cos(t))} ${n1(c + 5.2 * s * Math.sin(t))}`; } return { w: T, h: T, body: P(d, .7) + P(sp, .4) + P(`M${c - 3} ${c}h6M${c} ${c - 3}v6`, 1) }; },
    orbits(m) { const T = Math.max(130, 220 * m), c = T / 2, R = rnd(7); let d = '', dots = ''; for (let k = 0; k < 4; k++) { const rx = T * (.14 + .1 * k), ry = rx * .42, t = R() * 6.283; d += `M${n1(rx)} 0a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(-2 * rx)} 0a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(2 * rx)} 0`; dots += `<circle cx="${n1(rx * Math.cos(t))}" cy="${n1(ry * Math.sin(t))}" r="${n1(T * (.008 + R() * .012))}" fill="currentColor"/>`; } return { w: T, h: T, body: `<g transform="translate(${c} ${c}) rotate(-18)">${P(d, .7)}${dots}<circle r="${n1(T * .035)}" fill="none" stroke="currentColor" stroke-width="1"/></g>` }; },
    stars(m) { const T = Math.max(200, 300 * m), R = rnd(42), z = Math.max(1, Math.sqrt(m)); let s = '', sp = ''; for (let i = 0; i < 150; i++) s += `<circle cx="${n1(R() * T)}" cy="${n1(R() * T)}" r="${(.35 + R() * R() * 1.1) * z}" fill="currentColor"/>`; for (let i = 0; i < 6; i++) { const x = n1(12 + R() * (T - 24)), y = n1(12 + R() * (T - 24)), k = n1((2.5 + R() * 3) * z); sp += `M${x} ${y - k}v${2 * k}M${x - k} ${y}h${2 * k}`; } const c = [0, 1].map(() => { let x = T * (.25 + R() * .5), y = T * (.25 + R() * .5), d = `M${n1(x)} ${n1(y)}`; for (let j = 0; j < 4; j++) { x += T * (-.1 + R() * .2); y += T * (-.08 + R() * .18); d += `L${n1(Math.min(T - 8, Math.max(8, x)))} ${n1(Math.min(T - 8, Math.max(8, y)))}`; } return d; }).join(''); return { w: T, h: T, body: s + P(sp, .6) + P(c, .5, 'stroke-dasharray="2 3"') }; },
  };
  let drawn = '';
  const kindNow = () => st.pattern !== 'auto' ? st.pattern : (PAT[root.dataset.theme] || 'contour'); // 图案可以和颜色混搭；选“跟随颜色”就用这套颜色自带的
  function applyTopo() {
    root.style.setProperty('--pat-o', (st.topo / 100 * .3).toFixed(3));
    let el = document.getElementById('topo');
    if (!st.topo) { if (el) el.style.display = 'none'; return; }
    const kind = kindNow(), key = kind + '|' + st.scale;
    if (!el || drawn !== key) {
      const t = (PATTERNS[kind] || PATTERNS.contour)(st.scale / .2); el?.remove();
      document.body.insertAdjacentHTML('afterbegin', `<svg id="topo" aria-hidden="true"><defs><pattern id="topoP" width="${n1(t.w)}" height="${n1(t.h)}" patternUnits="userSpaceOnUse">${t.body}</pattern></defs><rect width="100%" height="100%" fill="url(#topoP)"/></svg>`);
      el = document.getElementById('topo'); drawn = key;
    }
    el.style.display = ''; el.style.opacity = (st.topo / 100 * .3).toFixed(3);
  }
  const applyGlass = () => root.style.setProperty('--panel-pct', (100 - st.glass) + '%');
  applyTheme(false); applyTopo(); applyGlass();
  return { THEMES, SW, st, setTheme(v) { st.theme = v; put('kcal.theme', v); applyTheme(true); applyTopo(); }, setTopo(v) { st.topo = v; put('kcal.topo', String(v)); applyTopo(); }, setScale(v) { st.scale = v; put('kcal.pscale', String(v)); applyTopo(); }, setGlass(v) { st.glass = v; put('kcal.glass', String(v)); applyGlass(); }, setPattern(v) { st.pattern = v; put('kcal.pattern', v); applyTopo(); }, PATS, kindNow, themeNow: () => root.dataset.theme };
})();
const fxName = (list, id) => (list.find(t => t[0] === id) || ['', ''])[1];
function fxSettingsHtml() { // “更多”里只留一行入口，颜色和图案在单独的“外观”页里选
  return `<section class="label"><button class="tapline" style="border-top:0" data-act="tab" data-tab="theme"><span><b>外观</b> <span class="sub">${fxName(FX.THEMES, FX.themeNow())}　${fxName(FX.PATS, FX.kindNow())}</span></span><span class="go">打开</span></button></section><p></p>`;
}
VIEWS.theme = () => {
  const s = FX.st;
  return `<div class="pv" aria-hidden="true"><svg class="pv-pat"><rect width="100%" height="100%" fill="url(#topoP)"/></svg>
      <div class="pv-card"><b>已摄入</b><div class="pv-n"><span class="num">699</span><small>千卡</small></div><div class="pv-t"><i style="width:35%"></i></div>
        ${[['f', '脂肪', 20], ['c', '碳水', 38], ['p', '蛋白质', 46]].map(([k, n, w]) => `<div class="pv-m"><i class="sw ${k}"></i><b>${n}</b><span><i style="width:${w}%;background:var(--${k})"></i></span></div>`).join('')}</div>
      <div class="pv-side"><b>${fxName(FX.THEMES, FX.themeNow())}</b><span>${fxName(FX.PATS, FX.kindNow())}</span></div></div>
    <section class="label"><h2>颜色</h2><div class="bar4"></div>
      <div class="chips">${FX.THEMES.map(([v, n]) => `<button class="chip ${s.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${FX.SW[v] ? `<i class="swatch" style="background:linear-gradient(135deg,${FX.SW[v][0]} 50%,${FX.SW[v][1]} 50%)"></i>` : ''}${n}</button>`).join('')}</div></section><p></p>
    <section class="label"><h2>图案</h2><div class="bar4"></div>
      <div class="chips">${FX.PATS.map(([v, n]) => `<button class="chip ${s.pattern === v ? 'on' : ''}" data-act="pattern" data-v="${v}">${n}</button>`).join('')}</div>
      <label class="f" for="topoR">图案强度　<span id="topoV">${s.topo ? s.topo : '已隐藏'}</span></label>
      <input type="range" id="topoR" class="range" min="0" max="100" step="5" value="${s.topo}" data-in="topo">
      <label class="f" for="scaleR">图案大小　<span id="scaleV">${s.scale}×</span></label>
      <input type="range" id="scaleR" class="range" min="0.1" max="1" step="0.05" value="${s.scale}" data-in="pscale">
      <label class="f" for="glassR">面板透明度　<span id="glassV">${s.glass}%</span></label>
      <input type="range" id="glassR" class="range" min="0" max="80" step="5" value="${s.glass}" data-in="glass">
      <p class="sub">颜色和图案可以随便搭。图案强度拖到最左就是隐藏。这几项只存在这台设备上。</p></section>`;
};
Object.assign(ACT, { theme(el) { FX.setTheme(el.dataset.v); render(); }, pattern(el) { FX.setPattern(el.dataset.v); render(); } });
let fxScaleT;
document.addEventListener('input', e => {
  const k = e.target.dataset.in, v = +e.target.value, out = (id, t) => { const o = document.getElementById(id); if (o) o.textContent = t; };
  if (k === 'topo') { FX.setTopo(v); out('topoV', v ? v : (document.documentElement.lang === 'en' ? 'hidden' : '已隐藏')); }
  else if (k === 'pscale') { out('scaleV', v + '×'); clearTimeout(fxScaleT); fxScaleT = setTimeout(() => FX.setScale(v), 120); }
  else if (k === 'glass') { FX.setGlass(v); out('glassV', v + '%'); }
});
