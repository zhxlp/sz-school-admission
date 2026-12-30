/* 光明区幼升小 —— 八类学位类型 + 积分测算 + 社区制学区 */
(function () {
  "use strict";

  const D = window.GM;
  const SCHOOLS = D.schools;
  const PUB = SCHOOLS.filter(s => s.kind === "公办");
  const PRI = SCHOOLS.filter(s => s.kind === "民办");
  const byId = new Map(SCHOOLS.map(s => [s.id, s]));
  const MAPSCHOOLS = PUB.filter(s => s.poly);          // 有边界的 45 所
  const LISTSCHOOLS = PUB.filter(s => s.classes);      // 2026 招小一的 49 所

  /* ---------------- 学年配置 ----------------
   * 光明：积分截止 4/30；租房备案深户当年 4/30、非深户前一年 4/30；
   * 社保须从前一年 5 月起连续；租期覆盖到当年 9/30。
   */
  const YC = {
    2027: { enter: 2027, birthCut: "2021-08-31", scoreCut: "2027-04-30", szQual: "2027-04-30",
            nonQual: "2026-04-30", socialFrom: "2026-05", rentTo: "2027-09-30", deliverBy: "2027-12-31",
            apply: "2027-06-21" },
    2028: { enter: 2028, birthCut: "2022-08-31", scoreCut: "2028-04-30", szQual: "2028-04-30",
            nonQual: "2027-04-30", socialFrom: "2027-05", rentTo: "2028-09-30", deliverBy: "2028-12-31",
            apply: "2028-06-21" }
  };

  const TIER_NAME = ["", "第一类", "第二类", "第三类", "第四类", "第五类", "第六类", "第七类", "第八类"];
  const BASE = [0, 90, 80, 70, 60, 50, 40, 30, 20];
  const TIER_DESC = {
    1: "学区内光明户籍 + 学区内合法产权房（产权 > 50%）",
    2: "学区内光明户籍 + 学区内租房 / 其他住房",
    3: "非学区内光明户籍 + 学区内合法产权房",
    4: "非学区内光明户籍 + 学区内租房 / 其他住房",
    5: "深圳其他区户籍 + 学区内合法产权房",
    6: "深圳其他区户籍 + 学区内租房 / 其他住房",
    7: "非深户 + 学区内合法产权房",
    8: "非深户 + 学区内租房 / 其他住房"
  };

  const state = { year: 2028, tab: "calc", sel: null, hitIds: [], myTier: null, myScore: null, schoolSort: "sim" };

  /* ---------------- 工具 ---------------- */
  const $ = id => document.getElementById(id);
  const val = id => (($(id) && $(id).value) || "").trim();
  const radio = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
  const chk = id => !!($(id) && $(id).checked);
  const d = s => (s ? new Date(s + (s.length === 7 ? "-01" : "") + "T00:00:00") : null);
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = n => (n == null || isNaN(n) ? "—" : (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, ""));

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
    return s.replace(/^深圳市/, "").replace(/^光明区/, "")
      .replace(/[（(]小学部[）)]/g, "").replace(/[（(]暂定名[）)]/g, "").trim();
  }

  function tierOf(hukou, house) {
    const buy = house === "buy";
    if (hukou === "gm_in") return buy ? 1 : 2;
    if (hukou === "gm_out") return buy ? 3 : 4;
    if (hukou === "sz") return buy ? 5 : 6;
    return buy ? 7 : 8;
  }

  const CAT_RANK = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8 };
  const catRank = c => CAT_RANK[c] || 99;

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
    const [sy, sm] = Y.socialFrom.split("-");
    $("socialReq").textContent = `非深户须 ${sy} 年 ${+sm} 月起养老 + 医疗连续缴交（断缴、补缴不计）`;
    updatePermitHint();
  }

  function updatePermitHint() {
    const el = $("permitHint");
    if (!el) return;
    const m = val("permitMonths");
    const non = radio("hukou") === "non";
    if (!non) { el.textContent = "深户不要求居住证。"; return; }
    if (m === "") { el.textContent = "光明的居住证只分「有效 / 无效」和双居住证固定 +1，持证多久不计分。"; return; }
    el.textContent = `持证 ${m} 个月（今天）——光明不计分，只作参考；龙华才按持证月数加分。`;
  }

  function readForm() {
    return {
      birth: val("birth"), hukou: radio("hukou"), house: radio("house"),
      buyDate: val("buyDate"), contractOk: chk("contractOk"),
      rentDate: val("rentDate"), rentEnd: val("rentEnd"), regDate: val("regDate"),
      moveDate: val("moveDate"),
      socialOK: chk("socialOK"), socialStart: val("socialStart"), socialMonths: val("socialMonths"),
      socialOngoing: chk("socialOngoing"),
      permitMonths: val("permitMonths"), permitEnd: val("permitEnd"), permitBoth: chk("permitBoth")
    };
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YC[state.year];
    const v = readForm();
    const cut = d(Y.scoreCut);
    const checks = [];
    const items = [];
    const tier = tierOf(v.hukou, v.house);
    const push = (label, months, from) => {
      if (!months) return;
      items.push({ label, months, pts: +(months * 0.1).toFixed(2), from });
    };

    if (v.birth) {
      const ok = d(v.birth) <= d(Y.birthCut);
      checks.push({ ok, text: ok ? `出生日期符合（${Y.birthCut} 前满 6 周岁）` : `出生日期不符合：须在 ${Y.birthCut} 及以前出生` });
    } else checks.push({ ok: null, text: "未填出生日期" });

    const non = v.hukou === "non";
    const qual = non ? Y.nonQual : Y.szQual;
    if (v.house === "rent") {
      if (v.rentDate) {
        const ok = d(v.rentDate) <= d(qual);
        checks.push({ ok, text: ok ? `租赁凭证发证日合格（≤ ${qual}）`
          : `${non ? "非深户" : "深户"}租赁凭证 ${v.rentDate} 晚于 ${qual}：没有申请资格` });
      } else checks.push({ ok: false, text: "未填租赁凭证发证日" });
      if (v.rentEnd) {
        const ok = d(v.rentEnd) >= d(Y.rentTo);
        checks.push({ ok, text: ok ? `租期覆盖到 ${Y.rentTo} 之后` : `租期 ${v.rentEnd} 未覆盖到 ${Y.rentTo}` });
      } else checks.push({ ok: null, text: `未填租期截止日（须覆盖到 ${Y.rentTo}）` });
    }
    if (v.house === "reg") {
      if (v.regDate) {
        const ok = d(v.regDate) <= d(qual);
        checks.push({ ok, text: ok ? `居住信息登记 ${v.regDate} 合格（≤ ${qual}）`
          : `${non ? "非深户" : "深户"}居住信息登记 ${v.regDate} 晚于 ${qual}：不满足实际居住满 1 年` });
      } else checks.push({ ok: null, text: `未填居住信息登记日期（须 ≤ ${qual}）` });
      checks.push({ ok: true, text: "无红本：可以申请，但住房不加分（住房时长为 0）" });
    }
    if (v.house === "buy") {
      if (v.buyDate) {
        const ok = d(v.buyDate) <= d(Y.deliverBy);
        checks.push({ ok: ok && v.contractOk, text: ok && v.contractOk
          ? `购房日期 ${v.buyDate}，合同已备案`
          : "购房合同未备案或交付晚于 " + Y.deliverBy + "：不能作为住房材料" });
      } else checks.push({ ok: null, text: "未填购房日期" });
    }
    if (non) {
      checks.push({ ok: v.socialOK, text: v.socialOK ? "社保养老 + 医疗连续缴交" : "社保未连续缴交：非深户不符合条件" });
      if (v.socialStart) {
        const ok = v.socialStart <= Y.socialFrom;
        checks.push({ ok, text: ok ? `社保起缴 ${v.socialStart}（不晚于 ${Y.socialFrom}）`
          : `社保起缴 ${v.socialStart} 晚于 ${Y.socialFrom}：不满足连续 1 年` });
      } else checks.push({ ok: null, text: `未填社保起缴年月（须从 ${Y.socialFrom} 起）` });
      if (v.socialMonths !== "") {
        const base = Math.max(0, +v.socialMonths || 0);
        const extra = v.socialOngoing ? Math.max(0, monthsRounded(TODAY, cut)) : 0;
        checks.push({ ok: base > 0, text: extra
          ? `社保累计 ${base} 个月 + 继续缴交 ${fmt(extra)} 个月 = ${fmt(base + extra)} 个月（至 ${Y.scoreCut}）`
          : `社保累计 ${base} 个月（按填写的今天月数，不估算继续缴交）` });
      }
      if (v.permitEnd) {
        const ok = d(v.permitEnd) >= d(Y.apply);
        checks.push({ ok, text: ok ? `居住证有效期至 ${v.permitEnd}（报名时有效）`
          : `居住证 ${v.permitEnd} 已过期：报名（${Y.enter} 年 6 月）时须在有效期内` });
      } else checks.push({ ok: null, text: `未填居住证有效期（${Y.enter} 年 6 月报名时须有效）` });
    }

    // 加分
    if (tier <= 6) push("入户时长（迁入深圳）", monthsRounded(d(v.moveDate), cut), v.moveDate);
    const housingDate = v.house === "buy" ? v.buyDate : v.house === "rent" ? v.rentDate : null;
    push(tier <= 4 ? "居住时长（学区内）" : "住房时长", monthsRounded(d(housingDate), cut), housingDate);
    if (non) {
      if (v.socialOK) {
        const filled = v.socialMonths !== "";
        const base = filled ? Math.max(0, +v.socialMonths || 0) : monthsRounded(d(v.socialStart), cut);
        const extra = filled && v.socialOngoing ? Math.max(0, monthsRounded(TODAY, cut)) : 0;
        push("社保加分", base + extra, filled ? "按填写的累计月数" : (v.socialStart || ""));
      }
      if (v.permitBoth) items.push({ label: "双居住证", months: null, pts: 1, from: "固定 +1" });
    }

    const sum = items.reduce((a, b) => a + b.pts, 0);
    const total = +(BASE[tier] + sum).toFixed(2);
    return { tier, total, items, checks, v, Y };
  }

  function renderCalc() {
    const r = compute();
    state.myTier = r.tier; state.myScore = r.total;
    $("tierNo").textContent = TIER_NAME[r.tier];
    $("tierDesc").textContent = TIER_DESC[r.tier];
    $("total").textContent = fmt(r.total);
    $("checks").innerHTML = r.checks.map(c =>
      `<div class="chk-row ${c.ok === true ? "ok" : c.ok === false ? "bad" : "warn"}"><i>${c.ok === true ? "✓" : c.ok === false ? "✕" : "!"}</i><span>${esc(c.text)}</span></div>`).join("");
    $("breakdown").innerHTML = `<table class="kv-table">
      <tr><th>基础分</th><td class="num">${BASE[r.tier]}</td><td class="muted">${TIER_NAME[r.tier]}固定</td></tr>
      ${r.items.map(i => `<tr><th>${esc(i.label)}</th><td class="num">+${fmt(i.pts)}</td><td class="muted">${i.months != null ? fmt(i.months) + " 个月 × 0.1" + (i.from === "按填写的累计月数" ? "（手填）" : "") : esc(i.from)}</td></tr>`).join("")}
      <tr class="total-row"><th>合计</th><td class="num">${fmt(r.total)}</td><td class="muted">不封顶</td></tr></table>`;
    renderMatches(r);
  }

  /* ---------------- 能报哪些（按 2026 模拟） ---------------- */
  function renderMatches(r) {
    const rows = PUB.filter(s => s.classes).map(s => {
      const sr = catRank(s.simCat);
      let verdict, cls, why;
      if (!s.simScore) { verdict = "无模拟"; cls = "na"; why = ""; }
      else if (r.tier < sr) { verdict = "稳"; cls = "ok"; why = `2026 模拟只录到${s.simCat}`; }
      else if (r.tier === sr) {
        const diff = r.total - s.simScore;
        if (diff >= 0) { verdict = "可比·有希望"; cls = "ok"; why = `同为${s.simCat}，你高 ${fmt(diff)} 分`; }
        else { verdict = "分数偏低"; cls = "warn"; why = `同为${s.simCat}，差 ${fmt(-diff)} 分`; }
      } else { verdict = "进不去"; cls = "bad"; why = `2026 模拟录到${s.simCat}，你排在后面`; }
      return { s, verdict, cls, why, order: { "稳": 0, "可比·有希望": 1, "分数偏低": 2, "进不去": 3, "无模拟": 4 }[verdict] };
    });
    rows.sort((a, b) => a.order - b.order || (b.s.simScore || 0) - (a.s.simScore || 0));
    $("matches").innerHTML = `<table class="match-table">${rows.map(x => `
      <tr class="${x.cls}" data-id="${x.s.id}">
        <td class="v">${x.verdict}</td>
        <td class="n">${esc(shortName(x.s.name))}<span class="st">${esc(x.s.street || "")}${x.s.classes ? " · " + x.s.classes + " 班" : ""}</span></td>
        <td class="ln">${x.s.simCat ? x.s.simCat + " " + fmt(x.s.simScore) : "—"}</td>
        <td class="w">${esc(x.why)}</td>
      </tr>`).join("")}</table>`;
    $("matches").querySelectorAll("tr[data-id]").forEach(tr => {
      tr.onclick = () => { switchTab("schools"); renderSchoolDetail(tr.dataset.id); };
    });
  }

  /* ---------------- 学校库 ---------------- */
  function schoolRowsData() {
    const q = val("q").toLowerCase();
    const kind = val("fKind");
    const street = val("fStreet");
    let rows = SCHOOLS.filter(s => {
      if (kind && s.kind !== kind) return false;
      if (street && s.street !== street) return false;
      if (q && !(s.name + (s.scope || "") + (s.addr || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    const sort = state.schoolSort;
    rows.sort((a, b) => {
      if (sort === "sim") {
        const d2 = catRank(a.simCat) - catRank(b.simCat);
        if (d2) return d2;
        return (b.simScore ?? -1) - (a.simScore ?? -1);
      }
      if (sort === "sim-score") return (b.simScore ?? -1) - (a.simScore ?? -1);
      if (sort === "classes") return (+b.classes || 0) - (+a.classes || 0);
      return (a.street || "\uffff").localeCompare(b.street || "\uffff", "zh") || a.name.localeCompare(b.name, "zh");
    });
    return rows;
  }

  function renderSchools() {
    const rows = schoolRowsData();
    const yes = PRI.filter(p => p.subsidy).length;
    $("schoolCount").textContent = `当前 ${rows.length} 所 · 全库 ${SCHOOLS.length} 所（公办 ${PUB.length}、民办 ${PRI.length}：受委托 ${yes}）。分数是 2026 年 6 月 21 日的模拟录取，只有同类别内部可比，且官方明示不是最终线。`;
    $("schoolRows").innerHTML = rows.map(s => {
      const kindTag = s.kind === "民办"
        ? `<span class="kind pv" title="民办：不划学区，第三志愿或补录录取">民办</span>`
        : `<span class="kind pb">公办</span>`;
      const subTag = s.kind !== "民办" ? `<span class="muted">—</span>`
        : s.subsidy ? `<span class="kind sub-yes" title="受委托：第一志愿录取可享学位补贴">受委托</span>`
          : `<span class="kind sub-no" title="不在受委托名单：只有两免">未受委托</span>`;
      const sim = s.simCat ? `${s.simCat} ${fmt(s.simScore)}` : "—";
      const scope = s.scope ? `<span title="${esc(s.scope)}">${esc(s.scope.length > 24 ? s.scope.slice(0, 24) + "…" : s.scope)}</span>` : "—";
      return `<tr data-id="${s.id}">
        <td class="st">${esc(s.street || "—")}</td>
        <td class="kind-cell">${kindTag}</td>
        <td class="kind-cell">${subTag}</td>
        <td class="nm">${esc(shortName(s.name))}</td>
        <td class="num">${esc(s.classes || "—")}</td>
        <td class="sc">${scope}</td>
        <td class="num strong">${esc(sim)}</td>
        <td class="num">${esc(s.fee || "—")}</td>
      </tr>`;
    }).join("");
  }

  function renderSchoolDetail(id) {
    const s = byId.get(id);
    if (!s) return;
    const box = $("schoolDetail");
    box.hidden = false;
    if (s.kind === "民办") {
      box.innerHTML = `
        <button class="close" id="detailClose" title="关闭">×</button>
        <h2>${esc(s.name)}</h2>
        <div class="kv"><span>办学性质</span><b>民办</b></div>
        <div class="kv"><span>学位补贴</span><b>${s.subsidy ? "受委托（第一志愿录取可享）" : "未受委托（只有两免）"}</b></div>
        <div class="kv"><span>2026 招生</span><b>${s.classes ? s.classes + " 个班 / " + s.students + " 人" : "无小一计划"}</b></div>
        <div class="kv"><span>小学学杂费</span><b>${esc(s.fee || "—")} 元/学期</b></div>
        <div class="seg-block"><h4>怎么读这条</h4><p>民办不划学区，可在第一或第二志愿填报，也可等第三志愿（必须填民办）。录取按类别积分；首轮未录满的，8 月 11–17 日到校登记，<b>按登记先后</b>录取。民办没有公布分数线。</p></div>
        ${s.note ? `<div class="seg-block"><h4>备注</h4><p>${esc(s.note)}</p></div>` : ""}`;
      $("detailClose").onclick = () => { box.hidden = true; };
      return;
    }
    box.innerHTML = `
      <button class="close" id="detailClose" title="关闭">×</button>
      <h2>${esc(s.name)}</h2>
      <div class="kv"><span>办学性质</span><b>公办${s.group ? " · " + esc(s.group) : ""}</b></div>
      <div class="kv"><span>街道</span><b>${esc(s.street || "—")}</b></div>
      <div class="kv"><span>地址</span><b>${esc(s.addr || "—")}</b></div>
      <div class="kv"><span>2026 招生</span><b>${s.classes ? s.classes + " 个班 / " + s.students + " 人" : "无小一计划"}</b></div>
      <div class="kv"><span>2026 模拟录取</span><b>${s.simCat ? s.simCat + " " + fmt(s.simScore) + " 分" : "—"}</b></div>
      <div class="kv"><span>咨询电话</span><b>${esc(s.tel || "—")}</b></div>
      <div class="seg-block"><h4>招生学区（社区）</h4><p>${esc(s.scope || "官方未列（2026 新校 / 地图未覆盖）")}</p></div>
      ${s.poly ? "" : `<div class="seg-block"><h4>地图</h4><p>官方学区地图（2023 数据）没有这所学校的边界，只能按社区文字判断。</p></div>`}
      ${s.note ? `<div class="seg-block"><h4>备注</h4><p>${esc(s.note)}</p></div>` : ""}
      <p class="note">模拟录取是报名期间的系统快照，官方明示「不是最终录取积分线」。</p>`;
    $("detailClose").onclick = () => { box.hidden = true; };
  }

  /* ---------------- 地图：坐标系 ----------------
   * 学区多边形是 BD-09（官方页面用百度底图），叠加到 OSM 前反解到 WGS-84。
   */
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

  const MAP_COLORS = { 光明: "#3f8f74", 公明: "#b3802c", 新湖: "#7757b0", 凤凰: "#3f6fb5", 玉塘: "#c26a33", 马田: "#6f9a3a" };
  const colorOf = s => MAP_COLORS[s.street] || "#5f7b99";

  const LF = { state: "idle", map: null, polys: new Map(), tiles: 0, errors: 0 };
  const WGS = new Map();
  function buildWgs() {
    if (WGS.size) return;
    MAPSCHOOLS.forEach(s => WGS.set(s.id, s.poly.map(ring => ring.map(([x, y]) => {
      const [lo, la] = bd2wgs(x, y);
      return [la, lo];
    }))));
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
    const map = L.map(host, { minZoom: 9, maxZoom: 18, zoomSnap: 0.5, zoomControl: false }).setView([22.76, 113.94], 12);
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
    window.__GM_VIEW = () => (LF.map ? { zoom: LF.map.getZoom(), b: LF.map.getBounds() } : null);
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

  /* ---------- 矢量图 ---------- */
  const VW = 1000, VH = 700;
  let proj = null;
  const PB = { minX: 0, maxX: 0, minY: 0, maxY: 0, k: 1 };
  function buildProjection() {
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    MAPSCHOOLS.forEach(s => s.poly.forEach(r => r.forEach(([x, y]) => {
      const [lo, la] = bd2wgs(x, y);
      minX = Math.min(minX, lo); maxX = Math.max(maxX, lo);
      minY = Math.min(minY, la); maxY = Math.max(maxY, la);
    })));
    PB.minX = minX; PB.maxX = maxX; PB.minY = minY; PB.maxY = maxY;
    PB.k = Math.min((VW - 40) / (maxX - minX), (VH - 40) / (maxY - minY));
    proj = ([lo, la]) => [20 + (lo - minX) * PB.k, VH - 20 - (la - minY) * PB.k];
  }

  function drawSvg() {
    if (!proj) buildProjection();
    const svg = $("map");
    svg.innerHTML = `<g id="mapG">` + MAPSCHOOLS.map(s => {
      const dstr = s.poly.map(ring => {
        const pts = ring.map(([x, y]) => proj(bd2wgs(x, y)));
        return "M" + pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L") + "Z";
      }).join("");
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

  /* ---------- 点面判定 ---------- */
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
        <div><span>街道</span><b>${esc(s.street || "—")}</b></div>
        <div><span>班数</span><b>${esc(s.classes || "—")}</b></div>
        <div><span>2026 模拟</span><b>${s.simCat ? esc(s.simCat) + " " + fmt(s.simScore) : "—"}</b></div>
        <div><span>电话</span><b>${esc(s.tel || "—")}</b></div>
      </div>
      <div class="seg-block"><h4>招生学区（社区）</h4><p>${esc(s.scope || "官方未列")}</p></div>
      ${s.addr ? `<div class="seg-block"><h4>地址</h4><p>${esc(s.addr)}</p></div>` : ""}
      ${others.length ? `<div class="seg-block"><h4>这一点还命中 ${others.length} 所学校</h4>
        ${others.map(o => `<p><a href="#" data-id="${o.id}">${esc(shortName(o.name))}</a> <span class="muted">${esc(o.street || "")}</span></p>`).join("")}</div>` : ""}`;
    box.querySelectorAll("a[data-id]").forEach(a => a.onclick = e => { e.preventDefault(); selectSchool(a.dataset.id, { fly: true }); });
  }

  function renderLegend() {
    const used = [...new Set(MAPSCHOOLS.map(s => s.street).filter(Boolean))].sort();
    $("mapLegend").innerHTML = used.map(s =>
      `<span><i style="background:${MAP_COLORS[s] || "#dbe7f2"}"></i>${esc(s)}</span>`).join("");
  }

  /* ---------- 学区列表 ---------- */
  const ZSTATE = { q: "", street: "", sort: "street" };
  const hay = new Map(LISTSCHOOLS.map(s => [s.id, (s.name + (s.scope || "")).toLowerCase()]));

  function renderZoneList() {
    let rows = LISTSCHOOLS.filter(s => {
      if (ZSTATE.street && s.street !== ZSTATE.street) return false;
      if (ZSTATE.q && !hay.get(s.id).includes(ZSTATE.q)) return false;
      return true;
    });
    rows.sort((a, b) => {
      if (ZSTATE.sort === "street") return (a.street || "\uffff").localeCompare(b.street || "\uffff", "zh") || a.name.localeCompare(b.name, "zh");
      if (ZSTATE.sort === "classes") return (+b.classes || 0) - (+a.classes || 0);
      return catRank(a.simCat) - catRank(b.simCat) || (b.simScore ?? -1) - (a.simScore ?? -1);
    });
    $("zoneList").innerHTML = rows.map(s => `<li data-id="${s.id}">
      <span class="nm">${esc(shortName(s.name))}</span>
      <span class="meta">${esc(s.street || "")}${s.classes ? " · " + s.classes + "班" : ""}${s.poly ? "" : " · 无边界"}</span>
      <span class="sc">${s.simCat ? esc(s.simCat) + " " + fmt(s.simScore) : "—"}</span>
    </li>`).join("");
    $("zoneList").querySelectorAll("li[data-id]").forEach(li => {
      li.onclick = () => selectSchool(li.dataset.id, { fly: true });
    });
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
      renderZoneList();
    });
  }

  function switchYear(y) {
    state.year = +y;
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.setAttribute("aria-pressed", String(+b.dataset.year === state.year)));
    syncForm();
    renderCalc();
    renderSchools();
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    const streets = [...new Set(SCHOOLS.map(s => s.street).filter(Boolean))].sort();
    $("fStreet").innerHTML = `<option value="">全部街道</option>` + streets.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join("");

    document.querySelectorAll("nav.tabs button").forEach(b =>
      b.addEventListener("click", () => switchTab(b.dataset.tab)));
    // input 与 change 都听：数字/月份输入在部分浏览器里打字时不发 change
    document.querySelectorAll("#tab-calc input, #tab-calc select").forEach(el =>
      ["input", "change"].forEach(ev => el.addEventListener(ev, () => { syncForm(); renderCalc(); })));
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.addEventListener("click", () => switchYear(b.dataset.year)));

    $("q").addEventListener("input", renderSchools);
    $("fKind").addEventListener("change", renderSchools);
    $("fStreet").addEventListener("change", renderSchools);
    $("fSort").addEventListener("change", e => { state.schoolSort = e.target.value; renderSchools(); });
    $("schoolRows").addEventListener("click", e => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) renderSchoolDetail(tr.dataset.id);
    });

    $("zoneQ").addEventListener("input", e => { ZSTATE.q = e.target.value.trim().toLowerCase(); renderZoneList(); });
    $("zoneSort").addEventListener("change", e => { ZSTATE.sort = e.target.value; renderZoneList(); });
    $("zoneChips").addEventListener("click", e => {
      const b = e.target.closest("button[data-street]");
      if (!b) return;
      ZSTATE.street = b.dataset.street;
      document.querySelectorAll("#zoneChips button").forEach(x => x.classList.toggle("on", x === b));
      renderZoneList();
    });

    $("zoomIn").onclick = () => { if (LF.map) LF.map.zoomIn(); else svgZoomAt(1.35, VW / 2, VH / 2); };
    $("zoomOut").onclick = () => { if (LF.map) LF.map.zoomOut(); else svgZoomAt(1 / 1.35, VW / 2, VH / 2); };
    $("zoomReset").onclick = () => {
      if (LF.map) { fitZones(LF.map, L.latLngBounds([...WGS.values()].flat().flat())); }
      else { SV.k = 1; SV.tx = 0; SV.ty = 0; applySvgTransform(); }
    };

    const wrap = $("mapWrap");
    let drag = null;
    wrap.addEventListener("pointerdown", e => {
      if (LF.state === "ready") return;
      if (e.target.closest(".map-bar, button, a")) return;
      drag = { x: e.clientX, y: e.clientY, tx: SV.tx, ty: SV.ty };
      wrap.setPointerCapture(e.pointerId);
    });
    wrap.addEventListener("pointermove", e => {
      if (!drag || LF.state === "ready") return;
      const a = svgPoint({ clientX: 0, clientY: 0 }), b = svgPoint({ clientX: 1, clientY: 1 });
      const px = b[0] - a[0];
      SV.tx = drag.tx + (e.clientX - drag.x) * px;
      SV.ty = drag.ty + (e.clientY - drag.y) * px;
      applySvgTransform();
    });
    wrap.addEventListener("pointerup", () => { drag = null; });
    wrap.addEventListener("click", e => {
      if (LF.state === "ready") return;
      if (e.target.closest(".map-bar, button, a")) return;
      svgHitAt(e);
    });

    window.__GM_AT = schoolsAt;      // 调试/测试用：{lat,lng} → 命中的学校 ID
    window.__GM_WGS = WGS;

    // 街道筛选按钮
    $("zoneChips").innerHTML = `<button data-street="" class="on">全部</button>` +
      streets.map(s => `<button data-street="${esc(s)}">${esc(s)}</button>`).join("");

    // 民办名单（规则页）
    const pl = $("privList");
    if (pl) pl.innerHTML = PRI.filter(p => p.subsidy).map(p => `<span>${esc(shortName(p.name))}</span>`).join("");

    switchYear(state.year);
    switchTab("calc");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
