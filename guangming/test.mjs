import { chromium } from 'playwright-core';

const URL = process.env.URL || 'file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/guangming/index.html';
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
ok('标题', (await page.title()).includes('光明'));
ok('数据 67 所学校', await page.evaluate(() => window.GM.schools.length === 67));
ok('默认：非深户 + 无红本 = 第八类', (await page.textContent('#tierNo')).trim() === '第八类');
ok('默认基础分 20', (await page.textContent('#total')).trim() === '20');
ok('默认学年 2028', (await page.getAttribute('.year-switch [data-year="2028"]', 'aria-pressed')) === 'true');
await page.click('.year-switch [data-year="2027"]');
await page.waitForTimeout(250);

// ── 2. 一类：学区内光明户籍 + 产权房 ──
await page.click('input[name="hukou"][value="gm_in"]');
await page.click('input[name="house"][value="buy"]');
await page.fill('#buyDate', '2019-06-01');
await page.fill('#moveDate', '2015-01-01');
await page.waitForTimeout(250);
ok('光明学区内户籍＋产权房 = 第一类', (await page.textContent('#tierNo')).trim() === '第一类');
const t1 = parseFloat(await page.textContent('#total'));
// 90 + 居住 95 月×0.1 + 入户 148 月×0.1 = 114.3
ok('一类积分 90+(95+148)×0.1=114.3', Math.abs(t1 - 114.3) < 0.05, String(t1));
const verdicts = await page.$$eval('.match-table .v', els => [...new Set(els.map(e => e.textContent.trim()))]);
ok('一类出现「稳」', verdicts.includes('稳'), verdicts.join(','));
ok('能报清单覆盖 49 所公办', (await page.$$eval('.match-table tr', e => e.length)) === 49);

// ── 3. 两套资格时钟：深户 vs 非深户 ──
await page.click('input[name="house"][value="rent"]');
await page.fill('#rentDate', '2026-05-01');
await page.fill('#rentEnd', '2027-10-31');
await page.waitForTimeout(250);
const szCheck = await page.$$eval('.chk-row', e => e.map(x => x.textContent).join(''));
ok('深户 2026-05 备案仍合格（截止 2027-04-30）', szCheck.includes('租赁凭证发证日合格'));
await page.click('input[name="hukou"][value="non"]');
await page.waitForTimeout(250);
const nonCheck = await page.$$eval('.chk-row', e => e.map(x => x.textContent).join(''));
ok('非深户同日期不合格（截止 2026-04-30）', nonCheck.includes('晚于 2026-04-30'));
ok('非深户＋租房 = 第八类', (await page.textContent('#tierNo')).trim() === '第八类');

// 租期
await page.fill('#rentDate', '2026-04-01');
await page.fill('#rentEnd', '2027-08-31');
await page.waitForTimeout(250);
ok('租期未覆盖 9/30 → 不合格', (await page.textContent('#checks')).includes('未覆盖'));
await page.fill('#rentEnd', '2027-10-31');
await page.waitForTimeout(250);
ok('租期覆盖到 2027-09-30 后', (await page.textContent('#checks')).includes('覆盖到 2027-09-30'));

// 无红本：居住信息登记（城中村常见）
await page.click('input[name="house"][value="reg"]');
await page.fill('#regDate', '2025-04-01');
await page.waitForTimeout(300);
ok('无红本可申请', (await page.textContent('#checks')).includes('可以申请'));
const regTotal = parseFloat(await page.textContent('#total'));
ok('无红本不积分（只剩基础分）', Math.abs(regTotal - 20) < 0.001, `total=${regTotal}`);
await page.fill('#regDate', '2026-05-01');
await page.waitForTimeout(250);
ok('非深户居住登记晚于 2026-04-30 → 不合格', (await page.textContent('#checks')).includes('晚于 2026-04-30'));
await page.click('input[name="house"][value="rent"]');
await page.waitForTimeout(250);

// 社保起缴
await page.fill('#socialStart', '2026-06');
await page.waitForTimeout(250);
ok('社保起缴晚于 2026-05 → 不合格', (await page.textContent('#checks')).includes('晚于 2026-05'));
await page.fill('#socialStart', '2026-05');
await page.waitForTimeout(300);

// 社保累计月数直填（填今天的月数；继续缴交勾掉，便于算准）
const sm0 = parseFloat(await page.textContent('#total'));
await page.uncheck('#socialOngoing');
await page.fill('#socialMonths', '60');
await page.waitForTimeout(300);
const sm1 = parseFloat(await page.textContent('#total'));
ok('社保累计月数直填覆盖折算', Math.abs(sm1 - sm0 - 4.8) < 0.001, `${sm0} → ${sm1}（60 个月应比折算的 12 个月多 4.8）`);
ok('明细标注手填的累计月数', (await page.textContent('#breakdown')).includes('（手填）'));
await page.check('#socialOngoing');
await page.waitForTimeout(300);
const sm2 = parseFloat(await page.textContent('#total'));
ok('继续缴交自动补到 4/30', sm2 > sm1, `${sm1} → ${sm2}`);
ok('检查项写明今天月数 + 补交月数', (await page.textContent('#checks')).includes('继续缴交'));
await page.uncheck('#socialOngoing');
await page.fill('#socialMonths', '');
await page.waitForTimeout(250);

// 居住证有效期
await page.fill('#permitEnd', '2027-01-01');
await page.waitForTimeout(250);
ok('居住证早于报名过期 → 不合格', (await page.textContent('#checks')).includes('已过期'));
await page.fill('#permitEnd', '2028-08-31');
await page.waitForTimeout(250);
ok('居住证有效期内 → 合格', (await page.textContent('#checks')).includes('报名时有效'));

// 持证时长只显示、不计分
const pv0 = parseFloat(await page.textContent('#total'));
await page.fill('#permitMonths', '80');
await page.waitForTimeout(250);
const tip = await page.textContent('#permitHint');
ok('持证月数提示不计分', tip.includes('持证 80 个月') && tip.includes('不计分'), tip.slice(0, 40));
const pv1 = parseFloat(await page.textContent('#total'));
ok('持证月数不影响积分', Math.abs(pv0 - pv1) < 0.001, `${pv0} vs ${pv1}`);

// 双居住证 +1
const before = parseFloat(await page.textContent('#total'));
await page.check('#permitBoth');
await page.waitForTimeout(250);
const after = parseFloat(await page.textContent('#total'));
ok('双居住证固定 +1 分', Math.abs(after - before - 1) < 0.001, `${before} → ${after}`);
await page.uncheck('#permitBoth');

// ── 4. 学校库 ──
await page.click('nav.tabs button[data-tab="schools"]');
await page.waitForTimeout(300);
ok('学校库 67 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 67);
const first = await page.$eval('#schoolRows tr td.strong', e => e.textContent.trim());
ok('默认按模拟类别 → 分数（首行 一类 120.35）', first.includes('120.35'), first);
await page.selectOption('#fKind', '民办');
await page.waitForTimeout(250);
ok('筛选民办 12 所', (await page.$$eval('#schoolRows tr', e => e.length)) === 12);
ok('民办全部受委托', (await page.textContent('#schoolRows')).includes('受委托') && !(await page.textContent('#schoolRows')).includes('未受委托'));
ok('民办显示学费', (await page.textContent('#schoolRows')).includes('14000'));
await page.click('#schoolRows tr');
await page.waitForTimeout(250);
const pvDetail = await page.textContent('#schoolDetail');
ok('民办详情含学费与登记先后', pvDetail.includes('小学学杂费') && pvDetail.includes('登记先后'));
await page.selectOption('#fKind', '公办');
await page.waitForTimeout(250);
await page.click('#schoolRows tr');
await page.waitForTimeout(250);
const pubDetail = await page.textContent('#schoolDetail');
ok('公办详情含地址与社区学区', pubDetail.includes('地址') && pubDetail.includes('招生学区'));

// ── 5. 地图 ──
await page.click('nav.tabs button[data-tab="map"]');
await page.waitForTimeout(9000);
const mapState = await page.evaluate(() => ({
  leaflet: !!document.querySelector('.leaflet-container'),
  list: document.querySelectorAll('#zoneList li').length,
  noPoly: [...document.querySelectorAll('#zoneList li')].filter(li => li.textContent.includes('无边界')).length,
}));
ok('Leaflet 底图就绪', mapState.leaflet);
ok('学区列表 49 所', mapState.list === 49, String(mapState.list));
ok('4 所新校标注无边界', mapState.noPoly === 4, String(mapState.noPoly));
const hit = await page.evaluate(() => {
  const [id, rings] = [...window.__GM_WGS.entries()][0];
  const pts = rings[0];
  const lat = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const lng = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return window.__GM_AT({ lat, lng });
});
ok('点面判定命中（重叠区可多校）', hit.length >= 1, hit.join('/'));

// ── 6. 规则与学年 ──
await page.click('nav.tabs button[data-tab="rules"]');
await page.waitForTimeout(200);
ok('规则 10 个折叠块', (await page.$$eval('details.rule', e => e.length)) === 10);
ok('规则含第三志愿必须民办', (await page.textContent('#tab-rules')).includes('第三志愿必须是民办'));
await page.click('.year-switch [data-year="2028"]');
await page.waitForTimeout(300);
ok('切 2028 后出生截止 2022-08-31', (await page.textContent('#birthHint')).includes('2022-08-31'));
ok('切 2028 后社保起缴改 2027-05', (await page.textContent('#socialReq')).includes('2027 年 5 月'));
ok('无 console 错误', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log(out.join('\n'));
console.log(`\n${out.filter(x => x.startsWith('FAIL')).length} failed / ${out.length}`);
await browser.close();
