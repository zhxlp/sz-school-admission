import { chromium } from 'playwright-core';

const URL = process.env.URL || 'file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/futian/index.html';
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
ok('标题', (await page.title()).includes('福田'));
ok('数据 82 所学校', await page.evaluate(() => window.FT.schools.length === 82));
ok('默认第六类型（非深户 + 租房）', (await page.textContent('#tierNo')).trim() === '第六类型');
ok('默认非深户', (await page.isChecked('input[name="hukou"][value="non"]')));
ok('默认学年 2028', (await page.getAttribute('.year-switch [data-year="2028"]', 'aria-pressed')) === 'true');
ok('默认出生截止 2022-08-31', (await page.textContent('#birthHint')).includes('2022-08-31'));
ok('默认显示租房字段', await page.isVisible('#f_rent'));
ok('默认无房 +2 提示', (await page.textContent('#checks')).includes('无房'));
const defTotal = parseFloat(await page.textContent('#total'));
ok('默认总分在 75–80', defTotal >= 75 && defTotal <= 80, String(defTotal));
const bd0 = await page.textContent('#breakdown');
ok('拆分含基础分/居住/社保', ['基础分', '居住加分', '社保加分'].every(k => bd0.includes(k)));

// ── 2. 六类型 ──
await page.click('input[name="house"][value="buy"]');
await page.waitForTimeout(250);
ok('购房 + 入户 = 第一类型', (await page.textContent('#tierNo')).trim() === '第一类型');
await page.click('input[name="inProp"][value="no"]');
await page.waitForTimeout(250);
ok('购房 + 未入户 = 第二类型', (await page.textContent('#tierNo')).trim() === '第二类型');
await page.click('input[name="house"][value="special"]');
await page.waitForTimeout(200);
ok('特殊房产 + 未入户 = 第四类型', (await page.textContent('#tierNo')).trim() === '第四类型');
await page.click('input[name="inProp"][value="yes"]');
await page.waitForTimeout(250);
ok('特殊房产 + 入户 = 第三类型', (await page.textContent('#tierNo')).trim() === '第三类型');
await page.click('input[name="house"][value="rent"]');
await page.click('input[name="hukou"][value="ft"]');
await page.waitForTimeout(250);
ok('租房 + 福田户籍 = 第五类型', (await page.textContent('#tierNo')).trim() === '第五类型');
await page.click('input[name="hukou"][value="other"]');
await page.waitForTimeout(250);
ok('租房 + 其他区深户 = 第六类型', (await page.textContent('#tierNo')).trim() === '第六类型');

// ── 3. 购房精确计算：80 + 9.4 + 6 = 95.4 ──
await page.click('input[name="hukou"][value="ft"]');
await page.click('input[name="house"][value="buy"]');
await page.click('input[name="inProp"][value="yes"]');
await page.fill('#buyDate', '2020-06-01');
await page.uncheck('#ongoing');
await page.fill('#socialMonths', '60');
await page.waitForTimeout(350);
ok('购房 2020-06 → 2028-04 满 94 月', (await page.textContent('#checks')).includes('94 个月'));
const t95 = parseFloat(await page.textContent('#total'));
ok('第一类型 95.4 分', Math.abs(t95 - 95.4) < 0.05, String(t95));
ok('拆分居住 9.4', (await page.textContent('#breakdown')).includes('9.4'));

// ── 4. 租房 + 无房 +2（计入 10 分上限）──
await page.click('input[name="house"][value="rent"]');
await page.fill('#rentDate', '2024-01-01');
await page.fill('#rentEnd', '2028-12-31');
await page.check('#noHouse');
await page.waitForTimeout(350);
const t78 = parseFloat(await page.textContent('#total'));
ok('租房 51 月 5.1 + 无房 2 + 社保 6 = 78.1', Math.abs(t78 - 78.1) < 0.06, String(t78));
await page.uncheck('#noHouse');
await page.waitForTimeout(300);
const t76 = parseFloat(await page.textContent('#total'));
ok('去掉无房 → 76.1', Math.abs(t76 - 76.1) < 0.06, String(t76));

// ── 5. 资格不合格 ──
await page.fill('#rentDate', '2028-01-01');
await page.waitForTimeout(300);
ok('租房材料晚于截止日 → 不合格', (await page.textContent('#checks')).includes('资格不成立'));
await page.fill('#rentEnd', '2028-01-01');
await page.waitForTimeout(250);
ok('租期未覆盖 → 不合格', (await page.textContent('#checks')).includes('未覆盖'));

// ── 6. 社保上限、大学区 +10 ──
await page.fill('#rentDate', '2024-01-01');
await page.fill('#rentEnd', '2028-12-31');
await page.fill('#socialMonths', '120');
await page.waitForTimeout(300);
const t81 = parseFloat(await page.textContent('#total'));
ok('社保 120 月封顶 10 → 80.1', Math.abs(t81 - 80.1) < 0.06, String(t81));
await page.check('#uni');
await page.waitForTimeout(300);
const t91 = parseFloat(await page.textContent('#total'));
ok('大学区原地段 +10 → 90.1', Math.abs(t91 - 90.1) < 0.06, String(t91));
ok('拆分出现大学区加成', (await page.textContent('#breakdown')).includes('大学区'));
await page.uncheck('#uni');

// ── 7. 非深户资格 ──
await page.click('input[name="hukou"][value="non"]');
await page.fill('#socialMonths', '6');
await page.waitForTimeout(300);
ok('非深户社保 6 月 → 不满 1 年', (await page.textContent('#checks')).includes('未连续满 1 年') || (await page.textContent('#checks')).includes('不满 1 年'));
await page.uncheck('#permitOK');
await page.waitForTimeout(250);
ok('无居住证 → 不具备资格', (await page.textContent('#checks')).includes('不具备申请资格'));

// ── 8. 学年切换 ──
await page.click('.year-switch [data-year="2027"]');
await page.waitForTimeout(250);
ok('2027 出生截止 2021-08-31', (await page.textContent('#birthHint')).includes('2021-08-31'));
ok('2027 租房材料截止 2026-04-30', (await page.textContent('#f_rent')).includes('2026-04-30'));

// ── 9. 学校库 ──
await page.click('nav.tabs button[data-tab="schools"]');
await page.waitForTimeout(300);
ok('学校库 82 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 82);
await page.selectOption('#fType', 'priv');
await page.waitForTimeout(250);
ok('民办筛选 5 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 5);
await page.selectOption('#fType', '');
await page.fill('#q', '荔园');
await page.waitForTimeout(250);
const ly = await page.$$eval('#schoolRows tr', e => e.length);
ok('搜索荔园 ≥5', ly >= 5, String(ly));
await page.fill('#q', '');
await page.waitForTimeout(200);
await page.click('#schoolRows tr:first-child');
await page.waitForTimeout(200);
const det = await page.textContent('#schoolDetail');
ok('学校详情含 2024–2026', ['2024', '2025', '2026'].every(y => det.includes(y)));
ok('学校详情含第三方说明', det.includes('第三方'));

// ── 10. 地图 ──
await page.click('nav.tabs button[data-tab="map"]');
await page.waitForSelector('#zoneList li', { timeout: 15000 });
await page.waitForTimeout(500);
ok('地图 77 个学区', (await page.$$eval('#zoneList li', e => e.length)) === 77);
await page.click('#zoneChips button[data-type="group"]');
await page.waitForTimeout(250);
ok('大学区 10 所', (await page.$$eval('#zoneList li', e => e.length)) === 10);
const hit = await page.evaluate(() => {
  const s = window.FT.schools.find(x => x.name.includes('福民小学'));
  const ring = window.__FT_WGS.get(s.id)[0];
  const la = ring.reduce((a, p) => a + p[0], 0) / ring.length;
  const lo = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  return window.__FT_AT({ lat: la, lng: lo }).length;
});
ok('福民共享学区点面命中 ≥2 校', hit >= 2, String(hit));

// ── 11. 规则 ──
await page.click('nav.tabs button[data-tab="rules"]');
await page.waitForTimeout(200);
ok('规则 11 个折叠块', (await page.$$eval('.rule', e => e.length)) === 11);
ok('规则含六类型', (await page.textContent('#tab-rules')).includes('六个类型'));
ok('规则含官方不公布线', (await page.textContent('#tab-rules')).includes('不公布最低录取线'));

// ── 12. 移动端与错误 ──
const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
await mob.goto(URL, { waitUntil: 'load' });
await mob.waitForTimeout(400);
const over = await mob.evaluate(() => document.documentElement.scrollWidth - innerWidth);
ok('移动端无横向溢出', over <= 0, `overflow=${over}`);
await mob.close();
ok('无 console 错误', errors.length === 0, errors.slice(0, 2).join(' | '));

console.log(out.join('\n'));
console.log(`\n${out.filter(x => x.startsWith('FAIL')).length} failed / ${out.length}`);
await browser.close();
process.exit(out.some(x => x.startsWith('FAIL')) ? 1 : 0);
