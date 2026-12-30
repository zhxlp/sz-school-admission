import { chromium } from 'playwright-core';

const URL = process.env.URL || 'file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/luohu/index.html';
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
ok('标题', (await page.title()).includes('罗湖'));
ok('数据 76 所学校', await page.evaluate(() => window.LH.schools.length === 76));
ok('默认：非深户 + 租特殊房产（网格登记）= F 类', (await page.textContent('#tierNo')).trim() === 'F 类');
ok('默认选中「租特殊房产」且显示网格登记日期', await page.isChecked('input[name="house"][value="reg"]') && await page.isVisible('#f_reg'));
ok('默认基础分 60', (await page.textContent('#total')).trim() === '60');
ok('默认学年 2028', (await page.getAttribute('.year-switch [data-year="2028"]', 'aria-pressed')) === 'true');

// ── 2. A 类：学区户籍 + 商品房 ──
await page.click('input[name="hukou"][value="zone"]');
await page.click('input[name="house"][value="buy"]');
await page.fill('#buyDate', '2019-06-01');
await page.waitForTimeout(300);
ok('学区户籍 + 商品房 = A 类', (await page.textContent('#tierNo')).trim() === 'A 类');
ok('A 类 100+107×0.3+1=133.1', Math.abs(parseFloat(await page.textContent('#total')) - 133.1) < 0.05, await page.textContent('#total'));

// ── 3. 非深户：红本 + 社保 ──
await page.click('input[name="hukou"][value="non"]');
await page.click('input[name="house"][value="rent"]');
await page.fill('#rentDate', '2026-04-01');
await page.fill('#rentEnd', '2028-10-31');
await page.fill('#socialMonths', '100');
await page.fill('#socialEnd', '2028-08-31');
await page.waitForTimeout(300);
ok('非深户 + 红本租房 = F 类', (await page.textContent('#tierNo')).trim() === 'F 类');
ok('F 类 60+10.4+1=71.4', Math.abs(parseFloat(await page.textContent('#total')) - 71.4) < 0.05, await page.textContent('#total'));
const checks = await page.textContent('#checks');
ok('红本发证合格', checks.includes('红本初始发证 2026-04-01 合格'));
ok('租期覆盖到 2028-09-30', checks.includes('覆盖到 2028-09-30'));
ok('居住证报名时有效', checks.includes('报名时有效'));

// ── 4. 加分 ──
await page.check('#bothHukou');
await page.check('#bothSocial');
await page.check('#fiveYears');
await page.waitForTimeout(300);
ok('双户籍 +2、双社保 +2、满五年 +1', Math.abs(parseFloat(await page.textContent('#total')) - 76.4) < 0.05, await page.textContent('#total'));

// ── 5. 不合格情形 ──
await page.fill('#socialMonths', '10');
await page.waitForTimeout(300);
ok('社保不满 1 年 → 不合格', (await page.textContent('#checks')).includes('不满 1 年'));
await page.fill('#socialMonths', '100');
await page.fill('#rentDate', '2030-01-01');
await page.waitForTimeout(300);
ok('红本发证晚于截止日 → 不合格', (await page.textContent('#checks')).includes('不合格'));
await page.fill('#rentDate', '2026-04-01');
await page.waitForTimeout(250);

// ── 6. 学校库 ──
await page.click('nav.tabs button[data-tab="schools"]');
await page.waitForTimeout(400);
ok('学校库 76 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 76);
ok('有边界 50 所', await page.evaluate(() => window.LH.meta.withPoly === 50));
const first = await page.$eval('#schoolRows tr td.strong', e => e.textContent.trim());
ok('默认按 2026 类别 → 分数（首行 A 类）', first.includes('百雅实验'), first);
await page.selectOption('#fType', '民办');
await page.waitForTimeout(300);
ok('筛选民办 11 所', (await page.$$eval('#schoolRows tr', e => e.length)) === 11);
await page.click('#schoolRows tr');
await page.waitForTimeout(200);
ok('民办详情含受委托', (await page.textContent('#schoolDetail')).includes('受委托'));
await page.selectOption('#fType', '');
await page.waitForTimeout(250);

// ── 7. 地图 ──
await page.click('nav.tabs button[data-tab="map"]');
await page.waitForTimeout(3500);
ok('Leaflet 底图就绪', await page.evaluate(() => !!window.L));
ok('学区列表 50 所', (await page.$$eval('#zoneList li', e => e.length)) === 50);
const hit = await page.evaluate(() => {
  const w = window.__LH_WGS;
  const first = [...w.entries()][0];
  const [lat, lng] = first[1][0][0];
  return window.__LH_AT({ lat, lng });
});
ok('点面判定命中（大学区多校）', hit.length >= 3, hit.join('/'));

// ── 8. 规则 ──
await page.click('nav.tabs button[data-tab="rules"]');
await page.waitForTimeout(250);
ok('规则 10 个折叠块', (await page.$$eval('details.rule', e => e.length)) === 10);
ok('规则含类别优先', (await page.textContent('#tab-rules')).includes('类别优先'));

await page.click('nav.tabs button[data-tab="calc"]');
await page.click('.year-switch [data-year="2027"]');
await page.waitForTimeout(300);
ok('切 2027 后出生截止 2021-08-31', (await page.textContent('#birthHint')).includes('2021-08-31'));
ok('切 2027 后红本截止 2026-04-30', (await page.textContent('#rentBy')) === '2026-04-30');
ok('无 console 错误', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log(out.join('\n'));
console.log(`\n${out.filter(x => x.startsWith('FAIL')).length} failed / ${out.length}`);
await browser.close();
