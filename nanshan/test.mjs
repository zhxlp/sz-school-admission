import { chromium } from 'playwright-core';

const URL = process.env.URL || 'file:///Users/ikmak/workspace/zhxlp/幼升小/sz-school-admission/nanshan/index.html';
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
ok('标题', (await page.title()).includes('南山'));
ok('数据 90 所学校', await page.evaluate(() => window.NS.schools.length === 90));
ok('默认 E 档', (await page.textContent('#tierNo')).trim() === 'E 档');
ok('默认 18 分（无红本、无社保月数）', (await page.textContent('#total')).trim() === '18');
ok('默认学年 2028', (await page.getAttribute('.year-switch [data-year="2028"]', 'aria-pressed')) === 'true');
ok('默认出生截止 2022-08-31', (await page.textContent('#birthHint')).includes('2022-08-31'));
ok('默认显示无红本字段', await page.isVisible('#f_reg'));
ok('默认提示无红本不积分', (await page.textContent('#checks')).includes('住房不积分'));
ok('拆分含户籍基础分', (await page.textContent('#breakdown')).includes('户籍基础分'));

// ── 2. 非深户 E + 无红本登记 = 18 ──
await page.click('input[name="hukou"][value="e"]');
await page.click('input[name="house"][value="reg"]');
await page.fill('#regDate', '2027-06-01');
await page.waitForTimeout(300);
ok('E 档', (await page.textContent('#tierNo')).trim() === 'E 档');
ok('无红本 + 无社保月数 = 18', parseFloat(await page.textContent('#total')) === 18, await page.textContent('#total'));
ok('登记晚于截止日 → 不合格', (await page.textContent('#checks')).includes('材料不合格'));
ok('无红本提示不积分', (await page.textContent('#checks')).includes('住房不积分'));

// ── 3. 非深户 E + 红本 5 年 + 社保 12 月 = 43 ──
await page.click('input[name="house"][value="rent"]');
await page.fill('#rentDate', '2022-05-01');
await page.fill('#rentEnd', '2028-12-31');
await page.uncheck('#ongoing');
await page.fill('#socialMonths', '12');
await page.waitForTimeout(300);
ok('红本发证合格', (await page.textContent('#checks')).includes('合格'));
const t43 = parseFloat(await page.textContent('#total'));
ok('E+红本5年+社保12月 = 43', Math.abs(t43 - 43) < 0.05, String(t43));

// ── 4. 社保不满 1 年 ──
await page.fill('#socialMonths', '8');
await page.waitForTimeout(250);
ok('社保不满 1 年 → 不合格', (await page.textContent('#checks')).includes('不满 1 年'));
await page.fill('#socialMonths', '100');
await page.waitForTimeout(250);

// ── 5. 深户无房加分 ──
await page.click('input[name="hukou"][value="zone"]');
await page.check('#noHouse');
await page.waitForTimeout(300);
const t86 = parseFloat(await page.textContent('#total'));
ok('深户无房（学区户籍）+12 → 86', Math.abs(t86 - 86) < 0.05, String(t86));
await page.click('input[name="house"][value="buy"]');
await page.waitForTimeout(300);
ok('买房时无房加分不生效 → 99', parseFloat(await page.textContent('#total')) === 99, await page.textContent('#total'));

// ── 6. 学年切换 ──
await page.click('.year-switch [data-year="2027"]');
await page.waitForTimeout(250);
ok('2027 出生截止 2021-08-31', (await page.textContent('#birthHint')).includes('2021-08-31'));
ok('2027 红本截止 2026-05-31', (await page.textContent('#f_rent')).includes('2026-05-31'));

// ── 7. 学校库 ──
await page.click('nav.tabs button[data-tab="schools"]');
await page.waitForTimeout(300);
ok('学校库 90 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 90);
await page.selectOption('#fType', 'priv');
await page.waitForTimeout(250);
ok('民办筛选 10 行', (await page.$$eval('#schoolRows tr', e => e.length)) === 10);
await page.selectOption('#fType', '');
await page.fill('#q', '育才');
await page.waitForTimeout(250);
ok('搜索育才', (await page.$$eval('#schoolRows tr', e => e.length)) >= 4);
await page.fill('#q', '');
await page.waitForTimeout(200);
await page.click('#schoolRows tr:first-child');
await page.waitForTimeout(200);
ok('学校详情含 2021', (await page.textContent('#schoolDetail')).includes('2021'));
ok('学校详情含参考分备注', (await page.textContent('#schoolDetail')).includes('第三方'));

// ── 8. 地图 ──
await page.click('nav.tabs button[data-tab="map"]');
await page.waitForTimeout(3500);
ok('地图 80 个学校', (await page.$$eval('#zoneList li', e => e.length)) === 80);
await page.click('#zoneChips button[data-type="group"]');
await page.waitForTimeout(250);
ok('大学区/共享 18 所', (await page.$$eval('#zoneList li', e => e.length)) === 18);
const hit = await page.evaluate(() => {
  const s = window.NS.schools.find(x => x.name.includes('长源小学'));
  const ring = window.__NS_WGS.get(s.id)[0];
  const la = ring.reduce((a, p) => a + p[0], 0) / ring.length;
  const lo = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  return window.__NS_AT({ lat: la, lng: lo }).length;
});
ok('点面命中南科大大学区 5 校', hit === 5, String(hit));

// ── 9. 规则 ──
await page.click('nav.tabs button[data-tab="rules"]');
await page.waitForTimeout(200);
ok('规则 11 个折叠块', (await page.$$eval('.rule', e => e.length)) === 11);
ok('规则含纯积分', (await page.textContent('#tab-rules')).includes('不先比类别'));
ok('规则含官方不公布线', (await page.textContent('#tab-rules')).includes('不公布最低录取线'));

// ── 10. 移动端与错误 ──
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
