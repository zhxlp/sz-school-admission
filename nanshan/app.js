(function () {
  const D = window.NS;
  const SCHOOLS = D.schools || [];
  const PUB = SCHOOLS.filter(s => !s.priv);
  const PRI = SCHOOLS.filter(s => s.priv);
  const MAPSCHOOLS = SCHOOLS.filter(s => s.poly);
  const byId = new Map(SCHOOLS.map(s => [s.id, s]));

  // 2026 为官方规则年；2027/2028 按同一规则顺延，只作参考
  const YC = {
    2027: { enter: 2027, birthCut: "2021-08-31", scoreCut: "2027-04-30", buyCut: "2027-08-31",
            rentBy: "2026-05-31", rentTo: "2027-12-31", apply: "2027-06-21" },
    2028: { enter: 2028, birthCut: "2022-08-31", scoreCut: "2028-04-30", buyCut: "2028-08-31",
            rentBy: "2027-05-31", rentTo: "2028-12-31", apply: "2028-06-21" }
  };

  const HUKOU = { zone: 30, ns: 26, other: 20, d: 20, e: 18, f: 0, g: 20 };
  const HUKOU_LETTER = { zone: "A", ns: "B", other: "C", d: "D", e: "E", f: "F", g: "G" };
  const HUKOU_DESC = {
    zone: "A 档：学区内户籍，户主是父母",
    ns: "B 档：南山区户籍",
    other: "C 档：南山区以外、深圳其他区户籍",
    d: "D 档：非深户，一方深户 + 一方居住证（含双方深户）",
    e: "E 档：非深户，父母均持有效居住证",
    f: "F 档：父母一方无居住证，户籍基础分为 0",
    g: "G 档：享受相关优待政策人员子女"
  };

  const state = { year: 2028, tab: "calc", sel: null, hitIds: [], myScore: null, sort: "score2026" };

  const $ = id => document.getElementById(id);
  const val = id => (($(id) && $(id).value) || "").trim();
  const radio = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
  const chk = id => !!($(id) && $(id).checked);
  const d = s => (s ? new Date(s + "T00:00:00") : null);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = n => (n == null || isNaN(n) ? "—" : (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, ""));
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);

  function monthsRounded(a, b) {
    if (!a || !b || b <= a) return 0;
    let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    const anchor = new Date(a); anchor.setMonth(a.getMonth() + m);
    if (anchor > b) { m -= 1; anchor.setMonth(anchor.getMonth() - 1); }
    const days = Math.floor((b - anchor) / 86400000);
    if (days > 15) m += 1; else if (days > 0) m += 0.5;
    return Math.max(0, m);
  }
  function fullYears(a, b) {
    if (!a || !b || b <= a) return 0;
    let y = b.getFullYear() - a.getFullYear();
    const ann = new Date(a); ann.setFullYear(a.getFullYear() + y);
    if (ann > b) y -= 1;
    return Math.max(0, y);
  }

  function shortName(s) {
    return s.replace(/^深圳市南山区/, "").replace(/^南山区/, "").replace(/^深圳市/, "")
      .replace(/教育集团/g, "").replace(/（集团）/g, "")
      .replace(/\s+/g, "").trim();
  }

  const isSZ = h => h === "zone" || h === "ns" || h === "other";
  const isNon = h => h === "d" || h === "e" || h === "f";

  /* ---------------- 表单 ---------------- */
  function syncForm() {
    const h = radio("house"), k = radio("hukou");
    $("f_buy").hidden = h !== "buy";
    $("f_rent").hidden = h !== "rent";
    $("f_dorm").hidden = h !== "dorm";
    $("f_reg").hidden = h !== "reg";
    $("f_hukouDate").hidden = !isSZ(k);
    $("f_non").hidden = !isNon(k);
    $("f_noHouse").hidden = !isSZ(k);
    $("f_buyCutNote").hidden = h !== "buy";
    const Y = YC[state.year];
    $("birthHint").textContent = `须在 ${Y.birthCut} 及以前出生（${Y.enter} 年 8 月 31 日前满 6 周岁）`;
    document.querySelectorAll(".cutDate").forEach(e => e.textContent = Y.scoreCut);
    document.querySelectorAll(".rentBy").forEach(e => e.textContent = Y.rentBy);
    document.querySelectorAll(".rentTo").forEach(e => e.textContent = Y.rentTo);
    document.querySelectorAll(".buyCut").forEach(e => e.textContent = Y.buyCut);
  }

  function readForm() {
    return {
      birth: val("birth"), hukou: radio("hukou"), house: radio("house"),
      hukouDate: val("hukouDate"), buyDate: val("buyDate"), ratio: val("ratio"),
      rentDate: val("rentDate"), rentEnd: val("rentEnd"), dormDate: val("dormDate"), regDate: val("regDate"),
      socialParty: val("socialParty"), socialMonths: val("socialMonths"), socialEnd: val("socialEnd"),
      ongoing: chk("ongoing"), both72: chk("both72"), permitOK: chk("permitOK"), noHouse: chk("noHouse")
    };
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YC[state.year], v = readForm();
    const cut = d(Y.scoreCut), buyCut = d(Y.buyCut), rentBy = d(Y.rentBy), rentTo = d(Y.rentTo);
    const checks = [], items = [];
    const h = v.hukou;
    const hk = HUKOU[h];

    if (v.birth) {
      const ok = d(v.birth) <= d(Y.birthCut);
      checks.push({ ok, text: ok ? `出生日期符合（${Y.birthCut} 前满 6 周岁）` : `出生日期不符合：须在 ${Y.birthCut} 及以前出生` });
    } else checks.push({ ok: null, text: "未填出生日期" });
    if (h === "f") checks.push({ ok: false, text: "F 档：父母一方非深户且无居住证，户籍基础分为 0，基本只能等统筹" });

    // 户籍
    if (isSZ(h)) {
      if (v.hukouDate) {
        const y = fullYears(d(v.hukouDate), cut);
        if (h === "other") {
          const pts = Math.min(5, y * 1);
          if (pts) items.push({ label: "户籍时长（其他区深户 1/年）", detail: `${y} 年 × 1，上限 5`, pts });
        } else {
          const pts = Math.min(7.5, y * 1.5);
          if (pts) items.push({ label: "户籍时长（南山区户籍 1.5/年）", detail: `${y} 年 × 1.5，上限 7.5`, pts });
        }
        checks.push({ ok: true, text: `户籍转入 ${v.hukouDate}，至 ${Y.scoreCut} 满 ${y} 年` });
      } else checks.push({ ok: null, text: "未填户籍转入日期（户籍时长加分为 0）" });
    } else if (h === "g") {
      checks.push({ ok: null, text: "G 档：优待对象由相关部门认定，社保/户籍时长加分按认定结果" });
    }

    // 住房
    let housePts = 0;
    if (v.house === "buy") {
      if (v.buyDate) {
        const years = fullYears(d(v.buyDate), buyCut);
        if (v.ratio === "51") housePts = years >= 3 ? 40 : years >= 2 ? 38 : years >= 1 ? 36 : 34;
        else if (v.ratio === "30") housePts = 30;
        else housePts = 20;
        items.push({ label: "住房（商品房）", detail: `满 ${years} 年 · 产权 ${v.ratio === "51" ? "≥51%" : v.ratio === "30" ? ">30%且<51%" : "≤30%"}`, pts: housePts });
        const ok = d(v.buyDate) <= buyCut;
        checks.push({ ok, text: ok ? `购房时长算到 ${Y.buyCut}，满 ${years} 年` : `房产登记 ${v.buyDate} 晚于入伙截止 ${Y.buyCut}：不能用于申请` });
      } else checks.push({ ok: null, text: "未填房产登记日期（购房时长无法计算）" });
      checks.push({ ok: null, text: `须在 ${Y.buyCut} 前入伙；未入伙的购房合同不能申请` });
    } else if (v.house === "rent") {
      if (v.rentDate) {
        const years = fullYears(d(v.rentDate), cut);
        housePts = years >= 5 ? 15 : years >= 3 ? 12 : years >= 2 ? 9 : years >= 1 ? 7 : 0;
        if (housePts) items.push({ label: "住房（红本租房）", detail: `满 ${years} 年 · 按 4/30 算`, pts: housePts });
        const ok = d(v.rentDate) <= rentBy;
        checks.push({ ok, text: ok ? `红本发证 ${v.rentDate} 合格（≤ ${Y.rentBy}）` : `红本发证 ${v.rentDate} 晚于 ${Y.rentBy}：住房材料不合格` });
        if (!housePts) checks.push({ ok: false, text: `红本满 ${years} 年，不足 1 年：租房分 0` });
      } else checks.push({ ok: false, text: `未填红本发证日（须 ≤ ${Y.rentBy}）` });
      if (v.rentEnd) {
        const ok = d(v.rentEnd) >= rentTo;
        checks.push({ ok, text: ok ? `租期覆盖到 ${Y.rentTo} 之后` : `租期 ${v.rentEnd} 未覆盖到 ${Y.rentTo}` });
      } else checks.push({ ok: null, text: `未填租期截止日（须覆盖到 ${Y.rentTo}）` });
    } else if (v.house === "public") {
      housePts = 20;
      items.push({ label: "住房（政府廉租/公租/周转房）", detail: "固定 20", pts: 20 });
      checks.push({ ok: true, text: "政府产权住宅性质房产，按 I 档 20 分；定向配租公租房按单位宿舍计" });
    } else if (v.house === "ancestor") {
      housePts = 20;
      items.push({ label: "住房（祖辈房，户口不在一起）", detail: "固定 20", pts: 20 });
      checks.push({ ok: null, text: "祖辈房：须父母在深圳无房，且该房只能给祖辈的一个子女家庭使用" });
    } else if (v.house === "dorm") {
      if (v.dormDate) {
        const years = fullYears(d(v.dormDate), cut);
        housePts = years >= 2 ? 9 : 7;
        items.push({ label: "住房（单位宿舍）", detail: `满 ${years} 年`, pts: housePts });
      } else {
        housePts = 7;
        checks.push({ ok: null, text: "未填宿舍入住日期，暂按不足 2 年计 7 分" });
      }
      checks.push({ ok: null, text: "单位宿舍须提供单位产权/租赁凭证、社保与分房证明" });
    } else if (v.house === "fund") {
      housePts = 20;
      items.push({ label: "住房（合法集资房/自建房）", detail: "固定 20", pts: 20 });
    } else if (v.house === "unit") {
      housePts = 15;
      items.push({ label: "住房（单位自建房）", detail: "固定 15", pts: 15 });
    } else if (v.house === "reg") {
      housePts = 0;
      if (v.regDate) {
        const ok = d(v.regDate) <= rentBy;
        checks.push({ ok, text: ok ? `居住登记 ${v.regDate} 合格（≤ ${Y.rentBy}）` : `居住登记 ${v.regDate} 晚于 ${Y.rentBy}：材料不合格` });
      } else checks.push({ ok: null, text: `未填居住登记日期（须 ≤ ${Y.rentBy}）` });
      checks.push({ ok: true, text: "无红本可以申请，但住房不积分；深户不符合条件时全区统筹" });
    }

    // 社保
    let socialBase = 0, socialBonus = 0;
    if (isSZ(h)) {
      socialBase = 10; socialBonus = 11.5;
      items.push({ label: "社保基础分（深户）", detail: "固定 10", pts: 10 });
      items.push({ label: "社保时长（深户）", detail: "固定 11.5", pts: 11.5 });
    } else if (isNon(h)) {
      socialBase = v.socialParty === "both" ? 10 : 5;
      const raw = v.socialMonths === "" ? null : +v.socialMonths;
      const extra = raw != null && v.ongoing ? monthsRounded(TODAY, cut) : 0;
      const m = raw == null ? null : raw + extra;
      if (m == null) checks.push({ ok: null, text: "未填社保累计月数（非深户须连续满 1 年）" });
      else if (m < 12) {
        socialBase = 0;
        checks.push({ ok: false, text: `社保累计 ${fmt(m)} 个月，不满 1 年：不具备申请资格` });
      } else {
        items.push({ label: "社保基础分", detail: v.socialParty === "both" ? "双方满 1 年" : "一方满 1 年", pts: socialBase });
        socialBonus = Math.min(10, Math.max(0, m - 12) * 0.1);
        if (socialBonus) items.push({ label: "社保时长（第 13 个月起 0.1/月）", detail: `${fmt(m)} 个月 − 12`, pts: +socialBonus.toFixed(2) });
        if (v.both72) { socialBonus += 1.5; items.push({ label: "双方社保均超 72 个月", detail: "固定 +1.5", pts: 1.5 }); }
      }
      checks.push({ ok: v.permitOK, text: v.permitOK ? "父母双方 / 一方持有效居住证" : "没有有效居住证：不具备申请资格" });
      if (v.socialEnd) {
        const ok = d(v.socialEnd) >= d(Y.apply);
        checks.push({ ok, text: ok ? `居住证有效期至 ${v.socialEnd}（报名时有效）` : `居住证 ${v.socialEnd} 已过期：报名时须有效` });
      } else checks.push({ ok: null, text: `未填居住证有效期（${Y.enter} 年 6 月报名时须有效）` });
    }

    // 深户无房加分（有房/买房的组合不成立）
    const noHouseOK = isSZ(h) && v.noHouse && ["rent", "public", "ancestor", "dorm", "reg"].includes(v.house);
    if (noHouseOK) {
      const pts = h === "zone" ? 12 : 7;
      items.push({ label: "深户无房加分", detail: h === "zone" ? "学区户籍 +12" : "其他深户 +7", pts });
    }

    const total = +(hk + items.reduce((a, b) => a + b.pts, 0)).toFixed(2);
    return { h, total, items, checks, v, Y };
  }

  function parseVal(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (/^\d+(?:\.\d+)?$/.test(s)) return { num: +s, flag: "" };
    const m = s.match(/^坊传\s*(\d+(?:\.\d+)?)/) || s.match(/^(\d+(?:\.\d+)?)\s*分以上/) || s.match(/^(\d+(?:\.\d+)?)/);
    if (m) return { num: +m[1], flag: s.replace(/[\d.]+/g, "").trim() };
    return { status: s };
  }

  function renderCalc() {
    const r = compute();
    state.myScore = r.total;
    $("tierNo").textContent = HUKOU_LETTER[r.h] + " 档";
    $("tierDesc").textContent = HUKOU_DESC[r.h];
    $("total").textContent = fmt(r.total);
    $("checks").innerHTML = r.checks.map(c =>
      `<div class="chk-row ${c.ok === true ? "ok" : c.ok === false ? "bad" : "warn"}"><i>${c.ok === true ? "✓" : c.ok === false ? "✕" : "!"}</i><span>${esc(c.text)}</span></div>`).join("");
    const rows = [
      { label: "户籍基础分", detail: `${HUKOU_LETTER[r.h]} 档`, pts: HUKOU[r.h] },
      ...r.items
    ];
    $("breakdown").innerHTML = `<table class="kv-table">
      ${rows.map(i => `<tr><th>${esc(i.label)}</th><td class="num">${i.pts < 0 ? "" : "+"}${fmt(i.pts)}</td><td class="muted">${esc(i.detail || "")}</td></tr>`).join("")}
      <tr class="total-row"><th>合计</th><td class="num">${fmt(r.total)}</td><td class="muted">满分 99</td></tr></table>`;
    renderMatches(r);
  }

  function renderMatches(r) {
    const rows = PUB.map(s => {
      const p = parseVal(s.y2026);
      let verdict, cls, why;
      if (!p) { verdict = "无数据"; cls = "na"; why = "没有 2026 参考分"; }
      else if (p.status) { verdict = p.status === "双免" ? "未公布线" : p.status; cls = "na"; why = p.status === "双免" ? "双免合格，往年未划出分数线" : "该校接收分流生"; }
      else {
        const diff = r.total - p.num;
        if (diff >= 2) { verdict = "高于参考"; cls = "ok"; why = `你高 ${fmt(diff)} 分（参考 ${fmt(p.num)}）`; }
        else if (diff > -2) { verdict = "接近参考"; cls = "warn"; why = `参考 ${fmt(p.num)}，差 ${fmt(Math.abs(diff))} 分`; }
        else { verdict = "低于参考"; cls = "bad"; why = `差 ${fmt(-diff)} 分（参考 ${fmt(p.num)}）`; }
      }
      const order = { "高于参考": 0, "接近参考": 1, "低于参考": 2, "未公布线": 3, "接收分流": 4, "无数据": 5 }[verdict];
      return { s, verdict, cls, why, order };
    });
    rows.sort((a, b) => a.order - b.order || (parseVal(b.s.y2026)?.num ?? -1) - (parseVal(a.s.y2026)?.num ?? -1));
    $("matches").innerHTML = `<table class="match-table">${rows.map(x => `
      <tr class="${x.cls}" data-id="${x.s.id}">
        <td class="v">${x.verdict}</td>
        <td class="n">${esc(shortName(x.s.name))}<span class="st">${x.s.group ? "大学区/共享" : "单校划片"}</span></td>
        <td class="ln">${x.s.y2026 ? esc(x.s.y2026) : "—"}</td>
        <td class="w">${esc(x.why)}</td>
      </tr>`).join("")}</table>`;
    $("matches").querySelectorAll("tr[data-id]").forEach(tr => {
      tr.onclick = () => { switchTab("schools"); renderSchoolDetail(tr.dataset.id); };
    });
  }

  /* ---------------- 学校库 ---------------- */
  function rowData() {
    const q = val("q").toLowerCase(), type = val("fType");
    let rows = SCHOOLS.filter(s => {
      if (type === "pub" && s.priv) return false;
      if (type === "priv" && !s.priv) return false;
      if (type === "group" && !s.group) return false;
      if (type === "nopoly" && s.poly) return false;
      if (q && !(s.name + (s.addr || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    rows.sort((a, b) => {
      if (state.sort === "score2026") return (parseVal(b.y2026)?.num ?? -1) - (parseVal(a.y2026)?.num ?? -1) || a.name.localeCompare(b.name, "zh");
      if (state.sort === "poly") return (b.poly ? 1 : 0) - (a.poly ? 1 : 0) || a.name.localeCompare(b.name, "zh");
      return a.name.localeCompare(b.name, "zh");
    });
    return rows;
  }

  function renderSchools() {
    const rows = rowData();
    $("schoolCount").textContent = `当前 ${rows.length} 所 · 全库 ${SCHOOLS.length} 所（公办 ${PUB.length}、民办 ${PRI.length}）；有边界 ${MAPSCHOOLS.length} 所。2026 为第三方参考分，不是官方线。`;
    $("schoolRows").innerHTML = rows.map(s => `
      <tr data-id="${s.id}">
        <td class="strong">${esc(shortName(s.name))}<span class="st">${s.priv ? "民办 · 摇号（受委托补贴）" : (s.group ? "大学区/共享" : "单校划片")}${s.poly ? "" : " · 无边界"}</span></td>
        <td class="num">${esc(s.y2026 || "—")}</td>
        <td class="num">${esc(s.y2025 || "—")}</td>
        <td class="num">${esc(s.y2024 || "—")}</td>
        <td class="num">${esc(s.y2023 || "—")}</td>
        <td class="addr">${esc(s.addr || "—")}</td>
      </tr>`).join("");
  }

  function renderSchoolDetail(id) {
    const s = byId.get(id);
    if (!s) return;
    const box = $("schoolDetail");
    box.hidden = false;
    const y = (k, v) => `<div><span>${k}</span><b>${esc(v || "—")}</b></div>`;
    box.innerHTML = `
      <button type="button" class="close" id="detailClose">×</button>
      <h3>${esc(s.name)}</h3>
      <p class="muted">${s.priv ? "民办 · 2026–2027 受委托补贴" : (s.group ? "大学区 / 共享学区" : "单校划片")}${s.poly ? "" : " · 官方地图无边界"}</p>
      <div class="kvs">
        ${y("2026", s.y2026)}${y("2025", s.y2025)}${y("2024", s.y2024)}
        ${y("2023", s.y2023)}${y("2022", s.y2022)}${y("2021", s.y2021)}
        <div><span>地址</span><b>${esc(s.addr || "—")}</b></div>
        <div><span>电话</span><b>${esc(s.phone || "—")}</b></div>
      </div>
      ${s.note ? `<p class="note">口径备注：${esc(s.note)}</p>` : ""}
      ${s.groupNames ? `<div class="seg-block"><h4>同组其他学校</h4><p>${esc(s.groupNames)}</p></div>` : ""}
      ${s.xq && s.xq.length ? `<div class="seg-block"><h4>招生范围（${s.xq.length} 个楼盘/小区）</h4><p>${esc(s.xq.slice(0, 24).join("、"))}${s.xq.length > 24 ? "……" : ""}</p></div>` : ""}
      ${s.priv ? `<p class="note">民办不划学区，面向南山辖区生源；报名超计划电脑摇号，不看积分。</p>` : `<p class="note">公办按积分排序录取；参考分来自第三方图集，不是官方线。</p>`}`;
    box.querySelector("#detailClose").onclick = () => { box.hidden = true; };
    if (state.tab !== "schools") switchTab("schools");
  }

  /* ---------------- 坐标与地图 ---------------- */
  function wgs2gcj(lon, lat) {
    const a = 6378245, ee = 0.00669342162296594323;
    const tLon = lon - 105, tLat = lat - 35;
    let dLat = -100 + 2 * tLon + 3 * tLat + 0.2 * tLat * tLat + 0.1 * tLon * tLat + 0.2 * Math.sqrt(Math.abs(tLon));
    dLat += (20 * Math.sin(6 * tLon * Math.PI) + 20 * Math.sin(2 * tLon * Math.PI)) * 2 / 3;
    dLat += (20 * Math.sin(tLat * Math.PI) + 40 * Math.sin(tLat / 3 * Math.PI)) * 2 / 3;
    dLat += (160 * Math.sin(tLat / 12 * Math.PI) + 320 * Math.sin(tLat * Math.PI / 30)) * 2 / 3;
    let dLon = 300 + tLon + 2 * tLat + 0.1 * tLon * tLon + 0.1 * tLon * tLat + 0.1 * Math.sqrt(Math.abs(tLon));
    dLon += (20 * Math.sin(6 * tLon * Math.PI) + 20 * Math.sin(2 * tLon * Math.PI)) * 2 / 3;
    dLon += (20 * Math.sin(tLon * Math.PI) + 40 * Math.sin(tLon / 3 * Math.PI)) * 2 / 3;
    dLon += (150 * Math.sin(tLon / 12 * Math.PI) + 300 * Math.sin(tLon / 30 * Math.PI)) * 2 / 3;
    const radLat = lat / 180 * Math.PI;
    let magic = Math.sin(radLat); magic = 1 - ee * magic * magic;
    const sqrtMagic = Math.sqrt(magic);
    dLat = (dLat * 180) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI);
    dLon = (dLon * 180) / (a / sqrtMagic * Math.cos(radLat) * Math.PI);
    return [lon + dLon, lat + dLat];
  }
  function bd2gcj(lon, lat) {
    const x = lon - 0.0065, y = lat - 0.006;
    const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * Math.PI * 3000 / 180);
    const t = Math.atan2(y, x) - 0.000003 * Math.cos(x * Math.PI * 3000 / 180);
    return [z * Math.cos(t), z * Math.sin(t)];
  }
  function gcj2wgs(lon, lat) {
    let w = [lon, lat];
    for (let i = 0; i < 4; i++) {
      const g = wgs2gcj(w[0], w[1]);
      w = [w[0] + (lon - g[0]), w[1] + (lat - g[1])];
    }
    return w;
  }
  const bd2wgs = (lon, lat) => { const [x, y] = bd2gcj(lon, lat); return gcj2wgs(x, y); };

  const colorOf = s => s.group ? "#2f7d74" : "#3f6fb5";

  const LF = { state: "idle", map: null, polys: new Map(), tiles: 0, errors: 0 };
  const WGS = new Map();
  function buildWgs() {
    if (WGS.size) return;
    MAPSCHOOLS.forEach(s => WGS.set(s.id, [s.poly.map(([x, y]) => {
      const [lo, la] = bd2wgs(x, y);
      return [la, lo];
    })]));
  }
  const LF_CSS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
  const LF_JS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
  const LF_STYLE = {
    base: s => ({ color: colorOf(s), weight: 1.4, opacity: .95, fillColor: colorOf(s), fillOpacity: .16 }),
    sel: { color: "#a8581a", weight: 2.6, fillColor: "#f2c98a", fillOpacity: .65 },
    hit: { color: "#a83232", weight: 2.6, fillColor: "#f2a2a2", fillOpacity: .65 }
  };

  function loadAsset(tag, attrs, ms) {
    return new Promise((res, rej) => {
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el[k] = v);
      const t = setTimeout(() => rej(new Error("timeout")), ms || 7000);
      el.onload = () => { clearTimeout(t); res(el); };
      el.onerror = () => { clearTimeout(t); rej(new Error("load error")); };
      document.head.appendChild(el);
    });
  }

  const TILE_PROVIDERS = [
    { url: "https://tile.openstreetmap.de/{z}/{x}/{y}.png" },
    { url: "https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png", subdomains: "abc" },
    { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png" }
  ];
  let tileIdx = 0;

  function addTileLayer() {
    const prov = TILE_PROVIDERS[tileIdx];
    if (!prov) { fallbackToVector("三处 OSM 底图都连不上，已切回矢量图"); return; }
    LF.errors = 0;
    LF.layer = L.tileLayer(prov.url, {
      maxZoom: 19, subdomains: prov.subdomains || "abc",
      attribution: '底图 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    })
      .on("tileload", () => { LF.tiles += 1; })
      .on("tileerror", () => {
        LF.errors += 1;
        if (LF.tiles === 0 && LF.errors >= 4 && LF.map) {
          LF.map.removeLayer(LF.layer); tileIdx += 1; addTileLayer();
        }
      })
      .addTo(LF.map);
  }

  function ensureLeaflet() {
    if (LF.state === "ready") return Promise.resolve(true);
    if (LF.state === "failed") return Promise.resolve(false);
    if (LF.loading) return LF.loading;
    $("mapLoading").hidden = false;
    LF.loading = loadAsset("link", { rel: "stylesheet", href: LF_CSS })
      .then(() => loadAsset("script", { src: LF_JS })).then(() => true).catch(() => false);
    return LF.loading;
  }

  function initLeaflet() {
    const host = $("leafletMap");
    host.hidden = false;
    $("mapWrap").classList.add("leaflet-on");
    const map = L.map(host, { minZoom: 9, maxZoom: 18, zoomSnap: 0.5, zoomControl: false }).setView([22.55, 113.95], 12);
    LF.map = map;
    addTileLayer();

    buildWgs();
    const all = [];
    MAPSCHOOLS.forEach(s => {
      const rings = WGS.get(s.id);
      rings.forEach(r => r.forEach(pt => all.push(pt)));
      const p = L.polygon(rings, LF_STYLE.base(s)).addTo(map);
      p.bindTooltip(shortName(s.name), { sticky: true, direction: "top", opacity: .95 });
      p.on("click", e => { if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent); hitAt(e.latlng); });
      LF.polys.set(s.id, p);
    });

    map.on("click", e => hitAt(e.latlng));
    const bounds = L.latLngBounds(all);
    fitZones(map, bounds);
    requestAnimationFrame(() => { map.invalidateSize(); fitZones(map, bounds); });
    LF.state = "ready";
    window.__NS_VIEW = () => (LF.map ? { zoom: LF.map.getZoom(), b: LF.map.getBounds() } : null);
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "OSM 底图";
    $("mapMode").classList.remove("vec");
    $("mapHint").textContent = "滚轮缩放 · 拖动平移 · 点空白处列出重叠学校";
    renderLegend();
  }

  function fitZones(map, bounds) {
    map.fitBounds(bounds, { padding: [14, 14] });
    const z = map.getBoundsZoom(bounds, false, [28, 28]);
    if (isFinite(z) && z > map.getZoom() + 0.1) map.setZoom(z, { animate: false });
  }

  function fallbackToVector(msg) {
    LF.state = "failed";
    if (LF.map) { try { LF.map.remove(); } catch (e) {} LF.map = null; LF.polys.clear(); }
    $("leafletMap").hidden = true;
    $("mapWrap").classList.remove("leaflet-on");
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "矢量图";
    $("mapMode").classList.add("vec");
    $("mapHint").textContent = msg || "离线：使用矢量图";
    drawSvg();
    renderLegend();
  }

  const VW = 1000, VH = 760;
  let proj = null;
  const PB = { minX: 0, maxX: 0, minY: 0, maxY: 0, k: 1 };
  function buildProjection() {
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    MAPSCHOOLS.forEach(s => s.poly.forEach(([x, y]) => {
      const [lo, la] = bd2wgs(x, y);
      minX = Math.min(minX, lo); maxX = Math.max(maxX, lo);
      minY = Math.min(minY, la); maxY = Math.max(maxY, la);
    }));
    PB.minX = minX; PB.maxX = maxX; PB.minY = minY; PB.maxY = maxY;
    PB.k = Math.min((VW - 40) / (maxX - minX), (VH - 40) / (maxY - minY));
    proj = ([lo, la]) => [20 + (lo - minX) * PB.k, VH - 20 - (la - minY) * PB.k];
  }

  function drawSvg() {
    if (!proj) buildProjection();
    const svg = $("map");
    svg.innerHTML = `<g id="mapG">` + MAPSCHOOLS.map(s => {
      const pts = s.poly.map(([x, y]) => proj(bd2wgs(x, y)));
      const dstr = "M" + pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L") + "Z";
      return `<path data-id="${s.id}" d="${dstr}" fill="${colorOf(s)}" fill-opacity=".16" stroke="${colorOf(s)}" stroke-width="1.4"><title>${esc(s.name)}</title></path>`;
    }).join("") + `</g>`;
    applySvgTransform();
  }

  const SV = { k: 1, tx: 0, ty: 0 };
  function applySvgTransform() {
    const g = $("mapG");
    if (g) g.setAttribute("transform", `translate(${SV.tx.toFixed(2)} ${SV.ty.toFixed(2)}) scale(${SV.k.toFixed(3)})`);
  }
  function svgPoint(e) {
    const svg = $("map"), pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const u = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [u.x, u.y];
  }
  function svgZoomAt(f, cx, cy) {
    const k2 = Math.min(10, Math.max(1, SV.k * f)), r = k2 / SV.k;
    SV.tx = cx - (cx - SV.tx) * r; SV.ty = cy - (cy - SV.ty) * r; SV.k = k2;
    if (SV.k === 1) { SV.tx = 0; SV.ty = 0; }
    applySvgTransform();
  }

  function pointInRing(pt, ring) {
    const [x, y] = pt; let c = false;
    for (let i = 0, n = ring.length; i < n; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % n];
      if (((y1 > y) !== (y2 > y)) && (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)) c = !c;
    }
    return c;
  }

  function schoolsAt(latlng) {
    buildWgs();
    const pt = [latlng.lat, latlng.lng];
    const hits = [];
    WGS.forEach((rings, id) => { if (rings.some(r => pointInRing(pt, r))) hits.push(id); });
    return hits;
  }

  function hitAt(latlng) {
    const ids = schoolsAt(latlng);
    if (!ids.length) {
      $("mapDetail").innerHTML = `<p class="muted">这一点不在任何已绘制的学区里（新校尚未画边界，或位于山地/水域）。</p>`;
      paint(null, []);
      return;
    }
    paint(ids[0], ids);
    renderSchoolMapDetail(ids[0], ids);
  }

  function svgHitAt(evt) {
    if (!proj) return;
    const p = svgPoint(evt);
    const x = (p[0] - SV.tx) / SV.k, y = (p[1] - SV.ty) / SV.k;
    const lon = (x - 20) / PB.k + PB.minX;
    const lat = (VH - 20 - y) / PB.k + PB.minY;
    hitAt({ lng: lon, lat });
  }

  function paint(selId, hitIds) {
    hitIds = hitIds || [];
    state.sel = selId; state.hitIds = hitIds;
    document.querySelectorAll("#map path").forEach(p => {
      p.classList.toggle("sel", p.dataset.id === selId);
      p.classList.toggle("hit", hitIds.includes(p.dataset.id));
    });
    if (LF.map) {
      LF.polys.forEach((layer, id) => {
        const st = hitIds.includes(id) ? LF_STYLE.hit : id === selId ? LF_STYLE.sel : LF_STYLE.base(byId.get(id));
        layer.setStyle(st);
        if (id === selId || hitIds.includes(id)) layer.bringToFront();
      });
    }
    document.querySelectorAll("#zoneList li[data-id]").forEach(li =>
      li.classList.toggle("on", li.dataset.id === selId));
    const on = document.querySelector("#zoneList li.on");
    if (on) on.scrollIntoView({ block: "nearest" });
  }

  function selectSchool(id, opts) {
    opts = opts || {};
    if (state.tab !== "map") switchTab("map");
    paint(id, opts.hits || []);
    renderSchoolMapDetail(id, opts.hits || []);
    if (LF.map && opts.fly && WGS.get(id)) {
      LF.map.flyToBounds(L.latLngBounds(WGS.get(id).flat()), { padding: [24, 24], maxZoom: 15, duration: .5 });
    }
  }

  function renderSchoolMapDetail(id, hits) {
    const s = byId.get(id);
    if (!s) return;
    const box = $("mapDetail");
    const others = (hits || []).filter(h => h !== id).map(h => byId.get(h)).filter(Boolean);
    box.innerHTML = `
      <h3>${esc(shortName(s.name))}</h3>
      <div class="kvs">
        <div><span>类型</span><b>${s.group ? "大学区/共享" : "单校划片"}</b></div>
        <div><span>2026</span><b>${esc(s.y2026 || "—")}</b></div>
        <div><span>2025</span><b>${esc(s.y2025 || "—")}</b></div>
        <div><span>电话</span><b>${esc(s.phone || "—")}</b></div>
      </div>
      ${s.addr ? `<div class="seg-block"><h4>地址</h4><p>${esc(s.addr)}</p></div>` : ""}
      ${s.groupNames ? `<div class="seg-block"><h4>同组其他学校</h4><p>${esc(s.groupNames)}</p></div>` : ""}
      ${s.xq && s.xq.length ? `<div class="seg-block"><h4>招生范围（${s.xq.length} 个）</h4><p>${esc(s.xq.slice(0, 16).join("、"))}${s.xq.length > 16 ? "……" : ""}</p></div>` : ""}
      ${others.length ? `<div class="seg-block"><h4>这一点还命中 ${others.length} 所学校</h4>
        ${others.map(o => `<p><a href="#" data-id="${o.id}">${esc(shortName(o.name))}</a> <span class="muted">${esc(o.y2026 || "")}</span></p>`).join("")}</div>` : ""}`;
    box.querySelectorAll("a[data-id]").forEach(a => a.onclick = e => { e.preventDefault(); selectSchool(a.dataset.id, { fly: true }); });
  }

  function renderLegend() {
    $("mapLegend").innerHTML = `<span><i style="background:#3f6fb5"></i>单校划片</span><span><i style="background:#2f7d74"></i>大学区 / 共享</span>`;
  }

  /* ---------------- 地图侧栏 ---------------- */
  const ZSTATE = { q: "", type: "", sort: "name" };
  function renderZoneChips() {
    $("zoneChips").innerHTML = ["", "group", "single"].map(t =>
      `<button data-type="${t}" class="${ZSTATE.type === t ? "on" : ""}">${t === "" ? "全部" : t === "group" ? "大学区/共享" : "单校划片"}</button>`).join("");
  }

  function renderZoneList() {
    let rows = MAPSCHOOLS.slice();
    if (ZSTATE.q) rows = rows.filter(s => (s.name + (s.addr || "")).toLowerCase().includes(ZSTATE.q));
    if (ZSTATE.type === "group") rows = rows.filter(s => s.group);
    if (ZSTATE.type === "single") rows = rows.filter(s => !s.group);
    rows.sort((a, b) => {
      if (ZSTATE.sort === "score") return (parseVal(b.y2026)?.num ?? -1) - (parseVal(a.y2026)?.num ?? -1);
      return a.name.localeCompare(b.name, "zh");
    });
    $("zoneList").innerHTML = rows.map(s => `
      <li data-id="${s.id}" class="${state.sel === s.id ? "on" : ""}">
        <b>${esc(shortName(s.name))}</b>
        <span>${s.group ? "大学区/共享" : "单校"} · ${esc(s.y2026 || "—")}</span>
      </li>`).join("");
    $("zoneList").querySelectorAll("li").forEach(li => li.onclick = () => selectSchool(li.dataset.id, { fly: true }));
  }

  /* ---------------- 标签与学年 ---------------- */
  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll("main > section").forEach(s => s.hidden = s.id !== "tab-" + name);
    if (name === "map") ensureMap();
  }

  let mapBooted = false;
  function ensureMap() {
    if (mapBooted) {
      if (LF.map) requestAnimationFrame(() => LF.map.invalidateSize());
      return;
    }
    mapBooted = true;
    ensureLeaflet().then(ok => {
      if (ok && window.L) initLeaflet();
      else fallbackToVector("Leaflet 未加载（离线）：使用矢量图");
      renderZoneChips();
      renderZoneList();
    });
  }

  function switchYear(y) {
    state.year = +y;
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.setAttribute("aria-pressed", String(+b.dataset.year === state.year)));
    syncForm();
    renderCalc();
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    document.querySelectorAll("nav.tabs button").forEach(b =>
      b.addEventListener("click", () => switchTab(b.dataset.tab)));
    document.querySelectorAll("#tab-calc input, #tab-calc select").forEach(el =>
      ["input", "change"].forEach(ev => el.addEventListener(ev, () => { syncForm(); renderCalc(); })));
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.addEventListener("click", () => switchYear(b.dataset.year)));

    $("q").addEventListener("input", renderSchools);
    $("fType").addEventListener("change", renderSchools);
    $("fSort").addEventListener("change", e => { state.sort = e.target.value; renderSchools(); });
    $("schoolRows").addEventListener("click", e => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) renderSchoolDetail(tr.dataset.id);
    });

    $("zoneQ").addEventListener("input", e => { ZSTATE.q = e.target.value.trim().toLowerCase(); renderZoneList(); });
    $("zoneSort").addEventListener("change", e => { ZSTATE.sort = e.target.value; renderZoneList(); });
    $("zoneChips").addEventListener("click", e => {
      const b = e.target.closest("button[data-type]");
      if (!b) return;
      ZSTATE.type = b.dataset.type;
      renderZoneChips();
      renderZoneList();
    });

    $("zoomIn").onclick = () => { if (LF.map) LF.map.zoomIn(); else svgZoomAt(1.35, VW / 2, VH / 2); };
    $("zoomOut").onclick = () => { if (LF.map) LF.map.zoomOut(); else svgZoomAt(1 / 1.35, VW / 2, VH / 2); };
    $("zoomReset").onclick = () => {
      if (LF.map) fitZones(LF.map, L.latLngBounds([...WGS.values()].flat().flat()));
      else { SV.k = 1; SV.tx = 0; SV.ty = 0; applySvgTransform(); }
    };

    $("privList").innerHTML = PRI.map(p => `<p><b>${esc(p.name)}</b> <span class="muted">${esc(p.addr)}</span></p>`).join("");

    document.querySelectorAll("#tab-map svg").forEach(s => s.addEventListener("click", svgHitAt));
    syncForm();
    renderCalc();
    renderSchools();
    window.__NS_AT = schoolsAt;
    window.__NS_WGS = WGS;
    window.__NS_HIT = id => { selectSchool(id, { fly: false }); };
  }

  init();
})();
