'use strict';
/* 外观：主题切换、等高线背景。两项设置只存在这台设备上（localStorage）。 */
const FX = (() => {
  const THEMES = [['auto', '跟随系统'], ['manual', '制图手册'], ['lunar', '月面图'], ['pluto', '冥王星'], ['sun', '太阳'], ['saturn', '土星'], ['signal', '信号橙'], ['mars', '火星'], ['kosmos', '宇宙海报'], ['earth', '地球'], ['neptune', '海王星'], ['andromeda', '仙女座'], ['blueprint', '蓝图'], ['googie', '原子时代'], ['paperback', '平装封面'], ['braun', '铝壳'], ['graph', '方格纸'], ['console', '控制台'], ['amber', '琥珀屏'], ['phosphor', '绿荧屏'], ['blackhole', '黑洞']];
  const PAT = { 'manual': 'crosses', 'lunar': 'contour', 'pluto': 'stars', 'sun': 'rings', 'saturn': 'waves', 'signal': 'ticks', 'mars': 'contour', 'kosmos': 'diagonal', 'earth': 'waves', 'neptune': 'hex', 'andromeda': 'stars', 'blueprint': 'blueprint', 'googie': 'orbits', 'paperback': 'iso', 'braun': 'dots', 'graph': 'grid', 'console': 'radar', 'amber': 'scanlines', 'phosphor': 'dots', 'blackhole': 'rings' }, AUTO_L = 'manual', AUTO_D = 'console'; // 由主题表生成
  const SW = { 'manual': ['#f4f1e8', '#1a1a1a'], 'lunar': ['#d4d5d6', '#16191d'], 'pluto': ['#cfd6ea', '#141a2e'], 'sun': ['#f4c430', '#1c1404'], 'saturn': ['#f0a35e', '#23140a'], 'signal': ['#f26a21', '#160a03'], 'mars': ['#b8452e', '#fff6f1'], 'kosmos': ['#c8102e', '#ffffff'], 'earth': ['#2a9d8f', '#04201c'], 'neptune': ['#2f6fd0', '#ffffff'], 'andromeda': ['#6f55cf', '#ffffff'], 'blueprint': ['#1d4f91', '#f4f8ff'], 'googie': ['#8fd8cf', '#062a27'], 'paperback': ['#c23a86', '#ffffff'], 'braun': ['#b4b8ba', '#111314'], 'graph': ['#d3ecdf', '#0c2419'], 'console': ['#13213a', '#e6edf5'], 'amber': ['#1f1206', '#ffb347'], 'phosphor': ['#04261a', '#7dffa8'], 'blackhole': ['#000000', '#f2f2f2'] }; // 主题色 / 字色
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const st = { theme: get('kcal.theme', 'auto'), topo: Math.max(0, Math.min(100, +get('kcal.topo', '35') || 0)) };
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
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(applyTopo, 300); });
  function contours() { // 用一个平滑的起伏函数算等值线（marching squares），只算一次
    const W = 400, H = 720, c = 12, nx = Math.ceil(W / c) + 1, ny = Math.ceil(H / c) + 1, g = [];
    const f = (x, y) => Math.sin(x * .011 + 1.3) * Math.cos(y * .009 - .4) + .6 * Math.sin((x + y) * .006 + 2.1) + .45 * Math.cos(x * .019 - y * .013 + .7) + .3 * Math.sin(y * .021 + x * .004);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g.push(f(i * c, j * c));
    const r = v => Math.round(v * 10) / 10; let d = '', dx = '', tx = '', k = 0;
    for (let L = -1.8; L <= 1.81; L += .3, k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = g[j * nx + i], b = g[j * nx + i + 1], q = g[(j + 1) * nx + i + 1], e = g[(j + 1) * nx + i], p = [];
      if ((a < L) !== (b < L)) p.push(r((i + (L - a) / (b - a)) * c) + ',' + j * c);
      if ((b < L) !== (q < L)) p.push((i + 1) * c + ',' + r((j + (L - b) / (q - b)) * c));
      if ((e < L) !== (q < L)) p.push(r((i + (L - e) / (q - e)) * c) + ',' + (j + 1) * c);
      if ((a < L) !== (e < L)) p.push(i * c + ',' + r((j + (L - a) / (e - a)) * c));
      if (p.length < 2) continue; const seg = `M${p[0]}L${p[1]}` + (p.length === 4 ? `M${p[2]}L${p[3]}` : '');
      if (k % 3 !== 1) { d += seg; continue; }
      dx += seg; // 每三条一条计曲线：画粗一点，隔一段标一个高度数字
      if ((i * 7 + j * 13 + k * 5) % 41 === 0) { const [x1, y1] = p[0].split(',').map(Number), [x2, y2] = p[1].split(',').map(Number); let a = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI; if (a > 90) a -= 180; if (a < -90) a += 180; tx += `<text transform="translate(${r((x1 + x2) / 2)} ${r((y1 + y2) / 2)}) rotate(${Math.round(a)})">${(k + 1) * 100}</text>`; }
    }
    return { d, dx, tx };
  }
  const P = (d, w = .6, extra = '') => `<path fill="none" stroke="currentColor" stroke-width="${w}" vector-effect="non-scaling-stroke" ${extra} d="${d}"/>`;
  let Z = 1; // 宽屏上整张图会被放大好几倍，平铺的图案按这个比例缩回去，疏密和手机上差不多
  const tile = (id, w, h, body, tf = '') => `<defs><pattern id="${id}" width="${w}" height="${h}" patternUnits="userSpaceOnUse" patternTransform="${tf} scale(${Z.toFixed(3)})">${body}</pattern></defs><rect x="-200" y="-200" width="800" height="1120" fill="url(#${id})"/>`;
  const rnd = seed => () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const PATTERNS = { // 都画在 400×720 的画布上，颜色取页面底色上的字色
    contour() { const C = contours(); return P(C.d, .6) + P(C.dx, 1.1) + C.tx; },
    grid: () => tile('pg1', 20, 20, P('M20 0H0V20', .4)) + tile('pg2', 100, 100, P('M100 0H0V100', 1)),
    blueprint: () => tile('pb1', 10, 10, P('M10 0H0V10', .3)) + tile('pb2', 50, 50, P('M50 0H0V50', .7)) + P('M290 90a120 120 0 1 0 .1 0M290 150a60 60 0 1 0 .1 0', .9) + P('M130 210H400M290 60V380', .6, 'stroke-dasharray="14 4 2 4"') + P('M60 470h220M60 464v12M280 464v12M60 520h120l40 60h100M60 640h280', .8) + `<text x="170" y="462">220</text>`,
    dots: () => tile('pd', 14, 14, '<circle cx="7" cy="7" r=".9" fill="currentColor"/>'),
    crosses: () => tile('pc', 40, 40, P('M20 15v10M15 20h10', .7)),
    ticks: () => tile('pt', 80, 80, P('M0 8V0h8M72 0h8v8M80 72v8h-8M8 80H0v-8', .7) + P('M40 36v8M36 40h8', .5)) + P('M0 0v720M0 ' + Array.from({ length: 36 }, (_, i) => `${i * 20}h${i % 5 ? 4 : 9}M0 `).join('') + '0', .7),
    scanlines: () => tile('ps', 4, 4, P('M0 1H4', .5)),
    diagonal: () => tile('pdg', 14, 14, P('M0 0V14', .6), 'rotate(45)'),
    iso: () => tile('pi1', 24, 24, P('M0 0H24', .4)) + tile('pi2', 24, 24, P('M0 0H24', .4), 'rotate(60)') + tile('pi3', 24, 24, P('M0 0H24', .4), 'rotate(-60)'),
    hex: () => tile('ph', 42, 72.75, P('M21 0l21 12.1v24.3L21 48.5 0 36.4V12.1zM21 48.5v24.3M0 12.1V0M42 12.1V0', .5)),
    waves: () => P(Array.from({ length: 34 }, (_, k) => `M-20 ${k * 22}` + 'q 20 -9 40 0 t 40 0'.repeat(1) + ' t 40 0'.repeat(10)).join(''), .6),
    rings: () => P(Array.from({ length: 34 }, (_, k) => { const r = 40 + k * 24 + (k % 4 === 0 ? 6 : 0); return `M${r} 720A${r} ${r} 0 0 0 0 ${720 - r}`; }).join(''), .7) + P(Array.from({ length: 8 }, (_, k) => { const r = 49 + k * 96; return `M${r} 720A${r} ${r} 0 0 0 0 ${720 - r}`; }).join(''), 2.2),
    radar() { const cx = 200, cy = 380; let d = ''; for (let r = 40; r <= 560; r += 40) d += `M${cx + r} ${cy}a${r} ${r} 0 1 0 -${2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0`; let s = ''; for (let a = 0; a < 360; a += 15) { const t = a * Math.PI / 180; s += `M${cx + 40 * Math.cos(t)} ${cy + 40 * Math.sin(t)}L${cx + 600 * Math.cos(t)} ${cy + 600 * Math.sin(t)}`; } return P(d, .6) + P(s, .35) + P(`M${cx - 10} ${cy}h20M${cx} ${cy - 10}v20`, 1); },
    orbits() { let d = '', dots = ''; const R = rnd(7); for (let k = 0; k < 9; k++) { const rx = 70 + k * 62, ry = rx * .42; d += `M${rx} 0a${rx} ${ry} 0 1 0 -${2 * rx} 0a${rx} ${ry} 0 1 0 ${2 * rx} 0`; const t = R() * 6.28; dots += `<circle cx="${(rx * Math.cos(t)).toFixed(1)}" cy="${(ry * Math.sin(t)).toFixed(1)}" r="${(2 + R() * 3).toFixed(1)}" fill="currentColor"/>`; } return `<g transform="translate(300 170) rotate(-18)">${P(d, .6)}${dots}<circle r="16" fill="none" stroke="currentColor" stroke-width="1.2"/></g>`; },
    stars() { const R = rnd(42); let s = ''; for (let i = 0; i < 230; i++) s += `<circle cx="${(R() * 400).toFixed(1)}" cy="${(R() * 720).toFixed(1)}" r="${((.4 + R() * R() * 1.4) * Math.sqrt(Z)).toFixed(2)}" fill="currentColor"/>`; let sp = ''; for (let i = 0; i < 9; i++) { const x = (R() * 400).toFixed(1), y = (R() * 720).toFixed(1), k = (4 + R() * 5) * Z; sp += `M${x} ${y - k}v${2 * k}M${x - k} ${y}h${2 * k}`; } const c = Array.from({ length: 3 }, () => { let x = 40 + R() * 320, y = 60 + R() * 600, d = `M${x.toFixed(1)} ${y.toFixed(1)}`; for (let j = 0; j < 4; j++) { x += -50 + R() * 100; y += -40 + R() * 90; d += `L${x.toFixed(1)} ${y.toFixed(1)}`; } return d; }).join(''); return s + P(sp, .6) + P(c, .4, 'stroke-dasharray="2 3"'); },
  };
  let drawn = '';
  function applyTopo() {
    let el = document.getElementById('topo');
    if (!st.topo) { if (el) el.style.display = 'none'; return; }
    const kind = PAT[root.dataset.theme] || 'contour', s = Math.max(innerWidth / 400, innerHeight / 720) * 1.16, z = s > 1.8 ? 1.4 / s : 1, key = kind + z.toFixed(1);
    if (!el || drawn !== key) { Z = z; el?.remove(); document.body.insertAdjacentHTML('afterbegin', `<svg id="topo" viewBox="0 0 400 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${(PATTERNS[kind] || PATTERNS.contour)()}</svg>`); el = document.getElementById('topo'); drawn = key; }
    el.style.display = ''; el.style.opacity = (st.topo / 100 * .22).toFixed(3);
  }
  applyTheme(false); applyTopo();
  return { THEMES, SW, st, setTheme(v) { st.theme = v; put('kcal.theme', v); applyTheme(true); applyTopo(); }, setTopo(v) { st.topo = v; put('kcal.topo', String(v)); applyTopo(); } };
})();
function fxSettingsHtml() {
  return `<section class="label"><h2>外观</h2><div class="bar4"></div>
    <label class="f">主题</label>
    <div class="chips">${FX.THEMES.map(([v, n]) => `<button class="chip ${FX.st.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${FX.SW[v] ? `<i class="swatch" style="background:linear-gradient(135deg,${FX.SW[v][0]} 50%,${FX.SW[v][1]} 50%)"></i>` : ''}${n}</button>`).join('')}</div>
    <label class="f" for="topoR">背景图案　<span id="topoV">${FX.st.topo ? FX.st.topo : '已隐藏'}</span></label>
    <input type="range" id="topoR" class="range" min="0" max="100" step="5" value="${FX.st.topo}" data-in="topo">
    <p class="sub">每个主题有自己的背景图案，很淡，慢慢移动。往右更明显，拖到最左就是隐藏。</p></section><p></p>`;
}
Object.assign(ACT, { theme(el) { FX.setTheme(el.dataset.v); render(); } });
document.addEventListener('input', e => { if (e.target.dataset.in === 'topo') { const v = +e.target.value; FX.setTopo(v); const o = document.getElementById('topoV'); if (o) o.textContent = v ? v : (document.documentElement.lang === 'en' ? 'hidden' : '已隐藏'); } });
