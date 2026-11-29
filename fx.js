'use strict';
/* 外观：主题切换、背景图案、面板透明度。这几项设置只存在这台设备上（localStorage）。 */
const FX = (() => {
  const THEMES = [['auto', '跟随系统'], ['manual', '制图手册'], ['lunar', '月面图'], ['pluto', '冥王星'], ['sun', '太阳'], ['saturn', '土星'], ['signal', '信号橙'], ['mars', '火星'], ['kosmos', '宇宙海报'], ['earth', '地球'], ['neptune', '海王星'], ['andromeda', '仙女座'], ['blueprint', '蓝图'], ['googie', '原子时代'], ['paperback', '平装封面'], ['braun', '铝壳'], ['graph', '方格纸'], ['console', '控制台'], ['amber', '琥珀屏'], ['phosphor', '绿荧屏'], ['blackhole', '黑洞']];
  const PAT = { 'manual': 'crosses', 'lunar': 'contour', 'pluto': 'stars', 'sun': 'rings', 'saturn': 'waves', 'signal': 'ticks', 'mars': 'contour', 'kosmos': 'diagonal', 'earth': 'waves', 'neptune': 'hex', 'andromeda': 'stars', 'blueprint': 'blueprint', 'googie': 'orbits', 'paperback': 'iso', 'braun': 'dots', 'graph': 'grid', 'console': 'radar', 'amber': 'scanlines', 'phosphor': 'dots', 'blackhole': 'rings' }, AUTO_L = 'manual', AUTO_D = 'console'; // 由主题表生成
  const SW = { 'manual': ['#f4f1e8', '#1a1a1a'], 'lunar': ['#d4d5d6', '#16191d'], 'pluto': ['#cfd6ea', '#141a2e'], 'sun': ['#f4c430', '#1c1404'], 'saturn': ['#f0a35e', '#23140a'], 'signal': ['#f26a21', '#160a03'], 'mars': ['#b8452e', '#fff6f1'], 'kosmos': ['#c8102e', '#ffffff'], 'earth': ['#2a9d8f', '#04201c'], 'neptune': ['#2f6fd0', '#ffffff'], 'andromeda': ['#6f55cf', '#ffffff'], 'blueprint': ['#1d4f91', '#f4f8ff'], 'googie': ['#8fd8cf', '#062a27'], 'paperback': ['#c23a86', '#ffffff'], 'braun': ['#b4b8ba', '#111314'], 'graph': ['#d3ecdf', '#0c2419'], 'console': ['#13213a', '#e6edf5'], 'amber': ['#1f1206', '#ffb347'], 'phosphor': ['#04261a', '#7dffa8'], 'blackhole': ['#000000', '#f2f2f2'] }; // 主题色 / 字色
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  if (get('kcal.fxv', '') !== '2') { for (const k of ['kcal.topo', 'kcal.pscale', 'kcal.glass']) try { localStorage.removeItem(k); } catch { } put('kcal.fxv', '2'); } // 默认值换过一次（强度 50、大小 65%、面板不透明度 25%），旧的设置清掉
  const st = { theme: get('kcal.theme', 'auto'), topo: Math.max(0, Math.min(100, +get('kcal.topo', '50') || 0)), scale: Math.max(.1, Math.min(1, +get('kcal.pscale', '0.65') || .65)), opa: Math.max(0, Math.min(100, +get('kcal.popa', '25') || 0)), pattern: get('kcal.pattern', 'auto') };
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
  function contourTile(m) { // 周期性的起伏函数 + marching squares；线段先连成整条线，再用曲线画出来，不留折角
    const lam = 46 * m, T = Math.round(Math.min(900, Math.max(330, lam * 8))), R = rnd(11), base = T / lam, modes = [];
    for (let i = 0; i < 7; i++) { const a = R() * 6.283, f = base * (.55 + R() * 1.1); let mx = Math.round(f * Math.cos(a)), my = Math.round(f * Math.sin(a)); if (!mx && !my) mx = 1; modes.push([mx, my, R() * 6.283, 1 / Math.hypot(mx, my)]); }
    // 网格比小图四周各多出 MG 格（函数是周期的，多出来的部分和对面一样），这样线在小图边上也是完整的曲线，平铺时接得上
    const n = Math.round(T / Math.min(8, Math.max(3, lam / 14))), cs = T / n, MG = 3, N = n + 2 * MG, W = N + 1, g = new Float32Array(W * W); let lo = 1e9, hi = -1e9;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { let v = 0; const ii = (i - MG + 4 * n) % n, jj = (j - MG + 4 * n) % n; for (const [mx, my, ph, am] of modes) v += am * Math.sin(6.2832 * (mx * ii + my * jj) / n + ph); g[j * W + i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
    const mid = (a, b) => `${n1((a.x + b.x) / 2)} ${n1((a.y + b.y) / 2)}`, pt = a => `${n1(a.x)} ${n1(a.y)}`;
    const curve = (p, closed) => { // 过每段中点的二次曲线：原来的折点变成圆角
      const L = p.length; if (L < 3) return `M${pt(p[0])}L${pt(p[L - 1])}`;
      if (closed) { let d = `M${mid(p[L - 1], p[0])}`; for (let i = 0; i < L; i++) d += `Q${pt(p[i])} ${mid(p[i], p[(i + 1) % L])}`; return d + 'Z'; }
      let d = `M${pt(p[0])}L${mid(p[0], p[1])}`; for (let i = 1; i < L - 1; i++) d += `Q${pt(p[i])} ${mid(p[i], p[i + 1])}`; return d + `L${pt(p[L - 1])}`;
    };
    const LV = 8, out = ['', ''], mids = [];
    for (let k = 0; k < LV; k++) {
      const lv = lo + (k + .5) * (hi - lo) / LV, idx = k % 3 === 1, nodes = new Map();
      const node = (key, x, y) => { let o = nodes.get(key); if (!o) nodes.set(key, o = { x, y, nb: [] }); return o; }, link = (a, b) => { a.nb.push(b); b.nb.push(a); };
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const a = g[j * W + i], b = g[j * W + i + 1], c = g[(j + 1) * W + i + 1], e = g[(j + 1) * W + i], id = (a > lv) | (b > lv) << 1 | (c > lv) << 2 | (e > lv) << 3;
        if (!id || id === 15) continue;
        const x = (i - MG) * cs, y = (j - MG) * cs; // 每个交点按它所在的网格边编号，相邻格子拿到的是同一个点
        const tp = () => node(2 * (j * W + i), x + cs * (lv - a) / (b - a), y), bt = () => node(2 * ((j + 1) * W + i), x + cs * (lv - e) / (c - e), y + cs), lf = () => node(2 * (j * W + i) + 1, x, y + cs * (lv - a) / (e - a)), rt = () => node(2 * (j * W + i + 1) + 1, x + cs, y + cs * (lv - b) / (c - b));
        switch (id) { case 1: case 14: link(lf(), tp()); break; case 2: case 13: link(tp(), rt()); break; case 3: case 12: link(lf(), rt()); break; case 4: case 11: link(rt(), bt()); break; case 6: case 9: link(tp(), bt()); break; case 7: case 8: link(lf(), bt()); break; case 5: link(lf(), tp()); link(rt(), bt()); break; default: link(tp(), rt()); link(lf(), bt()); }
      }
      const seen = new Set(), walk = s => { const p = [s]; seen.add(s); for (let cur = s; ;) { const nx = cur.nb.find(q => !seen.has(q)); if (!nx) break; seen.add(nx); p.push(nx); cur = nx; } return p; };
      let d = ''; const add = (p, closed) => { if (!p.some(q => q.x > -cs && q.x < T + cs && q.y > -cs && q.y < T + cs)) return; d += curve(p, closed); if (idx) for (let i = 2; i < p.length; i += 5) mids.push([p[i].x, p[i].y, k]); };
      for (const o of nodes.values()) if (o.nb.length === 1 && !seen.has(o)) add(walk(o), false);
      for (const o of nodes.values()) if (!seen.has(o)) add(walk(o), true);
      out[idx ? 1 : 0] += d;
    }
    const lab = []; let tx = ''; // 高度数字：只放在加粗的那几条线上，彼此隔开，不贴着小图的边
    for (let t = 0; t < 400 && lab.length < 5; t++) { const q = mids[Math.floor(R() * mids.length)]; if (!q || q[0] < 16 || q[0] > T - 16 || q[1] < 8 || q[1] > T - 8 || lab.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < T / 3.2)) continue; lab.push(q); tx += `<text x="${n1(q[0])}" y="${n1(q[1])}">${1200 + q[2] * 40}</text>`; }
    return { w: T, h: T, body: P(out[0], .6, 'stroke-linejoin="round"') + P(out[1], 1.1, 'stroke-linejoin="round"') + tx };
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
    waves(m) { const w = Math.max(24, 40 * m), h = Math.max(9, 12 * m), hw = w / 2, k = n1(h * .3); return { w, h, body: P(`M0 ${h / 2}c${n1(hw * .3642)} ${-k} ${n1(hw * .6358)} ${-k} ${hw} 0s${n1(hw * .6358)} ${k} ${hw} 0`, .7) }; }, // 三次曲线，接近正弦，波峰不尖
    rings(m) { const T = Math.max(90, 150 * m), s = T / 18, c = T / 2; let d = '', D = ''; for (let k = 1; k <= 8; k++) (k % 4 ? d += ring(c, c, s * k) : D += ring(c, c, s * k)); for (const [x, y] of [[0, 0], [T, 0], [0, T], [T, T]]) for (let k = 1; k <= 4; k++) (k % 4 ? d += ring(x, y, s * k) : D += ring(x, y, s * k)); return { w: T, h: T, body: P(d, .6) + P(D, 1.5) }; },
    radar(m) { const T = Math.max(120, 200 * m), c = T / 2, s = T * .09; let d = '', sp = ''; for (let k = 1; k <= 5; k++) d += ring(c, c, s * k); for (let a = 0; a < 360; a += 15) { const t = a * Math.PI / 180, r0 = a % 45 ? 2 * s : s; sp += `M${n1(c + r0 * Math.cos(t))} ${n1(c + r0 * Math.sin(t))}L${n1(c + 5.2 * s * Math.cos(t))} ${n1(c + 5.2 * s * Math.sin(t))}`; } return { w: T, h: T, body: P(d, .7) + P(sp, .4) + P(`M${c - 3} ${c}h6M${c} ${c - 3}v6`, 1) }; },
    orbits(m) { const T = Math.max(130, 220 * m), c = T / 2, R = rnd(7); let d = '', dots = ''; for (let k = 0; k < 4; k++) { const rx = T * (.14 + .1 * k), ry = rx * .42, t = R() * 6.283; d += `M${n1(rx)} 0a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(-2 * rx)} 0a${n1(rx)} ${n1(ry)} 0 1 0 ${n1(2 * rx)} 0`; dots += `<circle cx="${n1(rx * Math.cos(t))}" cy="${n1(ry * Math.sin(t))}" r="${n1(T * (.008 + R() * .012))}" fill="currentColor"/>`; } return { w: T, h: T, body: `<g transform="translate(${c} ${c}) rotate(-18)">${P(d, .7)}${dots}<circle r="${n1(T * .035)}" fill="none" stroke="currentColor" stroke-width="1"/></g>` }; },
    stars(m) { const z = Math.max(1, Math.sqrt(m)), T = Math.max(200, 300 * Math.sqrt(m)), R = rnd(42); /* 放大时星星变大得慢、间距也拉得慢，不然满屏只剩几颗 */ let s = '', sp = ''; for (let i = 0; i < 150; i++) s += `<circle cx="${n1(R() * T)}" cy="${n1(R() * T)}" r="${(.35 + R() * R() * 1.1) * z}" fill="currentColor"/>`; for (let i = 0; i < 7; i++) { const x = 12 + R() * (T - 24), y = 12 + R() * (T - 24), k = (2.2 + R() * 2.6) * z, c = k * .16; /* 小四角星：四个尖朝上下左右，边向里凹 */ sp += `M${n1(x)} ${n1(y - k)}Q${n1(x + c)} ${n1(y - c)} ${n1(x + k)} ${n1(y)}Q${n1(x + c)} ${n1(y + c)} ${n1(x)} ${n1(y + k)}Q${n1(x - c)} ${n1(y + c)} ${n1(x - k)} ${n1(y)}Q${n1(x - c)} ${n1(y - c)} ${n1(x)} ${n1(y - k)}Z`; } const c = [0, 1].map(() => { let x = T * (.25 + R() * .5), y = T * (.25 + R() * .5), d = `M${n1(x)} ${n1(y)}`; for (let j = 0; j < 4; j++) { x += T * (-.1 + R() * .2); y += T * (-.08 + R() * .18); d += `L${n1(Math.min(T - 8, Math.max(8, x)))} ${n1(Math.min(T - 8, Math.max(8, y)))}`; } return d; }).join(''); return { w: T, h: T, body: s + `<path fill="currentColor" d="${sp}"/>` + P(c, .5, 'stroke-dasharray="2 3"') }; },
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
  const applyGlass = () => root.style.setProperty('--panel-pct', st.opa + '%');
  applyTheme(false); applyTopo(); applyGlass();
  return { THEMES, SW, st, setTheme(v) { st.theme = v; put('kcal.theme', v); applyTheme(true); applyTopo(); }, setTopo(v) { st.topo = v; put('kcal.topo', String(v)); applyTopo(); }, setScale(v) { st.scale = v; put('kcal.pscale', String(v)); applyTopo(); }, setOpa(v) { st.opa = v; put('kcal.popa', String(v)); applyGlass(); }, setPattern(v) { st.pattern = v; put('kcal.pattern', v); applyTopo(); }, PATS, kindNow, themeNow: () => root.dataset.theme };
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
      <label class="f" for="scaleR">图案大小　<span id="scaleV">${Math.round(s.scale * 100)}%</span></label>
      <input type="range" id="scaleR" class="range" min="0.1" max="1" step="0.05" value="${s.scale}" data-in="pscale">
      <label class="f" for="opaR">面板不透明度　<span id="opaV">${s.opa}%</span></label>
      <input type="range" id="opaR" class="range" min="0" max="100" step="5" value="${s.opa}" data-in="popa">
      <p class="sub">颜色和图案可以随便搭。图案强度拖到最左就是隐藏。这几项只存在这台设备上。</p></section>`;
};
Object.assign(ACT, { theme(el) { FX.setTheme(el.dataset.v); render(); }, pattern(el) { FX.setPattern(el.dataset.v); render(); } });
let fxScaleT;
document.addEventListener('input', e => {
  const k = e.target.dataset.in, v = +e.target.value, out = (id, t) => { const o = document.getElementById(id); if (o) o.textContent = t; };
  if (k === 'topo') { FX.setTopo(v); out('topoV', v ? v : (document.documentElement.lang === 'en' ? 'hidden' : '已隐藏')); }
  else if (k === 'pscale') { out('scaleV', Math.round(v * 100) + '%'); clearTimeout(fxScaleT); fxScaleT = setTimeout(() => FX.setScale(v), 120); }
  else if (k === 'popa') { FX.setOpa(v); out('opaV', v + '%'); }
});

/* 数字和它身边的字用同一种字体：
   - 和英文单词写在一起（1% Milk、Nov 28）：数字跟着用衬线的 Lora（类名 sd）
   - 数据数字后面只跟着单位（330 kcal、7.5 g）：数字仍是无衬线的 Inter，单位也改成无衬线（类名 su）
   - 只有数字，或者旁边全是中文：不动，数字是无衬线的 Inter */
(() => {
  const SEL = '#top, #top *, #view *, #sheetIn *, #toast', UNIT = /\b(kcal|cal|kg|mg|ml|lbs?|oz|cm|g|l)\b/gi;
  let raf = 0;
  const pass = () => {
    raf = 0;
    for (const el of document.querySelectorAll(SEL)) {
      if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      let t = ''; for (const n of el.childNodes) if (n.nodeType === 3) t += n.data;
      let sd = false, su = false;
      if (/\d/.test(t) && /[A-Za-z]/.test(t)) { if (!/[A-Za-z]/.test(t.replace(UNIT, '')) && (el.classList.contains('su') || /^"?KNum/.test(getComputedStyle(el).fontFamily))) su = true; else sd = true; }
      if (sd !== el.classList.contains('sd')) el.classList.toggle('sd', sd);
      if (su !== el.classList.contains('su')) el.classList.toggle('su', su);
    }
  };
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(pass); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  pass();
})();
