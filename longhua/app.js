/* 龙华区幼升小 —— 学位类型 + 积分测算 + 学区地图 */
(function () {
  "use strict";

  const D = window.LH;
  const ZONES = D.zones;
  const PRIVATE = D.private || [];
  // 学校库同时列公办（学区）与民办；民办不划学区、不按学位类型录取，只有名称与补贴资格
  const SCHOOLS = ZONES.concat(PRIVATE);
  const byId = new Map(SCHOOLS.map(z => [z.id, z]));
  const YEARS = D.years;

  /* ---------------- 学年配置 ----------------
   * 2027 的租赁/网格登记截止日（2026-08-31）是官方在 2026 年指引里写明的；
   * 2028 按同一规律外推。积分截止固定为入学年 3 月 31 日。
   */
  const YC = {
    2027: { enter: 2027, birthCut: "2021-08-31", qualCut: "2026-08-31", rentTo: "2027-09-30", scoreCut: "2027-03-31" },
    2028: { enter: 2028, birthCut: "2022-08-31", qualCut: "2027-08-31", rentTo: "2028-09-30", scoreCut: "2028-03-31" }
  };

  const TYPE_NAME = { 1: "第一类", 2: "第二类", 3: "第三类", 4: "第四类", 5: "第五类", 6: "第六类" };
  const TYPE_DESC = {
    1: "龙华区户籍 + 学区内商品房 / 原著居民住房 / 安居商品房",
    2: "深圳其他区户籍 + 学区内商品房 / 原著居民住房 / 安居商品房",
    3: "龙华区户籍 + 学区内租房 / 公共租赁房 / 其他类住房",
    4: "深圳其他区户籍 + 学区内租房 / 公共租赁房 / 其他类住房",
    5: "非深户 + 学区内商品房 / 原著居民住房 / 安居商品房",
    6: "非深户 + 学区内租房 / 公共租赁房 / 其他类住房"
  };

  const state = { year: 2028, tab: "calc", selZone: null, myTier: null, myScore: null, schoolSort: "tier" };

  /* ---------------- 工具 ---------------- */
  const $ = id => document.getElementById(id);
  const val = id => (($(id) && $(id).value) || "").trim();
  const radio = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
  const d = s => (s ? new Date(s + "T00:00:00") : null);
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = n => (n == null || isNaN(n) ? "—" : (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, ""));

  function monthsBetween(a, b) {
    if (!a || !b) return null;
    let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    if (b.getDate() < a.getDate()) m -= 1;
    return m;
  }

  function shortName(s) {
    return s.replace(/^深圳市/, "").replace(/^龙华区/, "")
      .replace(/（小学部）（[^）]*）/g, "").replace(/[（(]小学部[）)]/g, "")
      .replace(/教育集团/g, "").trim();
  }

  /* ---------------- 类别与积分的解析 ---------------- */
  // 学校录取线里的类型："六类" / "A1类" / "C2类"
  function parseType(t) {
    if (!t) return null;
    const uni = /^([ABCD])([12])类$/.exec(t);
    if (uni) return { family: "uni", rank: "ABCD".indexOf(uni[1]) * 2 + (+uni[2]), label: t };
    const n = /^([一二三四五六])类$/.exec(t);
    if (n) return { family: "norm", rank: "一二三四五六".indexOf(n[1]) + 1, label: t };
    return { family: "other", rank: 99, label: t };
  }

  // 「接受申请学位类型」："1-6类" / "A-D类" / "1、2、5类 / 1-5类"
  function allowedTiers(scope) {
    if (!scope) return null;                       // 未知
    if (/A-D/.test(scope)) return { uni: true };
    const set = new Set();
    scope.split(/[\/／]/).forEach(seg => {
      const rng = /(\d)\s*[-–~]\s*(\d)/.exec(seg);
      if (rng) { for (let i = +rng[1]; i <= +rng[2]; i++) set.add(i); return; }
      (seg.match(/\d/g) || []).forEach(n => set.add(+n));
    });
    return set.size ? { tiers: set } : null;
  }

  function lastScore(z) {
    for (let i = YEARS.length - 1; i >= 0; i--) {
      const s = z.scores[YEARS[i]];
      if (s) return { year: YEARS[i], ...s };
    }
    return null;
  }

  /* ---------------- 表单 ---------------- */
  function syncForm() {
    const h = radio("house"), hk = radio("hukou");
    $("f_buy").hidden = h !== "buy";
    $("f_rent").hidden = !(h === "rent" || h === "public");
    $("f_other").hidden = !(h === "native" || h === "other");
    $("f_social").hidden = hk !== "non";
    const Y = YC[state.year];
    $("birthHint").textContent = `须在 ${Y.birthCut} 及以前出生（${Y.enter} 年 8 月 31 日前满 6 周岁）`;
  }

  function readForm() {
    return {
      birth: val("birth"),
      hukou: radio("hukou"),
      house: radio("house"),
      buyDate: val("buyDate"),
      rentDate: val("rentDate"),
      rentEnd: val("rentEnd"),
      otherDate: val("otherDate"),
      moveDate: val("moveDate"),
      socialMonths: val("socialMonths") === "" ? null : Number(val("socialMonths")),
      permitMonths: val("permitMonths") === "" ? null : Number(val("permitMonths")),
      socialOk: $("socialOk").checked,
      ongoing: $("socialOngoing").checked,
      hasSzParent: $("hasSzParent").checked,
      uni: $("uni").checked
    };
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YC[state.year];
    const v = readForm();
    const scoreCut = d(Y.scoreCut);
    const qualCut = d(Y.qualCut);
    const rentTo = d(Y.rentTo);
    const checks = [];   // {ok:true/false/null, text}
    const items = [];
    const push = (label, months, from) => {
      if (months == null || months <= 0) return;
      items.push({ label, months, pts: +(months * 0.1).toFixed(2), from });
    };

    // 类别
    const buyLike = v.house === "buy" || v.house === "native";
    let tier;
    if (v.hukou === "longhua") tier = buyLike ? 1 : 3;
    else if (v.hukou === "sz") tier = buyLike ? 2 : 4;
    else tier = buyLike ? 5 : 6;

    // 资格检查
    if (v.birth) {
      const ok = d(v.birth) <= d(Y.birthCut);
      checks.push({ ok, text: ok ? `出生日期符合（${Y.birthCut} 前满 6 周岁）` : `出生日期不符合：须在 ${Y.birthCut} 及以前出生` });
    } else checks.push({ ok: null, text: "未填出生日期" });

    if (v.house === "rent" || v.house === "public") {
      if (v.rentDate) {
        const ok = d(v.rentDate) <= qualCut;
        checks.push({ ok, text: ok ? `租赁凭证签发日合格（≤ ${Y.qualCut}）` : `租赁凭证签发日 ${v.rentDate} 晚于 ${Y.qualCut}：没有公办申请资格` });
      } else checks.push({ ok: false, text: "未填租赁凭证签发日" });
      if (v.rentEnd) {
        const ok = d(v.rentEnd) >= rentTo;
        checks.push({ ok, text: ok ? `租期覆盖到 ${Y.rentTo} 之后` : `租期 ${v.rentEnd} 未覆盖到 ${Y.rentTo}：不合格` });
      } else checks.push({ ok: null, text: "未填租赁有效期截止日（须覆盖到 " + Y.rentTo + "）" });
    }
    if (v.house === "other" && v.otherDate) {
      const ok = d(v.otherDate) <= qualCut;
      checks.push({ ok, text: ok ? "网格登记 / 其他类住房时间合格" : `登记时间晚于 ${Y.qualCut}：没有公办申请资格` });
    }
    if (v.hukou === "non") {
      checks.push({ ok: v.socialOk, text: v.socialOk ? "社保养老 + 医疗同时缴交" : "社保未同时缴交：非深户不符合条件" });
    }

    // 加分：深户（一至四类）
    if (tier <= 4) {
      if (v.house === "buy") push("居住加分（房产证购买日）", monthsBetween(d(v.buyDate), scoreCut), v.buyDate);
      else if (v.house === "rent" || v.house === "public") push("居住加分（租赁凭证签发日）", monthsBetween(d(v.rentDate), scoreCut), v.rentDate);
      push("户籍加分（入深户时间）", monthsBetween(d(v.moveDate), scoreCut), v.moveDate);
    } else {
      // 非深户：社保 + 居住证（或深户一方的入深户时间）
      const extra = v.ongoing ? Math.max(0, monthsBetween(TODAY, scoreCut)) : 0;
      if (v.socialMonths != null && v.socialOk) push("社保加分", v.socialMonths + extra, v.socialMonths + " 月" + (extra ? ` + 未来 ${extra} 月` : ""));
      if (v.hasSzParent && v.moveDate) push("居住加分（深户一方入深户时间）", monthsBetween(d(v.moveDate), scoreCut), v.moveDate);
      else if (v.permitMonths != null) push("居住证加分", v.permitMonths + extra, v.permitMonths + " 月" + (extra ? ` + 未来 ${extra} 月` : ""));
    }

    const sum = items.reduce((a, b) => a + b.pts, 0);
    const total = +(60 + sum).toFixed(2);

    // 大学区类别
    let uniLabel = "";
    if (v.uni) {
      const base = tier <= 2 ? "A" : tier <= 4 ? "B" : "C";
      // 非深户商品房是 C，非深户租房是 D
      const letter = (tier === 5 || tier === 6) ? (tier === 5 ? "C" : "D") : base;
      uniLabel = `${letter}2（大学区）`;
    }

    return { tier, total, items, checks, uni: v.uni, uniLabel, v, Y };
  }

  function renderCalc() {
    const r = compute();
    state.myTier = r.tier;
    state.myScore = r.total;

    $("tierNo").textContent = TYPE_NAME[r.tier];
    $("tierDesc").textContent = TYPE_DESC[r.tier];
    $("total").textContent = fmt(r.total);

    $("checks").innerHTML = r.checks.length
      ? r.checks.map(c => `<div class="chk-row ${c.ok === false ? "bad" : c.ok === true ? "ok" : "warn"}">
            <i>${c.ok === false ? "✕" : c.ok === true ? "✓" : "!"}</i><span>${esc(c.text)}</span></div>`).join("")
      : "";

    $("uniNote").innerHTML = r.uni
      ? `<p class="note uni-note">按大学区算法，你的类别是 <b>${esc(r.uniLabel)}</b>。若住址落在某校<b>单校划片</b>范围内，则升为 ${esc(r.uniLabel.replace("2", "1"))}（同一大类里单片区优先）。</p>`
      : "";

    $("breakdown").innerHTML =
      `<tr><th>基础分</th><td class="num">60</td><td class="muted">所有类别统一 60 分</td></tr>` +
      r.items.map(i => `<tr><th>${esc(i.label)}</th><td class="num">+${fmt(i.pts)}</td><td class="muted">${esc(i.from || "")}${i.months ? ` · ${i.months} 个月 × 0.1` : ""}</td></tr>`).join("") +
      `<tr class="total-row"><th>合计</th><td class="num">${fmt(r.total)}</td><td class="muted">不封顶</td></tr>`;

    renderMatches(r);
  }

  function renderMatches(r) {
    const rows = [];
    ZONES.forEach(z => {
      const s = lastScore(z);
      const allow = allowedTiers(z.scope);
      let verdict = "", cls = "", why = "";

      if (allow && allow.uni && !r.uni) {
        verdict = "大学区"; cls = "na"; why = "只按 A-D 类录取，勾选「我要申请民治大学区」才适用";
      } else if (allow && allow.tiers && !allow.tiers.has(r.tier)) {
        verdict = "不能报"; cls = "bad"; why = `该校只接受 ${z.scope}`;
      } else if (!s) {
        verdict = "无数据"; cls = "na"; why = "该校没有公布的录取线";
      } else {
        const st = parseType(s.t);
        if (!st || st.family !== "norm") {
          verdict = "另算"; cls = "na"; why = `该校按 ${s.t} 录取，与 1-6 类不同体系`;
        } else if (r.tier < st.rank) {
          verdict = "稳"; cls = "ok"; why = `去年录到${s.t}，你更靠前`;
        } else if (r.tier > st.rank) {
          verdict = "进不去"; cls = "bad"; why = `去年只录到${s.t}，你的类别排在后面`;
        } else {
          const diff = r.total - (s.v || 0);
          if (diff >= 0) { verdict = "可比·有希望"; cls = "ok"; why = `同为${s.t}，你高 ${fmt(diff)} 分`; }
          else { verdict = "分数偏低"; cls = "warn"; why = `同为${s.t}，差 ${fmt(-diff)} 分`; }
        }
      }
      rows.push({ z, s, verdict, cls, why });
    });

    const order = { "稳": 0, "可比·有希望": 1, "分数偏低": 2, "进不去": 3, "不能报": 4, "大学区": 5, "另算": 6, "无数据": 7 };
    rows.sort((a, b) => (order[a.verdict] - order[b.verdict]) || ((b.s && b.s.v) || 0) - ((a.s && a.s.v) || 0));

    const show = rows;   // 没有录取线的也保留：它们仍然可以被报名，只是没有参考线
    $("matches").innerHTML = `
      <table class="match-table"><tbody>
      ${show.map(x => `<tr class="${x.cls}" data-id="${x.z.id}">
        <td class="v">${esc(x.verdict)}</td>
        <td class="n">${esc(shortName(x.z.name))}<span class="st">${esc(x.z.street)}</span></td>
        <td class="ln">${x.s ? esc(x.s.t) + (x.s.v != null ? " " + fmt(x.s.v) : "") : "—"}</td>
        <td class="w">${esc(x.why)}</td>
      </tr>`).join("")}
      </tbody></table>`;
    $("matches").onclick = e => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) selectZone(tr.dataset.id, { jump: true });
    };
  }

  /* ---------------- 学校库 ---------------- */
  function schoolRowsData() {
    const q = val("q").toLowerCase();
    const street = val("fStreet");
    const scopeF = val("fScope");
    const kindF = val("fKind");
    let rows = SCHOOLS.filter(z => {
      if (kindF && z.kind !== kindF) return false;
      if (street && z.street !== street) return false;
      if (q && !(z.name + (z.seg || "") + (z.street || "")).toLowerCase().includes(q)) return false;
      if (z.kind === "民办") return scopeF !== "mine" && !scopeF;   // 民办没有学位类型
      if (scopeF === "mine" && state.myTier) {
        const a = allowedTiers(z.scope);
        if (a && a.tiers && !a.tiers.has(state.myTier)) return false;
        if (a && a.uni) return false;
      } else if (scopeF === "1-6类" && /A-D/.test(z.scope || "")) return false;
      else if (scopeF === "AD" && !/A-D/.test(z.scope || "")) return false;
      return true;
    });

    const sort = state.schoolSort;
    const sc = z => { const s = z.scores && z.scores["2026"]; return s && s.v != null ? s.v : null; };
    // 排序键：普通学区 1–6 类在前，大学区 A/B/C/D 另算排在后面，无分数最末
    const rank = z => {
      const s = z.scores && z.scores["2026"];
      const t = s && parseType(s.t);
      if (!t) return 99;
      if (t.family === "norm") return t.rank;
      if (t.family === "uni") return 10 + t.rank;
      return 99;
    };
    rows.sort((a, b) => {
      if (sort === "score") return (sc(b) ?? -1) - (sc(a) ?? -1);
      if (sort === "score-asc") return (sc(a) ?? 999) - (sc(b) ?? 999);
      if (sort === "tier") return rank(a) - rank(b) || (sc(b) ?? -1) - (sc(a) ?? -1);
      // 民办没有街道，统一排到公办之后
      return (a.street || "\uffff").localeCompare(b.street || "\uffff", "zh") || a.name.localeCompare(b.name, "zh");
    });
    return rows;
  }

  function cell(y, z) {
    const s = z.scores && z.scores[y];
    if (!s) return "—";
    return s.t + (s.v != null ? " " + fmt(s.v) : "");
  }

  function renderSchools() {
    const rows = schoolRowsData();
    const pvYes = PRIVATE.filter(p => p.subsidy).length;
    $("schoolCount").textContent = `当前 ${rows.length} 所 · 全库 ${SCHOOLS.length} 所（公办 ${ZONES.length}、民办 ${PRIVATE.length}：受委托 ${pvYes}、未受委托 ${PRIVATE.length - pvYes}）。分数＝该校该类别录取的最后一名考生积分，只有同一类别内部可比；民办不划学区，但同样按学位类型 + 积分录取。`;
    $("schoolRows").innerHTML = rows.map(z => {
      const mine = state.myTier;
      const a = allowedTiers(z.scope);
      const deny = z.kind !== "民办" && mine && a && a.tiers && !a.tiers.has(mine);
      const kindTag = z.kind === "民办"
        ? `<span class="kind pv" title="民办学校：不划学区，但仍按学位类型 + 积分录取">民办</span>`
        : `<span class="kind pb">公办</span>`;
      const subTag = z.kind !== "民办" ? `<span class="muted">—</span>`
        : z.subsidy
          ? `<span class="kind sub-yes" title="2026–2027 学年受委托：学位补贴申请合格可享受">受委托</span>`
          : `<span class="kind sub-no" title="2026–2027 学年不在受委托名单：只有「两免」补助，没有学位补贴">未受委托</span>`;
      return `<tr data-id="${z.id}" class="${deny ? "deny" : ""}">
        <td class="st">${esc(z.street || "—")}</td>
        <td class="kind-cell">${kindTag}</td>
        <td class="kind-cell">${subTag}</td>
        <td class="nm">${esc(shortName(z.name))}</td>
        <td class="num">${esc(z.classes || "—")}</td>
        <td class="sc">${esc(z.kind === "民办" ? "按积分" : (z.scope || "—"))}</td>
        <td class="num strong">${esc(cell("2026", z))}</td>
        <td class="num">${esc(cell("2025", z))}</td>
        <td class="num">${esc(cell("2024", z))}</td>
        <td class="num">${esc(cell("2023", z))}</td>
      </tr>`;
    }).join("");
  }

  function renderSchoolDetail(id) {
    const z = byId.get(id);
    if (!z) return;
    const box = $("schoolDetail");
    box.hidden = false;
    if (z.kind === "民办") {
      box.innerHTML = `
        <button class="close" id="detailClose" title="关闭">×</button>
        <h2>${esc(z.name)}</h2>
        <div class="kv"><span>办学性质</span><b>民办</b></div>
        <div class="kv"><span>学位补贴</span><b>${z.subsidy ? "受委托（2026-2027 学年）" : "未列入"}</b></div>
        <div class="kv"><span>录取方式</span><b>按学位类型 + 积分</b></div>
        <div class="seg-block"><h4>怎么读这条</h4><p>民办<b>不划学区</b>（没有招生地段），但录取<b>仍按「学位类型 + 积分」</b>：教育部门按你填的志愿位置，把报考该校的学生按类型、积分从高到低录满计划。区别是三件事——不公布逐校录取线、不公开班数计划、志愿顺序先于分数（提前志愿先录，未录退回公办排序；非深户第 2、3 志愿填本街道民办）。</p></div>
        <div class="seg-block"><h4>学位补贴</h4><p>受政府委托的民办，学位补贴申请合格可享受补贴；未列入名单的民办享受「两免」补助（免学杂费、免教科书费），没有学位补贴。</p></div>
        ${z.subsidy ? "" : `<div class="seg-block"><h4>注意</h4><p>${esc(z.note)}</p></div>`}
        <div class="seg-block"><h4>来源</h4><p>龙华区教育局《2026-2027 学年民办学校学位补贴受委托学校名单》。名单只覆盖受委托学校，<b>不是完整的民办小学名录</b>——未受委托的民办无法从官方资料穷举。</p></div>`;
      $("detailClose").onclick = () => { box.hidden = true; };
      return;
    }
    const series = YEARS.map(y => {
      const s = z.scores[y];
      return `<div class="ycell"><div class="y">${y}</div><div class="val">${s ? esc(s.t) + (s.v != null ? "<b>" + fmt(s.v) + "</b>" : "") : "—"}</div></div>`;
    }).join("");
    const camps = z.campuses && z.campuses.length
      ? `<div class="seg-block"><h4>各校区</h4>${z.campuses.map(c => `<p><b>${esc(c.name)}</b>：${YEARS.slice(-3).map(y => { const s = c.scores[y]; return y + " " + (s ? esc(s.t) + (s.v != null ? " " + fmt(s.v) : "") : "—"); }).join(" · ")}</p>`).join("")}</div>` : "";
    box.innerHTML = `
      <button class="close" id="detailClose" title="关闭">×</button>
      <h2>${esc(z.name)}</h2>
      <div class="kv"><span>办学性质</span><b>公办</b></div>
      <div class="kv"><span>街道</span><b>${esc(z.street || "—")}</b></div>
      <div class="kv"><span>2026 招生</span><b>${esc(z.classes || "—")} 个班</b></div>
      <div class="kv"><span>接受申请学位类型</span><b>${esc(z.scope || "官方未标注")}</b></div>
      <div class="kv"><span>咨询电话</span><b>${esc(z.tel || "—")}</b></div>
      ${z.addr ? `<div class="kv"><span>地址</span><b>${esc(z.addr)}</b></div>` : ""}
      <h4>历年录取（类型 + 分数）</h4>
      <div class="year-grid">${series}</div>
      ${camps}
      <div class="seg-block"><h4>2026 招生范围</h4><p>${esc(z.seg || "官方未单列")}</p></div>
      ${z.note ? `<div class="seg-block"><h4>备注</h4><p>${esc(z.note)}</p></div>` : ""}`;
    $("detailClose").onclick = () => { box.hidden = true; };
  }

  /* ---------------- 地图：坐标系 ----------------
   * 学区多边形是 BD-09，底图是 WGS-84。bd2gcj → gcj2wgs 迭代反解。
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

  const MAP_COLORS = { 观湖: "#3f8f74", 民治: "#6f9a3a", 龙华: "#b3802c", 大浪: "#7757b0", 福城: "#c26a33", 观澜: "#3f6fb5" };
  const colorOf = z => MAP_COLORS[z.street] || "#5f7b99";

  const LF = { state: "idle", map: null, polys: new Map(), tiles: 0, errors: 0 };
  // 学区多边形的 WGS-84 版本（[lat, lng]），Leaflet 与点面判定共用；矢量图降级时也必须有
  const WGS = new Map();
  function buildWgs() {
    if (WGS.size) return;
    ZONES.forEach(z => WGS.set(z.id, z.poly.map(ring => ring.map(([x, y]) => {
      const [lo, la] = bd2wgs(x, y);
      return [la, lo];
    }))));
  }
  const LF_CSS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
  const LF_JS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
  const LF_STYLE = {
    base: z => ({ color: colorOf(z), weight: 1.4, opacity: .95, fillColor: colorOf(z), fillOpacity: .18 }),
    sel: { color: "#a8581a", weight: 2.6, fillColor: "#f2c98a", fillOpacity: .7 },
    hit: { color: "#a83232", weight: 2.6, fillColor: "#f2a2a2", fillOpacity: .7 }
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
    const map = L.map(host, { minZoom: 10, maxZoom: 18, zoomSnap: 0.5, zoomControl: false }).setView([22.69, 114.04], 12);
    LF.map = map;
    addTileLayer();

    buildWgs();
    const all = [];
    ZONES.forEach(z => {
      const rings = WGS.get(z.id);
      rings.forEach(r => r.forEach(pt => all.push(pt)));
      const p = L.polygon(rings, LF_STYLE.base(z)).addTo(map);
      p.bindTooltip(shortName(z.name), { sticky: true, direction: "top", opacity: .95 });
      p.on("click", e => { if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent); hitAt(e.latlng); });
      LF.polys.set(z.id, p);
    });

    // 地图空白处点击 → 列出所有命中的学区（龙华学区会重叠）
    map.on("click", e => hitAt(e.latlng));

    const bounds = L.latLngBounds(all);
    fitZones(map, bounds);
    // 容器尺寸要等标签页真正显示后才稳定，下一帧再校一次
    requestAnimationFrame(() => { map.invalidateSize(); fitZones(map, bounds); });
    LF.state = "ready";
    window.__LH_MAP = LF;
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "OSM 底图";
    $("mapMode").classList.remove("vec");
    $("mapHint").textContent = "滚轮缩放 · 拖动平移 · 点空白处可列出重叠学区";
    renderLegend();
  }

  // fitBounds 在容器尺寸没稳定时会算出偏低的 zoom（实测差一整级），
  // 这里用 getBoundsZoom 按当前实际尺寸再校一遍。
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
    ZONES.forEach(z => z.poly.forEach(r => r.forEach(([x, y]) => {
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
    svg.innerHTML = `<g id="mapG">` + ZONES.map(z => {
      const dstr = z.poly.map(ring => {
        const pts = ring.map(([x, y]) => proj(bd2wgs(x, y)));
        return "M" + pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L") + "Z";
      }).join("");
      return `<path data-id="${z.id}" d="${dstr}" fill="${colorOf(z)}" fill-opacity=".18" stroke="${colorOf(z)}" stroke-width="1.4"><title>${esc(z.name)}</title></path>`;
    }).join("") + `</g>`;
    applySvgTransform();
  }

  const SV = { k: 1, tx: 0, ty: 0 };
  function applySvgTransform() {
    const g = $("mapG");
    if (g) g.setAttribute("transform", `translate(${SV.tx.toFixed(2)} ${SV.ty.toFixed(2)}) scale(${SV.k.toFixed(3)})`);
  }
  // 返回 [x, y]（SVG 用户坐标）。注意 DOMPoint 不支持下标取值，必须读 .x/.y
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

  /* ---------- 点面判定：返回所有命中的学区 ---------- */
  function pointInRing(pt, ring) {
    const [x, y] = pt; let c = false;
    for (let i = 0, n = ring.length; i < n; i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % n];
      if (((y1 > y) !== (y2 > y)) && (x < (x2 - x1) * (y - y1) / (y2 - y1) + x1)) c = !c;
    }
    return c;
  }

  function zonesAt(latlng) {
    // WGS 里存的是 [lat, lng]（Leaflet 顺序），别和 [lng, lat] 搞反
    buildWgs();
    const pt = [latlng.lat, latlng.lng];
    const hits = [];
    WGS.forEach((rings, id) => {
      if (rings.some(r => pointInRing(pt, r))) hits.push(id);
    });
    return hits;
  }

  function hitAt(latlng) {
    const ids = zonesAt(latlng);
    if (!ids.length) {
      $("mapDetail").innerHTML = `<p class="muted">这一点不在任何龙华小学学区内。</p>`;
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

  /* ---------- 选中与高亮 ---------- */
  function paint(selId, hitIds) {
    hitIds = hitIds || [];
    state.selZone = selId;
    state.hitIds = hitIds;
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

  function selectZone(id, opts) {
    opts = opts || {};
    if (state.tab !== "map") switchTab("map");
    paint(id, opts.hits || []);
    renderZoneDetail(id, opts.hits || []);
    if (LF.map && opts.fly) {
      const rings = WGS.get(id);
      if (rings) LF.map.flyToBounds(L.latLngBounds(rings.flat()), { padding: [24, 24], maxZoom: 15, duration: .5 });
    }
  }

  function renderZoneDetail(id, hits) {
    const z = byId.get(id);
    if (!z) return;
    const box = $("mapDetail");
    const others = (hits || []).filter(h => h !== id).map(h => byId.get(h)).filter(Boolean);
    const series = YEARS.map(y => {
      const s = z.scores[y];
      return `<div class="ycell"><div class="y">${y}</div><div class="val">${s ? esc(s.t) + (s.v != null ? "<b>" + fmt(s.v) + "</b>" : "") : "—"}</div></div>`;
    }).join("");
    box.innerHTML = `
      <h3>${esc(z.name)}</h3>
      <div class="kvs">
        <div><span>街道</span><b>${esc(z.street || "—")}</b></div>
        <div><span>接受类型</span><b>${esc(z.scope || "官方未标注")}</b></div>
        <div><span>2026 班数</span><b>${esc(z.classes || "—")}</b></div>
        <div><span>电话</span><b>${esc(z.tel || "—")}</b></div>
      </div>
      <div class="year-grid">${series}</div>
      <div class="seg-block"><h4>2026 招生范围</h4><p>${esc(z.seg || "官方未单列")}</p></div>
      ${others.length ? `<div class="seg-block"><h4>这一点还命中 ${others.length} 个学区</h4>
        ${others.map(o => `<p><a href="#" data-id="${o.id}">${esc(shortName(o.name))}</a> <span class="muted">${esc(o.street)}</span></p>`).join("")}</div>` : ""}`;
    box.querySelectorAll("a[data-id]").forEach(a => a.onclick = e => { e.preventDefault(); selectZone(a.dataset.id, { fly: true }); });
  }

  function renderLegend() {
    const used = [...new Set(ZONES.map(z => z.street).filter(Boolean))].sort();
    $("mapLegend").innerHTML = used.map(s =>
      `<span><i style="background:${MAP_COLORS[s] || "#dbe7f2"}"></i>${esc(s)}</span>`).join("");
  }

  /* ---------- 学区列表 ---------- */
  const ZSTATE = { q: "", street: "", sort: "street" };
  const zoneHay = new Map(ZONES.map(z => [z.id, (z.name + z.seg + z.street).toLowerCase()]));
  const zoneScore = z => { const s = z.scores["2026"]; return s && s.v != null ? s.v : null; };

  function renderZoneList() {
    let rows = ZONES.filter(z => {
      if (ZSTATE.street && z.street !== ZSTATE.street) return false;
      if (ZSTATE.q && !zoneHay.get(z.id).includes(ZSTATE.q)) return false;
      return true;
    });
    const dir = ZSTATE.sort === "score-asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (ZSTATE.sort === "street") return (a.street || "").localeCompare(b.street || "", "zh") || a.name.localeCompare(b.name, "zh");
      const x = zoneScore(a), y = zoneScore(b);
      if (x == null && y == null) return a.name.localeCompare(b.name, "zh");
      if (x == null) return 1;
      if (y == null) return -1;
      return (x - y) * dir;
    });
    $("zoneList").innerHTML = rows.map(z => {
      const s = z.scores["2026"];
      return `<li data-id="${z.id}">
        <span class="nm">${esc(shortName(z.name))}</span>
        <span class="meta">${esc(z.street)}${z.classes ? " · " + esc(z.classes) + "班" : ""}</span>
        <span class="sc">${s ? esc(s.t) + (s.v != null ? " " + fmt(s.v) : "") : "—"}</span>
      </li>`;
    }).join("");
  }

  function bindZonePanel() {
    $("zoneQ").addEventListener("input", e => { ZSTATE.q = e.target.value.trim().toLowerCase(); renderZoneList(); });
    $("zoneSort").addEventListener("change", e => { ZSTATE.sort = e.target.value; renderZoneList(); });
    $("zoneChips").addEventListener("click", e => {
      const b = e.target.closest("button[data-street]");
      if (!b) return;
      ZSTATE.street = b.dataset.street;
      [...$("zoneChips").children].forEach(x => x.classList.toggle("on", x === b));
      renderZoneList();
    });
    $("zoneList").addEventListener("click", e => {
      const li = e.target.closest("li[data-id]");
      if (li) selectZone(li.dataset.id, { fly: true });
    });
  }

  function renderChips() {
    const streets = [...new Set(ZONES.map(z => z.street).filter(Boolean))].sort();
    $("zoneChips").innerHTML = `<button data-street="" class="on">全部</button>` +
      streets.map(s => `<button data-street="${esc(s)}">${esc(s)}</button>`).join("");
  }

  /* ---------------- 标签页 ---------------- */
  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    ["calc", "schools", "map", "rules"].forEach(k => { $("tab-" + k).hidden = k !== name; });
    if (name === "map") {
      buildWgs();
      if (!proj) buildProjection();
      ensureLeaflet().then(ok => {
        if (ok && LF.state !== "ready" && typeof L !== "undefined") initLeaflet();
        else if (!ok || typeof L === "undefined") fallbackToVector("底图库加载失败，已切回矢量图");
        else if (LF.state === "ready") { LF.map.invalidateSize(); }
      });
    }
  }

  function switchYear(y) {
    state.year = +y;
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.setAttribute("aria-pressed", String(+b.dataset.year === state.year)));
    const Y = YC[state.year];
    $("r-birth").textContent = Y.birthCut;
    $("r-clockyear").textContent = Y.enter + " 学年";
    $("r-scorecut").textContent = Y.scoreCut;
    $("r-qualcut").textContent = Y.qualCut;
    $("r-rentto").textContent = Y.rentTo;
    syncForm();
    renderCalc();
    renderSchools();
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    // 学校库筛选
    const streets = [...new Set(ZONES.map(z => z.street).filter(Boolean))].sort();
    $("fStreet").innerHTML = `<option value="">全部街道</option>` + streets.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join("");

    document.querySelectorAll("nav.tabs button").forEach(b =>
      b.addEventListener("click", () => switchTab(b.dataset.tab)));

    document.querySelectorAll("#tab-calc input, #tab-calc select").forEach(el =>
      el.addEventListener("change", () => { syncForm(); renderCalc(); renderSchools(); }));
    document.querySelectorAll('input[name="house"],input[name="hukou"]').forEach(el =>
      el.addEventListener("change", () => { syncForm(); renderCalc(); }));

    document.querySelectorAll(".year-switch button").forEach(b =>
      b.addEventListener("click", () => switchYear(b.dataset.year)));

    $("q").addEventListener("input", renderSchools);
    $("fStreet").addEventListener("change", renderSchools);
    $("fKind").addEventListener("change", renderSchools);
    $("fScope").addEventListener("change", renderSchools);
    $("fSort").addEventListener("change", e => { state.schoolSort = e.target.value; renderSchools(); });
    $("schoolRows").addEventListener("click", e => {
      const tr = e.target.closest("tr[data-id]");
      if (tr) renderSchoolDetail(tr.dataset.id);
    });

    window.__LH_ZONES_AT = zonesAt;   // 调试/测试用：{lat,lng} → 命中的学区ID（两种模式都可用）
    window.__LH_WGS = WGS;            // 调试/测试用：学区多边形的 WGS-84 坐标
    window.__LH_VIEW = () => (LF.map ? { zoom: LF.map.getZoom(), b: LF.map.getBounds() } : null);

    bindZonePanel();
    renderChips();
    renderZoneList();

    // 矢量图交互（仅在降级模式下生效）
    const wrap = $("mapWrap");
    wrap.addEventListener("wheel", e => {
      if (LF.state === "ready") return;
      e.preventDefault();
      const p = svgPoint(e);
      svgZoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p[0], p[1]);
    }, { passive: false });

    let drag = null;
    wrap.addEventListener("pointerdown", e => {
      if (LF.state === "ready") return;
      drag = { x: e.clientX, y: e.clientY, tx: SV.tx, ty: SV.ty };
      wrap.setPointerCapture(e.pointerId);
    });
    wrap.addEventListener("pointermove", e => {
      if (!drag || LF.state === "ready") return;
      const a = svgPoint({ clientX: 0, clientY: 0 }), b = svgPoint({ clientX: 1, clientY: 1 });
      const px = b[0] - a[0];
      SV.tx = drag.tx + (e.clientX - drag.x) * px;
      SV.ty = drag.ty + (e.clientY - drag.y) * px * 1;
      applySvgTransform();
    });
    wrap.addEventListener("pointerup", () => { drag = null; });

    // 矢量图模式：点击容器（指针捕获会把 click 重定向到 wrap，所以监听在这里）
    wrap.addEventListener("click", e => {
      if (LF.state === "ready") return;
      if (e.target.closest(".map-bar, button, a")) return;
      svgHitAt(e);
    });

    $("zoomIn").onclick = () => {
      if (LF.map) return LF.map.zoomIn();
      svgZoomAt(1.3, VW / 2, VH / 2);
    };
    $("zoomOut").onclick = () => {
      if (LF.map) return LF.map.zoomOut();
      svgZoomAt(1 / 1.3, VW / 2, VH / 2);
    };
    $("zoomReset").onclick = () => {
      if (LF.map) return fitZones(LF.map, L.latLngBounds([...WGS.values()].flat().flat()));
      SV.k = 1; SV.tx = 0; SV.ty = 0; applySvgTransform();
    };

    // 民办名单：只把「受委托（有学位补贴）」的放进名单，未受委托的单独说明
    $("privList").innerHTML = D.private.filter(p => p.subsidy).map(p => `<span>${esc(p.name)}</span>`).join("");

    switchYear(state.year);
    renderSchools();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
