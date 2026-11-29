'use strict';
/* 外观：主题切换、等高线背景。两项设置只存在这台设备上（localStorage）。 */
const FX = (() => {
  const THEMES = [['auto', '跟随系统'], ['paper', '纸白'], ['lunar', '月球'], ['pluto', '冥王星'], ['sun', '太阳'], ['saturn', '土星'], ['mars', '火星'], ['earth', '地球'], ['neptune', '海王星'], ['andromeda', '仙女座'], ['deep', '深空'], ['blackhole', '黑洞']];
  const SW = { paper: ['#f4f1e8', '#1d1c19'], lunar: ['#e9eaeb', '#1b1d20'], pluto: ['#cfd6ea', '#161b2b'], sun: ['#f4c430', '#1c1600'], saturn: ['#e3a358', '#1f1505'], mars: ['#b8452e', '#fff5ec'], earth: ['#2a9d8f', '#04201c'], neptune: ['#2f6fd0', '#ffffff'], andromeda: ['#6f55cf', '#ffffff'], deep: ['#0d1219', '#ece7da'], blackhole: ['#000000', '#f3e9d8'] }; // 主题色 / 字色
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
  const st = { theme: get('kcal.theme', 'auto'), topo: Math.max(0, Math.min(100, +get('kcal.topo', '35') || 0)) };
  if (!THEMES.some(t => t[0] === st.theme)) st.theme = 'auto'; // 旧版本里已经去掉的主题
  const mq = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement;
  function applyTheme(anim) {
    if (anim) { root.classList.add('theming'); setTimeout(() => root.classList.remove('theming'), 450); }
    root.dataset.theme = st.theme === 'auto' ? (mq.matches ? 'deep' : 'paper') : st.theme;
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.removeAttribute('media'); m.content = bg; });
  }
  mq.addEventListener?.('change', () => applyTheme(true));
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
  function applyTopo() {
    let el = document.getElementById('topo');
    if (!st.topo) { if (el) el.style.display = 'none'; return; }
    if (!el) { const C = contours(); document.body.insertAdjacentHTML('afterbegin', `<svg id="topo" viewBox="0 0 400 720" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width=".6" vector-effect="non-scaling-stroke" d="${C.d}"/><path fill="none" stroke="currentColor" stroke-width="1.1" vector-effect="non-scaling-stroke" d="${C.dx}"/>${C.tx}</svg>`); el = document.getElementById('topo'); }
    el.style.display = ''; el.style.opacity = (st.topo / 100 * .22).toFixed(3);
  }
  applyTheme(false); applyTopo();
  return { THEMES, SW, st, setTheme(v) { st.theme = v; put('kcal.theme', v); applyTheme(true); }, setTopo(v) { st.topo = v; put('kcal.topo', String(v)); applyTopo(); } };
})();
function fxSettingsHtml() {
  return `<section class="label"><h2>外观</h2><div class="bar4"></div>
    <label class="f">主题</label>
    <div class="chips">${FX.THEMES.map(([v, n]) => `<button class="chip ${FX.st.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${FX.SW[v] ? `<i class="swatch" style="background:linear-gradient(135deg,${FX.SW[v][0]} 50%,${FX.SW[v][1]} 50%)"></i>` : ''}${n}</button>`).join('')}</div>
    <label class="f" for="topoR">等高线背景　<span id="topoV">${FX.st.topo ? FX.st.topo : '已隐藏'}</span></label>
    <input type="range" id="topoR" class="range" min="0" max="100" step="5" value="${FX.st.topo}" data-in="topo">
    <p class="sub">背景里一层很淡、慢慢移动的等高线。往右更明显，拖到最左就是隐藏。</p></section><p></p>`;
}
Object.assign(ACT, { theme(el) { FX.setTheme(el.dataset.v); render(); } });
document.addEventListener('input', e => { if (e.target.dataset.in === 'topo') { const v = +e.target.value; FX.setTopo(v); const o = document.getElementById('topoV'); if (o) o.textContent = v ? v : (document.documentElement.lang === 'en' ? 'hidden' : '已隐藏'); } });
