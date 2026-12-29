/* 龙岗区小学积分入学 —— 计算逻辑与界面 */
(function () {
  "use strict";

  const D = window.LG;
  const SCHOOLS = D.schools;
  const ZONES = D.zones;
  const SUBSET = new Set(D.subsidy.ids);
  const byId = new Map(SCHOOLS.map(s => [s.id, s]));

  /* ---------------- 学年配置 ----------------
   * 2026 指南 p.8 明确预告了 2027 学年的材料要求：租赁备案 / 居住登记须在
   * 2026-08-31 及以前，租期覆盖到 2027-09-30。2028 按同一规律外推。
   * 积分截止日固定为入学年 4 月 1 日；资格截止日为前一年 8 月 31 日。
   */
  const YEARS = {
    2027: {
      enter: 2027, birthCut: "2021-08-31",
      qualCut: "2026-08-31", rentTo: "2027-09-30",
      scoreCut: "2027-04-01", apply: "2027-06-16",
      note: "2027 学年规则官方未发布，按 2026 学年规则 + 官方预告的 2027 材料要求推算。"
    },
    2028: {
      enter: 2028, birthCut: "2022-08-31",
      qualCut: "2027-08-31", rentTo: "2028-09-30",
      scoreCut: "2028-04-01", apply: "2028-06-16",
      note: "2028 学年规则官方未发布，按 2026 学年规则 + 一年顺延外推。"
    }
  };

  const TIERS = {
    1: { base: 100, name: "第一类", desc: "龙岗户籍 + 学区自购商品房（或学区户籍 + 学区祖屋）" },
    2: { base: 95, name: "第二类", desc: "深圳其他区户籍 + 学区自购商品房" },
    3: { base: 90, name: "第三类", desc: "学区户籍 + 特殊住房 / 学区租房 / 祖辈产权商品房" },
    4: { base: 80, name: "第四类", desc: "非深户 + 学区自购商品房" },
    5: { base: 75, name: "第五类", desc: "龙岗户籍 + 学区租房或特殊住房" },
    6: { base: 70, name: "第六类", desc: "深圳其他区户籍 + 学区租房或特殊住房" },
    7: { base: 60, name: "第七类", desc: "非深户 + 学区租房或特殊住房" }
  };

  const state = { year: 2027, tab: "calc", selSchool: null, selZone: null, sort: { key: "", dir: -1 } };

  /* ---------------- 工具 ---------------- */
  const d = s => (s ? new Date(s + "T00:00:00") : null);
  const TODAY = new Date(); TODAY.setHours(0, 0, 0, 0);

  function monthsBetween(a, b) {
    if (!a || !b) return null;
    let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    if (b.getDate() < a.getDate()) m -= 1;
    return m;
  }
  function daysBetween(a, b) {
    return Math.round((b - a) / 86400000);
  }
  const fmt = n => (n == null ? "—" : (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, ""));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function shortName(s) {
    return s.name
      .replace(/（公办）|\(公办）|\(公办\)|（民办）|（政府资助）|（公办\)\(小学部\)|\(小学部\)|（小学部）|（公办\)/g, "")
      .replace(/^深圳市/, "").replace(/^龙岗区/, "")
      .replace(/（集团）/g, "")
      .replace(/\((集团)\)/g, "")
      .replace(/\(.*?工程名.*?\)/g, "")
      .trim();
  }

  /* ---------------- 表单 ---------------- */
  const $ = id => document.getElementById(id);
  const val = id => ($(id) && $(id).value) || "";
  const radio = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;

  function readForm() {
    return {
      birth: val("birth"),
      hukou: radio("hukou"),
      inZone: radio("inZone") === "1",
      house: radio("house"),
      buyDate: val("buyDate"),
      specialDate: val("specialDate"),
      rentRec: val("rentRec"),
      rentStart: val("rentStart"),
      rentEnd: val("rentEnd"),
      regDate: val("regDate"),
      moveDate: val("moveDate"),
      socialMonths: val("socialMonths") === "" ? null : Number(val("socialMonths")),
      permitEnd: val("permitEnd"),
      socialOk: $("socialOk").checked,
      socialContinuous: $("socialContinuous").checked,
      socialOngoing: $("socialOngoing").checked,
      youxiang: $("youxiang").checked,
      isPrivate: radio("priv") === "1"
    };
  }

  function syncForm() {
    const h = radio("house"), hk = radio("hukou");
    $("f_buy").hidden = h !== "buy";
    $("f_special").hidden = h !== "special";
    $("f_rent").hidden = h !== "rent";
    $("f_reg").hidden = h !== "reg";
    $("f_move").hidden = !(h === "zuwn" || radio("inZone") === "1");
    $("f_social").hidden = hk !== "non";
    $("zoneField").style.opacity = hk === "lg" ? 1 : .45;
    if (hk !== "lg") {
      const no = document.querySelector('input[name="inZone"][value="0"]');
      if (no) no.checked = true;
    }
    const Y = YEARS[state.year];
    $("birthHint").textContent = `须在 ${Y.birthCut} 及以前出生（${Y.enter} 年 8 月 31 日前满 6 周岁）`;
  }

  /* ---------------- 计算 ---------------- */
  function compute() {
    const Y = YEARS[state.year];
    const v = readForm();
    const scoreCut = d(Y.scoreCut);
    const qualCut = d(Y.qualCut);
    const inZone = v.hukou === "lg" && v.inZone;

    // 类别
    let tier;
    if (v.house === "buy") {
      tier = v.hukou === "lg" ? 1 : v.hukou === "sz" ? 2 : 4;
    } else if (v.house === "zuwn") {
      tier = inZone ? 1 : (v.hukou === "lg" ? 5 : v.hukou === "sz" ? 6 : 7);
    } else {
      tier = inZone ? 3 : (v.hukou === "lg" ? 5 : v.hukou === "sz" ? 6 : 7);
    }
    let tierNote = "";
    if (v.isPrivate && tier === 3) { tier = 5; tierNote = "民办学校不设第三类，按第五类计。"; }

    const T = TIERS[tier];
    const items = [];
    const push = (label, months, from) => {
      if (months == null || months < 0) return;
      const pts = months * 0.05;
      if (pts <= 0) return;
      items.push({ label, months, pts, from });
    };

    if (v.house === "buy" && [1, 2, 4].includes(tier)) {
      push("学区购房加分", monthsBetween(d(v.buyDate), scoreCut), v.buyDate);
    }
    if (v.house === "zuwn" && tier === 1) {
      push("学区祖屋加分", monthsBetween(d(v.moveDate), scoreCut), v.moveDate);
    }
    if (inZone && (tier === 3 || tier === 5)) {
      push("学区户籍加分", monthsBetween(d(v.moveDate), scoreCut), v.moveDate);
    }
    if ([3, 5, 6, 7].includes(tier)) {
      if (v.house === "rent") {
        // 备案早于起租的，按起租日算
        const rec = d(v.rentRec), st = d(v.rentStart);
        const start = rec && st ? (rec > st ? rec : st) : (st || rec);
        const src = rec && st && st > rec ? "起租日" : "备案日";
        push("居住加分（" + src + "）", monthsBetween(start, scoreCut), start ? start.toISOString().slice(0, 10) : "");
      } else if (v.house === "special" || v.house === "zuwn") {
        push("居住加分（住房取得日）", monthsBetween(d(v.specialDate), scoreCut), v.specialDate);
      }
      // 居住登记不计居住加分
    }
    // 社保：填的是"今天"的累计月数，按需补上到积分截止日的月份
    const todayMonths = v.socialMonths;
    const extraMonths = v.socialOngoing ? Math.max(0, monthsBetween(TODAY, scoreCut)) : 0;
    const effMonths = todayMonths == null ? null : todayMonths + extraMonths;

    if ((tier === 4 || tier === 7) && effMonths != null && v.socialOk) {
      const m = effMonths;
      if (m > 12) items.push({
        label: "社保加分", months: m - 12, pts: (m - 12) * 0.05,
        note: extraMonths ? `累计 ${m} 月，含未来 ${extraMonths} 月` : `累计 ${m} 月`
      });
    }
    if (v.youxiang) items.push({ label: "优享学区加分", months: null, pts: 2.5, from: "固定 +2.5" });

    const rawSum = items.reduce((a, b) => a + b.pts, 0);
    const capped = Math.min(rawSum, 10);
    const total = T.base + capped;

    /* ---- 资格检查 ---- */
    const checks = [];
    const add = (level, text, why) => checks.push({ level, text, why });

    // 1 出生
    if (!v.birth) add("warn", "请填写儿童出生日期", "它决定是否符合「年满 6 周岁」的招生对象条件");
    else {
      const okBirth = d(v.birth) <= d(Y.birthCut);
      add(okBirth ? "ok" : "no", `出生日期 ${v.birth}`,
        okBirth ? `在 ${Y.birthCut} 及以前，符合招生对象` : `晚于 ${Y.birthCut}，不属于 ${Y.enter} 学年招生对象`);
    }

    // 2 住房材料资格（只有租赁备案与居住登记受「前一年 8/31」约束，房产证没有这条线）
    if (v.house === "rent") {
      const rec = d(v.rentRec), st = d(v.rentStart), en = d(v.rentEnd);
      if (!rec) add("warn", "未填租赁凭证备案日期", "备案日期是硬门槛，不是积分截止日 4/1");
      else {
        const ok = rec <= qualCut;
        add(ok ? "ok" : "no", `租赁备案 ${v.rentRec}`,
          ok ? `早于 ${Y.qualCut}，符合资格；资格截止日即使已过也不受影响`
             : `晚于 ${Y.qualCut}，本学年没有报名资格（与积分截止 ${Y.scoreCut} 无关）`);
      }
      if (st && st > qualCut) add("no", `租期起始 ${v.rentStart} 晚于资格线`, `租期须从 ${Y.qualCut} 之前就开始`);
      if (en && en < d(Y.rentTo)) add("no", `租期结束 ${v.rentEnd} 不足`, `租期须覆盖到 ${Y.rentTo}`);
    }
    if (v.house === "reg") {
      const rd = d(v.regDate);
      if (!rd) add("warn", "未填人口居住登记日期", "无产权住房靠它取得资格");
      else {
        const ok = rd <= qualCut;
        add(ok ? "ok" : "no", `居住登记 ${v.regDate}`,
          ok ? `早于 ${Y.qualCut}，符合资格；资格截止日即使已过也不受影响`
             : `晚于 ${Y.qualCut}，本学年没有报名资格`);
      }
      add("warn", "居住登记不产生居住加分", "它只能作为居住材料，换不来时长分");
    }
    if (v.house === "buy" || v.house === "special" || v.house === "zuwn") {
      add("ok", "本类材料不受 8 月 31 日资格线约束",
        `${v.house === "buy" ? "产权证" : "特殊住房/祖屋"}没有「前一年 8/31」的备案要求，只需报名时有效；积分仍算到 ${Y.scoreCut}`);
    }
    if (v.house === "zuwn" || v.house === "special") {
      add("warn", "特殊住房/祖屋需到校现场验核原件", "网报后按第一志愿学校通知办理，材料不齐会被拒");
    }

    // 3 非深户
    if (v.hukou === "non") {
      const sm = effMonths;
      const proj = extraMonths ? `（今天 ${todayMonths} + 未来 ${extraMonths}）` : "";
      if (sm == null) add("warn", "未填社保累计月数", "非深户的硬门槛");
      else if (!v.socialOk) add("no", `社保累计 ${sm} 个月${proj}`,
        "养老与医疗未同时缴交——这些月份既不加分，也不满足资格");
      else add(sm >= 12 ? "ok" : "no", `社保累计 ${sm} 个月${proj}`,
        sm >= 12 ? `满 1 年，资格满足；加分从第 13 个月起算` : `不满 12 个月，${Y.scoreCut} 前须缴满 1 年`);
      if (v.socialOk && !v.socialContinuous) add("warn", "报名前未连续缴满 1 年",
        "资格要求「连续」，中间断缴过就不满足；加分仍按累计月数算");
      const pe = d(v.permitEnd);
      if (!pe) add("warn", "未填居住证有效期", "报名时须在有效期内");
      else add(pe >= d(Y.apply) ? "ok" : "no", `居住证至 ${v.permitEnd}`,
        pe >= d(Y.apply) ? `报名时（约 ${Y.apply}）仍在有效期` : "报名时已过期");
      add("warn", "非深户须至少填 2 所民办志愿", "这是志愿规则，不是积分规则，但填错会不予受理");
    }

    // 4 地段
    add("warn", "住房地址必须在第一志愿学校的招生地段内", "否则学校不予受理；可到「学区地图」点选确认");

    // 4.5 影响加分的关键日期没填
    if (v.house === "buy" && !v.buyDate) add("warn", "未填产权证发证日期", "购房加分会算成 0；发证越早分越高");
    if (v.house === "special" && !v.specialDate) add("warn", "未填特殊住房取得日期", "居住加分会算成 0");
    if (inZone && (tier === 3 || tier === 5) && !v.moveDate) add("warn", "未填户籍迁入学区日期", "学区户籍加分会算成 0");

    // 5 距资格截止日还有多久（只在材料未填、需要判断"来不来得及"时提示）
    const dd = daysBetween(TODAY, qualCut);
    if (v.house === "rent" || v.house === "reg") {
      const matDate = v.house === "rent" ? d(v.rentRec) : d(v.regDate);
      if (!matDate) {
        add(dd < 0 ? "no" : "warn",
          `资格截止日 ${Y.qualCut}${dd < 0 ? " 已过 " + (-dd) + " 天" : " 还有 " + dd + " 天"}`,
          "填上材料日期才能判断是否赶得上");
      } else if (dd >= 0 && matDate > qualCut) {
        add("warn", `距资格截止日还有 ${dd} 天`, "现在办还来得及，逾期就没有报名资格了");
      }
    }

    return { v, Y, tier, T, items, rawSum, capped, total, checks, tierNote, scoreCut };
  }

  /* ---------------- 渲染：测算 ---------------- */
  function renderCalc() {
    const r = compute();
    const { Y, T, items, rawSum, capped, total, checks, tierNote } = r;

    // 顶部学年提示
    $("yearNotice").innerHTML =
      `<div class="alert info"><b>${Y.enter} 学年</b>：${Y.note}
       积分算到 <b>${Y.scoreCut}</b>，材料资格线是 <b>${Y.qualCut}</b>（两套时钟，后者更早、更硬）。</div>`;

    // 资格检查
    const icon = { ok: "✓", no: "✕", warn: "!" };
    $("checks").innerHTML = checks.map(c =>
      `<li><span class="mark ${c.level}">${icon[c.level]}</span>
        <span><b>${esc(c.text)}</b><br><span class="why">${esc(c.why)}</span></span></li>`).join("");

    // 分数
    $("total").textContent = fmt(total);
    $("totalNote").textContent = `${T.name} ${T.base} 分 + 加分 ${fmt(capped)} 分`;
    $("tierLine").innerHTML =
      `<span class="tier-badge">${T.name} · ${T.desc}</span>` +
      (tierNote ? `<div class="hint" style="color:var(--warn);font-size:12.5px;margin-top:6px">${esc(tierNote)}</div>` : "");
    $("scoreSub").textContent = `基础分按学位类型固定，加分明细见下表；所有加分累计上限 10 分。`;

    const rows = items.map(i =>
      `<tr><td>${esc(i.label)}</td>
        <td class="num">${i.months == null ? "—" : i.months + " 月"}${
          i.note ? `<div style="font-size:11.5px;color:var(--ink-3)">${esc(i.note)}</div>` : ""}</td>
        <td class="num">+${fmt(i.pts)}</td></tr>`).join("");
    $("breakdown").innerHTML =
      `<tr><th>项目</th><th class="num">计分月数</th><th class="num">加分</th></tr>` +
      `<tr><td>基础分（${esc(T.name)}）</td><td class="num">—</td><td class="num">${T.base}</td></tr>` +
      (rows || `<tr><td colspan="3" style="color:var(--ink-3)">暂无加分项（日期未填或不足 1 个月）</td></tr>`) +
      `<tr><td><b>合计</b></td><td class="num">${rawSum > 10 ? "已封顶" : ""}</td>
        <td class="num"><b>${fmt(total)}</b></td></tr>`;

    // 匹配：先给"够得着"的，再给"差一点"的，最后点出未录满的
    const pool = SCHOOLS.filter(s => s.y2026.v != null || s.y2026.unfilled);
    const free = pool.filter(s => s.y2026.unfilled);
    const scored = pool.filter(s => !s.y2026.unfilled && s.y2026.v != null)
      .map(s => ({ s, line: s.y2026.v, gap: total - s.y2026.v }));

    const reach = scored.filter(x => x.gap >= 0).sort((a, b) => b.line - a.line).slice(0, 8);
    const near = scored.filter(x => x.gap < 0).sort((a, b) => b.gap - a.gap).slice(0, 6);

    const row = ({ s, line, gap }) => {
      const cls = gap >= 2 ? "ok" : gap >= 0 ? "mid" : "no";
      const txt = gap >= 0 ? (cls === "ok" ? "较稳 +" + fmt(gap) : "卡线 +" + fmt(gap)) : "差 " + fmt(-gap);
      return `<div class="match-row"><span class="nm">${esc(shortName(s))}</span>
        <span class="ln">${fmt(line)}</span><span class="pill ${cls}">${txt}</span></div>`;
    };

    let html = "";
    if (reach.length) {
      html += `<div class="match-group">够得着的线（由高到低）</div>` + reach.map(row).join("");
    } else {
      html += `<div class="match-group">够得着的线</div>
        <p style="color:var(--ink-3);font-size:13px;margin:4px 0 0">全区没有低于你分数的公办/民办录取线。</p>`;
    }
    if (near.length) {
      html += `<div class="match-group" style="margin-top:14px">差一点</div>` + near.map(row).join("");
    }
    if (free.length) {
      const names = free.slice(0, 4).map(s => shortName(s)).join("、");
      html += `<div class="alert info" style="margin-top:14px;font-size:13px">
        另有 <b>${free.length}</b> 所 2026 年「未录满」（多为民办）——符合条件即可录取，没有分数线：${esc(names)}${free.length > 4 ? " 等" : ""}。</div>`;
    }
    $("matches").innerHTML = html;
  }

  /* ---------------- 学校库 ---------------- */

  // 排序用的取值：未录满没有分数线，按最低档位 60 分参与排序
  const YEAR_COLS = ["2021", "2022", "2023", "2024", "2025", "2026"];

  function sortVal(s, key) {
    if (key === "2026") return s.y2026.unfilled ? 60 : (s.y2026.v == null ? null : s.y2026.v);
    if (YEAR_COLS.includes(key)) return s.scores[key] == null ? null : s.scores[key];
    if (key === "name") return shortName(s);
    if (key === "district") return s.district || "";
    if (key === "type") return s.type || "";
    return null;
  }

  function applySort(rows) {
    const { key, dir } = state.sort;
    if (!key) {
      return rows.sort((a, b) => (a.district || "").localeCompare(b.district || "", "zh") ||
                                 shortName(a).localeCompare(shortName(b), "zh"));
    }
    return rows.sort((a, b) => {
      const va = sortVal(a, key), vb = sortVal(b, key);
      // 空值恒排最后，不随升降序翻转
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "string") return va.localeCompare(vb, "zh") * dir;
      return (va - vb) * dir;
    });
  }

  function renderSchools() {
    const q = $("q").value.trim();
    const dist = $("fDistrict").value;
    const typ = $("fType").value;
    const sub = $("fSub").value;

    const rows = applySort(SCHOOLS.filter(s => {
      if (q && !(s.name.includes(q) || shortName(s).includes(q))) return false;
      if (dist && s.district !== dist) return false;
      if (typ && s.type !== typ) return false;
      if (sub === "1" && !SUBSET.has(s.id)) return false;
      if (sub === "0" && SUBSET.has(s.id)) return false;
      return true;
    }));

    $("schoolRows").innerHTML = rows.map(s => {
      const y = s.y2026;
      const c26 = y.unfilled ? "未录满" : (y.v == null ? "—" : fmt(y.v));
      const yearCells = YEAR_COLS.slice(0, 5).map(k => {
        const v = s.scores[k];
        if (v != null) return `<td class="num">${fmt(v)}</td>`;
        // 没有分数时，把原文（如「2022年新开办」）缩成短语显示，比一个破折号有用
        const raw = (s.raw[k] || "").replace(/年/g, "").replace("新开办", "新开").replace("未招生", "未招");
        return `<td class="num">${raw ? `<span class="raw-note">${esc(raw.slice(0, 7))}</span>` : "—"}</td>`;
      }).join("");
      return `<tr data-id="${s.id}" class="${state.selSchool === s.id ? "sel" : ""}">
        <td>${esc(shortName(s))}${s.status && s.status !== "正常" ? ` <span class="tag">${esc(s.status)}</span>` : ""}</td>
        <td>${esc(s.district)}</td>
        <td><span class="tag ${s.type === "民办" ? "priv" : ""}">${esc(s.type || "—")}</span></td>
        ${yearCells}
        <td class="num col26"${y.unfilled ? ' title="未录满，按 60 分参与排序"' : ""}>${c26}</td>
        <td>${SUBSET.has(s.id) ? '<span class="tag sub">有</span>' : ""}</td>
      </tr>`;
    }).join("");
  }

  function renderSchoolDetail(id) {
    const s = byId.get(id);
    if (!s) return;
    const box = $("schoolDetail");
    box.hidden = false;

    const years = ["2021", "2022", "2023", "2024", "2025", "2026"];
    const vals = years.map(y => s.scores[y]);

    // 折线
    const W = 520, H = 90, pad = 16;
    const known = vals.filter(v => v != null);
    const min = known.length ? Math.min(...known) : 60, max = known.length ? Math.max(...known) : 100;
    const span = Math.max(max - min, 1);
    const X = i => pad + i * (W - pad * 2) / 5;
    const Y = v => H - pad - (v - min) / span * (H - pad * 2);
    let path = "";
    vals.forEach((v, i) => { if (v != null) path += (path ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); });
    const dots = vals.map((v, i) => v == null ? "" :
      `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3" fill="#1f6f5c"/>`).join("");
    const labels = years.map((y, i) =>
      `<text x="${X(i).toFixed(1)}" y="${H - 2}" font-size="10" fill="#7b8798" text-anchor="middle">${y.slice(2)}</text>`).join("");
    const vals0 = vals.map((v, i) => v == null ? "" :
      `<text x="${X(i).toFixed(1)}" y="${(Y(v) - 7).toFixed(1)}" font-size="10" fill="#4a5566" text-anchor="middle">${fmt(v)}</text>`).join("");

    const z = ZONES.find(z => z.id === s.id);
    box.innerHTML = `
      <div class="card">
        <h2>${esc(shortName(s))}</h2>
        <p class="sub">${esc(s.name)}</p>
        <svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
          <path d="${path}" fill="none" stroke="#1f6f5c" stroke-width="2"/>
          ${dots}${labels}${vals0}
        </svg>
        <dl class="kv" style="margin-top:14px">
          <dt>片区</dt><dd>${esc(s.district)} · ${esc(s.type || "—")}</dd>
          <dt>2026 线</dt><dd>${s.y2026.unfilled ? "未录满（补录有余额）" : (s.y2026.v == null ? "无数据" : fmt(s.y2026.v))}</dd>
          <dt>民办补贴</dt><dd>${SUBSET.has(s.id) ? "在 2026–2027 学年补贴受委托名单内（被录取并按时注册可享）" : (s.type === "民办" ? "不在本学年补贴名单" : "公办，不涉及")}</dd>
          <dt>学区地址</dt><dd>${z ? esc(z.addr) + "（" + esc(z.tel) + "）" : "该校区无独立学区多边形"}</dd>
          <dt>2026 招生地段</dt><dd>${z && z.seg ? esc(z.seg) : "官方表未单列（共享招生地段或新开办）"}</dd>
          <dt>数据来源</dt><dd style="font-size:12.5px;color:var(--ink-3)">${esc(s.src || "—")}</dd>
          ${s.note ? `<dt>备注</dt><dd style="font-size:12.5px;color:var(--ink-3)">${esc(s.note)}</dd>` : ""}
        </dl>
      </div>`;
    $("schoolDetail").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ---------------- 地图 ---------------- */
  const MAP_W = 1000, MAP_H = 700;
  let MAP_BBOX = null;

  function project(lon, lat) {
    const { minLon, maxLon, minLat, maxLat } = MAP_BBOX;
    const s = Math.min(MAP_W / (maxLon - minLon), MAP_H / (maxLat - minLat)) * 0.94;
    const ox = (MAP_W - (maxLon - minLon) * s) / 2;
    const oy = (MAP_H - (maxLat - minLat) * s) / 2;
    return [ox + (lon - minLon) * s, oy + (maxLat - lat) * s];
  }

  function renderMap() {
    let minLon = 1e9, maxLon = -1e9, minLat = 1e9, maxLat = -1e9;
    ZONES.forEach(z => z.poly.forEach(([x, y]) => {
      if (x < minLon) minLon = x; if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y; if (y > maxLat) maxLat = y;
    }));
    MAP_BBOX = { minLon, maxLon, minLat, maxLat };

    const svg = $("map");
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const paths = ZONES.map(z => {
      const dstr = z.poly.map(([x, y], i) => {
        const [px, py] = project(x, y);
        if (px < x0) x0 = px; if (px > x1) x1 = px;
        if (py < y0) y0 = py; if (py > y1) y1 = py;
        return (i ? "L" : "M") + px.toFixed(1) + " " + py.toFixed(1);
      }).join("") + "Z";
      const s = byId.get(z.id);
      const color = DIST_COLOR[(s && s.district) || ""] || "#dbe7f2";
      return `<path d="${dstr}" data-id="${z.id}" style="fill:${color}"><title>${esc(z.name)}</title></path>`;
    }).join("");
    svg.innerHTML = `<g id="mapG">${paths}</g>`;
    applySvgTransform();

    const pad = 12;
    svg.setAttribute("viewBox", `${(x0 - pad).toFixed(0)} ${(y0 - pad).toFixed(0)} ${(x1 - x0 + pad * 2).toFixed(0)} ${(y1 - y0 + pad * 2).toFixed(0)}`);

    renderLegend(DIST_COLOR);
    renderZoneList();
  }

  /* ---------- 学区列表（选中即高亮） ---------- */
  const ZSTATE = { q: "", street: "", sort: "street" };
  function zoneHay(z) {
    const s = byId.get(z.id) || {};
    return [z.name, z.seg, s.name, s.district, s.note, s.status].filter(Boolean).join(" ");
  }
  // 列表排序用的 2026 分：未录满按最低档 60 分排（和学校库同一口径），无数据恒排最后
  function zoneScore(id) {
    const s = byId.get(id);
    if (!s) return null;
    if (s.scores["2026"] != null) return s.scores["2026"];
    return s.y2026 && s.y2026.unfilled ? 60 : null;
  }
  function renderZoneList() {
    const q = ZSTATE.q.trim();
    let rows = ZONES
      .map(z => ({ z, s: byId.get(z.id) }))
      .filter(({ z, s }) => {
        if (ZSTATE.street && ((s && s.district) || "") !== ZSTATE.street) return false;
        return !q || zoneHay(z).includes(q);
      });
    const byStreet = (a, b) => ((a.s && a.s.district) || "").localeCompare((b.s && b.s.district) || "")
      || shortName(a.s || { name: a.z.name }).localeCompare(shortName(b.s || { name: b.z.name }));
    if (ZSTATE.sort === "street") rows.sort(byStreet);
    else {
      const dir = ZSTATE.sort === "score-asc" ? 1 : -1;
      rows.sort((a, b) => {
        const va = zoneScore(a.z.id), vb = zoneScore(b.z.id);
        if (va == null && vb == null) return byStreet(a, b);
        if (va == null) return 1;          // 没分数的永远垫底
        if (vb == null) return -1;
        return (va - vb) * dir || byStreet(a, b);
      });
    }

    const ul = $("zoneList");
    ul.innerHTML = rows.length ? rows.map(({ z, s }) => {
      const v = s ? s.scores["2026"] : null;
      const sc = s ? (v != null ? fmt(v) : (s.y2026 && s.y2026.unfilled ? "未录满" : "—")) : "—";
      return `<li data-id="${z.id}"><b>${esc(s ? shortName(s) : z.name)}</b><span class="sc">${sc}</span></li>`;
    }).join("") : `<li class="empty">没有匹配的学区，换个关键词试试（可以搜小区名，例如「中海康城」）。</li>`;

    // 分类按钮
    const streets = [...new Set(ZONES.map(z => (byId.get(z.id) || {}).district).filter(Boolean))].sort();
    $("zoneChips").innerHTML = ["全部", ...streets].map(k =>
      `<button type="button" data-street="${k === "全部" ? "" : k}" aria-pressed="${(k === "全部" ? "" : k) === ZSTATE.street}">${k}</button>`).join("");
  }

  function bindZonePanel() {
    $("zoneQ").addEventListener("input", e => { ZSTATE.q = e.target.value; renderZoneList(); });
    $("zoneSort").addEventListener("change", e => { ZSTATE.sort = e.target.value; renderZoneList(); });
    $("zoneChips").addEventListener("click", e => {
      const b = e.target.closest("button[data-street]");
      if (!b) return;
      ZSTATE.street = b.dataset.street;
      renderZoneList();
    });
    $("zoneList").addEventListener("click", e => {
      const li = e.target.closest("li[data-id]");
      if (li) selectZone(li.dataset.id, { fly: true });
    });
  }

  const DIST_COLOR = {
    龙城: "#cfe0d6", 坂田: "#d8e2cb", 布吉: "#eadfc9", 南湾: "#dcd5e8",
    平湖: "#f1dbc9", 横岗: "#cfd9e8", 园山: "#e2d9c6", 龙岗: "#cde2e8",
    宝龙: "#e2e8c6", 吉华: "#ecd4d3", 坪地: "#d3e2d9"
  };

  function inside(x, y, ring) {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  function wgs2gcj(lon, lat) {
    const a = 6378245.0, ee = 0.00669342162296594323;
    const tLat = lat - 35, tLon = lon - 105;
    const dLat = -100 + 2 * tLon + 3 * tLat + 0.2 * tLat * tLat + 0.1 * tLon * tLat + 0.2 * Math.sqrt(Math.abs(tLon))
      + (20 * Math.sin(6 * tLon * Math.PI) + 20 * Math.sin(2 * tLon * Math.PI)) * 2 / 3
      + (20 * Math.sin(tLat * Math.PI) + 40 * Math.sin(tLat / 3 * Math.PI)) * 2 / 3
      + (160 * Math.sin(tLat / 12 * Math.PI) + 320 * Math.sin(tLat * Math.PI / 30)) * 2 / 3;
    const dLon = 300 + tLon + 2 * tLat + 0.1 * tLon * tLon + 0.1 * tLon * tLat + 0.1 * Math.sqrt(Math.abs(tLon))
      + (20 * Math.sin(6 * tLon * Math.PI) + 20 * Math.sin(2 * tLon * Math.PI)) * 2 / 3
      + (20 * Math.sin(tLon * Math.PI) + 40 * Math.sin(tLon / 3 * Math.PI)) * 2 / 3
      + (150 * Math.sin(tLon / 12 * Math.PI) + 300 * Math.sin(tLon / 30 * Math.PI)) * 2 / 3;
    const radLat = lat / 180 * Math.PI;
    let magic = Math.sin(radLat); magic = 1 - ee * magic * magic;
    const sq = Math.sqrt(magic);
    return [lon + (dLon * 180) / (a / sq * Math.cos(radLat) * Math.PI),
            lat + (dLat * 180) / ((a * (1 - ee)) / (magic * sq) * Math.PI)];
  }
  function gcj2bd(lon, lat) {
    const x = lon, y = lat, z = Math.sqrt(x * x + y * y) + 0.00002 * Math.sin(y * Math.PI * 3000 / 180);
    const t = Math.atan2(y, x) + 0.000003 * Math.cos(x * Math.PI * 3000 / 180);
    return [z * Math.cos(t) + 0.0065, z * Math.sin(t) + 0.006];
  }
  function toBD09(lon, lat, crs) {
    if (crs === "bd09") return [lon, lat];
    if (crs === "gcj") return gcj2bd(lon, lat);
    return gcj2bd.apply(null, wgs2gcj(lon, lat));
  }

  // 六年走势小图，学校详情与地图侧栏共用
  function sparkSVG(s, W, H) {
    W = W || 300; H = H || 92;
    const vals = YEAR_COLS.map(y => s.scores[y]);
    const known = vals.filter(v => v != null);
    if (!known.length) return `<p class="sub" style="margin:10px 0">这所学校没有可用的分数记录</p>`;
    const min = Math.min(...known), max = Math.max(...known);
    const span = Math.max(max - min, 1);
    const padX = 20, padY = 22;
    const X = i => padX + i * (W - padX * 2) / (YEAR_COLS.length - 1);
    const Y = v => H - padY - (v - min) / span * (H - padY * 2);
    let path = "";
    vals.forEach((v, i) => { if (v != null) path += (path ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); });
    const dots = vals.map((v, i) => v == null ? "" :
      `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6" fill="#1f6f5c"/>`).join("");
    const labs = YEAR_COLS.map((y, i) =>
      `<text x="${X(i).toFixed(1)}" y="${H - 5}" font-size="9" fill="#7b8798" text-anchor="middle">${y.slice(2)}</text>`).join("");
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" style="height:${H}px">
      <path d="${path}" fill="none" stroke="#1f6f5c" stroke-width="1.8" stroke-linejoin="round"/>${dots}${labs}</svg>`;
  }

  function showZone(id, hitPoint) {
    paint(id, hitPoint ? [id] : []);
    renderZoneDetail(id, hitPoint);
  }

  function renderZoneDetail(id, hitPoint) {
    const z = ZONES.find(x => x.id === id);
    const s = byId.get(id);
    const box = $("mapDetail");
    if (!box) return;

    const title = s ? shortName(s) : (z ? z.name : id);
    const tags = [];
    if (s) {
      tags.push(`<span class="tag ${s.type === "民办" ? "priv" : ""}">${esc(s.type || "—")}</span>`);
      if (s.district) tags.push(`<span class="tag">${esc(s.district)}</span>`);
      if (SUBSET.has(s.id)) tags.push(`<span class="tag sub">民办补贴</span>`);
      if (s.status && s.status !== "正常") tags.push(`<span class="tag">${esc(s.status)}</span>`);
    }

    const grid = s ? `<div class="year-grid">${YEAR_COLS.map(y => {
      const v = s.scores[y];
      const txt = v != null ? fmt(v) : (y === "2026" && s.y2026.unfilled ? "未录满" : "—");
      return `<div><span>${y}</span><b class="${v == null ? "na" : ""}">${txt}</b></div>`;
    }).join("")}</div>` : "";

    const seg = z && z.seg
      ? `<div class="seg"><div class="seg-h">2026 年招生地段</div><p>${esc(z.seg)}</p></div>`
      : z ? `<div class="seg na"><div class="seg-h">2026 年招生地段</div>
          <p>官方表没有单列文字地段（与相邻学校共享招生地段，或新开办尚未划文字范围）。以地图边界为准。</p></div>` : "";

    box.innerHTML = `
      <h3>${esc(title)}</h3>
      <p class="sub">${tags.join(" ")}</p>
      ${hitPoint ? `<div class="alert ${hitPoint.ok ? "info" : "bad"}" style="margin:10px 0 0;padding:8px 10px;font-size:12.5px">
        坐标 ${esc(hitPoint.raw)} 落在本学区</div>` : ""}
      ${seg}
      ${s ? sparkSVG(s) : ""}
      ${grid}
      <dl class="kv">
        ${z ? `<dt>街道</dt><dd>${z.street ? esc(z.street) : "—"}</dd>
               ${z.addr ? `<dt>学校地址</dt><dd>${esc(z.addr)}</dd>` : ""}
               <dt>咨询电话</dt><dd>${z.tel ? esc(z.tel) : "—"}</dd>`
            : `<dt>学区</dt><dd>该校没有独立学区多边形</dd>`}
        ${s && s.y2026.unfilled ? `<dt>2026</dt><dd>未录满，符合条件即可录取</dd>` : ""}
        ${s && s.note ? `<dt>备注</dt><dd style="color:var(--ink-3);font-size:12px">${esc(s.note)}</dd>` : ""}
      </dl>`;
  }

  function lookupPoint() {
    const lon = parseFloat($("plon").value), lat = parseFloat($("plat").value);
    if (isNaN(lon) || isNaN(lat)) { alert("请填写经纬度，例如 114.2512 / 22.7201"); return; }
    const [bx, by] = toBD09(lon, lat, $("crs").value);
    const hit = ZONES.filter(z => inside(bx, by, z.poly));
    if (!hit.length) {
      paint(null, []);
      $("mapDetail").hidden = false;
      $("mapDetail").innerHTML = `<div class="alert bad">该点不落在任何学区多边形内。龙岗区边界外的点、或填错坐标系时会出现这种结果。</div>`;
      return;
    }
    paint(hit[0].id, hit.map(z => z.id));
    renderZoneDetail(hit[0].id, { ok: true, name: hit[0].name, raw: lon + ", " + lat });
  }

  /* ---------------- 高亮 / 真实底图 / 缩放 ---------------- */
  // 学区多边形是 BD-09，OSM 用 WGS-84：BD → GCJ → WGS（反向迭代）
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
  function bd2wgs(lon, lat) {
    const [x, y] = bd2gcj(lon, lat);
    return gcj2wgs(x, y);
  }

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
        const st = hitIds.includes(id) ? LF_STYLE.hit : id === selId ? LF_STYLE.sel : LF_STYLE.base(id);
        layer.setStyle(st);
        if (id === selId || hitIds.includes(id)) layer.bringToFront();
      });
    }
    document.querySelectorAll("#zoneList li[data-id]").forEach(li =>
      li.classList.toggle("on", li.dataset.id === selId));
    const on = document.querySelector("#zoneList li.on");
    if (on) on.scrollIntoView({ block: "nearest" });
  }

  const LF = { state: "idle", map: null, polys: new Map(), tiles: 0, errors: 0, ring: new Map() };
  const LF_CSS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
  const LF_JS = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
  const LF_STYLE = {
    base: id => ({
      color: mapColorOf(id), weight: 1.4, opacity: .95,
      fillColor: mapColorOf(id), fillOpacity: .16
    }),
    sel: { color: "#a8581a", weight: 2.5, fillColor: "#f2c98a", fillOpacity: .7 },
    hit: { color: "#a83232", weight: 2.5, fillColor: "#f2a2a2", fillOpacity: .75 }
  };
  // 底图上用更实一点的颜色，否则浅色在卫星/路网底图上看不出来
  const MAP_COLORS = {
    龙城: "#3f8f74", 坂田: "#6f9a3a", 布吉: "#b3802c", 南湾: "#7757b0",
    平湖: "#c26a33", 横岗: "#3f6fb5", 园山: "#99812f", 龙岗: "#2f8294",
    宝龙: "#7d9430", 吉华: "#b0524e", 坪地: "#3f8f6b"
  };
  function mapColorOf(id) {
    const s = byId.get(id);
    return MAP_COLORS[(s && s.district) || ""] || "#5f7b99";
  }
  function renderLegend(pal) {
    const used = [...new Set(ZONES.map(z => (byId.get(z.id) || {}).district).filter(Boolean))].sort();
    $("mapLegend").innerHTML = used.map(k =>
      `<span><i style="background:${pal[k] || "#dbe7f2"};border:1px solid #c9d3e0"></i>${esc(k)}</span>`).join("");
  }

  function loadAsset(tag, attrs, ms) {
    return new Promise((res, rej) => {
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el[k] = v);
      const t = setTimeout(() => { rej(new Error("timeout")); }, ms || 7000);
      el.onload = () => { clearTimeout(t); res(el); };
      el.onerror = () => { clearTimeout(t); rej(new Error("load error")); };
      document.head.appendChild(el);
    });
  }

  function ensureLeaflet() {
    if (LF.state === "ready") return Promise.resolve(true);
    if (LF.state === "failed") return Promise.resolve(false);
    if (LF.loading) return LF.loading;
    $("mapLoading").hidden = false;
    LF.loading = loadAsset("link", { rel: "stylesheet", href: LF_CSS })
      .then(() => loadAsset("script", { src: LF_JS }))
      .then(() => true)
      .catch(() => false);
    return LF.loading;
  }

  // 底图按可达性依次尝试：OSM 主站从国内常被墙，先用镜像，主站兜底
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
      attribution: '底图 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者'
    })
      .on("tileload", () => { LF.tiles += 1; })
      .on("tileerror", () => {
        LF.errors += 1;
        if (LF.tiles === 0 && LF.errors >= 4 && LF.map) {
          LF.map.removeLayer(LF.layer);
          tileIdx += 1;
          addTileLayer();
        }
      })
      .addTo(LF.map);
  }

  function initLeaflet() {
    const host = $("leafletMap");
    host.hidden = false;
    $("mapWrap").classList.add("leaflet-on");
    const map = L.map(host, { minZoom: 10, maxZoom: 18, zoomSnap: 0.5, zoomControl: false })
      .setView([22.72, 114.25], 12);
    LF.map = map;
    addTileLayer();

    const all = [];
    ZONES.forEach(z => {
      const ring = z.poly.map(([x, y]) => {
        const [lo, la] = bd2wgs(x, y);
        all.push([la, lo]);
        return [la, lo];
      });
      LF.ring.set(z.id, ring);
      const p = L.polygon(ring, LF_STYLE.base(z.id)).addTo(map);
      p.bindTooltip(z.name, { sticky: true, direction: "top", opacity: .95 });
      p.on("click", () => selectZone(z.id));
      LF.polys.set(z.id, p);
    });
    const bounds = L.latLngBounds(all);
    map.fitBounds(bounds, { padding: [12, 12] });
    // 容器高度是切到本标签页才生效的，首帧尺寸可能偏小 → 下一帧重算一次
    requestAnimationFrame(() => { map.invalidateSize(); map.fitBounds(bounds, { padding: [12, 12] }); });
    LF.map = map;
    LF.state = "ready";
    window.__LG_MAP = LF;   // 调试/测试用：读取当前底图状态
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "OSM 底图";
    $("mapMode").classList.remove("vec");
    $("mapHint").textContent = "滚轮缩放 · 拖动平移";
    renderLegend(MAP_COLORS);
  }

  function fallbackToVector(msg) {
    LF.state = "failed";
    if (LF.map) { try { LF.map.remove(); } catch (e) {} LF.map = null; LF.polys.clear(); }
    LF.tiles = 0; LF.errors = 0;
    $("leafletMap").hidden = true;
    $("mapWrap").classList.remove("leaflet-on");
    $("mapLoading").hidden = true;
    $("mapMode").textContent = "矢量图";
    $("mapMode").classList.add("vec");
    $("mapHint").textContent = msg || "离线：使用矢量图";
    renderLegend(DIST_COLOR);
    paint(state.selZone || null, state.hitIds || []);
  }

  function selectZone(id, opts) {
    opts = opts || {};
    state.selZone = id;
    paint(id, []);
    renderZoneDetail(id, opts.hitPoint || null);
    if (LF.map && opts.fly) {
      const ring = LF.ring.get(id);
      if (ring) LF.map.flyToBounds(L.latLngBounds(ring), { padding: [24, 24], maxZoom: 15, duration: .5 });
    }
  }

  /* ---------- 矢量图缩放/平移（离线时用） ---------- */
  const SV = { k: 1, tx: 0, ty: 0 };
  function applySvgTransform() {
    const g = $("mapG");
    if (g) g.setAttribute("transform", `translate(${SV.tx.toFixed(2)} ${SV.ty.toFixed(2)}) scale(${SV.k.toFixed(3)})`);
  }
  function svgReset() { SV.k = 1; SV.tx = 0; SV.ty = 0; applySvgTransform(); }
  function svgPoint(e) {
    const svg = $("map"), pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }
  function svgZoomAt(factor, cx, cy) {
    const k2 = Math.min(10, Math.max(1, SV.k * factor));
    const f = k2 / SV.k;
    SV.tx = cx - (cx - SV.tx) * f;
    SV.ty = cy - (cy - SV.ty) * f;
    SV.k = k2;
    if (SV.k === 1) { SV.tx = 0; SV.ty = 0; }
    applySvgTransform();
  }

  /* ---------------- 初始化 ---------------- */
  function switchYear(y) {
    state.year = y;
    document.querySelectorAll(".year-switch button").forEach(b =>
      b.setAttribute("aria-pressed", String(Number(b.dataset.year) === y)));
    syncForm();
    renderCalc();
    const Y = YEARS[y];
    if (Y && $("r-scorecut")) {
      $("r-scorecut").textContent = Y.scoreCut;
      $("r-qualcut").textContent = Y.qualCut;
      $("r-clockyear").textContent = y + " 学年";
    }
  }

  function switchTab(t) {
    state.tab = t;
    document.querySelectorAll(".tabs button").forEach(b =>
      b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    ["calc", "schools", "map", "rules"].forEach(k => { $("tab-" + k).hidden = k !== t; });
    if (t === "schools") renderSchools();
    if (t === "map" && !$("map").childNodes.length) renderMap();
    if (t === "map") loadBaseMap();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // 底图是可选增强：能连上就用 OSM，连不上就继续用矢量图
  function loadBaseMap() {
    if (LF.state === "ready" || LF.state === "failed") return;
    ensureLeaflet().then(ok => {
      $("mapLoading").hidden = true;
      if (ok && LF.state !== "ready") initLeaflet();
      else if (!ok) {
        LF.state = "failed";
        $("mapMode").textContent = "矢量图";
        $("mapMode").classList.add("vec");
        $("mapHint").textContent = "离线或 CDN 不可达，仍在用矢量图";
      }
    });
  }

  function bindMapZoom() {
    const zoomBy = f => {
      if (LF.map) { f > 1 ? LF.map.zoomIn() : LF.map.zoomOut(); return; }
      const vb = $("map").viewBox.baseVal;
      svgZoomAt(f, vb.x + vb.width / 2, vb.y + vb.height / 2);
    };
    $("zoomIn").addEventListener("click", () => zoomBy(1.5));
    $("zoomOut").addEventListener("click", () => zoomBy(1 / 1.5));
    $("zoomReset").addEventListener("click", () => {
      if (LF.map) {
        const all = [...LF.ring.values()].flat();
        LF.map.fitBounds(L.latLngBounds(all), { padding: [12, 12] });
      } else svgReset();
    });

    const wrap = $("mapWrap"), svg = $("map");
    wrap.addEventListener("wheel", e => {
      if (LF.map) return;
      e.preventDefault();
      const p = svgPoint(e);
      svgZoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, p.x, p.y);
    }, { passive: false });

    let drag = null;
    wrap.addEventListener("pointerdown", e => {
      if (LF.map || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, tx: SV.tx, ty: SV.ty, moved: 0 };
      svg.classList.add("zoomed");
    });
    wrap.addEventListener("pointermove", e => {
      if (!drag) return;
      const ctm = svg.getScreenCTM();
      const dx = (e.clientX - drag.x) / ctm.a, dy = (e.clientY - drag.y) / ctm.d;
      drag.moved = Math.max(drag.moved, Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y));
      SV.tx = drag.tx + dx; SV.ty = drag.ty + dy;
      applySvgTransform();
    });
    const end = () => {
      if (!drag) return;
      // 拖过就别再触发点选
      if (drag.moved > 5) { state.suppressClick = true; setTimeout(() => { state.suppressClick = false; }, 0); }
      drag = null;
      svg.classList.remove("zoomed");
    };
    wrap.addEventListener("pointerup", end);
    wrap.addEventListener("pointercancel", end);
    void svg;
  }

  function init() {
    // 片区下拉
    const districts = [...new Set(SCHOOLS.map(s => s.district).filter(Boolean))].sort();
    $("fDistrict").innerHTML += districts.map(x => `<option value="${x}">${x}</option>`).join("");

    // 默认生日：按这个生日自动选到第一个够年龄的学年
    $("birth").value = "2021-12-01";

    document.querySelectorAll(".year-switch button").forEach(b =>
      b.addEventListener("click", () => switchYear(Number(b.dataset.year))));
    document.querySelectorAll(".tabs button").forEach(b =>
      b.addEventListener("click", () => switchTab(b.dataset.tab)));

    document.querySelectorAll("#tab-calc input, #tab-calc select").forEach(el => {
      el.addEventListener("change", () => { syncForm(); renderCalc(); });
      el.addEventListener("input", () => { syncForm(); renderCalc(); });
    });

    ["q", "fDistrict", "fType", "fSub"].forEach(id =>
      $(id).addEventListener("input", renderSchools));

    document.querySelectorAll(".rule-nav a").forEach(a =>
      a.addEventListener("click", () => {
        const el = document.querySelector(a.getAttribute("href"));
        if (el) el.open = true;
      }));

    bindZonePanel();
    bindMapZoom();

    // 表头排序
    document.querySelectorAll("#tab-schools thead th[data-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.sort;
        if (state.sort.key === k) state.sort.dir = -state.sort.dir;
        else state.sort = { key: k, dir: YEAR_COLS.includes(k) ? -1 : 1 };
        document.querySelectorAll("#tab-schools thead th[data-sort]").forEach(h =>
          h.setAttribute("aria-sort", h.dataset.sort === state.sort.key
            ? (state.sort.dir === 1 ? "ascending" : "descending") : "none"));
        renderSchools();
      });
    });

    $("schoolRows").addEventListener("click", e => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      state.selSchool = tr.dataset.id;
      renderSchools();
      renderSchoolDetail(tr.dataset.id);
    });

    $("map").addEventListener("click", e => {
      if (state.suppressClick) return;
      const p = e.target.closest("path[data-id]");
      if (p) showZone(p.dataset.id);
    });
    $("doLookup").addEventListener("click", lookupPoint);

    // 默认停在"这个生日最先能报的学年"，避免一进来就是红叉
    const bd = d($("birth").value);
    const firstYear = [2027, 2028].find(y => bd <= d(YEARS[y].birthCut)) || 2028;
    switchYear(firstYear);
    switchTab("calc");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
