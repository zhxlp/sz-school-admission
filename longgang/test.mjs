import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await b.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/longgang/index.html');
await p.waitForTimeout(400);
// 默认学年随生日自动选（2021-12 → 2028），这里固定到 2027 再断言
await p.click('.year-switch button[data-year="2027"]'); await p.waitForTimeout(150);

const set = async (o) => p.evaluate((o) => {
  const fire = el => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  for (const [k, v] of Object.entries(o)) {
    if (k.startsWith('r:')) { // radio
      const name = k.slice(2), val = v;
      const el = document.querySelector(`input[name="${name}"][value="${val}"]`);
      if (el) { el.checked = true; fire(el); }
    } else if (k.startsWith('c:')) {
      const el = document.getElementById(k.slice(2));
      if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = v; fire(el); }
    } else {
      const el = document.getElementById(k); if (el) { el.value = v; fire(el); }
    }
  }
}, o);
const read = () => p.evaluate(() => ({
  total: document.getElementById('total').textContent,
  tier: document.querySelector('.tier-badge')?.textContent.split('·')[0].trim(),
  checks: [...document.querySelectorAll('#checks li')].map(li =>
    (li.querySelector('.mark').textContent) + ' ' + li.querySelector('b').textContent),
}));

const cases = [];
// 1. 龙岗户籍 + 自购 + 2020-01-15，2027 学年
await set({ 'r:hukou': 'lg', 'r:inZone': '0', 'r:house': 'buy', birth: '2021-03-10', buyDate: '2020-01-15' });
cases.push(['一类购房(2020-01)', await read(), '100 + 86月*0.05=4.3 → 104.3']);
// 2. 非深户 + 租房 + 社保 2019-07
await set({ 'r:hukou': 'non', 'r:house': 'rent', rentRec: '2024-05-08', rentStart: '2024-06-01', rentEnd: '2027-10-15', socialMonths: 93, 'c:socialOk': true, 'c:socialContinuous': true, 'c:socialOngoing': false, permitEnd: '2027-08-30' });
cases.push(['七类租房 非深户', await read(), '60 + 1.7 + 4.05 = 65.75']);
// 3. 学区户籍 + 租房 → 三类
await set({ 'r:hukou': 'lg', 'r:inZone': '1', 'r:house': 'rent', moveDate: '2020-06-01' });
cases.push(['三类 学区户籍租房', await read(), '90 + 学区户籍(82月=4.1) + 居住(34月=1.7) = 95.8']);
// 4. 民办 + 学区户籍 + 租房 → 五类
await set({ 'r:priv': '1' });
cases.push(['民办 不设三类', await read(), '75 + 4.1 + 1.7 = 80.8']);
// 5. 切到 2028 学年
await p.click('.year-switch button[data-year="2028"]'); await p.waitForTimeout(200);
cases.push(['2028 学年', await read(), '积分截止 2028-04-01，资格线 2027-08-31']);
// 6. 出生太晚
await set({ birth: '2022-05-01' }); await p.waitForTimeout(150);
cases.push(['2028 出生 2022-05', await read(), '符合（≤2022-08-31）']);
await set({ birth: '2022-09-05' }); await p.waitForTimeout(150);
cases.push(['2028 出生 2022-09', await read(), '应为不符合']);

// 7. 用户场景：今天 2026-12 累计 100 月，2028 学年
await set({ 'r:priv': '0', 'r:hukou': 'non', 'r:house': 'rent', birth: '2021-03-10',
            rentRec: '2024-05-08', rentStart: '2024-06-01', rentEnd: '2029-10-15',
            socialMonths: 100, 'c:socialOk': true, 'c:socialContinuous': true, 'c:socialOngoing': true,
            permitEnd: '2028-08-30' });
await p.waitForTimeout(200);
cases.push(['2028 社保 100 月，按继续缴交', await read(), '100 + 15 = 115 月 → 加分 5.15']);
await set({ 'c:socialOngoing': false }); await p.waitForTimeout(150);
cases.push(['同上，关闭「继续缴交」', await read(), '100 月 → 加分 4.4']);

// 8. 入学规则选项卡
await p.click('.tabs button[data-tab="rules"]'); await p.waitForTimeout(200);
const rules = await p.evaluate(() => ({
  visible: !document.getElementById('tab-rules').hidden,
  hiddenOthers: ['calc', 'schools', 'map'].every(k => document.getElementById('tab-' + k).hidden),
  details: document.querySelectorAll('#tab-rules details.rule').length,
  navLinks: document.querySelectorAll('#tab-rules .rule-nav a').length,
  anchorsResolve: [...document.querySelectorAll('#tab-rules .rule-nav a')]
    .every(a => !!document.querySelector(a.getAttribute('href'))),
  tables: document.querySelectorAll('#tab-rules table').length,
  bad: document.getElementById('tab-rules').textContent.includes('undefined'),
}));
console.log('\n■ 入学规则选项卡');
console.log('   可见:', rules.visible, '| 其他选项卡已隐藏:', rules.hiddenOthers);
console.log('   折叠块:', rules.details, '| 目录链接:', rules.navLinks, '| 链接均可定位:', rules.anchorsResolve);
console.log('   表格:', rules.tables, '| 有 undefined:', rules.bad);
await p.click('.tabs button[data-tab="calc"]'); await p.waitForTimeout(150);

// 9. 地图高亮：选中新区块时旧高亮必须消失（回归：#map svg path 选择器写错导致清不掉）
await p.click('.tabs button[data-tab="map"]'); await p.waitForTimeout(600);
const mapIds = await p.evaluate(() => [...document.querySelectorAll('#map path[data-id]')].slice(0, 2).map(x => x.dataset.id));
const clickZone = id => p.evaluate(id => document.querySelector(`#map path[data-id="${id}"]`)
  .dispatchEvent(new MouseEvent('click', { bubbles: true })), id);
const marks = () => p.evaluate(() => ({
  sel: [...document.querySelectorAll('#map path.sel')].map(x => x.dataset.id),
  hit: [...document.querySelectorAll('#map path.hit')].map(x => x.dataset.id),
}));
await clickZone(mapIds[0]); await p.waitForTimeout(120);
const mA = await marks();
await clickZone(mapIds[1]); await p.waitForTimeout(120);
const mB = await marks();
await p.fill('#plon', '114.2512'); await p.fill('#plat', '22.7201');
await p.click('#doLookup'); await p.waitForTimeout(200);
const mC = await marks();
await clickZone(mapIds[0]); await p.waitForTimeout(120);
const mD = await marks();
console.log('\n■ 地图高亮');
console.log('   点 A:', mA.sel, '| 再点 B:', mB.sel, '| 只应剩 B:', mB.sel.length === 1 && mB.sel[0] === mapIds[1]);
console.log('   经纬度判定:', mC.sel, mC.hit, '| 判定后点 A 应清掉红色:', mD.hit.length === 0);

// 10. 招生地段：点学区应显示官方文字地段
const seg = await p.evaluate(() => {
  const ids = ['LG-015', 'LG-009', 'LG-042'];
  return ids.map(id => {
    document.querySelector(`#map path[data-id="${id}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const el = document.querySelector('#mapDetail .seg');
    return { id, cls: el ? el.className : 'MISSING', len: el ? el.querySelector('p').textContent.length : 0,
             head: el ? el.querySelector('.seg-h').textContent : '' };
  });
});
const zonesWithSeg = await p.evaluate(() => window.LG.zones.filter(z => z.seg).length);
console.log('\n■ 招生地段');
console.log('   data.js 有地段的学区:', zonesWithSeg, '/ 131');
for (const x of seg) console.log(`   ${x.id}: ${x.cls} | ${x.head} | ${x.len} 字`);

// 11. 底图 + 列表 + 缩放
await p.waitForTimeout(2500);   // 给底图加载留时间
const base = await p.evaluate(() => ({
  mode: document.getElementById('mapMode').textContent,
  leaflet: !!window.__LG_MAP && window.__LG_MAP.state === 'ready',
  tiles: window.__LG_MAP ? window.__LG_MAP.tiles : 0,
  polys: window.__LG_MAP ? window.__LG_MAP.polys.size : 0,
  list: document.querySelectorAll('#zoneList li[data-id]').length,
}));
await p.fill('#zoneQ', '中海康城'); await p.waitForTimeout(200);
const bySeg = await p.evaluate(() => [...document.querySelectorAll('#zoneList li[data-id]')].map(x => x.dataset.id));
await p.fill('#zoneQ', ''); await p.waitForTimeout(150);
await p.click('#zoneChips button[data-street="坪地"]'); await p.waitForTimeout(150);
const pdi = await p.evaluate(() => document.querySelectorAll('#zoneList li[data-id]').length);
await p.click('#zoneChips button[data-street=""]'); await p.waitForTimeout(150);
await p.click('#zoneList li[data-id="LG-015"]'); await p.waitForTimeout(400);
const picked = await p.evaluate(() => ({
  on: document.querySelector('#zoneList li.on')?.dataset.id,
  sel: [...document.querySelectorAll('#map path.sel')].map(x => x.dataset.id),
  title: document.querySelector('#mapDetail h3')?.textContent.slice(0, 10),
}));
let zoomInfo;
if (base.leaflet) {
  const z0 = await p.evaluate(() => window.__LG_MAP.map.getZoom());
  await p.click('#zoomIn'); await p.waitForTimeout(400);
  const z1 = await p.evaluate(() => window.__LG_MAP.map.getZoom());
  await p.click('#zoomReset'); await p.waitForTimeout(400);
  zoomInfo = `leaflet zoom ${z0} → ${z1}`;
} else {
  const t0 = await p.evaluate(() => document.getElementById('mapG').getAttribute('transform'));
  await p.click('#zoomIn'); await p.waitForTimeout(200);
  const t1 = await p.evaluate(() => document.getElementById('mapG').getAttribute('transform'));
  zoomInfo = `svg ${t0} → ${t1}`;
}
console.log('\n■ 底图 / 列表 / 缩放');
console.log('   底图模式:', base.mode, '| leaflet:', base.leaflet, '| 瓦片:', base.tiles, '| 多边形:', base.polys);
console.log('   列表条目:', base.list, '| 搜「中海康城」:', bySeg.join(','), '| 坪地筛选:', pdi);
console.log('   列表点选:', picked.on, picked.sel, picked.title);
console.log('   缩放:', zoomInfo);

// 12. 列表按 2026 分排序
const firstScore = () => p.evaluate(() => [...document.querySelectorAll('#zoneList li[data-id]')].slice(0, 3)
  .map(li => li.querySelector('.sc').textContent));
await p.selectOption('#zoneSort', 'score-desc'); await p.waitForTimeout(200);
const desc = await firstScore();
await p.selectOption('#zoneSort', 'score-asc'); await p.waitForTimeout(200);
const asc = await firstScore();
const lastRow = await p.evaluate(() => [...document.querySelectorAll('#zoneList li[data-id]')].slice(-1)
  .map(li => li.querySelector('.sc').textContent)[0]);
await p.selectOption('#zoneSort', 'street'); await p.waitForTimeout(200);
console.log('   排序 分↓:', desc.join(' / '), '| 分↑:', asc.join(' / '), '| 无数据垫底:', lastRow);
await p.click('.tabs button[data-tab="calc"]'); await p.waitForTimeout(150);

for (const [n, r, exp] of cases) {
  console.log('\n■', n, '| 期望:', exp);
  console.log('   实得:', r.total, '|', r.tier);
  console.log('   检查:', r.checks.join(' / '));
}

console.log('\nERRORS:', errs.length ? errs : 'none');
await b.close();
