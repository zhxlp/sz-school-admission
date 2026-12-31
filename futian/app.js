(function () {
  const D = window.FT;
  const SCHOOLS = D.schools || [];
  const PUB = SCHOOLS.filter(s => !s.priv);
  const PRI = SCHOOLS.filter(s => s.priv);
  const MAPSCHOOLS = SCHOOLS.filter(s => s.poly);
  const byId = new Map(SCHOOLS.map(s => [s.id, s]));

  // 2026 为官方规则年；2027/2028 按「前一年 4/30」顺延，只作参考
  const YC = {
    2027: { enter: 2027, birthCut: "2021-08-31", scoreCut: "2027-04-30",
            rentBy: "2026-04-30", rentTo: "2027-09-30", apply: "2027-06-15" },
    2028: { enter: 2028, birthCut: "2022-08-31", scoreCut: "2028-04-30",
            rentBy: "2027-04-30", rentTo: "2028-09-30", apply: "2028-06-15" }
  };

  const TYPE_BASE = { 1: 80, 2: 75, 3: 70, 4: 65, 5: 65, 6: 60 };
  const TYPE_CN = { 1: "一", 2: "二", 3: "三", 4: "四", 5: "五", 6: "六" };
  const TYPE_DESC = {
    1: "第一类型：地段内购房（产权 ≥51%），儿童入户该房产",
    2: "第二类型：地段内购房，儿童未入户该房产",
    3: "第三类型：地段内特殊房产，儿童入户该房产",
    4: "第四类型：地段内特殊房产，儿童未入户该房产",
    5: "第五类型：福田户籍，地段内租房或其他有效住房",
    6: "第六类型：非福田户籍，地段内租房或其他有效住房"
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

  // 完整月数（「每满 1 个月」），不四舍五入
  function fullMonths(a, b) {
    if (!a || !b || b <= a) return 0;
    let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    const anchor = new Date(a); anchor.setMonth(a.getMonth() + m);
    if (anchor > b) m -= 1;
    return Math.max(0, m);
  }

  function shortName(s) {
    return s.replace(/^深圳市福田区/, "").replace(/^福田区/, "").replace(/^深圳市/, "")
      .replace(/教育集团/g, "").replace(/（集团）/g, "")
      .replace(/\s+/g, "").trim();
  }

  const isNon = h => h === "non";

  /* ---------------- 表单 ---------------- */
  function deriveType(h, house, inProp) {
    if (house === "buy") return inProp ? 1 : 2;
    if (house === "special") return inProp ? 3 : 4;
    return h === "ft" ? 5 : 6;
  }

  function syncForm() {
    const h = radio("house");
    $("f_inProp").hidden = !(h === "buy" || h === "special");
    $("f_buy").hidden = h !== "buy";
    $("f_special").hidden = h !== "special";
    $("f_rent").hidden = h !== "rent";
    const Y = YC[state.year];
    $("birthHint").textContent = `须在 ${Y.birthCut} 及以前出生（${Y.enter} 年 8 月 31 日前满 6 周岁）`;
    document.querySelectorAll(".cutDate").forEach(e => e.textContent = Y.scoreCut);
    document.querySelectorAll(".rentBy").forEach(e => e.textContent = Y.rentBy);
    document.querySelectorAll(".rentTo").forEach(e => e.textContent = Y.rentTo);
  }

  function readForm() {
    return {
      birth: val("birth"), hukou: radio("hukou"), house: radio("house"),
      inProp: radio("inProp") === "yes",
      buyDate: val("buyDate"), specialDate: val("specialDate"),
      rentDate: val("rentDate"), rentEnd: val("rentEnd"), noHouse: chk("noHouse"),
      socialMonths: val("socialMonths"), ongoing: chk("ongoing"),
      permitOK: chk("permitOK"), continuous: chk("continuous"), uni: chk("uni")
    };
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YC[state.year], v = readForm();
    const cut = d(Y.scoreCut), rentBy = d(Y.rentBy), rentTo = d(Y.rentTo);
    const checks = [], items = [];
    const type = deriveType(v.hukou, v.house, v.inProp);
    const base = TYPE_BASE[type];

    if (v.birth) {
      const ok = d(v.birth) <= d(Y.birthCut);
      checks.push({ ok, text: ok ? `出生日期符合（${Y.birthCut} 前满 6 周岁）` : `出生日期不符合：须在 ${Y.birthCut} 及以前出生` });
    } else checks.push({ ok: null, text: "未填出生日期" });

    /* 居住加分（≤10，含租房无房 +2） */
    let residMonths = 0, residRaw = 0, residDetail = "";
    if (v.house === "buy") {
      if (v.buyDate) {
        residMonths = fullMonths(d(v.buyDate), cut);
        residRaw = residMonths * 0.1;
        residDetail = `购房 ${residMonths} 月 × 0.1`;
        checks.push({ ok: true, text: `房产证 ${v.buyDate} → ${Y.scoreCut} 满 ${residMonths} 个月` });
      } else checks.push({ ok: null, text: "未填房产证发证日期（居住加分按 0 计）" });
      checks.push({ ok: null, text: "购房无发证日期截止，但报名至录取前必须实际居住；未入伙也可报" });
    } else if (v.house === "special") {
      if (v.specialDate) {
        residMonths = fullMonths(d(v.specialDate), cut);
        residRaw = residMonths * 0.1;
        residDetail = `实际居住 ${residMonths} 月 × 0.1`;
        checks.push({ ok: true, text: `实际居住 ${v.specialDate} → ${Y.scoreCut} 满 ${residMonths} 个月` });
      } else checks.push({ ok: null, text: "未填实际居住起始日（须有水电 / 煤气缴费记录）" });
      checks.push({ ok: null, text: "特殊房产须有合法产权 / 使用证明；祖辈房须祖孙三代同户" });
    } else {
      if (v.rentDate) {
        residMonths = fullMonths(d(v.rentDate), cut);
        const ok = d(v.rentDate) <= rentBy;
        checks.push({ ok, text: ok ? `租赁凭证 / 登记 ${v.rentDate} 合格（≤ ${Y.rentBy}）` : `租赁凭证 / 登记 ${v.rentDate} 晚于 ${Y.rentBy}：租房类资格不成立` });
        residRaw = residMonths * 0.1;
      } else checks.push({ ok: false, text: `未填租赁凭证签发日 / 网格登记日（须 ≤ ${Y.rentBy}）` });
      if (v.rentEnd) {
        const ok = d(v.rentEnd) >= rentTo;
        checks.push({ ok, text: ok ? `租期覆盖到 ${Y.rentTo} 之后` : `租期 ${v.rentEnd} 未覆盖到 ${Y.rentTo}：不合格` });
      } else checks.push({ ok: null, text: `未填租期截止日（须覆盖到 ${Y.rentTo}）` });
      if (v.noHouse) {
        residRaw += 2;
        checks.push({ ok: true, text: "全家深圳无房：+2，计入居住加分 10 分上限（不限户籍）" });
      }
      checks.push({ ok: null, text: "蓝本 / 网格登记可作住房材料，但积分办法只写「租赁凭证签发日」，是否计居住加分需向学校确认" });
      residDetail = `租房 ${residMonths} 月 × 0.1${v.noHouse ? " + 无房 2" : ""}`;
    }
    const resid = Math.min(10, residRaw);
    if (resid > 0) items.push({ label: "居住加分", detail: residDetail + (residRaw > 10 ? "，按上限 10" : ""), pts: +resid.toFixed(2) });

    /* 社保加分（≤10） */
    const socialRaw = v.socialMonths === "" ? null : +v.socialMonths;
    const extra = socialRaw != null && v.ongoing ? fullMonths(TODAY, cut) : 0;
    const sm = socialRaw == null ? null : socialRaw + extra;
    let social = 0;
    if (sm == null) checks.push({ ok: null, text: "未填社保累计月数（非深户资格另需连续满 1 年）" });
    else {
      social = Math.min(10, Math.max(0, sm) * 0.1);
      if (social > 0) items.push({ label: "社保加分", detail: `${fmt(sm)} 个月 × 0.1，上限 10`, pts: +social.toFixed(2) });
      if (isNon(v.hukou)) checks.push({ ok: sm >= 12, text: sm >= 12 ? `社保累计 ${fmt(sm)} 个月` : `社保累计仅 ${fmt(sm)} 个月，不满 1 年` });
      else checks.push({ ok: null, text: `社保累计 ${fmt(sm)} 个月（深户无连续要求，只影响加分）` });
    }
    if (isNon(v.hukou)) {
      checks.push({ ok: v.permitOK, text: v.permitOK ? "父母一方持有效深圳居住证" : "没有有效居住证：不具备申请资格" });
      checks.push({ ok: v.continuous, text: v.continuous ? "截至 4/30 连续缴养老 + 医疗满 1 年" : "社保未连续满 1 年：不具备申请资格（补缴不算）" });
    }

    /* 大学区原地段 +10 */
    if (v.uni) {
      items.push({ label: "大学区原地段加成", detail: "益田村 / 东海 / 上沙 / 莲花组内，仅原地段第一志愿有效", pts: 10 });
      checks.push({ ok: null, text: "大学区 +10 只在该组内排序时有效；东海 / 上沙 / 莲花先划总计划线" });
    }

    const total = +(base + items.reduce((a, b) => a + b.pts, 0)).toFixed(2);
    return { type, base, total, items, checks, v, Y };
  }

  /* ---------------- 参考分解析 ---------------- */
  function parseVal(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s) return null;
    if (s.includes("双免")) return { status: "双免合格" };
    const m = s.match(/^(\d+(?:\.\d+)?)/);
    if (m) {
      const n = +m[1];
      if (n >= 40 && n <= 115) return { num: n, flag: s.slice(m[1].length).trim() };
    }
    return { status: s };
  }

  function renderCalc() {
    const r = compute();
    state.myScore = r.total;
    $("tierNo").textContent = `第${TYPE_CN[r.type]}类型`;
    $("tierDesc").textContent = TYPE_DESC[r.type];
    $("total").textContent = fmt(r.total);
    $("checks").innerHTML = r.checks.map(c =>
      `<div class="chk-row ${c.ok === true ? "ok" : c.ok === false ? "bad" : "warn"}"><i>${c.ok === true ? "✓" : c.ok === false ? "✕" : "!"}</i><span>${esc(c.text)}</span></div>`).join("");
    const rows = [
      { label: "基础分", detail: `第${TYPE_CN[r.type]}类型`, pts: r.base },
      ...r.items
    ];
    const uni = r.v.uni ? 10 : 0;
    $("breakdown").innerHTML = `<table class="kv-table">
      ${rows.map(i => `<tr><th>${esc(i.label)}</th><td class="num">${i.pts < 0 ? "" : "+"}${fmt(i.pts)}</td><td class="muted">${esc(i.detail || "")}</td></tr>`).join("")}
      <tr class="total-row"><th>合计</th><td class="num">${fmt(r.total)}</td><td class="muted">常规满分 100${uni ? "，含大学区 +10" : ""}</td></tr></table>`;
    renderMatches(r);
  }

  function renderMatches(r) {
    const rows = PUB.map(s => {
      const p = parseVal(s.y2026);
      let verdict, cls, why, order;
      if (!p) { verdict = "无数据"; cls = "na"; why = "没有 2026 参考分"; order = 4; }
      else if (p.status) { verdict = "未公布线"; cls = "na"; why = p.status; order = 3; }
      else {
        const diff = r.total - p.num;
        if (diff >= 2) { verdict = "高于参考"; cls = "ok"; why = `你高 ${fmt(diff)} 分（参考 ${fmt(p.num)}）`; order = 0; }
        else if (diff > -2) { verdict = "接近参考"; cls = "warn"; why = `参考 ${fmt(p.num)}，差 ${fmt(Math.abs(diff))} 分`; order = 1; }
        else { verdict = "低于参考"; cls = "bad"; why = `差 ${fmt(-diff)} 分（参考 ${fmt(p.num)}）`; order = 2; }
      }
      return { s, verdict, cls, why, order };
    });
    rows.sort((a, b) => a.order - b.order || (parseVal(b.s.y2026)?.num ?? -1) - (parseVal(a.s.y2026)?.num ?? -1));
    $("matches").innerHTML = `<table class="match-table">${rows.map(x => `
      <tr class="${x.cls}" data-id="${x.s.id}">
        <td class="v">${x.verdict}</td>
        <td class="n">${esc(shortName(x.s.name))}<span class="st">${x.s.group ? "大学区" : "单校划片"}</span></td>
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
        <td class="strong">${esc(shortName(s.name))}<span class="st">${s.priv ? "民办 · 摇号（受委托补贴）" : (s.group ? "大学区 · " + esc(s.group) : "单校划片")}${s.poly ? "" : " · 无边界"}</span></td>
        <td class="num">${esc(s.y2026 || "—")}</td>
        <td class="num">${esc(s.y2025 || "—")}</td>
        <td class="num">${esc(s.y2024 || "—")}</td>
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
      <p class="muted">${s.priv ? "民办 · 2026–2027 受委托补贴" : (s.group ? "大学区 · " + esc(s.group) : "单校划片")}${s.poly ? "" : " · 官方地图无边界"}</p>
      <div class="kvs">
        ${y("2026", s.y2026)}${y("2025", s.y2025)}${y("2024", s.y2024)}
        <div><span>地址</span><b>${esc(s.addr || "—")}</b></div>
        <div><span>电话</span><b>${esc(s.phone || "—")}</b></div>
      </div>
      ${s.note ? `<p class="note">口径备注：${esc(s.note)}</p>` : ""}
      ${s.groupNames ? `<div class="seg-block"><h4>同组其他学校</h4><p>${esc(s.groupNames)}</p></div>` : ""}
      ${s.xq && s.xq.length ? `<div class="seg-block"><h4>招生范围（${s.xq.length} 个楼盘/小区）</h4><p>${esc(s.xq.slice(0, 24).join("、"))}${s.xq.length > 24 ? "……" : ""}</p></div>` : ""}
      ${s.priv ? `<p class="note">民办不划学区，与公办同一报名系统；录取由民办确定，被录取后不再参与公办排序。</p>` : `<p class="note">公办先按志愿顺序、再按积分录取；参考分来自第三方图集，不是官方线。</p>`}`;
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
    const map = L.map(host, { minZoom: 9, maxZoom: 18, zoomSnap: 0.5, zoomControl: false }).setView([22.54, 114.05], 12);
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
    window.__FT_VIEW = () => (LF.map ? { zoom: LF.map.getZoom(), b: LF.map.getBounds() } : null);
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
        <div><span>类型</span><b>${s.group ? "大学区 · " + esc(s.group) : "单校划片"}</b></div>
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
    $("mapLegend").innerHTML = `<span><i style="background:#3f6fb5"></i>单校划片</span><span><i style="background:#2f7d74"></i>大学区（4 组）</span>`;
  }

  /* ---------------- 地图侧栏 ---------------- */
  const ZSTATE = { q: "", type: "", sort: "name" };
  function renderZoneChips() {
    $("zoneChips").innerHTML = ["", "group", "single"].map(t =>
      `<button data-type="${t}" class="${ZSTATE.type === t ? "on" : ""}">${t === "" ? "全部" : t === "group" ? "大学区" : "单校划片"}</button>`).join("");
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
        <span>${s.group ? "大学区" : "单校"} · ${esc(s.y2026 || "—")}</span>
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
    window.__FT_AT = schoolsAt;
    window.__FT_WGS = WGS;
    window.__FT_HIT = id => { selectSchool(id, { fly: false }); };
    window.__FT_COMPUTE = compute;
  }

  init();
})();
