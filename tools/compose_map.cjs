#!/usr/bin/env node
// 行程圖疊字工具:把行程文字疊到「無字插圖」(map-art/bases/)上,輸出 img/ 的行程圖。
// 插圖由 Antigravity 產生、不含任何文字;文字全部由這裡以向量字型排版,避免模型重畫時寫錯字。
//
// 用法:
//   node tools/compose_map.cjs map-art/layouts/<trip>-<ver>.json            # 輸出到 layout.output
//   node tools/compose_map.cjs map-art/layouts/<trip>-<ver>.json --grid g.png  # 插圖加 50px 格線,量座標用
//
// layout 座標一律用插圖原始像素;輸出尺寸 = width/height x scale。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const px = v => `${v}px`;

function elementHtml(e) {
  const pos = `left:${px(e.x)};top:${px(e.y)};` + (e.w ? `width:${px(e.w)};` : '') + (e.h ? `height:${px(e.h)};` : '');
  switch (e.type) {
    case 'title':
      return `<div class="title" style="${pos}font-size:${px(e.size)}">${esc(e.text)}</div>`;
    case 'ribbon':
      return `<div class="ribbon" style="${pos}font-size:${px(e.size)}">${esc(e.text)}</div>`;
    case 'day':
      return `<div class="day fit" data-min="${e.minSize || 8}" style="${pos}font-size:${px(e.size)}">` +
        `<div class="dh"><span class="dn">DAY${e.day}</span><span class="dd">${esc(e.date)}</span><span class="dr">${esc(e.region)}</span></div>` +
        e.lines.map(l => `<div class="dl">${esc(l)}</div>`).join('') + `</div>`;
    case 'tag':
      return `<div class="tag" style="${pos}font-size:${px(e.size || 9)};transform:translate(-50%,-50%)">${esc(e.text).replace(/\n/g, '<br>')}</div>`;
    case 'text':
      return `<div class="txt" style="${pos}font-size:${px(e.size)};text-align:${e.align || 'left'}">${esc(e.text)}</div>`;
    default:
      throw new Error('unknown element type: ' + e.type);
  }
}

function gridHtml(W, H) {
  let g = '';
  for (let x = 0; x <= W; x += 50) g += `<div class="gx" style="left:${x}px"><span>${x}</span></div>`;
  for (let y = 0; y <= H; y += 50) g += `<div class="gy" style="top:${y}px"><span>${y}</span></div>`;
  return g;
}

function buildHtml(L, { bgUrl, grid = false } = {}) {
  const W = L.width, H = L.height, FONT = L.fontFamily || 'LXGW WenKai TC';
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(FONT).replace(/%20/g, '+')}:wght@400;700&display=block">
<style>
html,body{margin:0;padding:0}
#c{position:relative;width:${W}px;height:${H}px;overflow:hidden;font-family:'${FONT}',serif;color:#2f2721}
#c>img{position:absolute;inset:0;width:${W}px;height:${H}px}
#c>div{position:absolute;box-sizing:border-box}
.title{font-weight:700;text-align:center;color:#2b1d14;letter-spacing:.04em;line-height:1;
  text-shadow:0 0 3px #fffdf6,0 0 6px #fffdf6,0 0 10px #fffdf6}
.ribbon{font-weight:700;text-align:center;color:#3a2a22;line-height:1.5;border-radius:999px;
  background:rgba(246,178,186,.78);box-shadow:0 0 0 1.5px rgba(255,255,255,.9)}
.day{line-height:1.38;overflow:visible}
.dh{display:flex;align-items:baseline;gap:.35em;margin-bottom:.15em;white-space:nowrap}
.dn{font-weight:700;font-size:1.55em;color:#2b1d14;padding:0 .18em;line-height:1.1}
.dd{font-weight:700;font-size:1.12em}
.dr{font-weight:700;font-size:1.28em}
.dl{font-weight:700;color:#241b15;white-space:nowrap;overflow:hidden}
.tag{background:rgba(255,255,255,.93);border:1px solid rgba(120,100,80,.35);border-radius:7px;
  padding:1px 6px;text-align:center;font-weight:700;line-height:1.2;white-space:nowrap;color:#2f2721}
.txt{font-weight:700;line-height:1.25}
.gx{position:absolute;top:0;bottom:0;width:0;border-left:1px solid rgba(255,0,0,.55)}
.gy{position:absolute;left:0;right:0;height:0;border-top:1px solid rgba(0,0,255,.55)}
.gx span,.gy span{position:absolute;font:bold 9px sans-serif;color:#fff;background:rgba(0,0,0,.6);padding:0 2px}
.gy span{left:2px}
</style></head><body><div id="c"><img src="${esc(bgUrl || '')}">
${grid ? gridHtml(W, H) : L.elements.map(elementHtml).join('\n')}
</div></body></html>`;
}

// PNG 檔頭的寬高(IHDR)
function pngSize(buf) {
  if (buf.slice(1, 4).toString() !== 'PNG') throw new Error('not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function loadTrips() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data/trips.js'), 'utf8'), ctx);
  return ctx.window.TRIPS;
}

// 檢查 layout 與行程資料是否一致:天數、日期,以及每張 DAY 卡片的文字
// 只能用到當天行程(日期、主題、時間欄、內容)裡出現過的字;
// 其他標籤(縮圖名牌、地圖站名、底欄)只能用整趟行程資料裡出現過的字。
// 標題、地理名稱等不屬於行程內容的字,在該元素加 "free": true 豁免,需人工核對。
const IGNORE = /[\s　、；。，,・·（）()「」：:／/\-–—→~～!！?？0-9]/g;
const normDate = s => String(s).replace(/\s+/g, '');
function checkLayout(L, trip) {
  const problems = [];
  if (!trip) return [`找不到行程 ${L.trip}`];
  const days = L.elements.filter(e => e.type === 'day');
  const want = trip.days.map(d => d.day).join(',');
  const got = days.map(d => d.day).join(',');
  if (want !== got) problems.push(`DAY 卡片 ${got} 與行程天數 ${want} 不一致`);
  const unknown = (line, hay) => {
    const chars = [...String(line).replace(IGNORE, '').replace(/[A-Za-z]+/g, '')];
    return [...new Set(chars.filter(c => !hay.includes(c)))]
      .concat((String(line).match(/[A-Za-z]+/g) || []).filter(w => !hay.includes(w)));
  };
  for (const e of days) {
    const d = trip.days.find(x => x.day === e.day);
    if (!d) continue;
    if (normDate(e.date) !== normDate(d.date)) problems.push(`DAY${e.day} 日期 ${e.date} 與行程 ${d.date} 不一致`);
    const hay = [d.date, d.theme, ...(d.items || []).flatMap(i => [i.time, i.text])].join(' ');
    for (const line of [e.region, ...e.lines]) {
      const bad = unknown(line, hay);
      if (bad.length) problems.push(`DAY${e.day}「${line}」有行程裡沒有的字:${bad.join(' ')}`);
    }
  }
  const tripHay = JSON.stringify(trip);
  for (const e of L.elements.filter(e => e.type !== 'day' && !e.free)) {
    const bad = unknown(e.text, tripHay);
    if (bad.length) problems.push(`「${e.text}」有行程裡沒有的字:${bad.join(' ')}`);
  }
  return problems;
}

async function render(layoutPath, { gridOut } = {}) {
  const { chromium } = require('playwright');
  const L = JSON.parse(fs.readFileSync(layoutPath, 'utf8'));
  const bgPath = path.resolve(path.dirname(layoutPath), L.background);
  const size = pngSize(fs.readFileSync(bgPath));
  if (size.width !== L.width || size.height !== L.height) throw new Error(`插圖尺寸 ${size.width}x${size.height} 與 layout ${L.width}x${L.height} 不符`);
  if (!gridOut) {
    const problems = checkLayout(L, loadTrips().find(t => t.id === L.trip));
    if (problems.length) throw new Error('文字與行程資料不一致:\n' + problems.join('\n'));
  }
  const out = gridOut || path.join(ROOT, L.output);
  const scale = gridOut ? 1 : (L.scale || 2);
  const tmp = path.join(require('node:os').tmpdir(), `compose-map-${process.pid}.html`);
  fs.writeFileSync(tmp, buildHtml(L, { bgUrl: 'file://' + bgPath, grid: !!gridOut }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: L.width, height: L.height }, deviceScaleFactor: scale });
    await page.goto('file://' + tmp, { waitUntil: 'networkidle' });
    const font = L.fontFamily || 'LXGW WenKai TC';
    const allText = L.elements.map(e => [e.text, e.date, e.region, ...(e.lines || [])].join('')).join('') + 'DAY0123456789';
    const report = await page.evaluate(async ([font, text]) => {
      await document.fonts.load(`700 16px "${font}"`, text);
      await document.fonts.ready;
      const tooBig = d => d.scrollHeight > d.clientHeight + 0.5 ||
        [...d.querySelectorAll('.dl')].some(l => l.scrollWidth > l.clientWidth + 0.5);
      const out = [];
      // 每行依 layout 斷點不自動換行;超出框寬或框高就整卡縮字,直到放得下或達到下限
      for (const d of document.querySelectorAll('.fit')) {
        let s = parseFloat(d.style.fontSize); const min = parseFloat(d.dataset.min);
        while (tooBig(d) && s > min) { s -= 0.25; d.style.fontSize = s + 'px'; }
        out.push({ day: d.querySelector('.dn').textContent, size: s, overflow: tooBig(d) });
      }
      return { fontLoaded: document.fonts.check(`700 16px "${font}"`, text.slice(0, 40)), days: out };
    }, [font, allText]);
    if (!gridOut && !report.fontLoaded) throw new Error(`字型 ${font} 未載入(需要網路)`);
    const overflow = report.days.filter(d => d.overflow);
    if (overflow.length) throw new Error('卡片文字縮到下限仍放不下:' + overflow.map(d => d.day).join(','));
    const ext = path.extname(out).toLowerCase();
    await page.locator('#c').screenshot(ext === '.jpg' || ext === '.jpeg' ? { path: out, type: 'jpeg', quality: L.jpegQuality || 90 } : { path: out });
    return { out: path.relative(ROOT, out), size: `${L.width * scale}x${L.height * scale}`, days: report.days };
  } finally {
    await browser.close();
    fs.rmSync(tmp, { force: true });
  }
}

module.exports = { buildHtml, checkLayout, pngSize, loadTrips };

if (require.main === module) {
  const [layoutPath, ...rest] = process.argv.slice(2);
  if (!layoutPath) { console.error('用法: node tools/compose_map.cjs <layout.json> [--grid out.png]'); process.exit(2); }
  const gi = rest.indexOf('--grid');
  render(path.resolve(layoutPath), { gridOut: gi >= 0 ? path.resolve(rest[gi + 1]) : null })
    .then(r => console.log(JSON.stringify(r, null, 1)))
    .catch(e => { console.error(e.message || e); process.exit(1); });
}
