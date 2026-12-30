(function () {
  const D = window.LH;
  const SCHOOLS = D.schools || [];
  const ZONES = D.zones || [];
  const PUB = SCHOOLS.filter(s => !s.priv);
  const PRI = SCHOOLS.filter(s => s.priv);
  const MAPSCHOOLS = SCHOOLS.filter(s => s.poly);
  const byId = new Map(SCHOOLS.map(s => [s.id, s]));

  const YC = {
    2027: { enter: 2027, birthCut: "2021-08-31", scoreCut: "2027-04-30", rentBy: "2026-04-30",
            rentTo: "2027-09-30", apply: "2027-06-21" },
    2028: { enter: 2028, birthCut: "2022-08-31", scoreCut: "2028-04-30", rentBy: "2027-04-30",
            rentTo: "2028-09-30", apply: "2028-06-21" }
  };

  const CATS = ["", "A", "B", "C", "D", "E", "F"];
  const BASE = { A: 100, B: 90, C: 80, D: 70, E: 65, F: 60 };
  const CAT_DESC = {
    A: "学区户籍 + 学区内住宅类商品房（或原居民祖屋）",
    B: "学区地段外深圳户籍 + 学区内住宅类商品房",
    C: "罗湖户籍 + 特殊房产 / 祖辈房（父母无房）",
    D: "罗湖户籍 + 租房；其他区 + 特殊房产 / 祖辈房；非深户 + 商品房",
    E: "深圳其他区户籍 + 租房；非深户 + 特殊房产 / 祖辈房",
    F: "非深户 + 学区内租房"
  };

  const state = { year: 2028, tab: "calc", sel: null, hitIds: [], myCat: null, myScore: null, sort: "cat2026" };

  const $ = id => document.getElementById(id);
  const val = id => (($(id) && $(id).value) || "").trim();
  const radio = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
  const chk = id => !!($(id) && $(id).checked);
  const d = s => (s ? new Date(s + (s.length === 7 ? "-01" : "") + "T00:00:00") : null);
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

  function shortName(s) {
    return s.replace(/^深圳市罗湖区/, "").replace(/^深圳市/, "")
      .replace(/（原[^）]*）/g, "").replace(/\(原[^)]*\)/g, "")
      .replace(/教育集团/g, "").replace(/\s+/g, "").trim();
  }

  function catOf(h, house) {
    const buy = house === "buy";
    const special = house === "special" || house === "ancestor";
    if (h === "zone") return buy ? "A" : special ? "C" : "D";
    if (h === "lh") return buy ? "B" : special ? "C" : "D";
    if (h === "sz") return buy ? "B" : special ? "D" : "E";
    return buy ? "D" : special ? "E" : "F";
  }

  /* ---------------- 表单 ---------------- */
  function syncForm() {
    const h = radio("house");
    $("f_buy").hidden = h !== "buy";
    $("f_rent").hidden = h !== "rent";
    $("f_reg").hidden = h !== "reg";
    const non = radio("hukou") === "non";
    $("f_non").style.opacity = non ? 1 : .45;
    const Y = YC[state.year];
    $("birthHint").textContent = `须在 ${Y.birthCut} 及以前出生（${Y.enter} 年 8 月 31 日前满 6 周岁）`;
    $("rentBy").textContent = Y.rentBy;
  }

  function readForm() {
    return {
      birth: val("birth"), hukou: radio("hukou"), house: radio("house"),
      buyDate: val("buyDate"), rentDate: val("rentDate"), rentEnd: val("rentEnd"), regDate: val("regDate"),
      socialOK: chk("socialOK"), socialMonths: val("socialMonths"), socialEnd: val("socialEnd"), ongoing: chk("ongoing"),
      uni: chk("uni"), bothHukou: chk("bothHukou"), bothSocial: chk("bothSocial"), fiveYears: chk("fiveYears")
    };
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YC[state.year];
    const v = readForm();
    const cut = d(Y.scoreCut);
    const checks = [], items = [];
    const cat = catOf(v.hukou, v.house);
    const non = v.hukou === "non";
    const push = (label, months, from, pts) => {
      if (pts == null) pts = months * 0.1;
      if (!pts) return;
      items.push({ label, months, pts: +pts.toFixed(2), from });
    };

    if (v.birth) {
      const ok = d(v.birth) <= d(Y.birthCut);
      checks.push({ ok, text: ok ? `出生日期符合（${Y.birthCut} 前满 6 周岁）` : `出生日期不符合：须在 ${Y.birthCut} 及以前出生` });
    } else checks.push({ ok: null, text: "未填出生日期" });

    if (v.house === "buy") {
      if (v.buyDate) {
        checks.push({ ok: true, text: `商品房发证 ${v.buyDate}，月积分 0.3 分/月` });
        if (d(v.buyDate) > d(Y.scoreCut)) checks.push({ ok: false, text: "发证日期晚于积分截止日 4/30，月积分为 0" });
      } else checks.push({ ok: null, text: "未填商品房发证日期（月积分从发证日起算）" });
      checks.push({ ok: null, text: "4/30 前未入伙的购房合同不能作依据；8/31 前能入住需提供入伙证明" });
    }
    if (v.house === "rent") {
      if (v.rentDate) {
        const ok = d(v.rentDate) <= d(Y.rentBy);
        checks.push({ ok, text: ok ? `红本初始发证 ${v.rentDate} 合格（≤ ${Y.rentBy}）`
          : `红本发证 ${v.rentDate} 晚于 ${Y.rentBy}：住房材料不合格` });
      } else checks.push({ ok: false, text: `未填红本发证日（须 ≤ ${Y.rentBy}）` });
      if (v.rentEnd) {
        const ok = d(v.rentEnd) >= d(Y.rentTo);
        checks.push({ ok, text: ok ? `租期覆盖到 ${Y.rentTo} 之后` : `租期 ${v.rentEnd} 未覆盖到 ${Y.rentTo}` });
      } else checks.push({ ok: null, text: `未填租期截止日（须覆盖到 ${Y.rentTo}）` });
    }
    if (v.house === "reg") {
      if (v.regDate) {
        const ok = d(v.regDate) <= d(Y.rentBy);
        checks.push({ ok, text: ok ? `网格登记 ${v.regDate} 合格（≤ ${Y.rentBy}）`
          : `网格登记 ${v.regDate} 晚于 ${Y.rentBy}：不满足满 1 年` });
      } else checks.push({ ok: null, text: `未填网格登记日期（须 ≤ ${Y.rentBy}）` });
      checks.push({ ok: true, text: "租特殊房产可以申请，但住房不积分（另需租赁合同、租金凭证、无房证明）" });
    }
    if (v.house === "special" || v.house === "ancestor") {
      checks.push({ ok: true, text: (v.house === "special" ? "特殊房产" : "祖辈房") + "可以申请，但月积分为 0" });
      checks.push({ ok: null, text: "须父母在本市无其他住宅，并提供无房证明 / 相应产权或亲属材料" });
    }
    if (non) {
      const sm = v.socialMonths === "" ? null : +v.socialMonths;
      checks.push({ ok: v.socialOK, text: v.socialOK ? "父母一方持有效居住证、在罗湖连续居住满 1 年" : "居住证 / 连续居住不满 1 年：不具备申请资格" });
      if (sm == null) checks.push({ ok: null, text: "未填社保累计月数（非深户必须连续缴满 1 年）" });
      else if (sm < 12) checks.push({ ok: false, text: `社保累计 ${sm} 个月，不满 1 年：不具备申请资格` });
      else checks.push({ ok: true, text: `社保累计 ${sm} 个月（满 1 年后每多 1 月 +0.1 分）` });
      if (v.socialEnd) {
        const ok = d(v.socialEnd) >= d(Y.apply);
        checks.push({ ok, text: ok ? `居住证有效期至 ${v.socialEnd}（报名时有效）` : `居住证 ${v.socialEnd} 已过期：报名时须在有效期内` });
      } else checks.push({ ok: null, text: `未填居住证有效期（${Y.enter} 年 6 月报名时须有效）` });
    }
    if (v.uni && (cat === "E" || cat === "F")) checks.push({ ok: false, text: "大学区加分只给 A–D 类，E/F 类不适用" });

    // 月积分
    if (!non) {
      if (v.house === "buy" && v.buyDate) {
        const m = monthsRounded(d(v.buyDate), cut);
        push("月积分（商品房 0.3/月）", m, v.buyDate, m * 0.3);
      } else if (v.house === "rent" && v.rentDate) {
        const m = monthsRounded(d(v.rentDate), cut);
        push("月积分（红本租房 0.2/月）", m, v.rentDate, m * 0.2);
      }
    } else if (v.socialOK && v.socialMonths !== "") {
      const base = Math.max(0, +v.socialMonths);
      const extra = v.ongoing ? Math.max(0, monthsRounded(TODAY, cut)) : 0;
      const m = Math.max(0, base + extra - 12);
      if (m > 0) push("月积分（社保 0.1/月）", m, `${base} 个月${extra ? " + 继续缴交 " + fmt(extra) : ""} − 12`, m * 0.1);
    }

    // 加分
    if (v.uni && (cat === "A" || cat === "B")) items.push({ label: "大学区原地段（A/B）", months: null, pts: 3, from: "固定 +3" });
    else if (v.uni && (cat === "C" || cat === "D")) items.push({ label: "大学区原地段（C/D）", months: null, pts: 1, from: "固定 +1" });
    if ((v.house === "buy" && v.buyDate) || (v.house === "rent" && v.rentDate)) items.push({ label: "商品房 / 红本租房", months: null, pts: 1, from: "固定 +1" });
    if (v.bothHukou) items.push({ label: "父母双方深户 / 居住证", months: null, pts: 2, from: "固定 +2" });
    if (v.bothSocial) items.push({ label: "父母双方社保满 1 年", months: null, pts: 2, from: "固定 +2" });
    if (v.fiveYears && non) items.push({ label: "非深户双方证 + 社保满 5 年", months: null, pts: 1, from: "固定 +1" });

    const sum = items.reduce((a, b) => a + b.pts, 0);
    const total = +(BASE[cat] + sum).toFixed(2);
    return { cat, total, items, checks, v, Y };
  }

  function parseLine(v) {
    if (!v) return null;
    const m = String(v).match(/^([A-F])\s*(\d+(?:\.\d+)?)?/);
    if (!m) return { status: v, cat: null, score: null };
    return { cat: m[1], score: m[2] ? +m[2] : null, status: String(v).replace(/^[A-F]\s*\d*(?:\.\d+)?/, "") };
  }
  const rank = c => (c ? CATS.indexOf(c) : 99);

  function renderCalc() {
    const r = compute();
    state.myCat = r.cat; state.myScore = r.total;
    $("tierNo").textContent = r.cat + " 类";
    $("tierDesc").textContent = CAT_DESC[r.cat];
    $("total").textContent = fmt(r.total);
    $("checks").innerHTML = r.checks.map(c =>
      `<div class="chk-row ${c.ok === true ? "ok" : c.ok === false ? "bad" : "warn"}"><i>${c.ok === true ? "✓" : c.ok === false ? "✕" : "!"}</i><span>${esc(c.text)}</span></div>`).join("");
    $("breakdown").innerHTML = `<table class="kv-table">
      <tr><th>基础分</th><td class="num">${BASE[r.cat]}</td><td class="muted">${r.cat} 类固定</td></tr>
      ${r.items.map(i => `<tr><th>${esc(i.label)}</th><td class="num">+${fmt(i.pts)}</td><td class="muted">${i.months != null ? fmt(i.months) + " 个月" + (i.label.includes("0.3") ? " × 0.3" : i.label.includes("0.2") ? " × 0.2" : " × 0.1") : esc(i.from)}</td></tr>`).join("")}
      <tr class="total-row"><th>合计</th><td class="num">${fmt(r.total)}</td><td class="muted">不封顶</td></tr></table>`;
    renderMatches(r);
  }

  function renderMatches(r) {
    const rows = SCHOOLS.filter(s => !s.priv).map(s => {
      const line = parseLine(s.y2026);
      let verdict, cls, why;
      if (!line) { verdict = "无线"; cls = "na"; why = ""; }
      else if (!line.cat) { verdict = "状态"; cls = "na"; why = line.status || ""; }
      else if (r.cat === line.cat && line.score == null) { verdict = "有录取·无分数"; cls = "na"; why = `2026 年 ${line.cat} 类有人被录${line.status || ""}`; }
      else if (rank(r.cat) < rank(line.cat)) { verdict = "稳"; cls = "ok"; why = `2026 只录到 ${line.cat} 类`; }
      else if (rank(r.cat) > rank(line.cat)) { verdict = "进不去"; cls = "bad"; why = `2026 录到 ${line.cat} 类，你排在后面`; }
      else {
        const diff = r.total - line.score;
        if (diff >= 0) { verdict = "可比·有希望"; cls = "ok"; why = `同为 ${line.cat} 类，你高 ${fmt(diff)} 分`; }
        else { verdict = "分数偏低"; cls = "warn"; why = `同为 ${line.cat} 类，差 ${fmt(-diff)} 分`; }
      }
      return { s, verdict, cls, why, order: { "稳": 0, "可比·有希望": 1, "分数偏低": 2, "进不去": 3, "有录取·无分数": 4, "状态": 5, "无线": 6 }[verdict] };
    });
    rows.sort((a, b) => a.order - b.order || rank(parseLine(a.s.y2026)?.cat) - rank(parseLine(b.s.y2026)?.cat));
    $("matches").innerHTML = `<table class="match-table">${rows.map(x => `
      <tr class="${x.cls}" data-id="${x.s.id}">
        <td class="v">${x.verdict}</td>
        <td class="n">${esc(shortName(x.s.name))}<span class="st">${esc(x.s.zone || "—")}${x.s.zoneType ? " · " + esc(x.s.zoneType) : ""}</span></td>
        <td class="ln">${x.s.y2026 ? esc(x.s.y2026) : "—"}</td>
        <td class="w">${esc(x.why)}</td>
      </tr>`).join("")}</table>`;
    $("matches").querySelectorAll("tr[data-id]").forEach(tr => {
      tr.onclick = () => { switchTab("schools"); renderSchoolDetail(tr.dataset.id); };
    });
  }

  /* ---------------- 学校库 ---------------- */
  function rowData() {
    const q = val("q").toLowerCase();
    const zone = val("fZone"), type = val("fType");
    let rows = SCHOOLS.filter(s => {
      if (zone && s.zone !== zone) return false;
      if (type === "民转公" && !(s.zone === "提前批")) return false;
      if (type && type !== "民转公" && s.zoneType !== type) return false;
      if (q && !(s.name + (s.addr || "") + (s.zone || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    rows.sort((a, b) => {
      if (state.sort === "cat2026") {
        const la = parseLine(a.y2026), lb = parseLine(b.y2026);
        return rank(la?.cat) - rank(lb?.cat) || (lb?.score ?? -1) - (la?.score ?? -1) || a.name.localeCompare(b.name, "zh");
      }
      if (state.sort === "score2026") return (parseLine(b.y2026)?.score ?? -1) - (parseLine(a.y2026)?.score ?? -1);
      if (state.sort === "poly") return (b.poly ? 1 : 0) - (a.poly ? 1 : 0) || a.name.localeCompare(b.name, "zh");
      return (a.zone || "\uffff").localeCompare(b.zone || "\uffff", "zh") || a.name.localeCompare(b.name, "zh");
    });
    return rows;
  }

  function renderSchools() {
    const rows = rowData();
    $("schoolCount").textContent = `当前 ${rows.length} 所 · 全库 ${SCHOOLS.length} 所（公办 ${PUB.length}、民办 ${PRI.length}）；有边界 ${MAPSCHOOLS.length} 所。分数是 2023–2026 第三方汇总的「类别+分数」，2026 年不是官方表。`;
    $("schoolRows").innerHTML = rows.map(s => `
      <tr data-id="${s.id}">
        <td>${esc(s.zone || "—")}</td>
        <td class="strong">${esc(shortName(s.name))}<span class="st">${esc(s.zoneType || "")}${s.priv ? " · 民办（受委托）" : ""}${s.poly ? "" : " · 无边界"}</span></td>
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
    const year = (y, v) => `<div><span>${y}</span><b>${esc(v || "—")}</b></div>`;
    box.innerHTML = `
      <button type="button" class="close" id="detailClose">×</button>
      <h3>${esc(s.name)}</h3>
      <p class="muted">${esc(s.zone || "—")}${s.zoneType ? " · " + esc(s.zoneType) : ""}${s.priv ? " · 民办（2026–2027 受委托）" : ""}</p>
      <div class="kvs">
        ${year("2026", s.y2026)}${year("2025", s.y2025)}${year("2024", s.y2024)}${year("2023", s.y2023)}
        <div><span>地址</span><b>${esc(s.addr || "—")}</b></div>
        <div><span>电话</span><b>${esc(s.phone || "—")}</b></div>
      </div>
      ${s.poly ? "" : `<p class="note">官方地图（2023 年制图）没有这所学校的边界，只能按学区/校名判断。</p>`}
      ${s.priv ? `<p class="note">民办不划学区，面向罗湖辖区生源；报名超额也按类别/积分录取。</p>` : ""}
      <p class="note">录取线是第三方汇总：带「有录取」表示该类别有人被录、没有公布分数；跨类别比分数没有意义。</p>`;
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

  const ZCOLORS = { 大学区: "#3f6fb5", 单享学区: "#3f8f74", 共享学区: "#b3802c", 提前批: "#7757b0", 民转公: "#7757b0" };
  const colorOf = s => ZCOLORS[s.zoneType] || "#5f7b99";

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
    const map = L.map(host, { minZoom: 9, maxZoom: 18, zoomSnap: 0.5, zoomControl: false }).setView([22.57, 114.14], 13);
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
    window.__LH_VIEW = () => (LF.map ? { zoom: LF.map.getZoom(), b: LF.map.getBounds() } : null);
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "OSM 底图";
    $("mapMode").classList.remove("vec");
    $("mapHint").textContent = "滚轮缩放 · 拖动平移 · 点空白处列出重叠学区";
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
    renderZoneDetail(ids[0], ids);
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
    renderZoneDetail(id, opts.hits || []);
    if (LF.map && opts.fly && WGS.get(id)) {
      LF.map.flyToBounds(L.latLngBounds(WGS.get(id).flat()), { padding: [24, 24], maxZoom: 15, duration: .5 });
    }
  }

  function renderZoneDetail(id, hits) {
    const s = byId.get(id);
    if (!s) return;
    const box = $("mapDetail");
    const others = (hits || []).filter(h => h !== id).map(h => byId.get(h)).filter(Boolean);
    box.innerHTML = `
      <h3>${esc(shortName(s.name))}</h3>
      <div class="kvs">
        <div><span>学区</span><b>${esc(s.zone || "—")}</b></div>
        <div><span>类型</span><b>${esc(s.zoneType || "—")}</b></div>
        <div><span>2026</span><b>${esc(s.y2026 || "—")}</b></div>
        <div><span>电话</span><b>${esc(s.phone || "—")}</b></div>
      </div>
      <div class="seg-block"><h4>2023–2026</h4><p>${esc([s.y2023, s.y2024, s.y2025, s.y2026].map(x => x || "—").join(" · "))}</p></div>
      ${s.addr ? `<div class="seg-block"><h4>地址</h4><p>${esc(s.addr)}</p></div>` : ""}
      ${others.length ? `<div class="seg-block"><h4>这一点还命中 ${others.length} 所学校</h4>
        ${others.map(o => `<p><a href="#" data-id="${o.id}">${esc(shortName(o.name))}</a> <span class="muted">${esc(o.zone || "")}</span></p>`).join("")}</div>` : ""}`;
    box.querySelectorAll("a[data-id]").forEach(a => a.onclick = e => { e.preventDefault(); selectSchool(a.dataset.id, { fly: true }); });
  }

  function renderLegend() {
    const used = [...new Set(MAPSCHOOLS.map(s => s.zoneType).filter(Boolean))];
    $("mapLegend").innerHTML = used.map(t =>
      `<span><i style="background:${ZCOLORS[t] || "#dbe7f2"}"></i>${esc(t)}</span>`).join("");
  }

  /* ---------------- 学区列表 ---------------- */
  const ZSTATE = { q: "", type: "", sort: "zone" };
  function renderZoneChips() {
    const types = [...new Set(SCHOOLS.map(s => s.zoneType).filter(Boolean))];
    $("zoneChips").innerHTML = `<button data-type="" class="${ZSTATE.type ? "" : "on"}">全部</button>` +
      types.map(t => `<button data-type="${esc(t)}" class="${ZSTATE.type === t ? "on" : ""}">${esc(t)}</button>`).join("");
  }

  function renderZoneList() {
    let rows = MAPSCHOOLS.slice();
    if (ZSTATE.q) rows = rows.filter(s => (s.name + (s.zone || "")).toLowerCase().includes(ZSTATE.q));
    if (ZSTATE.type) rows = rows.filter(s => s.zoneType === ZSTATE.type);
    rows.sort((a, b) => {
      if (ZSTATE.sort === "cat") return rank(parseLine(a.y2026)?.cat) - rank(parseLine(b.y2026)?.cat);
      if (ZSTATE.sort === "poly") return 0;
      return (a.zone || "\uffff").localeCompare(b.zone || "\uffff", "zh") || a.name.localeCompare(b.name, "zh");
    });
    $("zoneList").innerHTML = rows.map(s => `
      <li data-id="${s.id}" class="${state.sel === s.id ? "on" : ""}">
        <b>${esc(shortName(s.name))}</b>
        <span>${esc(s.zone || "")} · ${esc(s.y2026 || "—")}</span>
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
    $("fZone").innerHTML = `<option value="">全部学区</option>` +
      ZONES.map(z => `<option value="${esc(z.id)}">${esc(z.name)}（${z.count}）</option>`).join("");

    document.querySelectorAll("nav.tabs button").forEach(b =>
      b.addEventListener("click", () => switchTab(b.dataset.tab)));
    document.querySelectorAll("#tab-calc input, #tab-calc select").forEach(el =>
      ["input", "change"].forEach(ev => el.addEventListener(ev, () => { syncForm(); renderCalc(); })));
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.addEventListener("click", () => switchYear(b.dataset.year)));

    $("q").addEventListener("input", renderSchools);
    $("fZone").addEventListener("change", renderSchools);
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

    $("privList").innerHTML = PRI.map(p => `<p><b>${esc(shortName(p.name))}</b> <span class="muted">${esc(p.addr)}</span></p>`).join("");

    document.querySelectorAll("#tab-map svg").forEach(s => s.addEventListener("click", svgHitAt));
    syncForm();
    renderCalc();
    renderSchools();
    window.__LH_AT = schoolsAt;
    window.__LH_WGS = WGS;
    window.__LH_HIT = id => { selectSchool(id, { fly: false }); };
  }

  init();
})();
