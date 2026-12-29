import { chromium } from 'playwright-core';

const URL = process.env.URL || 'file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/longhua/index.html';
const out = [];
const ok = (name, cond, extra = '') => out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  → ' + extra : ''}`);

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'load' });
await page.waitForTimeout(400);

// ── 1. 基本 ──
ok('标题', (await page.title()).includes('龙华'));
ok('数据 71 个学区', await page.evaluate(() => window.LH.zones.length === 71));
ok('默认：非深户 + 网格登记（其他类）', await page.evaluate(() =>
  document.querySelector('input[name="hukou"]:checked').value === 'non' &&
  document.querySelector('input[name="house"]:checked').value === 'other'));

// ── 2. 一类场景：龙华户籍 + 商品房 ──
await page.click('input[name="hukou"][value="longhua"]');
await page.click('input[name="house"][value="buy"]');
await page.waitForTimeout(200);
await page.fill('#buyDate', '2019-06-01');
await page.fill('#moveDate', '2015-01-01');
await page.waitForTimeout(250);
ok('龙华户籍＋商品房 = 第一类', (await page.textContent('#tierNo')).trim() === '第一类');
// 2028：居住 2019-06→2028-03 = 105 月；户籍 2015-01→2028-03 = 158 月
const s1 = parseFloat(await page.textContent('#total'));
ok('积分 60+(105+158)×0.1=86.3', Math.abs(s1 - 86.3) < 0.02, String(s1));

const v1 = await page.$$eval('.match-table .v', els => [...new Set(els.map(e => e.textContent.trim()))]);
ok('一类出现「稳」判定', v1.includes('稳'), v1.join(',') );

// 一类应该能报华师大附的单片学区（1、2、5类）
const hd1 = await page.evaluate(() => {
  const tr = [...document.querySelectorAll('.match-table tr')]
    .find(t => {
    const n = t.querySelector('.n').textContent;
    return n.includes('华东师范大学附属深圳龙华学校') && !n.includes('未来小学');
  });
  return tr ? tr.className + '|' + t_text(tr) : 'missing';
  function t_text(el) { return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 70); }
});
ok('一类可报华师大附集团（非 bad）', hd1 !== 'missing' && !hd1.startsWith('bad'), hd1);

// ── 3. 非深户 + 租房 ──
await page.click('input[name="hukou"][value="non"]');
await page.click('input[name="house"][value="rent"]');
await page.fill('#rentDate', '2026-07-01');
await page.fill('#rentEnd', '2028-10-31');
await page.fill('#socialMonths', '60');
await page.fill('#permitMonths', '40');
await page.waitForTimeout(300);
ok('非深户＋租房 = 第六类', (await page.textContent('#tierNo')).trim() === '第六类');
const chk = await page.$$eval('.chk-row', els => els.map(e => e.className + '|' + e.textContent.trim()));
ok('租赁签发日合格', chk.some(c => c.includes('签发日合格')));
ok('租期覆盖到 2028-09-30 后', chk.some(c => c.includes('租期覆盖')));

await page.fill('#rentDate', '2027-09-15');
await page.waitForTimeout(250);
ok('签发日逾期 → 没有公办资格', (await page.$$eval('.chk-row.bad', e => e.map(x => x.textContent).join(''))).includes('没有公办申请资格'));

await page.fill('#rentDate', '2026-07-01');
await page.waitForTimeout(300);

// 六类报不了华师大附集团（1、2、5类 / 1-5类 都不含 6）
const hd6 = await page.evaluate(() => {
  const tr = [...document.querySelectorAll('.match-table tr')]
    .find(t => {
    const n = t.querySelector('.n').textContent;
    return n.includes('华东师范大学附属深圳龙华学校') && !n.includes('未来小学');
  });
  return tr ? tr.className + '|' + tr.querySelector('.w').textContent.trim() : 'missing';
});
ok('六类报不了华师大附集团', hd6.startsWith('bad') && hd6.includes('只接受'), hd6);

// ── 4. 学校库 ──
await page.click('nav.tabs button[data-tab="schools"]');
await page.waitForTimeout(300);
const total = await page.$$eval('#schoolRows tr', e => e.length);
ok('学校库 96 行（公办 71 + 民办 25）', total === 96, String(total));
const first = await page.$eval('#schoolRows tr td.strong', e => e.textContent.trim());
ok('默认按类别 → 分数（首行 三类 70.3）', first.includes('70.3'), first);
await page.selectOption('#fScope', 'mine');
await page.waitForTimeout(250);
const mine = await page.$$eval('#schoolRows tr', e => e.length);
ok('「我能报的」66 个学区', mine === 66, String(mine));
await page.selectOption('#fScope', '');
await page.waitForTimeout(200);
await page.click('#schoolRows tr');
await page.waitForTimeout(250);
ok('点行打开详情', await page.evaluate(() => !document.getElementById('schoolDetail').hidden));
ok('详情含接受类型', (await page.textContent('#schoolDetail')).includes('接受申请学位类型'));
ok('详情标公办', (await page.textContent('#schoolDetail')).includes('公办'));

// 公办 / 民办
const kinds = await page.$$eval('#schoolRows tr', rs => rs.map(r => r.querySelector('.kind').textContent.trim()));
ok('每行都有性质标签', kinds.length === 96 && kinds.every(t => /公办|民办/.test(t)), kinds.slice(0, 2).join('/'));
await page.selectOption('#fKind', '民办');
await page.waitForTimeout(250);
const pv = await page.$$eval('#schoolRows tr', e => e.length);
ok('筛选民办 25 所（22 受委托 + 3 未受委托）', pv === 25, String(pv));
const subs = await page.$$eval('#schoolRows tr', rs => rs.map(r => r.cells[2].textContent.trim()));
const yes = subs.filter(t => t === '受委托').length, no = subs.filter(t => t === '未受委托').length;
ok('补贴列区分受委托 / 未受委托', yes === 22 && no === 3, `${yes} / ${no}`);
const pvScore = await page.$eval('#schoolRows tr td.strong', e => e.textContent.trim());
ok('民办没有录取线', pvScore === '—', pvScore);
await page.click('#schoolRows tr');
await page.waitForTimeout(250);
const pvDetail = await page.textContent('#schoolDetail');
ok('民办详情讲清不划学区但按积分', pvDetail.includes('按学位类型 + 积分') && pvDetail.includes('不划学区'));
await page.evaluate(() => {
  const r = [...document.querySelectorAll('#schoolRows tr')].find(x => x.textContent.includes('未受委托'));
  r.click();
});
await page.waitForTimeout(250);
ok('未受委托详情标注没有学位补贴', (await page.textContent('#schoolDetail')).includes('只有「两免」补助'));
await page.selectOption('#fKind', '');

// ── 5. 地图 ──
await page.click('nav.tabs button[data-tab="map"]');
await page.waitForTimeout(9000);
const mapState = await page.evaluate(() => {
  const m = window.__LH_MAP;
  return m ? { state: m.state, tiles: m.tiles, polys: m.polys.size } : { state: 'none' };
});
ok('Leaflet 底图就绪', mapState.state === 'ready' && mapState.polys === 71, JSON.stringify(mapState));
ok('学区列表 71 条', (await page.$$eval('#zoneList li', e => e.length)) === 71);

await page.click('#zoneList li:nth-child(3)');
await page.waitForTimeout(500);
ok('学区详情有招生范围', (await page.textContent('#mapDetail')).includes('2026 招生范围'));

// 重叠：在浏览器里找出同时命中 ≥2 个学区的点，换算成屏幕坐标后点击
const overlap = await page.evaluate(() => {
  const m = window.__LH_MAP;
  const at = window.__LH_ZONES_AT;          // 入参 {lat, lng}
  const pts = [...window.__LH_WGS.values()].flat().flat();   // 每项是 [lat, lng]
  const la0 = Math.min(...pts.map(p => p[0])), la1 = Math.max(...pts.map(p => p[0]));
  const lo0 = Math.min(...pts.map(p => p[1])), lo1 = Math.max(...pts.map(p => p[1]));
  const N = 90, dla = (la1 - la0) / N, dlo = (lo1 - lo0) / N;
  for (let i = 1; i < N - 1; i++) for (let j = 1; j < N - 1; j++) {
    const lat = la0 + dla * i, lng = lo0 + dlo * j;
    const hits = at({ lat, lng });
    if (hits.length < 2) continue;
    const nb = [[1,0],[-1,0],[0,1],[0,-1]].every(([di,dj]) =>
      at({ lat: la0 + dla*(i+di), lng: lo0 + dlo*(j+dj) }).length >= 1);
    if (nb) return { lat, lng, hits };
  }
  return null;
});
if (overlap) {
  await page.click('#zoomReset');           // 先回到全区视野，保证重叠点在容器内
  await page.waitForTimeout(900);
  const pt = await page.evaluate(o => {
    const p = window.__LH_MAP.map.latLngToContainerPoint([o.lat, o.lng]);
    const box = document.getElementById('leafletMap').getBoundingClientRect();
    return { x: box.left + p.x, y: box.top + p.y };
  }, overlap);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(500);
  const txt = await page.textContent('#mapDetail');
  ok('重叠点列出多个学区', txt.includes('还命中'), overlap.hits.join('/') + ' → ' + txt.replace(/\s+/g, ' ').slice(0, 60));
} else ok('重叠点列出多个学区', false, '未找到重叠点');

// ── 6. 规则 ──
await page.click('nav.tabs button[data-tab="rules"]');
await page.waitForTimeout(250);
ok('规则 9 个折叠块', (await page.$$eval('details.rule', e => e.length)) === 9);
ok('民办 22 所', (await page.$$eval('#privList span', e => e.length)) === 22);
ok('时钟 2028-03-31', (await page.textContent('#r-scorecut')).trim() === '2028-03-31');
await page.click('.year-switch [data-year="2027"]');
await page.waitForTimeout(500);
ok('切 2027 后 2027-03-31', (await page.textContent('#r-scorecut')).trim() === '2027-03-31');
ok('2027 出生截止 2021-08-31', (await page.textContent('#r-birth')).trim() === '2021-08-31');

ok('无 console 错误', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(out.join('\n'));
console.log('\n' + out.filter(x => x.startsWith('FAIL')).length + ' failed / ' + out.length);
await browser.close();
