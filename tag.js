'use strict';
/* 抄价签：把超市价签上的字变成文字，去掉认错的杂字，一键复制，贴给 AI。
   文字有三个来源：
   1. iPhone 自带的“扫描文本”（点输入框 → 自动填充 → 扫描文本），认得最准，不用下载任何东西
   2. 拍照，由页面里的 Tesseract.js 来认（第一次要联网下载识别数据）
   3. 扫价签上的条码，把数字加进来
   文字只存在这台设备上，不同步。整理时只删杂字、并空格，不改任何数字。 */

const TAG = {
  text: (() => { try { return localStorage.getItem('kcal.tag') || ''; } catch { return ''; } })(),
  lang: (() => { try { return localStorage.getItem('kcal.tagLang') === 'zh' ? 'zh' : 'en'; } catch { return 'en'; } })(),
  undo: null, busy: false, workerP: null, workerLang: '',
};
const tagPut = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
const tagSet = t => { TAG.text = t; tagPut('kcal.tag', t); const el = document.getElementById('tagT'); if (el && el.value !== t) el.value = t; };
const tagMsg = t => { const el = document.getElementById('tagMsg'); if (el) el.textContent = t; };
const tagAppend = t => { const cur = TAG.text.replace(/\s+$/, ''); tagSet(cur ? cur + '\n\n' + t : t); };

/* ---------- 整理（去噪） ----------
   规则：带数字的行一律保留，数字本身一个都不改。只做这些事：
   全角转半角；去掉框线、项目符号这类装饰符号；并掉多余空格和汉字之间的空格；
   删掉没有字母、数字、汉字的行，以及只有一两个零散字母的行；同一段里重复的行只留一条；
   单独成行、校验位正确的 8/12/13/14 位数字标成“条码”。 */
const TAG_UNITS = new Set(['oz', 'lb', 'lbs', 'ea', 'ct', 'kg', 'g', 'ml', 'l', 'pk', 'fl', 'per', 'pc', 'pcs', 'qt', 'gal', 'pt']);
const TAG_CJK1 = '斤两个袋盒包瓶罐磅克元支条块只份';
function tagClean(raw) {
  const C = '㐀-鿿', deco = /[|¦_~`^«»©®™°•·▪■□◆◇○●★☆—–=<>{}\[\]\\§¶†‡]/, quote = /[“”‘’"]/;
  const out = [], seen = new Set(); let dropped = 0, gap = false;
  const half = String(raw || '').replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ').replace(/[​-‏﻿]/g, '');
  for (const src of half.split(/\r?\n/)) {
    let s = '';
    for (let i = 0; i < src.length; i++) { const ch = src[i]; s += (deco.test(ch) && !(/\d/.test(src[i - 1] || '') && /\d/.test(src[i + 1] || ''))) || (quote.test(ch) && !/\d/.test(src[i - 1] || '')) ? ' ' : ch; } // 夹在两个数字中间的符号不动；数字后面的引号可能是英寸，也不动
    s = s.replace(/-{2,}/g, ' ').replace(/\s+/g, ' ').replace(new RegExp(`([${C}]) (?=[${C}])`, 'g'), '$1').trim();
    s = s.replace(/^(?:[\s,:;'"!\-]|\.(?!\d))+/, '').replace(/[\s,:;'"\-.]+$/, '');
    if (!s) { if (!src.trim()) gap = out.length > 0; else dropped++; continue; }
    const hasDigit = /\d/.test(s), cjk = (s.match(new RegExp(`[${C}]`, 'g')) || []).length, letters = (s.match(/[A-Za-z]/g) || []).length;
    if (!hasDigit) {
      const words = s.toLowerCase().match(/[a-z]+/g) || [], unitOnly = words.length > 0 && words.every(w => TAG_UNITS.has(w));
      const mean = cjk + letters, solid = s.replace(/\s/g, '').length;
      if (!mean) { dropped++; continue; }                                                   // 只有符号
      if (!cjk && !unitOnly && (letters <= 2 || words.every(w => w.length <= 2))) { dropped++; continue; } // 零散的一两个字母
      if (cjk === 1 && !letters && !TAG_CJK1.includes(s.match(new RegExp(`[${C}]`))[0])) { dropped++; continue; } // 孤零零一个汉字，多半是把线条认成了字
      if (mean / solid < .5) { dropped++; continue; }                                        // 一多半是符号
      const key = s.toLowerCase(); if (seen.has(key)) { dropped++; continue; } seen.add(key);
    } else if (/^[\d ]+$/.test(s)) {
      const c = s.replace(/ /g, ''); if (typeof gtinOk === 'function' && gtinOk(c)) s = '条码 ' + c;
    }
    if (gap) { out.push(''); seen.clear(); gap = false; }
    out.push(s);
  }
  return { text: out.join('\n'), dropped };
}

/* ---------- 拍照识别 ---------- */
const TAG_OCR_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js';
function tagWorker(lang) {
  if (TAG.workerP && TAG.workerLang === lang) return TAG.workerP;
  const old = TAG.workerP; TAG.workerLang = lang;
  return TAG.workerP = (async () => {
    if (old) { try { (await old).terminate(); } catch { } }
    const T = await import(TAG_OCR_URL), make = T.createWorker || T.default?.createWorker;
    if (!make) throw new Error('识别库没加载出来');
    return make(lang === 'zh' ? ['eng', 'chi_sim'] : 'eng', 1, { logger: m => { if (m && m.status) tagMsg(/recogniz/i.test(m.status) ? `正在识别… ${Math.round((m.progress || 0) * 100)}%` : `正在准备识别数据… ${Math.round((m.progress || 0) * 100)}%`); } });
  })().catch(e => { TAG.workerP = null; throw e; });
}
function tagShrink(file, max = 2000) { // 手机照片有四千像素宽，缩一下认得更快；用 <img> 读，照片的方向才是对的
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('照片读不出来')); };
    img.src = url;
  });
}
async function tagFromPhoto(file) {
  if (TAG.busy) return; TAG.busy = true; tagMsg('正在读照片…');
  try {
    const canvas = await tagShrink(file); tagMsg('正在准备识别数据…第一次要联网下载，会慢一些');
    const w = await tagWorker(TAG.lang), read = async psm => { await w.setParameters({ tessedit_pageseg_mode: psm }); const r = await w.recognize(canvas); return tagClean(String(r?.data?.text || '').replace(/\n\s*\n+/g, '\n')); }; // 一张照片算一段，段内不留空行
    // 认两遍：“零散文字”的方式认价格、重量这些小字更全；“整页”的方式认大字的品名更全。价格和重量以第一遍为准，第二遍只补第一遍没有的、不带价格和重量的行
    const a = await read('11'), b = await read('3'), key = s => s.toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, ''), have = a.text.split('\n').map(key);
    const extra = b.text.split('\n').filter(l => { const k = key(l); return k.length >= 3 && !/\d[.,]\d\d|\d\s?(?:oz|lbs?|kg|g|ml|l|ct)\b/i.test(l) && !have.some(h => h.includes(k)); });
    const got = { text: [...extra, a.text].filter(Boolean).join('\n'), dropped: a.dropped };
    if (!got.text.trim()) { tagMsg('照片里没认出字。靠近一点、拍正、别反光，再拍一次。'); return; }
    tagAppend(got.text); tagMsg(`认出 ${got.text.split('\n').filter(Boolean).length} 行${got.dropped ? '，去掉 ' + got.dropped + ' 行杂字' : ''}。认错的字直接在上面改。`);
  } catch (e) { const m = String(e?.message || e); tagMsg(/import|fetch|network|load/i.test(m) ? '识别库没下载下来，检查一下网络再试。也可以改用系统自带的“扫描文本”。' : '识别失败：' + m.slice(0, 80) + '。可以改用系统自带的“扫描文本”。'); }
  finally { TAG.busy = false; }
}

/* ---------- 页面 ---------- */
SUB.tag = '抄价签';
VIEWS.tag = () => `<section class="label"><h2>价签上的字</h2><div class="bar4"></div>
    ${typeof isIOS === 'function' && isIOS() ? '<p class="sub">最准的办法是 iPhone 自带的识别：点一下下面的输入框，再点一下光标，选“自动填充”里的“扫描文本”，对准价签，点“插入”。</p>' : ''}
    <textarea class="inp" id="tagT" rows="9" data-in="tag" placeholder="价签上的字会出现在这里，也可以直接打字、粘贴" autocapitalize="off" autocorrect="off" spellcheck="false">${esc(TAG.text)}</textarea>
    <div class="grid2" style="margin-top:8px"><label class="btn">拍照识别<input type="file" accept="image/*" capture="environment" data-in="tagPhoto" hidden></label><button class="btn" data-act="tagScan">扫条码加进来</button></div>
    <div class="chips"><span class="kv" style="align-self:center">拍照识别的语言</span>${[['en', '英文'], ['zh', '中英文']].map(([v, n]) => `<button class="chip ${TAG.lang === v ? 'on' : ''}" data-act="tagLang" data-v="${v}">${n}</button>`).join('')}</div>
    <p class="kv" id="tagMsg" aria-live="polite"></p>
    <button class="btn pri wide" data-act="tagCopy">整理并复制</button>
    <div class="center"><button class="link" data-act="tagUndo">还原到整理前</button>　<button class="link" data-act="tagClear">清空</button></div>
    <p class="sub">“整理”只删认错的杂字、并掉多余的空格，不改任何数字；价格和重量请和价签对一眼。复制的内容开头会加一句“超市价签（文字识别，可能有错字）”。文字只留在这台设备上。</p></section>`;

function tagCopyText(t) { // 先用新接口；不行（旧系统、非 https）再用老办法
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(t).then(() => true, () => tagCopyOld(t));
  return Promise.resolve(tagCopyOld(t));
}
function tagCopyOld(t) {
  const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;left:-999px;top:0'; document.body.appendChild(a); a.select(); a.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { } a.remove(); return ok;
}
Object.assign(ACT, {
  tagLang(el) { TAG.lang = el.dataset.v === 'zh' ? 'zh' : 'en'; tagPut('kcal.tagLang', TAG.lang); render(); },
  tagScan() { scanOpen(code => { tagAppend('条码 ' + code); toast('条码加进来了'); }); },
  async tagCopy() {
    const el = document.getElementById('tagT'), raw = el ? el.value : TAG.text;
    if (!raw.trim()) return toast('还没有文字');
    const got = tagClean(raw); if (!got.text.trim()) return toast('整理后什么都没剩下，原文没动');
    if (got.text !== raw) TAG.undo = raw; tagSet(got.text);
    const ok = await tagCopyText('超市价签（文字识别，可能有错字）：\n' + got.text);
    tagMsg(got.dropped ? `去掉了 ${got.dropped} 行杂字。` : '');
    toast(ok ? '整理好，已复制' : '整理好了，但没能复制。长按文字手动复制');
  },
  tagUndo() { if (TAG.undo == null) return toast('没有可以还原的'); tagSet(TAG.undo); TAG.undo = null; tagMsg(''); toast('还原了'); },
  tagClear(el) { if (!TAG.text.trim()) return; if (!confirmTap(el, '再点一次，确认清空')) return; TAG.undo = TAG.text; tagSet(''); tagMsg(''); render(); toast('清空了，点“还原到整理前”可以找回'); },
});
document.addEventListener('input', e => { if (e.target.dataset.in === 'tag') { TAG.text = e.target.value; tagPut('kcal.tag', TAG.text); } });
document.addEventListener('change', e => { const el = e.target; if (el.dataset.in === 'tagPhoto' && el.files[0]) { tagFromPhoto(el.files[0]); el.value = ''; } });
