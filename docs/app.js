(function () {
  "use strict";

  const state = {
    data: null,
    resultsData: null,
    viewMode: "upcoming", // "upcoming" | "results"
    activeDayIdx: 0,
    activeResultDayIdx: 0,
    activeLeague: "ALL", // "ALL" | "LIVE" | "TOP5" | league_slug
    search: "",
    sortBy: "league",
    selectedMatch: null,
    selectedIsResult: false,
    detailTab: "h2h", // lineup | h2h | home10 | away10 | compare
    h2hSameVenue: false,
    teamView: null, // { id, name, shortName, logo, leagueSlug, leagueName, dateUtc, last10, prevMatch, prevIsResult }
    teamTab: "upcoming", // upcoming | history | squad
    teamCache: new Map(), // teamId -> { loading, error, info, upcoming, finished, roster, fetchedAt }
    clubMetaCache: new Map(), // teamName -> { loading, manager, chair, venue, capacity, city }
    standingsLeague: "eng.1",
    standingsCache: new Map(), // slug -> { loading, error, data, fetchedAt }
    liveRefreshing: false,
    lastLiveSync: null,
    summaryCache: new Map(), // matchId -> { loading, error, data, fetchedAt }
  };

  const els = {
    subtitleMeta: document.getElementById("subtitle-meta"),
    dayTabs: document.getElementById("day-tabs"),
    metaItems: document.getElementById("meta-items"),
    liveStatusText: document.getElementById("live-status-text"),
    liveRefreshBtn: document.getElementById("live-refresh-btn"),
    liveIndicatorDot: document.getElementById("live-indicator-dot"),
    resultsDateBar: document.getElementById("results-date-bar"),
    searchInput: document.getElementById("search-input"),
    sortSelect: document.getElementById("sort-select"),
    leaguePills: document.getElementById("league-pills"),
    matchesRoot: document.getElementById("matches-root"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    drawer: document.getElementById("match-drawer"),
    drawerLeague: document.getElementById("drawer-league"),
    drawerClose: document.getElementById("drawer-close"),
    drawerBody: document.getElementById("drawer-body"),
    themeToggle: document.getElementById("theme-toggle"),
    themeLabel: document.getElementById("theme-label"),
  };

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtOdd(v) {
    return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "—";
  }

  function fmtAhLine(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    if (Math.abs(v) < 1e-6) return "0";
    return v > 0 ? `+${v}` : `${v}`;
  }

  function fmtAhMatchLabel(ahHome) {
    if (typeof ahHome !== "number" || !Number.isFinite(ahHome)) return "—";
    if (Math.abs(ahHome) < 1e-6) return "Đồng banh 0";
    if (ahHome < 0) return `Chủ ${ahHome}`;
    return `Khách -${ahHome}`;
  }

  function fmtAhCompact(ahHome) {
    if (typeof ahHome !== "number" || !Number.isFinite(ahHome)) return "—";
    if (Math.abs(ahHome) < 1e-6) return "0";
    if (ahHome < 0) return `Chủ ${ahHome}`;
    return `Khách -${ahHome}`;
  }

  function ahTierLabel(tier) {
    if (tier === "low") return "Ăn ít";
    if (tier === "main") return "Chính";
    if (tier === "high") return "Ăn cao";
    return "";
  }

  function evalAh(gf, ga, ahLine) {
    if (typeof gf !== "number" || typeof ga !== "number" || typeof ahLine !== "number") return null;
    const diff = gf - ga + ahLine;
    if (diff > 0.25 + 1e-6) return "W";
    if (Math.abs(diff - 0.25) < 1e-6) return "HW";
    if (Math.abs(diff) < 1e-6) return "P";
    if (Math.abs(diff + 0.25) < 1e-6) return "HL";
    return "L";
  }

  function fmtDateVN(isoDate) {
    if (!isoDate || isoDate.length < 10) return isoDate || "—";
    const [y, m, d] = isoDate.slice(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }

  function fmtSigned(v, suffix = "") {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return `${sign}${v.toFixed(2)}${suffix}`;
  }

  function resLetterVN(res) {
    if (res === "W") return "T";
    if (res === "D") return "H";
    if (res === "L") return "B";
    return "?";
  }

  function resWordVN(res) {
    if (res === "W") return "Thắng";
    if (res === "D") return "Hòa";
    if (res === "L") return "Thua";
    return "—";
  }

  function ahDotLetter(res) {
    if (res === "W") return "T";
    if (res === "HW") return "½";
    if (res === "P") return "H";
    if (res === "HL") return "½";
    if (res === "L") return "B";
    return "?";
  }

  function ahWordVN(res) {
    if (res === "W") return "Thắng kèo Á";
    if (res === "HW") return "Thắng nửa kèo Á";
    if (res === "P") return "Hòa tiền";
    if (res === "HL") return "Thua nửa kèo Á";
    if (res === "L") return "Thua kèo Á";
    return "Không có kèo";
  }

  function renderAhBadge(res, profit) {
    if (!res) return `<span class="badge-bet neutral">—</span>`;
    const pStr = typeof profit === "number" ? ` (${fmtSigned(profit, "u")})` : "";
    if (res === "W") return `<span class="badge-bet won">✓ Thắng Á${pStr}</span>`;
    if (res === "HW") return `<span class="badge-bet won">✓ Thắng ½${pStr}</span>`;
    if (res === "P") return `<span class="badge-bet push">— Hòa tiền</span>`;
    if (res === "HL") return `<span class="badge-bet lost">✕ Thua ½${pStr}</span>`;
    return `<span class="badge-bet lost">✕ Thua Á${pStr}</span>`;
  }

  function renderH2HAhOutcome(ahHomeRes) {
    if (!ahHomeRes) return `<span class="badge-bet neutral">—</span>`;
    if (ahHomeRes === "W") return `<span class="badge-bet won">Chủ ăn Á</span>`;
    if (ahHomeRes === "HW") return `<span class="badge-bet won">Chủ ăn ½</span>`;
    if (ahHomeRes === "P") return `<span class="badge-bet push">Hòa tiền</span>`;
    if (ahHomeRes === "HL") return `<span class="badge-bet lost">Khách ăn ½</span>`;
    return `<span class="badge-bet lost">Khách ăn Á</span>`;
  }

  function posVN(abbr) {
    const a = (abbr || "").toUpperCase();
    if (a === "G" || a === "GK") return "TM";
    if (a.includes("D") || a === "CB" || a === "LB" || a === "RB" || a === "WB") return "HV";
    if (a.includes("M") || a === "CM" || a === "DM" || a === "AM") return "TV";
    if (a.includes("F") || a === "ST" || a === "CF" || a === "LW" || a === "RW") return "TĐ";
    return a || "CT";
  }

  function initials(name) {
    if (!name) return "?";
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderLogo(url, name, sizeClass = "team-logo") {
    if (url) {
      return `<img class="${sizeClass}" src="${esc(url)}" alt="${esc(name)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='grid';" /><span class="team-logo-fallback" style="display:none">${esc(initials(name))}</span>`;
    }
    return `<span class="team-logo-fallback">${esc(initials(name))}</span>`;
  }

  function renderMiniForm(last10) {
    const form = (last10 && last10.summary && last10.summary.form) || [];
    if (!form.length) return "";
    const recent5 = form.slice(0, 5);
    return `<span class="mini-form" title="5 trận gần nhất (mới nhất bên trái)">${recent5
      .map((r) => `<span class="dot-res res-${r}">${resLetterVN(r)}</span>`)
      .join("")}</span>`;
  }

  function moveIndicator(cur, open) {
    if (typeof cur !== "number" || typeof open !== "number") return "";
    const diff = cur - open;
    if (Math.abs(diff) < 0.03) return "";
    if (diff < 0) return `<span class="move-down" title="Mở kèo ${open.toFixed(2)} → Giảm (tiền đổ vào)">▼</span>`;
    return `<span class="move-up" title="Mở kèo ${open.toFixed(2)} → Tăng">▲</span>`;
  }

  function getFavSide(odds) {
    if (!odds || !odds.h || !odds.a) return null;
    if (Math.abs(odds.h - odds.a) < 0.06) return null;
    return odds.h < odds.a ? "H" : "A";
  }

  function initTheme() {
    const saved = localStorage.getItem("bds_theme");
    const theme = saved === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    els.themeLabel.textContent = theme === "dark" ? "Sáng" : "Tối";

    els.themeToggle.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("bds_theme", next);
      els.themeLabel.textContent = next === "dark" ? "Sáng" : "Tối";
    });
  }

  function getActiveDay() {
    if (state.viewMode === "results") {
      const rdays = (state.resultsData && state.resultsData.days) || [];
      return rdays[state.activeResultDayIdx] || rdays[0] || null;
    }
    if (!state.data || !state.data.days || !state.data.days.length) return null;
    return state.data.days[state.activeDayIdx] || state.data.days[0];
  }

  /* ================== LIVE ESPN SYNC (DIRECT BROWSER CORS) ================== */

  async function syncLiveScores(isManual = false) {
    if (state.liveRefreshing || state.viewMode !== "upcoming") return;
    const day = getActiveDay();
    if (!day || !day.matches || !day.matches.length) return;

    const dateYmd = (day.key || "").replace(/-/g, "");
    if (!dateYmd) return;

    const slugs = Array.from(new Set(day.matches.map((m) => m.league_slug)));
    state.liveRefreshing = true;
    els.liveRefreshBtn.disabled = true;
    els.liveStatusText.textContent = "Đang đồng bộ Live...";

    const byId = new Map(day.matches.map((m) => [String(m.id), m]));
    let updatedCount = 0;

    try {
      await Promise.all(
        slugs.map(async (slug) => {
          try {
            const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${dateYmd}`;
            const res = await fetch(url, { cache: "no-store" });
            if (!res.ok) return;
            const json = await res.json();
            for (const ev of json.events || []) {
              const m = byId.get(String(ev.id));
              if (!m) continue;
              const comp = (ev.competitions || [])[0];
              if (!comp) continue;
              const stType = (comp.status && comp.status.type) || (ev.status && ev.status.type) || {};
              const newState = stType.state || m.state;
              const newDetail = stType.shortDetail || stType.description || m.status_detail;
              const comps = comp.competitors || [];
              const hc = comps.find((c) => c.homeAway === "home");
              const ac = comps.find((c) => c.homeAway === "away");
              const hs = newState !== "pre" && hc && /^\d+$/.test(String(hc.score)) ? Number(hc.score) : m.home_score;
              const as = newState !== "pre" && ac && /^\d+$/.test(String(ac.score)) ? Number(ac.score) : m.away_score;
              if (!m.home_id && hc && hc.team && hc.team.id) m.home_id = String(hc.team.id);
              if (!m.away_id && ac && ac.team && ac.team.id) m.away_id = String(ac.team.id);

              if (m.state !== newState || m.status_detail !== newDetail || m.home_score !== hs || m.away_score !== as) {
                m.state = newState;
                m.status_detail = newDetail;
                m.completed = Boolean(stType.completed);
                m.home_score = hs;
                m.away_score = as;
                updatedCount++;
              }
            }
          } catch (_) {
            // Ignore single league transient errors
          }
        })
      );

      const now = new Date();
      state.lastLiveSync = now.toTimeString().slice(0, 8);
      const liveCnt = day.matches.filter((m) => m.state === "in").length;
      if (liveCnt > 0) {
        els.liveIndicatorDot.classList.add("is-live");
        els.liveStatusText.textContent = `LIVE ${liveCnt} trận · Đồng bộ ${state.lastLiveSync}`;
      } else {
        els.liveIndicatorDot.classList.remove("is-live");
        els.liveStatusText.textContent = `Đồng bộ ${state.lastLiveSync}${updatedCount > 0 ? ` (+${updatedCount} cập nhật)` : ""}`;
      }

      if (updatedCount > 0 || isManual) {
        renderMetaStrip();
        renderLeaguePills();
        renderMatches();
        if (state.selectedMatch && !state.selectedIsResult) {
          renderDrawerContent();
        }
      }
    } finally {
      state.liveRefreshing = false;
      els.liveRefreshBtn.disabled = false;
    }
  }

  /* ================== TOP TABS & 10-DAY RESULTS DATE STRIP ================== */

  const STANDINGS_LEAGUES = [
    { slug: "eng.1", label: "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League (Ngoại hạng Anh)" },
    { slug: "esp.1", label: "🇪🇸 La Liga (Tây Ban Nha)" },
    { slug: "ger.1", label: "🇩🇪 Bundesliga (Đức)" },
    { slug: "ita.1", label: "🇮🇹 Serie A (Ý)" },
    { slug: "fra.1", label: "🇫🇷 Ligue 1 (Pháp)" },
    { slug: "uefa.champions", label: "🇪🇺 UEFA Champions League (C1)" },
    { slug: "uefa.europa", label: "🇪🇺 UEFA Europa League (C2)" },
    { slug: "uefa.europa.conf", label: "🇪🇺 UEFA Conference League (C3)" },
    { slug: "ned.1", label: "🇳🇱 Eredivisie (Hà Lan)" },
    { slug: "por.1", label: "🇵🇹 Primeira Liga (Bồ Đào Nha)" },
    { slug: "bel.1", label: "🇧🇪 Jupiler Pro League (Bỉ)" },
    { slug: "tur.1", label: "🇹🇷 Süper Lig (Thổ Nhĩ Kỳ)" },
    { slug: "sco.1", label: "🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scottish Premiership (Scotland)" },
    { slug: "gre.1", label: "🇬🇷 Super League (Hy Lạp)" },
    { slug: "eng.2", label: "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Championship (Hạng Nhất Anh)" },
    { slug: "esp.2", label: "🇪🇸 La Liga 2 (Hạng Nhì TBN)" },
    { slug: "ger.2", label: "🇩🇪 2. Bundesliga (Hạng Nhì Đức)" },
    { slug: "ita.2", label: "🇮🇹 Serie B (Hạng Nhì Ý)" },
    { slug: "fra.2", label: "🇫🇷 Ligue 2 (Hạng Nhì Pháp)" },
  ];

  async function fetchStandings(slug, force = false) {
    const cached = state.standingsCache.get(slug);
    if (!force && cached && !cached.loading && cached.data && Date.now() - cached.fetchedAt < 180000) {
      return;
    }
    state.standingsCache.set(slug, { loading: true, error: null, data: cached ? cached.data : null, fetchedAt: Date.now() });
    if (state.viewMode === "standings" && state.standingsLeague === slug) renderMatches();

    try {
      const url = `https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      state.standingsCache.set(slug, { loading: false, error: null, data: json, fetchedAt: Date.now() });
    } catch (err) {
      state.standingsCache.set(slug, { loading: false, error: err.message, data: null, fetchedAt: Date.now() });
    }
    if (state.viewMode === "standings" && state.standingsLeague === slug) {
      renderMetaStrip();
      renderMatches();
    }
  }

  function renderDayTabs() {
    const days = (state.data && state.data.days) || [];
    const rdays = (state.resultsData && state.resultsData.days) || [];
    const totalResults = rdays.reduce((acc, d) => acc + (d.match_count || 0), 0);

    let html = days
      .map((d, idx) => {
        const active = state.viewMode === "upcoming" && idx === state.activeDayIdx ? "active" : "";
        const shortDate = d.display_date ? d.display_date.slice(0, 5) : d.key;
        return `<button type="button" class="day-tab ${active}" data-mode="upcoming" data-idx="${idx}">
          <span>${esc(d.label)} (${esc(shortDate)})</span>
          <span class="count">${d.match_count}</span>
        </button>`;
      })
      .join("");

    const resActive = state.viewMode === "results" ? "active" : "";
    html += `<button type="button" class="day-tab ${resActive}" data-mode="results" data-idx="0">
      <span>KQ 10 ngày</span>
      <span class="count">${totalResults}</span>
    </button>`;

    const stActive = state.viewMode === "standings" ? "active" : "";
    html += `<button type="button" class="day-tab ${stActive}" data-mode="standings" data-idx="0">
      <span>BXH</span>
    </button>`;

    els.dayTabs.innerHTML = html;

    els.dayTabs.querySelectorAll(".day-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode;
        state.viewMode = mode;
        if (mode === "upcoming") {
          state.activeDayIdx = Number(btn.dataset.idx);
        }
        state.activeLeague = "ALL";
        renderAll();
        if (mode === "upcoming") {
          syncLiveScores(false);
        } else if (mode === "standings") {
          fetchStandings(state.standingsLeague, false);
        }
      });
    });
  }

  function renderResultsDateBar() {
    if (state.viewMode !== "results") {
      els.resultsDateBar.style.display = "none";
      return;
    }
    const rdays = (state.resultsData && state.resultsData.days) || [];
    els.resultsDateBar.style.display = "flex";
    els.resultsDateBar.innerHTML = rdays
      .map((d, idx) => {
        const active = idx === state.activeResultDayIdx ? "active" : "";
        return `<button type="button" class="date-chip ${active}" data-rday-idx="${idx}">
          <span class="date-chip-top">${esc(d.weekday_vn || "")}</span>
          <span class="date-chip-date">${esc(d.short_date || d.key)}</span>
          <span class="date-chip-cnt">${d.match_count} trận</span>
        </button>`;
      })
      .join("");

    els.resultsDateBar.querySelectorAll(".date-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeResultDayIdx = Number(btn.dataset.rdayIdx);
        state.activeLeague = "ALL";
        renderResultsDateBar();
        renderMetaStrip();
        renderLeaguePills();
        renderMatches();
      });
    });
  }

  function renderMetaStrip() {
    const toolbarEl = document.querySelector(".toolbar");
    if (toolbarEl) toolbarEl.style.display = state.viewMode === "standings" ? "none" : "flex";
    els.leaguePills.style.display = state.viewMode === "standings" ? "none" : "flex";

    const db = (state.data && state.data.db_stats) || {};
    const totalHist = db.total_matches ? db.total_matches.toLocaleString("vi-VN") : "—";
    const minY = db.min_date ? db.min_date.slice(0, 4) : "2005";
    els.subtitleMeta.textContent = `Cập nhật: ${(state.data && state.data.generated_at_vn) || ""} · 1X2 & Kèo Châu Á 3 độ · Lịch sử ${minY}–nay (${totalHist} trận)`;

    if (state.viewMode === "standings") {
      const lg = STANDINGS_LEAGUES.find((x) => x.slug === state.standingsLeague) || STANDINGS_LEAGUES[0];
      els.metaItems.innerHTML = `
        <span class="meta-item">Bảng xếp hạng trực tiếp: <strong>${esc(lg.label)}</strong></span>
        <span class="meta-item">Nhấn vào bất kỳ đội bóng nào trong BXH để xem Hồ sơ &amp; Lịch đấu</span>
      `;
      els.liveRefreshBtn.style.display = "none";
      els.liveStatusText.textContent = "";
      return;
    }

    const day = getActiveDay();
    const matches = (day && day.matches) || [];
    const leagueSet = new Set(matches.map((m) => m.league_slug));

    if (state.viewMode === "results") {
      const homeWins = matches.filter((m) => m.ftr === "H").length;
      const draws = matches.filter((m) => m.ftr === "D").length;
      const awayWins = matches.filter((m) => m.ftr === "A").length;
      els.metaItems.innerHTML = `
        <span class="meta-item">Kết quả ngày: <strong>${esc(day ? day.display_date : "—")}</strong></span>
        <span class="meta-item">Tổng trận: <strong class="mono">${matches.length}</strong> (${leagueSet.size} giải)</span>
        <span class="meta-item">Chủ thắng: <strong class="mono text-win">${homeWins}</strong> · Hòa: <strong class="mono text-draw">${draws}</strong> · Khách thắng: <strong class="mono">${awayWins}</strong></span>
      `;
      els.liveRefreshBtn.style.display = "none";
      els.liveStatusText.textContent = "Nhấn vào trận để xem đội hình & bàn thắng";
      return;
    }

    const withOdds = matches.filter((m) => m.odds && m.odds.h).length;
    const liveCnt = matches.filter((m) => m.state === "in").length;
    const ftCnt = matches.filter((m) => m.state === "post").length;
    els.liveRefreshBtn.style.display = "inline-flex";

    els.metaItems.innerHTML = `
      <span class="meta-item">Ngày: <strong>${esc(day ? day.display_date : "—")}</strong></span>
      <span class="meta-item">Trận đấu: <strong class="mono">${matches.length}</strong> (${leagueSet.size} giải)</span>
      <span class="meta-item">Có 1X2 &amp; Á 3 độ: <strong class="mono">${withOdds}/${matches.length}</strong></span>
      ${liveCnt > 0 ? `<span class="meta-item text-loss"><strong>● Đang đá: ${liveCnt}</strong></span>` : ""}
      ${ftCnt > 0 ? `<span class="meta-item">Đã kết thúc: <strong class="mono">${ftCnt}</strong></span>` : ""}
    `;
  }

  const LEAGUE_ORDER = [
    "eng.1",
    "esp.1",
    "ger.1",
    "ita.1",
    "fra.1",
    "uefa.champions",
    "uefa.europa",
    "uefa.europa.conf",
    "uefa.super_cup",
    "eng.fa",
    "eng.league_cup",
    "eng.charity",
    "esp.copa_del_rey",
    "esp.super_cup",
    "ger.dfb_pokal",
    "ger.super_cup",
    "ita.coppa_italia",
    "ita.super_cup",
    "fra.coupe_de_france",
    "fra.super_cup",
    "ned.cup",
    "sco.cis",
    "ned.1",
    "por.1",
    "bel.1",
    "tur.1",
    "sco.1",
    "gre.1",
    "eng.2",
    "esp.2",
    "ger.2",
    "ita.2",
    "fra.2",
    "eng.3",
    "eng.4",
    "sco.2",
  ];

  function leagueRank(slug, tier) {
    const idx = LEAGUE_ORDER.indexOf(slug);
    return idx !== -1 ? idx : 100 + (tier || 9);
  }

  function matchTimeBucket(m) {
    // Live first (0), upcoming next (1), finished last (2) in upcoming mode
    if (state.viewMode === "results") return 0;
    if (m.state === "in") return 0;
    if (m.state === "pre") return 1;
    return 2;
  }

  function renderLeaguePills() {
    const day = getActiveDay();
    const matches = (day && day.matches) || [];
    const counts = new Map();
    const meta = new Map();

    for (const m of matches) {
      counts.set(m.league_slug, (counts.get(m.league_slug) || 0) + 1);
      if (!meta.has(m.league_slug)) {
        meta.set(m.league_slug, { name: m.league_name, flag: m.flag, tier: m.tier });
      }
    }

    const top5Slugs = new Set(["eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "uefa.champions", "uefa.europa"]);
    const top5Count = matches.filter((m) => top5Slugs.has(m.league_slug)).length;
    const liveCount = matches.filter((m) => m.state === "in").length;

    let html = `<button type="button" class="pill ${state.activeLeague === "ALL" ? "active" : ""}" data-league="ALL">
      Tất cả <span class="pill-cnt">${matches.length}</span>
    </button>`;

    if (liveCount > 0 && state.viewMode === "upcoming") {
      html += `<button type="button" class="pill ${state.activeLeague === "LIVE" ? "active" : ""}" data-league="LIVE">
        🔴 Đang đá (LIVE) <span class="pill-cnt">${liveCount}</span>
      </button>`;
    }

    if (top5Count > 0) {
      html += `<button type="button" class="pill ${state.activeLeague === "TOP5" ? "active" : ""}" data-league="TOP5">
        ⭐ Top 5 &amp; Cúp C1/C2 <span class="pill-cnt">${top5Count}</span>
      </button>`;
    }

    const sortedLeagues = Array.from(counts.keys()).sort((a, b) => {
      const ma = meta.get(a);
      const mb = meta.get(b);
      return leagueRank(a, ma.tier) - leagueRank(b, mb.tier) || ma.name.localeCompare(mb.name);
    });

    for (const slug of sortedLeagues) {
      const info = meta.get(slug);
      html += `<button type="button" class="pill ${state.activeLeague === slug ? "active" : ""}" data-league="${esc(slug)}">
        <span>${esc(info.flag)} ${esc(info.name)}</span>
        <span class="pill-cnt">${counts.get(slug)}</span>
      </button>`;
    }

    els.leaguePills.innerHTML = html;
    els.leaguePills.querySelectorAll(".pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeLeague = btn.dataset.league;
        renderLeaguePills();
        renderMatches();
      });
    });
  }

  function getFilteredMatches() {
    const day = getActiveDay();
    const matches = (day && day.matches) || [];
    const top5Slugs = new Set(["eng.1", "esp.1", "ger.1", "ita.1", "fra.1", "uefa.champions", "uefa.europa"]);
    const q = state.search.trim().toLowerCase();

    const filtered = matches.filter((m) => {
      if (state.activeLeague === "LIVE" && m.state !== "in") return false;
      if (state.activeLeague === "TOP5" && !top5Slugs.has(m.league_slug)) return false;
      if (
        state.activeLeague !== "ALL" &&
        state.activeLeague !== "TOP5" &&
        state.activeLeague !== "LIVE" &&
        m.league_slug !== state.activeLeague
      ) {
        return false;
      }
      if (q) {
        const hay = `${m.home_name} ${m.away_name} ${m.league_name} ${m.country}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...filtered];
    if (state.sortBy === "time") {
      sorted.sort((a, b) => matchTimeBucket(a) - matchTimeBucket(b) || (a.ts_ms || 0) - (b.ts_ms || 0) || leagueRank(a.league_slug, a.tier) - leagueRank(b.league_slug, b.tier));
    } else if (state.sortBy === "fav") {
      const minOdd = (m) => {
        const o = m.odds || {};
        return Math.min(o.h || 99, o.a || 99);
      };
      sorted.sort((a, b) => minOdd(a) - minOdd(b));
    } else if (state.sortBy === "close") {
      const gap = (m) => {
        const o = m.odds || {};
        if (!o.h || !o.a) return 999;
        return Math.abs(o.h - o.a);
      };
      sorted.sort((a, b) => gap(a) - gap(b));
    } else {
      sorted.sort(
        (a, b) =>
          leagueRank(a.league_slug, a.tier) - leagueRank(b.league_slug, b.tier) ||
          matchTimeBucket(a) - matchTimeBucket(b) ||
          (a.ts_ms || 0) - (b.ts_ms || 0)
      );
    }
    return sorted;
  }

  function renderAh3Column(m, isFinished) {
    const o = m.odds || {};
    const lines = o.ah_lines || [];

    // Results archive rows show closing AH line + explicit outcome badge
    if (state.viewMode === "results" || (!lines.length && o.ah_line !== null && o.ah_line !== undefined)) {
      if (o.ah_line === null || o.ah_line === undefined) {
        return `<div class="ah-col"><span style="color:var(--ink-muted)">—</span></div>`;
      }
      const ahRes =
        m.ah_home_res ||
        (isFinished && m.home_score !== null && m.away_score !== null ? evalAh(m.home_score, m.away_score, o.ah_line) : null);
      return `
        <div class="ah-col">
          <div class="ah-line-label">${esc(fmtAhMatchLabel(o.ah_line))}</div>
          <div class="ah-odds-pair">
            <span>Chủ <strong>${fmtOdd(o.ah_h)}</strong></span>
            <span>·</span>
            <span>Khách <strong>${fmtOdd(o.ah_a)}</strong></span>
          </div>
          ${ahRes ? `<div style="margin-top:4px">${renderH2HAhOutcome(ahRes)}</div>` : ""}
        </div>
      `;
    }

    if (!lines.length) {
      return `<div class="ah-col"><span style="color:var(--ink-muted)">—</span></div>`;
    }

    const rowsHtml = lines
      .map((ln) => {
        const isMain = ln.tier === "main";
        let hitMark = "";
        if (isFinished && m.home_score !== null && m.away_score !== null) {
          const r = evalAh(m.home_score, m.away_score, ln.line);
          if (r === "W" || r === "HW") hitMark = ` <span class="text-win">Chủ✓</span>`;
          else if (r === "L" || r === "HL") hitMark = ` <span class="text-loss">Khách✓</span>`;
          else if (r === "P") hitMark = ` <span class="text-draw">Hòa</span>`;
        }
        return `
          <div class="ah-tier-row ${isMain ? "is-main" : ""}" title="${esc(ahTierLabel(ln.tier))}: Chủ ${fmtAhLine(ln.line)} (${fmtOdd(ln.h)}) / Khách ${fmtAhLine(ln.line === 0 ? 0 : -ln.line)} (${fmtOdd(ln.a)})">
            <span class="ah-tier-tag">${esc(ahTierLabel(ln.tier))}</span>
            <span class="ah-tier-line">${esc(fmtAhCompact(ln.line))}</span>
            <span class="ah-tier-odds">${fmtOdd(ln.h)} / ${fmtOdd(ln.a)}${hitMark}</span>
          </div>
        `;
      })
      .join("");

    return `<div class="ah-col" style="padding:4px 6px"><div class="ah-ladder">${rowsHtml}</div></div>`;
  }

  function renderMatchRow(m) {
    const o = m.odds || {};
    const fav = getFavSide(o);
    const prob = o.prob;
    const isFinished = m.state === "post";
    const showScores = m.state !== "pre" && m.home_score !== null && m.away_score !== null;

    let winnerSide = null;
    if (isFinished && showScores) {
      winnerSide = m.home_score > m.away_score ? "H" : m.away_score > m.home_score ? "A" : "D";
    }

    let statusHtml = "";
    if (m.state === "in") {
      statusHtml = `<span class="status-badge status-live">● ${esc(m.status_detail || "LIVE")}</span>`;
    } else if (isFinished) {
      statusHtml = `<span class="status-badge status-post">${esc(m.status_detail || "FT")}</span>`;
    }

    const h2hTotal = (m.h2h && m.h2h.summary && m.h2h.summary.total) || 0;
    const actionLabel =
      state.viewMode === "results"
        ? "Đội hình"
        : h2hTotal > 0
        ? `${h2hTotal} H2H`
        : "Chi tiết";

    const homeBold = winnerSide === "H" ? "font-weight:800;color:var(--win)" : "";
    const awayBold = winnerSide === "A" ? "font-weight:800;color:var(--win)" : "";

    return `
      <div class="match-row" role="button" tabindex="0" data-match-id="${esc(m.id)}">
        <div class="match-left">
          <div class="match-time-col">
            <span class="kickoff-hm">${esc(m.time_vn)}</span>
            <span class="kickoff-date">${esc(m.date_vn)}</span>
            ${statusHtml}
          </div>
          <div class="teams-col">
            <div class="team-line">
              <div class="team-id team-clickable" data-team-side="home" title="Xem thông tin, lịch sắp tới & lịch sử ${esc(m.home_name)}">
                ${renderLogo(m.home_logo, m.home_name)}
                <span class="team-name" style="${homeBold}">${esc(m.home_name)}</span>
              </div>
              <div class="team-meta-right">
                ${state.viewMode === "upcoming" ? renderMiniForm(m.home_last10) : ""}
                ${showScores ? `<span class="score-num" style="${homeBold}">${m.home_score}</span>` : ""}
              </div>
            </div>
            <div class="team-line">
              <div class="team-id team-clickable" data-team-side="away" title="Xem thông tin, lịch sắp tới & lịch sử ${esc(m.away_name)}">
                ${renderLogo(m.away_logo, m.away_name)}
                <span class="team-name" style="${awayBold}">${esc(m.away_name)}</span>
              </div>
              <div class="team-meta-right">
                ${state.viewMode === "upcoming" ? renderMiniForm(m.away_last10) : ""}
                ${showScores ? `<span class="score-num" style="${awayBold}">${m.away_score}</span>` : ""}
              </div>
            </div>
          </div>
        </div>

        <div class="odds-1x2" title="Tỷ lệ Châu Âu 1X2 (${esc(o.provider || "Chưa có")})">
          <div class="odd-box ${winnerSide === "H" ? "is-hit" : fav === "H" ? "is-fav" : ""}">
            <span class="odd-val">${fmtOdd(o.h)} ${moveIndicator(o.h, o.open_h)}</span>
            <span class="odd-sub">${winnerSide === "H" ? "✓ 1" : prob ? `${prob.h}%` : "1"}</span>
          </div>
          <div class="odd-box ${winnerSide === "D" ? "is-hit" : ""}">
            <span class="odd-val">${fmtOdd(o.d)} ${moveIndicator(o.d, o.open_d)}</span>
            <span class="odd-sub">${winnerSide === "D" ? "✓ X" : prob ? `${prob.d}%` : "X"}</span>
          </div>
          <div class="odd-box ${winnerSide === "A" ? "is-hit" : fav === "A" ? "is-fav" : ""}">
            <span class="odd-val">${fmtOdd(o.a)} ${moveIndicator(o.a, o.open_a)}</span>
            <span class="odd-sub">${winnerSide === "A" ? "✓ 2" : prob ? `${prob.a}%` : "2"}</span>
          </div>
        </div>

        ${renderAh3Column(m, isFinished)}

        <div class="ou-col">
          ${
            o.ou_line
              ? `<div class="ou-line">T/X ${o.ou_line}</div><div>${fmtOdd(o.over)} / ${fmtOdd(o.under)}</div>`
              : `<span style="color:var(--ink-muted)">—</span>`
          }
        </div>

        <div class="action-col">
          <span class="h2h-chip ${h2hTotal === 0 && state.viewMode === "upcoming" ? "empty" : ""}">${esc(actionLabel)}</span>
        </div>
      </div>
    `;
  }

  function renderStandingsView() {
    const slug = state.standingsLeague;
    const entry = state.standingsCache.get(slug);
    const optionsHtml = STANDINGS_LEAGUES.map(
      (lg) => `<option value="${esc(lg.slug)}" ${lg.slug === slug ? "selected" : ""}>${esc(lg.label)}</option>`
    ).join("");

    const barHtml = `
      <div class="standings-bar">
        <div class="standings-select-wrap">
          <label for="standings-league-select">Chọn giải đấu:</label>
          <select id="standings-league-select" class="standings-select">${optionsHtml}</select>
        </div>
        <button type="button" class="live-refresh-btn" id="standings-refresh-btn" ${entry && entry.loading ? "disabled" : ""}>
          <span>${entry && entry.loading ? "Đang tải..." : "Làm mới BXH"}</span>
        </button>
      </div>
    `;

    let bodyHtml = "";
    if (!entry || (entry.loading && !entry.data)) {
      bodyHtml = `<div class="empty-state" style="padding:40px 16px"><p>Đang tải bảng xếp hạng mới nhất...</p></div>`;
    } else if (entry.error && !entry.data) {
      bodyHtml = `<div class="empty-state" style="padding:32px 16px"><h3>Chưa tải được bảng xếp hạng</h3><p>${esc(entry.error)}</p></div>`;
    } else {
      const d = entry.data || {};
      const children = d.children || [];
      if (!children.length) {
        bodyHtml = `<div class="empty-state" style="padding:32px 16px"><p>Giải đấu này hiện chưa có bảng xếp hạng.</p></div>`;
      } else {
        bodyHtml = children
          .map((group) => {
            const entries = (group.standings && group.standings.entries) || [];
            const notesMap = new Map();
            const rowsHtml = entries
              .map((row, idx) => {
                const stats = {};
                for (const s of row.stats || []) stats[s.name] = s.displayValue;
                const rank = stats.rank || String(idx + 1);
                const team = row.team || {};
                const tid = String(team.id || "");
                const tName = team.displayName || team.shortDisplayName || "Đội bóng";
                const tShort = team.shortDisplayName || tName;
                const tLogo = (team.logos && team.logos[0] && team.logos[0].href) || "";
                const note = row.note || {};
                const noteColor = note.color || "";
                if (noteColor && note.description) {
                  notesMap.set(noteColor, note.description);
                }
                const gd = stats.pointDifferential || "0";
                const gdClass = gd.startsWith("+") ? "text-win" : gd.startsWith("-") ? "text-loss" : "";
                const rankStyle = noteColor ? `border-left: 3px solid ${esc(noteColor)}; padding-left: 4px;` : "";

                return `
                  <tr>
                    <td style="${rankStyle}"><span class="st-rank">${esc(rank)}</span></td>
                    <td class="col-team">
                      <button type="button" class="st-team-btn" data-st-id="${esc(tid)}" data-st-name="${esc(tName)}" data-st-short="${esc(tShort)}" data-st-logo="${esc(tLogo)}">
                        ${renderLogo(tLogo, tName)}
                        <span class="st-team-name">${esc(tName)}</span>
                      </button>
                    </td>
                    <td class="mono">${esc(stats.gamesPlayed || "0")}</td>
                    <td class="mono">${esc(stats.wins || "0")}</td>
                    <td class="mono">${esc(stats.ties || "0")}</td>
                    <td class="mono">${esc(stats.losses || "0")}</td>
                    <td class="mono hide-sm">${esc(stats.pointsFor || "0")}:${esc(stats.pointsAgainst || "0")}</td>
                    <td class="mono ${gdClass}">${esc(gd)}</td>
                    <td class="st-pts">${esc(stats.points || "0")}</td>
                  </tr>
                `;
              })
              .join("");

            const legendHtml = notesMap.size
              ? `<div class="standings-legend">${Array.from(notesMap.entries())
                  .map(([col, desc]) => `<span class="legend-item"><span class="legend-dot" style="background:${esc(col)}"></span><span>${esc(desc)}</span></span>`)
                  .join("")}</div>`
              : "";

            return `
              <div class="standings-card">
                <div class="standings-head">
                  <span>${esc(group.name || d.name || "Bảng xếp hạng")}</span>
                  <span style="font-size:12px;color:var(--ink-muted)">${entries.length} đội</span>
                </div>
                <table class="standings-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th class="col-team">Đội bóng</th>
                      <th class="col-num">Tr</th>
                      <th class="col-num">T</th>
                      <th class="col-num">H</th>
                      <th class="col-num">B</th>
                      <th class="hide-sm">BT:BB</th>
                      <th class="col-num">HS</th>
                      <th class="col-pts">Đ</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
                ${legendHtml}
              </div>
            `;
          })
          .join("");
      }
    }

    els.matchesRoot.innerHTML = `${barHtml}${bodyHtml}`;

    const sel = els.matchesRoot.querySelector("#standings-league-select");
    if (sel) {
      sel.addEventListener("change", (e) => {
        state.standingsLeague = e.target.value;
        renderMetaStrip();
        fetchStandings(state.standingsLeague, false);
        renderMatches();
      });
    }
    const refBtn = els.matchesRoot.querySelector("#standings-refresh-btn");
    if (refBtn) {
      refBtn.addEventListener("click", () => fetchStandings(state.standingsLeague, true));
    }
    els.matchesRoot.querySelectorAll(".st-team-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.dataset.stName;
        const lgInfo = STANDINGS_LEAGUES.find((x) => x.slug === slug);
        openTeamProfile({
          id: btn.dataset.stId || "",
          name,
          shortName: btn.dataset.stShort || name,
          logo: btn.dataset.stLogo || "",
          leagueSlug: slug,
          leagueName: lgInfo ? lgInfo.label : slug,
          flag: "",
          dateUtc: "",
          last10: findLast10ByTeamName(name),
          prevMatch: null,
          prevIsResult: false,
        });
      });
    });
  }

  function renderMatches() {
    if (state.viewMode === "standings") {
      renderStandingsView();
      return;
    }
    const matches = getFilteredMatches();
    if (!matches.length) {
      els.matchesRoot.innerHTML = `
        <div class="empty-state">
          <h3>Không tìm thấy trận đấu phù hợp</h3>
          <p>Thử đổi từ khóa tìm kiếm, chọn "Tất cả" giải đấu hoặc chuyển sang ngày khác.</p>
        </div>
      `;
      return;
    }

    const ahHead = state.viewMode === "results" ? "Kèo Châu Á & KQ" : "Kèo Châu Á (3 độ)";
    const headerCols = `
      <div class="col-head-group">
        <span>1 (Chủ)</span>
        <span>X (Hòa)</span>
        <span>2 (Khách)</span>
      </div>
      <div class="col-head-single">${ahHead}</div>
      <div class="col-head-single hide-md">Tài/Xỉu</div>
      <div class="col-head-single hide-md">${state.viewMode === "results" ? "Chi tiết" : "Lịch sử"}</div>
    `;

    if (state.sortBy === "league") {
      const groups = new Map();
      for (const m of matches) {
        if (!groups.has(m.league_slug)) {
          groups.set(m.league_slug, {
            name: m.league_name,
            country: m.country,
            flag: m.flag,
            items: [],
          });
        }
        groups.get(m.league_slug).items.push(m);
      }

      let html = "";
      for (const [, g] of groups) {
        html += `
          <div class="league-group">
            <div class="league-header">
              <div class="league-title-wrap">
                <span class="league-flag">${esc(g.flag)}</span>
                <span class="league-name">${esc(g.name)}</span>
                <span class="league-country">· ${esc(g.country)} (${g.items.length})</span>
              </div>
              ${headerCols}
            </div>
            ${g.items.map(renderMatchRow).join("")}
          </div>
        `;
      }
      els.matchesRoot.innerHTML = html;
    } else {
      els.matchesRoot.innerHTML = `
        <div class="league-group">
          <div class="league-header">
            <div class="league-title-wrap">
              <span class="league-name">Tất cả trận đấu (${matches.length})</span>
            </div>
            ${headerCols}
          </div>
          ${matches.map(renderMatchRow).join("")}
        </div>
      `;
    }

    const matchById = new Map(matches.map((m) => [String(m.id), m]));
    els.matchesRoot.querySelectorAll(".match-row").forEach((row) => {
      const open = () => {
        const m = matchById.get(String(row.dataset.matchId));
        if (m) openDrawer(m, state.viewMode === "results");
      };
      row.querySelectorAll(".team-clickable[data-team-side]").forEach((tEl) => {
        tEl.addEventListener("click", (e) => {
          e.stopPropagation();
          const m = matchById.get(String(row.dataset.matchId));
          if (!m) return;
          const side = tEl.dataset.teamSide;
          openTeamProfile(buildTeamCtxFromMatch(m, side, null, false));
        });
      });
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  /* ================== ESPN LIVE LINEUP & MATCH SUMMARY FETCHER ================== */

  async function fetchMatchSummary(match, force = false) {
    const key = String(match.id);
    const cached = state.summaryCache.get(key);
    if (!force && cached && !cached.loading && cached.data && Date.now() - cached.fetchedAt < 45000) {
      return;
    }
    state.summaryCache.set(key, { loading: true, error: null, data: cached ? cached.data : null, fetchedAt: Date.now() });
    if (state.selectedMatch && String(state.selectedMatch.id) === key && state.detailTab === "lineup") {
      renderDrawerContent();
    }

    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${match.league_slug}/summary?event=${encodeURIComponent(match.id)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();

      // Also sync live score/status if header returned fresher data
      const comp = json.header && json.header.competitions && json.header.competitions[0];
      if (comp) {
        const stType = comp.status && comp.status.type;
        if (stType) {
          match.state = stType.state || match.state;
          match.status_detail = stType.shortDetail || stType.description || match.status_detail;
        }
        const hc = (comp.competitors || []).find((c) => c.homeAway === "home");
        const ac = (comp.competitors || []).find((c) => c.homeAway === "away");
        if (match.state !== "pre" && hc && ac && /^\d+$/.test(String(hc.score)) && /^\d+$/.test(String(ac.score))) {
          match.home_score = Number(hc.score);
          match.away_score = Number(ac.score);
        }
      }

      state.summaryCache.set(key, { loading: false, error: null, data: json, fetchedAt: Date.now() });
    } catch (err) {
      state.summaryCache.set(key, { loading: false, error: err.message, data: null, fetchedAt: Date.now() });
    }

    if (state.selectedMatch && String(state.selectedMatch.id) === key) {
      renderDrawerContent();
    }
  }

  /* ================== MATCH DETAIL DRAWER ================== */

  function openDrawer(match, isResult = false) {
    state.teamView = null;
    state.selectedMatch = match;
    state.selectedIsResult = isResult;
    // Open directly to Lineup/Events for finished/live matches or Results view; H2H for upcoming matches
    const nearKickoff = match.ts_ms && match.ts_ms - Date.now() <= 65 * 60 * 1000 && match.state === "pre";
    state.detailTab = isResult || match.state === "in" || nearKickoff ? "lineup" : "h2h";
    state.h2hSameVenue = false;
    renderDrawerContent();
    els.drawerBackdrop.classList.add("open");
    els.drawer.classList.add("open");
    document.body.style.overflow = "hidden";

    if (state.detailTab === "lineup") {
      fetchMatchSummary(match, false);
    }
  }

  function closeDrawer() {
    els.drawerBackdrop.classList.remove("open");
    els.drawer.classList.remove("open");
    document.body.style.overflow = "";
    state.selectedMatch = null;
    state.teamView = null;
  }

  function renderHero(m) {
    const o = m.odds || {};
    const fav = getFavSide(o);
    const prob = o.prob;
    const isFinished = m.state === "post";
    const showScores = m.state !== "pre" && m.home_score !== null && m.away_score !== null;
    const winnerSide = isFinished && showScores ? (m.home_score > m.away_score ? "H" : m.away_score > m.home_score ? "A" : "D") : null;
    const ahLines = o.ah_lines || [];
    const hasAh = o.ah_line !== null && o.ah_line !== undefined;

    const extras = [];
    if (o.provider) extras.push(`Nguồn kèo: <strong>${esc(o.provider)}</strong>`);
    if (o.fd_avg_h) {
      extras.push(`TB Châu Âu: <strong class="mono">${fmtOdd(o.fd_avg_h)} · ${fmtOdd(o.fd_avg_d)} · ${fmtOdd(o.fd_avg_a)}</strong>`);
    }
    if (ahLines.length === 3) {
      extras.push(`3 độ Châu Á gồm kèo chính + 2 độ ±0.25 quy đổi chuẩn xác suất`);
    }

    let ah3Html = "";
    if (ahLines.length) {
      ah3Html = `
        <div class="hero-ah3-list">
          ${ahLines
            .map((ln) => {
              const awayLn = ln.line === 0 ? 0 : -ln.line;
              const isMain = ln.tier === "main";
              return `
                <div class="hero-ah3-row ${isMain ? "is-main" : ""}">
                  <span class="hero-ah3-tier">${esc(ahTierLabel(ln.tier))}${ln.is_live ? " ★" : ""}</span>
                  <div class="hero-ah3-side">
                    <span>${esc(m.home_short)} (${fmtAhLine(ln.line)})</span>
                    <strong>${fmtOdd(ln.h)}</strong>
                  </div>
                  <div class="hero-ah3-side">
                    <span>${esc(m.away_short)} (${fmtAhLine(awayLn)})</span>
                    <strong>${fmtOdd(ln.a)}</strong>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else if (hasAh) {
      const awayLn = o.ah_line === 0 ? 0 : -o.ah_line;
      ah3Html = `
        <div class="hero-market-row">
          <div class="hero-market-cell ${o.ah_line < 0 ? "is-upper" : ""}">
            <span>${esc(m.home_short)} <span class="mono">(${fmtAhLine(o.ah_line)})</span></span>
            <strong>${fmtOdd(o.ah_h)}</strong>
          </div>
          <div class="hero-market-cell ${o.ah_line > 0 ? "is-upper" : ""}">
            <span>${esc(m.away_short)} <span class="mono">(${fmtAhLine(awayLn)})</span></span>
            <strong>${fmtOdd(o.ah_a)}</strong>
          </div>
        </div>
      `;
    } else {
      ah3Html = `<div style="font-size:12px;color:var(--ink-muted)">Chưa cập nhật kèo chấp cho trận này</div>`;
    }

    return `
      <div class="hero-card">
        <div class="hero-teams">
          <button type="button" class="hero-team-btn team-clickable" data-hero-team="home" title="Xem hồ sơ, lịch sắp tới & lịch sử ${esc(m.home_name)}">
            ${m.home_logo ? `<img src="${esc(m.home_logo)}" alt="${esc(m.home_name)}" />` : ""}
            <div class="hero-team-name" id="drawer-title">${esc(m.home_name)}</div>
            <div class="hero-role">Sân nhà (1)</div>
            <div class="hero-team-tap-hint">Hồ sơ &amp; lịch đấu ›</div>
          </button>
          <div class="hero-center">
            ${
              showScores
                ? `<div class="hero-score">${m.home_score} - ${m.away_score}</div>`
                : `<div class="hero-kickoff">${esc(m.time_vn)}</div>`
            }
            <div class="hero-sub">${esc(m.date_vn)} (GMT+7) · ${esc(m.time_utc)} UTC</div>
            ${
              m.state === "in"
                ? `<div style="margin-top:4px"><span class="status-badge status-live">● ${esc(m.status_detail || "LIVE")}</span></div>`
                : m.status_detail && m.state !== "pre"
                ? `<div class="hero-sub"><strong>${esc(m.status_detail)}</strong></div>`
                : ""
            }
          </div>
          <button type="button" class="hero-team-btn team-clickable" data-hero-team="away" title="Xem hồ sơ, lịch sắp tới & lịch sử ${esc(m.away_name)}">
            ${m.away_logo ? `<img src="${esc(m.away_logo)}" alt="${esc(m.away_name)}" />` : ""}
            <div class="hero-team-name">${esc(m.away_name)}</div>
            <div class="hero-role">Sân khách (2)</div>
            <div class="hero-team-tap-hint">Hồ sơ &amp; lịch đấu ›</div>
          </button>
        </div>

        <div class="hero-odds-grid">
          <div class="hero-odd-card ${winnerSide === "H" ? "is-fav" : fav === "H" ? "is-fav" : ""}">
            <div class="hero-odd-label">1 · ${esc(m.home_short)} thắng ${winnerSide === "H" ? "✓" : ""}</div>
            <div class="hero-odd-val">${fmtOdd(o.h)} ${moveIndicator(o.h, o.open_h)}</div>
            <div class="hero-odd-meta">${prob ? `Xác suất ~${prob.h}%` : ""}${o.open_h ? ` · Mở ${fmtOdd(o.open_h)}` : ""}</div>
          </div>
          <div class="hero-odd-card ${winnerSide === "D" ? "is-fav" : ""}">
            <div class="hero-odd-label">X · Hòa ${winnerSide === "D" ? "✓" : ""}</div>
            <div class="hero-odd-val">${fmtOdd(o.d)} ${moveIndicator(o.d, o.open_d)}</div>
            <div class="hero-odd-meta">${prob ? `Xác suất ~${prob.d}%` : ""}${o.open_d ? ` · Mở ${fmtOdd(o.open_d)}` : ""}</div>
          </div>
          <div class="hero-odd-card ${winnerSide === "A" ? "is-fav" : fav === "A" ? "is-fav" : ""}">
            <div class="hero-odd-label">2 · ${esc(m.away_short)} thắng ${winnerSide === "A" ? "✓" : ""}</div>
            <div class="hero-odd-val">${fmtOdd(o.a)} ${moveIndicator(o.a, o.open_a)}</div>
            <div class="hero-odd-meta">${prob ? `Xác suất ~${prob.a}%` : ""}${o.open_a ? ` · Mở ${fmtOdd(o.open_a)}` : ""}</div>
          </div>
        </div>

        ${
          prob
            ? `<div class="prob-bar" title="Tỷ lệ xác suất ngụ ý 1X2: Chủ ${prob.h}% · Hòa ${prob.d}% · Khách ${prob.a}%">
                <div class="prob-seg-h" style="width:${prob.h}%"></div>
                <div class="prob-seg-d" style="width:${prob.d}%"></div>
                <div class="prob-seg-a" style="width:${prob.a}%"></div>
              </div>`
            : ""
        }

        <div class="hero-markets-grid" style="grid-template-columns:1fr">
          <div class="hero-market-box">
            <div class="hero-market-title">
              <span>Kèo Châu Á 3 độ (Ăn ít → Kèo chính → Ăn cao)</span>
              <span class="mono" style="color:var(--brand)">${hasAh ? esc(fmtAhMatchLabel(o.ah_line)) : "Chưa có"}</span>
            </div>
            ${ah3Html}
          </div>

          ${
            o.ou_line
              ? `<div class="hero-market-box">
                  <div class="hero-market-title">
                    <span>Tài / Xỉu (Over / Under)</span>
                    <span class="mono">Mốc ${o.ou_line}</span>
                  </div>
                  <div class="hero-market-row">
                    <div class="hero-market-cell">
                      <span>Tài (Over ${o.ou_line})</span>
                      <strong>${fmtOdd(o.over)}</strong>
                    </div>
                    <div class="hero-market-cell">
                      <span>Xỉu (Under ${o.ou_line})</span>
                      <strong>${fmtOdd(o.under)}</strong>
                    </div>
                  </div>
                </div>`
              : ""
          }
        </div>

        ${extras.length ? `<div class="hero-extra-odds">${extras.map((e) => `<span>${e}</span>`).join("")}</div>` : ""}
      </div>
    `;
  }

  /* ================== LINEUP & LIVE EVENTS TAB ================== */

  function renderPlayerEventsIcons(p) {
    const icons = [];
    for (const pl of p.plays || []) {
      const clk = (pl.clock && pl.clock.displayValue) || "";
      if (pl.scoringPlay) icons.push(`⚽${clk}`);
      if (pl.ownGoal) icons.push(`⚽OG`);
      if (pl.yellowCard) icons.push(`🟨${clk}`);
      if (pl.redCard) icons.push(`🟥${clk}`);
    }
    if (p.subbedOut) icons.push("↓");
    if (p.subbedIn) icons.push("↑");
    return icons.join(" ");
  }

  function posDepthAndLane(p) {
    const abbr = ((p.position && p.position.abbreviation) || "").toUpperCase();
    const place = Number(p.formationPlace) || 99;

    // Depth: 0 = GK, 1 = DEF, 2 = DM/M, 3 = AM/W, 4 = FW
    let depth = 2.0;
    if (abbr === "G" || abbr === "GK" || place === 1) depth = 0.0;
    else if (/^(RB|RWB|CB|CD|LB|LWB|SW|D)/.test(abbr)) depth = 1.0;
    else if (/^(DM)/.test(abbr)) depth = 2.0;
    else if (/^(RM|CM|LM|M)/.test(abbr)) depth = 2.4;
    else if (/^(AM|RW|LW|W)/.test(abbr)) depth = 3.2;
    else if (/^(F|ST|CF|SS)/.test(abbr)) depth = 4.0;
    else depth = 1.0 + place * 0.25;

    // Lane: -2 (left) .. 0 (center) .. +2 (right)
    let lane = 0.0;
    if (/(LWB|LB|LM|LW|AM-L|CD-L|DM-L|CM-L|F-L|CF-L|-L$)/.test(abbr)) lane = abbr.includes("CD") || abbr.includes("CM") || abbr.includes("DM") ? -0.6 : -1.5;
    else if (/(RWB|RB|RM|RW|AM-R|CD-R|DM-R|CM-R|F-R|CF-R|-R$)/.test(abbr)) lane = abbr.includes("CD") || abbr.includes("CM") || abbr.includes("DM") ? 0.6 : 1.5;
    else lane = (place % 2 === 0 ? 0.2 : -0.2);

    return { depth, lane, place };
  }

  function buildFormationRows(rosterObj, flipSides) {
    const allPlayers = rosterObj.roster || [];
    const starters = allPlayers.filter((p) => p.starter);
    if (!starters.length) return [];

    const fmtStr = String(rosterObj.formation || "").trim();
    const parsed = fmtStr
      .split("-")
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    const outfieldSum = parsed.reduce((a, b) => a + b, 0);
    const lineCounts = outfieldSum === starters.length - 1 && parsed.length >= 2 ? [1, ...parsed] : [1, 4, 4, 2];

    const annotated = starters.map((p) => ({ p, ...posDepthAndLane(p) }));
    annotated.sort((a, b) => a.depth - b.depth || a.place - b.place);

    const rows = [];
    let idx = 0;
    for (const cnt of lineCounts) {
      const slice = annotated.slice(idx, idx + cnt);
      idx += cnt;
      if (!slice.length) continue;
      // Sort left-to-right; when team attacks upwards (away), mirror lane so right-back is on right side
      slice.sort((a, b) => (flipSides ? b.lane - a.lane : a.lane - b.lane));
      rows.push(slice.map((x) => x.p));
    }
    if (idx < annotated.length) {
      rows.push(annotated.slice(idx).map((x) => x.p));
    }
    return rows;
  }

  function renderPitchPlayer(p, sideClass, isGk) {
    const rawName = (p.athlete && (p.athlete.shortName || p.athlete.displayName)) || "Cầu thủ";
    const jersey = p.jersey || "•";
    const evIcons = renderPlayerEventsIcons(p);
    const fullName = (p.athlete && p.athlete.displayName) || rawName;
    const pos = posVN(p.position && p.position.abbreviation);

    return `
      <div class="pitch-player" title="${esc(fullName)} (#${esc(jersey)} · ${esc(pos)})">
        <div class="pitch-jersey ${sideClass} ${isGk ? "gk" : ""}">
          <span>${esc(jersey)}</span>
          ${evIcons ? `<span class="pitch-badge">${esc(evIcons)}</span>` : ""}
        </div>
        <span class="pitch-pname">${esc(rawName)}</span>
      </div>
    `;
  }

  function renderTacticalPitch(homeR, awayR, m) {
    const homeName = (homeR && homeR.team && homeR.team.displayName) || m.home_name;
    const awayName = (awayR && awayR.team && awayR.team.displayName) || m.away_name;
    const homeFmt = (homeR && homeR.formation) || "—";
    const awayFmt = (awayR && awayR.formation) || "—";

    // Home at top half (GK at top -> FW near center)
    const homeRows = homeR ? buildFormationRows(homeR, true) : [];
    // Away at bottom half (FW near center -> GK at bottom), so reverse row order
    const awayRows = awayR ? buildFormationRows(awayR, false).slice().reverse() : [];

    const homeHtml = homeRows
      .map((row, idx) => `<div class="pitch-row">${row.map((p) => renderPitchPlayer(p, "home", idx === 0)).join("")}</div>`)
      .join("");
    const awayHtml = awayRows
      .map((row, idx) => `<div class="pitch-row">${row.map((p) => renderPitchPlayer(p, "away", idx === awayRows.length - 1)).join("")}</div>`)
      .join("");

    return `
      <div class="pitch-wrap">
        <div class="pitch-team-bar">
          <div class="pitch-team-id">
            <span class="kit-dot home"></span>
            <span>${esc(homeName)} (Sân nhà)</span>
          </div>
          <span class="pitch-formation">Sơ đồ ${esc(homeFmt)}</span>
        </div>

        <div class="pitch-board">
          <svg class="pitch-svg" viewBox="0 0 400 640" preserveAspectRatio="none" aria-hidden="true">
            <g fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="2">
              <rect x="12" y="10" width="376" height="620" rx="2" />
              <line x1="12" y1="320" x2="388" y2="320" />
              <circle cx="200" cy="320" r="46" />
              <circle cx="200" cy="320" r="3" fill="rgba(255,255,255,0.65)" />
              <!-- Top Penalty Area -->
              <rect x="96" y="10" width="208" height="84" />
              <rect x="148" y="10" width="104" height="30" />
              <circle cx="200" cy="68" r="2.5" fill="rgba(255,255,255,0.65)" />
              <path d="M 158 94 A 48 48 0 0 0 242 94" />
              <!-- Bottom Penalty Area -->
              <rect x="96" y="546" width="208" height="84" />
              <rect x="148" y="600" width="104" height="30" />
              <circle cx="200" cy="572" r="2.5" fill="rgba(255,255,255,0.65)" />
              <path d="M 158 546 A 48 48 0 0 1 242 546" />
              <!-- Corner Arcs -->
              <path d="M 12 22 A 12 12 0 0 0 24 10" />
              <path d="M 376 10 A 12 12 0 0 0 388 22" />
              <path d="M 12 618 A 12 12 0 0 1 24 630" />
              <path d="M 376 630 A 12 12 0 0 1 388 618" />
            </g>
          </svg>

          <div class="pitch-half home">${homeHtml}</div>
          <div class="pitch-half away">${awayHtml}</div>
        </div>

        <div class="pitch-team-bar away">
          <div class="pitch-team-id">
            <span class="kit-dot away"></span>
            <span>${esc(awayName)} (Sân khách)</span>
          </div>
          <span class="pitch-formation">Sơ đồ ${esc(awayFmt)}</span>
        </div>
      </div>
    `;
  }

  function renderTeamBenchCard(rosterObj, fallbackName) {
    const teamName = (rosterObj.team && rosterObj.team.displayName) || fallbackName;
    const formation = rosterObj.formation || "";
    const allPlayers = rosterObj.roster || [];
    const subs = allPlayers.filter((p) => !p.starter);

    const renderRow = (p) => {
      const name = (p.athlete && (p.athlete.displayName || p.athlete.shortName)) || "Cầu thủ";
      const jersey = p.jersey || "—";
      const pos = posVN(p.position && p.position.abbreviation);
      const evIcons = renderPlayerEventsIcons(p);
      return `
        <div class="player-row">
          <div class="player-left">
            <span class="jersey-num">${esc(jersey)}</span>
            <span class="player-name">${esc(name)}</span>
            <span class="pos-tag">${esc(pos)}</span>
          </div>
          ${evIcons ? `<span class="player-events mono">${esc(evIcons)}</span>` : ""}
        </div>
      `;
    };

    return `
      <div class="lineup-card">
        <div class="lineup-card-head">
          <span>Dự bị · ${esc(teamName)} (${subs.length})</span>
          ${formation ? `<span class="formation-badge">${esc(formation)}</span>` : ""}
        </div>
        ${subs.length ? subs.map(renderRow).join("") : `<div class="player-row" style="color:var(--ink-muted)">Không có danh sách dự bị</div>`}
      </div>
    `;
  }

  function renderBoxscoreStats(summaryData, m) {
    const teams = (summaryData.boxscore && summaryData.boxscore.teams) || [];
    if (teams.length < 2) return "";
    const homeTeam = teams.find((t) => t.homeAway === "home") || teams[0];
    const awayTeam = teams.find((t) => t.homeAway === "away") || teams[1];
    const mapStats = (arr) => {
      const mp = {};
      for (const s of arr || []) mp[s.name] = s.displayValue;
      return mp;
    };
    const hs = mapStats(homeTeam.statistics);
    const as = mapStats(awayTeam.statistics);

    const metrics = [
      ["possessionPct", "Kiểm soát bóng (%)", true],
      ["totalShots", "Tổng cú sút", false],
      ["shotsOnTarget", "Sút trúng đích", false],
      ["wonCorners", "Phạt góc", false],
      ["foulsCommitted", "Phạm lỗi", false],
      ["saves", "Cứu thua", false],
    ];

    const rows = metrics
      .filter(([key]) => hs[key] !== undefined && as[key] !== undefined)
      .map(([key, label, isPct]) => {
        const hv = parseFloat(hs[key]) || 0;
        const av = parseFloat(as[key]) || 0;
        const tot = hv + av || 1;
        const hp = isPct ? hv : (hv * 100) / tot;
        const ap = isPct ? av : (av * 100) / tot;
        return `
          <div class="stat-row">
            <div class="stat-nums">
              <span class="mono">${esc(hs[key])}${isPct ? "%" : ""}</span>
              <span style="color:var(--ink-muted)">${esc(label)}</span>
              <span class="mono">${esc(as[key])}${isPct ? "%" : ""}</span>
            </div>
            <div class="stat-track">
              <div class="stat-fill-h" style="width:${hp}%"></div>
              <div class="stat-fill-a" style="width:${ap}%"></div>
            </div>
          </div>
        `;
      });

    if (!rows.length) return "";
    return `
      <div class="stats-box">
        <h4>Thống kê trận đấu (${esc(m.home_short)} vs ${esc(m.away_short)})</h4>
        ${rows.join("")}
      </div>
    `;
  }

  function renderKeyEvents(summaryData) {
    const events = (summaryData.keyEvents || []).filter((ev) => {
      const t = ((ev.type && ev.type.text) || "").toLowerCase();
      return (
        ev.scoringPlay ||
        t.includes("goal") ||
        t.includes("penalty") ||
        t.includes("red card") ||
        t.includes("yellow card")
      );
    });
    if (!events.length) return "";

    const itemsHtml = events
      .map((ev) => {
        const clk = (ev.clock && ev.clock.displayValue) || "—";
        const t = ((ev.type && ev.type.text) || "").toLowerCase();
        let icon = "•";
        if (ev.scoringPlay || t.includes("goal")) icon = "⚽";
        else if (t.includes("red")) icon = "🟥";
        else if (t.includes("yellow")) icon = "🟨";
        else if (t.includes("penalty")) icon = "🎯";
        const team = (ev.team && ev.team.displayName) || "";
        return `
          <div class="event-item">
            <span class="event-min">${esc(clk)}</span>
            <span>${icon}</span>
            <div>${team ? `<strong>${esc(team)}:</strong> ` : ""}${esc(ev.text || (ev.type && ev.type.text) || "")}</div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="events-box">
        <h4>Diễn biến chính (Bàn thắng &amp; Thẻ phạt)</h4>
        ${itemsHtml}
      </div>
    `;
  }

  function renderLineupTab(m) {
    const entry = state.summaryCache.get(String(m.id));
    const toolbar = `
      <div class="lineup-toolbar">
        <div style="font-size:12.5px;color:var(--ink-secondary)">
          Đội hình xuất phát được cập nhật trực tiếp trước giờ bóng lăn ~45–60 phút
        </div>
        <button type="button" class="live-refresh-btn" id="reload-lineup-btn" ${entry && entry.loading ? "disabled" : ""}>
          <span>${entry && entry.loading ? "Đang tải..." : "Tải lại đội hình & Live"}</span>
        </button>
      </div>
    `;

    if (!entry || (entry.loading && !entry.data)) {
      return `${toolbar}<div class="empty-state" style="padding:36px 16px"><p>Đang tải đội hình xuất phát &amp; diễn biến trực tiếp từ ESPN...</p></div>`;
    }

    if (entry.error && !entry.data) {
      return `${toolbar}<div class="empty-state" style="padding:32px 16px"><h3>Chưa tải được dữ liệu trận đấu</h3><p>${esc(entry.error)}</p></div>`;
    }

    const d = entry.data || {};
    const rosters = d.rosters || [];
    const hasLineups = rosters.some((r) => (r.roster || []).length > 0);
    const eventsHtml = renderKeyEvents(d);
    const statsHtml = renderBoxscoreStats(d, m);

    let lineupHtml = "";
    if (hasLineups) {
      const homeR = rosters.find((r) => r.homeAway === "home") || rosters[0];
      const awayR = rosters.find((r) => r.homeAway === "away") || rosters[1];
      lineupHtml = `
        ${renderTacticalPitch(homeR, awayR, m)}
        <div class="lineup-grid">
          ${homeR ? renderTeamBenchCard(homeR, m.home_name) : ""}
          ${awayR ? renderTeamBenchCard(awayR, m.away_name) : ""}
        </div>
      `;
    } else {
      let countdownMsg = "Đội hình xuất phát chính thức chưa được công bố.";
      if (m.ts_ms && m.state === "pre") {
        const minsLeft = Math.round((m.ts_ms - Date.now()) / 60000);
        if (minsLeft > 60) {
          const hrs = Math.floor(minsLeft / 60);
          const mins = minsLeft % 60;
          countdownMsg = `Còn khoảng <strong>${hrs} giờ ${mins} phút</strong> nữa bóng lăn. Đội hình xuất phát thường được công bố trước trận ~45–60 phút.`;
        } else if (minsLeft > 0) {
          countdownMsg = `Còn <strong>${minsLeft} phút</strong> nữa bóng lăn — bấm "Tải lại đội hình & Live" để kiểm tra danh sách đá chính vừa công bố.`;
        }
      }
      lineupHtml = `
        <div class="empty-state" style="padding:32px 16px;margin-bottom:16px">
          <h3>Chưa có đội hình xuất phát</h3>
          <p>${countdownMsg}</p>
        </div>
      `;
    }

    return `${toolbar}${eventsHtml}${statsHtml}${lineupHtml}`;
  }

  /* ================== H2H, LAST 10 & COMPARE TABS ================== */

  function renderH2HTab(m) {
    const h2h = m.h2h || { summary: { total: 0 }, same_venue_summary: { total: 0 }, matches: [] };
    const allMatches = h2h.matches || [];
    const list = state.h2hSameVenue ? allMatches.filter((x) => x.same_venue) : allMatches;
    const sum = state.h2hSameVenue ? h2h.same_venue_summary : h2h.summary;

    const filterBar = `
      <div class="section-bar">
        <div style="font-size:13px;color:var(--ink-secondary)">
          Lịch sử đối đầu tại các giải VĐQG Châu Âu <strong>từ năm ${esc(sum.since_year || "2005")} đến nay</strong>
        </div>
        <div class="seg-mini">
          <button type="button" class="${!state.h2hSameVenue ? "active" : ""}" data-h2h-venue="all">Tất cả (${allMatches.length})</button>
          <button type="button" class="${state.h2hSameVenue ? "active" : ""}" data-h2h-venue="same">Cùng sân (${h2h.same_venue_summary.total})</button>
        </div>
      </div>
    `;

    if (!list.length) {
      return `
        ${filterBar}
        <div class="empty-state" style="padding:32px 16px">
          <h3>Chưa có dữ liệu đối đầu từ năm 2005</h3>
          <p>Hai đội chưa từng gặp nhau trong 19 giải VĐQG Châu Âu thuộc kho dữ liệu (2005–2026) ${
            state.h2hSameVenue ? "ở cùng vị thế sân nhà/sân khách này" : "hoặc thi đấu khác giải/khác quốc gia"
          }.</p>
        </div>
      `;
    }

    const kpis = `
      <div class="kpi-grid">
        <div class="kpi-box">
          <div class="kpi-label">Kết quả (${sum.total} trận)</div>
          <div class="kpi-value">${sum.home_wins}T - ${sum.draws}H - ${sum.away_wins}B</div>
          <div class="kpi-sub">${esc(m.home_short)} ${sum.home_win_pct}% · Hòa ${sum.draw_pct}% · ${esc(m.away_short)} ${sum.away_win_pct}%</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Kèo Châu Á (${esc(m.home_short)})</div>
          <div class="kpi-value text-win">${sum.ah_total ? `${sum.ah_home_win_pct}%` : "—"}</div>
          <div class="kpi-sub">Ăn ${sum.ah_home_wins} · Hòa ${sum.ah_pushes} · Thua ${sum.ah_away_wins} (${sum.ah_total} trận)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Cửa trên thắng kèo</div>
          <div class="kpi-value">${sum.fav_total ? `${sum.fav_win_pct}%` : "—"}</div>
          <div class="kpi-sub">1X2: ${sum.fav_won}/${sum.fav_total} · Châu Á: ${sum.ah_upper_wins}/${sum.ah_upper_total} (${sum.ah_upper_win_pct}%)</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Bàn thắng &amp; Tài/Xỉu</div>
          <div class="kpi-value">${sum.avg_goals} <span style="font-size:12px;font-weight:600;color:var(--ink-muted)">bàn/trận</span></div>
          <div class="kpi-sub">Tài 2.5: ${sum.over25_count}/${sum.total} (${sum.over25_pct}%) · BTTS: ${sum.btts_pct}%</div>
        </div>
      </div>

      <div class="h2h-split-bar" title="${esc(m.home_short)} ${sum.home_win_pct}% · Hòa ${sum.draw_pct}% · ${esc(m.away_short)} ${sum.away_win_pct}%">
        <div class="prob-seg-h" style="width:${sum.home_win_pct}%"></div>
        <div class="prob-seg-d" style="width:${sum.draw_pct}%"></div>
        <div class="prob-seg-a" style="width:${sum.away_win_pct}%"></div>
      </div>
    `;

    const rowsHtml = list
      .map((item) => {
        const htStr = item.hthg !== null && item.htag !== null ? ` <span class="ht-sub">(${item.hthg}-${item.htag})</span>` : "";
        const hasAh = item.ah_line !== null && item.ah_line !== undefined;
        const ahInfo = hasAh
          ? `<div class="mono" style="font-weight:700">${fmtAhLine(item.ah_line)}</div>
             <div class="mono ah-sub-odds">${fmtOdd(item.ah_h)}/${fmtOdd(item.ah_a)}</div>`
          : `<span style="color:var(--ink-muted)">—</span>`;

        const winnerSide = item.ftr;
        const shortDate = item.date && item.date.length >= 10 ? `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}/${item.date.slice(2, 4)}` : item.date;
        return `
          <tr>
            <td class="mono hide-sm" style="white-space:nowrap">
              <div>${fmtDateVN(item.date)}</div>
              <div style="font-size:11px;color:var(--ink-muted)">${esc(item.season)} · ${esc(item.league)}</div>
            </td>
            <td class="td-match-cell">
              <div class="td-match-teams">
                <span class="${winnerSide === "H" ? "fw-700" : ""}">${esc(item.home)}</span>
                <span class="vs-muted"> - </span>
                <span class="${winnerSide === "A" ? "fw-700" : ""}">${esc(item.away)}</span>
              </div>
              <div class="show-sm td-sub-meta mono">${esc(shortDate)} · ${esc(item.div || item.league)}</div>
            </td>
            <td class="cell-center mono td-score-cell" style="white-space:nowrap">
              <strong>${item.fthg}-${item.ftag}</strong>${htStr}
            </td>
            <td class="cell-center td-1x2-cell" style="white-space:nowrap">
              <span class="odd-pill ${winnerSide === "H" ? "hit" : ""}">${fmtOdd(item.odd_h)}</span>
              <span class="odd-pill ${winnerSide === "D" ? "hit" : ""}">${fmtOdd(item.odd_d)}</span>
              <span class="odd-pill ${winnerSide === "A" ? "hit" : ""}">${fmtOdd(item.odd_a)}</span>
            </td>
            <td class="cell-center td-ah-cell" style="white-space:nowrap">
              ${ahInfo}
              <div class="show-sm" style="margin-top:2px">${renderH2HAhOutcome(item.ah_home_res)}</div>
            </td>
            <td class="cell-center hide-sm">${renderH2HAhOutcome(item.ah_home_res)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      ${filterBar}
      ${kpis}
      <div class="table-wrap">
        <table class="data-table data-table-compact">
          <thead>
            <tr>
              <th class="hide-sm">Ngày / Giải</th>
              <th>Trận đấu</th>
              <th class="cell-center">Tỉ số</th>
              <th class="cell-center">1-X-2</th>
              <th class="cell-center">Kèo Á</th>
              <th class="cell-center hide-sm">KQ Kèo Á</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderLast10Tab(teamName, last10) {
    const sum = (last10 && last10.summary) || { played: 0 };
    const list = (last10 && last10.matches) || [];

    if (!list.length) {
      return `
        <div class="empty-state" style="padding:32px 16px">
          <h3>Chưa có dữ liệu 10 trận gần nhất cho ${esc(teamName)}</h3>
          <p>Đội bóng này hiện không thuộc 19 giải VĐQG Châu Âu trong kho dữ liệu lịch sử.</p>
        </div>
      `;
    }

    const profit1x2Class = sum.bet_profit > 0 ? "text-win" : sum.bet_profit < 0 ? "text-loss" : "";
    const profitAhClass = sum.ah_profit > 0 ? "text-win" : sum.ah_profit < 0 ? "text-loss" : "";

    const formBadges = (sum.form || [])
      .map((r) => `<span class="dot-res res-${r}" title="${resWordVN(r)}">${resLetterVN(r)}</span>`)
      .join("");

    const ahFormBadges = (sum.ah_form || [])
      .map((r) => `<span class="dot-res res-${r}" title="${ahWordVN(r)}">${ahDotLetter(r)}</span>`)
      .join("");

    const kpis = `
      <div class="kpi-grid">
        <div class="kpi-box">
          <div class="kpi-label">Phong độ ${sum.played} trận</div>
          <div class="kpi-value">${sum.wins}T - ${sum.draws}H - ${sum.losses}B <span style="font-size:12px;font-weight:600;color:var(--win)">(${sum.win_pct}%)</span></div>
          <div class="form-strip-lg">${formBadges}</div>
          <div class="kpi-sub">Bất bại ${sum.unbeaten_pct}% · Bàn ${sum.gf}-${sum.ga} (${sum.gd >= 0 ? "+" : ""}${sum.gd})</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Kèo Châu Á (${sum.ah_played} trận)</div>
          <div class="kpi-value ${profitAhClass}">${sum.ah_played ? `${sum.ah_win_pct}%` : "—"} <span style="font-size:12px;font-weight:700">(${fmtSigned(sum.ah_profit, "u")})</span></div>
          <div class="form-strip-lg">${ahFormBadges}</div>
          <div class="kpi-sub">Ăn ${sum.ah_win_count} (${sum.ah_w} đủ/${sum.ah_hw} ½) · Hòa ${sum.ah_p} · Thua ${sum.ah_loss_count} · ROI ${fmtSigned(sum.ah_roi_pct, "%")}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Cược Châu Âu 1X2</div>
          <div class="kpi-value ${profit1x2Class}">${fmtSigned(sum.bet_profit, "u")}</div>
          <div class="kpi-sub">Thắng ${sum.bet_won}/${sum.bet_total} kèo · ROI ${fmtSigned(sum.bet_roi_pct, "%")} · Odd TB ${fmtOdd(sum.avg_odd)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">Khi là Cửa trên / Dưới</div>
          <div class="kpi-value">${sum.fav_played ? `${sum.fav_won}/${sum.fav_played}` : "—"} <span style="font-size:12px;font-weight:600;color:var(--ink-muted)">(${sum.fav_win_pct}%)</span></div>
          <div class="kpi-sub">Cửa dưới: thắng ${sum.dog_won}/${sum.dog_played} · Bất bại ${sum.dog_unbeaten}/${sum.dog_played}</div>
        </div>
      </div>
    `;

    const rowsHtml = list
      .map((item) => {
        const venueHtml = item.is_home
          ? `<span class="venue-tag home"><span class="hide-sm">S.Nhà</span><span class="show-sm">N</span></span>`
          : `<span class="venue-tag"><span class="hide-sm">Khách</span><span class="show-sm">K</span></span>`;
        const roleTag =
          item.role === "fav"
            ? `<span class="role-tag role-fav">Trên</span>`
            : item.role === "dog"
            ? `<span class="role-tag role-dog">Dưới</span>`
            : "";

        let bet1x2Cell = `<span class="badge-bet neutral">—</span>`;
        if (item.team_odd) {
          if (item.bet_won) {
            bet1x2Cell = `<span class="badge-bet won">✓ ${fmtSigned(item.bet_profit, "u")}</span>`;
          } else {
            bet1x2Cell = `<span class="badge-bet lost">✕ -1.00u</span>`;
          }
        }

        const hasAh = item.team_ah !== null && item.team_ah !== undefined;
        const ahLineCell = hasAh
          ? `<div class="mono" style="font-weight:700">${fmtAhLine(item.team_ah)} <span class="ah-sub-odds">@${fmtOdd(item.team_ah_odd)}</span></div>`
          : `<span style="color:var(--ink-muted)">—</span>`;

        const shortDate = item.date && item.date.length >= 10 ? `${item.date.slice(8, 10)}/${item.date.slice(5, 7)}/${item.date.slice(2, 4)}` : item.date;

        return `
          <tr>
            <td class="mono hide-sm" style="white-space:nowrap">
              <div>${fmtDateVN(item.date)}</div>
              <div style="font-size:11px;color:var(--ink-muted)">${esc(item.league)}</div>
            </td>
            <td class="td-match-cell">
              <div class="td-match-teams">${venueHtml}<strong>${esc(item.opponent)}</strong></div>
              <div class="show-sm td-sub-meta mono">${esc(shortDate)} · ${esc(item.div || item.league)}</div>
            </td>
            <td class="cell-center td-score-cell" style="white-space:nowrap">
              <span class="dot-res res-${item.result}" style="display:inline-grid;margin-right:3px">${resLetterVN(item.result)}</span>
              <span class="mono"><strong>${item.gf}-${item.ga}</strong></span>
            </td>
            <td class="cell-center td-1x2-cell" style="white-space:nowrap">
              <div><span class="mono" style="font-weight:700">${fmtOdd(item.team_odd)}</span>${roleTag}</div>
              <div style="margin-top:2px">${bet1x2Cell}</div>
            </td>
            <td class="cell-center td-ah-cell" style="white-space:nowrap">
              ${ahLineCell}
              <div class="show-sm" style="margin-top:2px">${renderAhBadge(item.ah_result, item.ah_profit)}</div>
            </td>
            <td class="cell-center hide-sm">${renderAhBadge(item.ah_result, item.ah_profit)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      ${kpis}
      <div class="table-wrap">
        <table class="data-table data-table-compact">
          <thead>
            <tr>
              <th class="hide-sm">Ngày / Giải</th>
              <th>Đối thủ</th>
              <th class="cell-center">Tỉ số</th>
              <th class="cell-center">1X2</th>
              <th class="cell-center">Kèo Á</th>
              <th class="cell-center hide-sm">KQ Kèo Á</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderCompareTab(m) {
    const hs = (m.home_last10 && m.home_last10.summary) || {};
    const as = (m.away_last10 && m.away_last10.summary) || {};

    const rows = [
      ["Thành tích 10 trận", `${hs.wins || 0}T - ${hs.draws || 0}H - ${hs.losses || 0}B`, `${as.wins || 0}T - ${as.draws || 0}H - ${as.losses || 0}B`],
      ["Tỉ lệ thắng trận", `${hs.win_pct || 0}%`, `${as.win_pct || 0}%`],
      ["Tỉ lệ bất bại (T+H)", `${hs.unbeaten_pct || 0}%`, `${as.unbeaten_pct || 0}%`],
      ["Bàn thắng / Bàn thua", `${hs.gf || 0} / ${hs.ga || 0}`, `${as.gf || 0} / ${as.ga || 0}`],
      ["Kèo Châu Á (Ăn-Hòa-Thua)", `${hs.ah_win_count || 0} - ${hs.ah_p || 0} - ${hs.ah_loss_count || 0}`, `${as.ah_win_count || 0} - ${as.ah_p || 0} - ${as.ah_loss_count || 0}`],
      ["Tỉ lệ thắng kèo Châu Á", `${hs.ah_win_pct || 0}%`, `${as.ah_win_pct || 0}%`],
      ["Lãi/Lỗ kèo Châu Á (ROI)", `${fmtSigned(hs.ah_profit || 0, "u")} (${fmtSigned(hs.ah_roi_pct || 0, "%")})`, `${fmtSigned(as.ah_profit || 0, "u")} (${fmtSigned(as.ah_roi_pct || 0, "%")})`],
      ["Lãi/Lỗ kèo Châu Âu 1X2", `${fmtSigned(hs.bet_profit || 0, "u")} (${fmtSigned(hs.bet_roi_pct || 0, "%")})`, `${fmtSigned(as.bet_profit || 0, "u")} (${fmtSigned(as.bet_roi_pct || 0, "%")})`],
      ["Thắng khi là Cửa trên", `${hs.fav_won || 0}/${hs.fav_played || 0} (${hs.fav_win_pct || 0}%)`, `${as.fav_won || 0}/${as.fav_played || 0} (${as.fav_win_pct || 0}%)`],
      ["Trận Tài 2.5 bàn", `${hs.over25_count || 0}/${hs.played || 0}`, `${as.over25_count || 0}/${as.played || 0}`],
      ["Cả 2 đội ghi bàn (BTTS)", `${hs.btts_count || 0}/${hs.played || 0}`, `${as.btts_count || 0}/${as.played || 0}`],
    ];

    return `
      <div style="display:grid;grid-template-columns:1fr 160px 1fr;padding:0 14px 10px;font-weight:700;font-size:13.5px">
        <div style="text-align:right;color:var(--brand)">${esc(m.home_short)} (Nhà)</div>
        <div style="text-align:center;color:var(--ink-muted)">Chỉ số 10 trận</div>
        <div style="text-align:left">${esc(m.away_short)} (Khách)</div>
      </div>
      <div class="compare-grid">
        ${rows
          .map(
            ([label, lv, rv]) => `
          <div class="compare-row">
            <div class="compare-val left">${esc(lv)}</div>
            <div class="compare-label">${esc(label)}</div>
            <div class="compare-val right">${esc(rv)}</div>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  function findLast10ByTeamName(teamName) {
    const days = (state.data && state.data.days) || [];
    const target = (teamName || "").toLowerCase();
    for (const d of days) {
      for (const m of d.matches || []) {
        if ((m.home_name || "").toLowerCase() === target || (m.home_short || "").toLowerCase() === target) {
          if (m.home_last10 && m.home_last10.matches && m.home_last10.matches.length) return m.home_last10;
        }
        if ((m.away_name || "").toLowerCase() === target || (m.away_short || "").toLowerCase() === target) {
          if (m.away_last10 && m.away_last10.matches && m.away_last10.matches.length) return m.away_last10;
        }
      }
    }
    return null;
  }

  function buildTeamCtxFromMatch(m, side, prevMatch, prevIsResult) {
    const isHome = side === "home";
    const name = isHome ? m.home_name : m.away_name;
    return {
      id: (isHome ? m.home_id : m.away_id) || "",
      name,
      shortName: isHome ? m.home_short : m.away_short,
      logo: isHome ? m.home_logo : m.away_logo,
      leagueSlug: m.league_slug,
      leagueName: m.league_name,
      country: m.country || "",
      flag: m.flag || "",
      dateUtc: m.date_utc || "",
      last10: (isHome ? m.home_last10 : m.away_last10) || findLast10ByTeamName(name),
      prevMatch: prevMatch || null,
      prevIsResult: Boolean(prevIsResult),
    };
  }

  function parseScheduleEvents(events, teamId, isUpcoming) {
    const out = [];
    for (const ev of events || []) {
      const comp = (ev.competitions || [])[0];
      if (!comp) continue;
      const stType = (comp.status && comp.status.type) || {};
      const evState = stType.state || "pre";
      if (isUpcoming && evState === "post") continue;
      if (!isUpcoming && evState !== "post") continue;

      const comps = comp.competitors || [];
      const me = comps.find((c) => c.team && String(c.team.id) === String(teamId));
      const opp = comps.find((c) => c.team && String(c.team.id) !== String(teamId)) || comps[0];
      if (!opp || !opp.team) continue;

      const isHome = me ? me.homeAway === "home" : true;
      const dtUtc = ev.date ? new Date(ev.date) : null;
      let dateVn = "—";
      let timeVn = "—";
      let tsMs = 0;
      if (dtUtc && !Number.isNaN(dtUtc.getTime())) {
        tsMs = dtUtc.getTime();
        const vnDt = new Date(tsMs + 7 * 3600 * 1000);
        const dd = String(vnDt.getUTCDate()).padStart(2, "0");
        const mm = String(vnDt.getUTCMonth() + 1).padStart(2, "0");
        const yy = String(vnDt.getUTCFullYear()).slice(2);
        const hh = String(vnDt.getUTCHours()).padStart(2, "0");
        const mi = String(vnDt.getUTCMinutes()).padStart(2, "0");
        dateVn = `${dd}/${mm}/${yy}`;
        timeVn = `${hh}:${mi}`;
      }

      const myScore = me && me.score ? Number(me.score.displayValue ?? me.score.value ?? me.score) : null;
      const oppScore = opp.score ? Number(opp.score.displayValue ?? opp.score.value ?? opp.score) : null;
      let res = null;
      if (!isUpcoming && Number.isFinite(myScore) && Number.isFinite(oppScore)) {
        res = myScore > oppScore ? "W" : myScore < oppScore ? "L" : "D";
      }

      const lgObj = ev.league || {};
      out.push({
        id: String(ev.id || ""),
        tsMs,
        dateVn,
        timeVn,
        isHome,
        oppId: String(opp.team.id || ""),
        oppName: opp.team.displayName || opp.team.shortDisplayName || "Đối thủ",
        oppShort: opp.team.shortDisplayName || opp.team.displayName || "Đối thủ",
        oppLogo: opp.team.logo || (opp.team.logos && opp.team.logos[0] && opp.team.logos[0].href) || "",
        leagueName: lgObj.shortName || lgObj.name || "",
        leagueSlug: lgObj.slug || "",
        myScore: Number.isFinite(myScore) ? myScore : null,
        oppScore: Number.isFinite(oppScore) ? oppScore : null,
        result: res,
        statusDetail: stType.shortDetail || "",
      });
    }
    if (isUpcoming) {
      out.sort((a, b) => a.tsMs - b.tsMs);
    } else {
      out.sort((a, b) => b.tsMs - a.tsMs);
    }
    return out;
  }

  async function resolveMissingTeamId(ctx) {
    if (ctx.id) return ctx.id;
    // Try summaryCache first, then scoreboard for that date
    const dateYmd = (ctx.dateUtc || "").replace(/-/g, "");
    if (!ctx.leagueSlug || !dateYmd) return "";
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${ctx.leagueSlug}/scoreboard?dates=${dateYmd}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return "";
      const json = await res.json();
      const target = (ctx.name || "").toLowerCase();
      for (const ev of json.events || []) {
        const comp = (ev.competitions || [])[0];
        for (const c of (comp && comp.competitors) || []) {
          const t = c.team || {};
          if ((t.displayName || "").toLowerCase() === target || (t.shortDisplayName || "").toLowerCase() === target) {
            return String(t.id || "");
          }
        }
      }
    } catch (_) {}
    return "";
  }

  async function fetchWikidataClubInfo(teamName) {
    const key = (teamName || "").trim().toLowerCase();
    if (!key) return;
    const cached = state.clubMetaCache.get(key);
    if (cached && (cached.loading || cached.fetched)) return;

    state.clubMetaCache.set(key, { loading: true, fetched: false });
    try {
      const sUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(teamName)}&language=en&limit=5&format=json&origin=*`;
      const sRes = await fetch(sUrl);
      if (!sRes.ok) throw new Error("wd search err");
      const sJson = await sRes.json();
      const qids = (sJson.search || []).map((x) => x.id).filter(Boolean);
      if (!qids.length) {
        state.clubMetaCache.set(key, { loading: false, fetched: true });
        return;
      }
      const vals = qids.map((q) => `wd:${q}`).join(" ");
      const sparql = `
        SELECT ?clubLabel ?managerLabel ?chairLabel ?venueLabel ?cityLabel ?capacity WHERE {
          VALUES ?club { ${vals} }
          ?club wdt:P31/wdt:P279* wd:Q476028 .
          OPTIONAL { ?club wdt:P286 ?manager . }
          OPTIONAL { ?club wdt:P488 ?chair . }
          OPTIONAL { ?club wdt:P115 ?venue . OPTIONAL { ?venue wdt:P1083 ?capacity . } }
          OPTIONAL { ?club wdt:P159 ?city . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "vi,en". }
        } LIMIT 1
      `;
      const spUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
      const spRes = await fetch(spUrl);
      if (!spRes.ok) throw new Error("wd sparql err");
      const spJson = await spRes.json();
      const row = (spJson.results && spJson.results.bindings && spJson.results.bindings[0]) || null;
      if (row) {
        const capNum = row.capacity ? Number(row.capacity.value) : null;
        state.clubMetaCache.set(key, {
          loading: false,
          fetched: true,
          manager: row.managerLabel ? row.managerLabel.value : "",
          chair: row.chairLabel ? row.chairLabel.value : "",
          venue: row.venueLabel ? row.venueLabel.value : "",
          capacity: capNum && Number.isFinite(capNum) ? capNum.toLocaleString("vi-VN") : "",
          city: row.cityLabel ? row.cityLabel.value : "",
        });
      } else {
        state.clubMetaCache.set(key, { loading: false, fetched: true });
      }
    } catch (_) {
      state.clubMetaCache.set(key, { loading: false, fetched: true });
    }
    if (state.teamView && state.teamView.name.toLowerCase() === key) {
      renderDrawerContent();
    }
  }

  async function fetchTeamSchedule(ctx, force = false) {
    // Trigger Wikidata club facts lookup in parallel
    fetchWikidataClubInfo(ctx.name);

    const tid = await resolveMissingTeamId(ctx);
    ctx.id = tid;
    if (!tid) {
      state.teamCache.set(`name:${ctx.name}`, { loading: false, error: "Không tìm thấy mã đội bóng trên ESPN.", info: null, upcoming: [], finished: [], roster: [], fetchedAt: Date.now() });
      if (state.teamView && state.teamView.name === ctx.name) renderDrawerContent();
      return;
    }

    const cacheKey = `${ctx.leagueSlug}:${tid}`;
    const cached = state.teamCache.get(cacheKey);
    if (!force && cached && !cached.loading && cached.info && Date.now() - cached.fetchedAt < 120000) {
      return;
    }
    state.teamCache.set(cacheKey, { loading: true, error: null, info: cached ? cached.info : null, upcoming: [], finished: [], roster: [], fetchedAt: Date.now() });
    if (state.teamView && state.teamView.id === tid) renderDrawerContent();

    try {
      const base = `https://site.api.espn.com/apis/site/v2/sports/soccer/${ctx.leagueSlug}/teams/${encodeURIComponent(tid)}`;
      const extraSlugs = new Set(["uefa.champions", "uefa.europa", "uefa.europa.conf", "uefa.super_cup"]);
      const countryPrefix = String(ctx.leagueSlug || "").split(".")[0];
      const domesticCupMap = {
        eng: ["eng.1", "eng.fa", "eng.league_cup", "eng.charity"],
        esp: ["esp.1", "esp.copa_del_rey", "esp.super_cup"],
        ger: ["ger.1", "ger.dfb_pokal", "ger.super_cup"],
        ita: ["ita.1", "ita.coppa_italia", "ita.super_cup"],
        fra: ["fra.1", "fra.coupe_de_france", "fra.super_cup"],
        ned: ["ned.1", "ned.cup"],
        sco: ["sco.1", "sco.cis"],
      };
      if (domesticCupMap[countryPrefix]) {
        for (const s of domesticCupMap[countryPrefix]) extraSlugs.add(s);
      }
      extraSlugs.delete(ctx.leagueSlug);
      const cupSlugs = Array.from(extraSlugs);

      const mainPromises = [
        fetch(`${base}/schedule`, { cache: "no-store" }),
        fetch(`${base}/schedule?fixture=true`, { cache: "no-store" }),
        fetch(`${base}/roster`, { cache: "no-store" }),
      ];
      const cupPromises = cupSlugs.flatMap((slug) => {
        const cBase = `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/teams/${encodeURIComponent(tid)}`;
        return [
          fetch(`${cBase}/schedule`, { cache: "no-store" }).catch(() => null),
          fetch(`${cBase}/schedule?fixture=true`, { cache: "no-store" }).catch(() => null),
        ];
      });

      const [mainResults, cupResults] = await Promise.all([
        Promise.all(mainPromises),
        Promise.all(cupPromises),
      ]);
      const [pastRes, fixRes, rosRes] = mainResults;
      if (!pastRes.ok && !fixRes.ok) throw new Error(`HTTP ${pastRes.status}`);
      const pastJson = pastRes.ok ? await pastRes.json() : {};
      const fixJson = fixRes.ok ? await fixRes.json() : {};
      const rosJson = rosRes.ok ? await rosRes.json() : {};
      const teamInfo = pastJson.team || fixJson.team || rosJson.team || {};

      const finishedMap = new Map();
      const upcomingMap = new Map();
      const addEvents = (evs, isUp) => {
        for (const item of parseScheduleEvents(evs, tid, isUp)) {
          if (!item.id) continue;
          const targetMap = isUp ? upcomingMap : finishedMap;
          if (!targetMap.has(item.id)) targetMap.set(item.id, item);
        }
      };

      addEvents(pastJson.events || [], false);
      addEvents(fixJson.events || [], true);

      const cupJsons = await Promise.all(
        cupResults.map((r) => (r && r.ok ? r.json().catch(() => null) : null))
      );
      for (let i = 0; i < cupJsons.length; i++) {
        const cj = cupJsons[i];
        if (!cj || !cj.events) continue;
        const isUp = i % 2 === 1;
        addEvents(cj.events, isUp);
      }

      const finished = Array.from(finishedMap.values()).sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0));
      const upcoming = Array.from(upcomingMap.values()).sort((a, b) => (a.tsMs || 0) - (b.tsMs || 0));
      const roster = rosJson.athletes || [];

      state.teamCache.set(cacheKey, {
        loading: false,
        error: null,
        info: teamInfo,
        upcoming,
        finished,
        roster,
        fetchedAt: Date.now(),
      });
    } catch (err) {
      state.teamCache.set(cacheKey, {
        loading: false,
        error: err.message,
        info: null,
        upcoming: [],
        finished: [],
        roster: [],
        fetchedAt: Date.now(),
      });
    }

    if (state.teamView && state.teamView.id === tid) {
      renderDrawerContent();
    }
  }

  function openTeamProfile(ctx) {
    state.teamView = ctx;
    state.teamTab = "upcoming";
    renderDrawerContent();
    els.drawerBackdrop.classList.add("open");
    els.drawer.classList.add("open");
    document.body.style.overflow = "hidden";
    fetchTeamSchedule(ctx, false);
  }

  function renderTeamRosterTab(athletes) {
    if (!athletes || !athletes.length) {
      return `<div class="empty-state" style="padding:28px 16px"><p>Chưa có danh sách cầu thủ cho đội bóng này.</p></div>`;
    }
    const groups = {
      TM: { label: "Thủ môn", list: [] },
      HV: { label: "Hậu vệ", list: [] },
      TV: { label: "Tiền vệ", list: [] },
      TĐ: { label: "Tiền đạo", list: [] },
    };
    for (const a of athletes) {
      const abbr = (a.position && a.position.abbreviation) || "";
      const p = posVN(abbr);
      if (groups[p]) groups[p].list.push(a);
      else groups.TV.list.push(a);
    }

    return Object.values(groups)
      .filter((g) => g.list.length > 0)
      .map((g) => {
        g.list.sort((a, b) => (Number(a.jersey) || 999) - (Number(b.jersey) || 999));
        const rows = g.list
          .map((a) => {
            const flagUrl = (a.flag && a.flag.href) || "";
            const country = a.citizenship || "";
            const ageStr = a.age ? `${a.age}t` : "";
            return `
              <div class="roster-player-row">
                <div class="player-left">
                  <span class="jersey-num">${esc(a.jersey || "—")}</span>
                  <span class="player-name">${esc(a.displayName || a.fullName || "Cầu thủ")}</span>
                  ${ageStr ? `<span class="pos-tag">${esc(ageStr)}</span>` : ""}
                </div>
                <span class="roster-country">
                  ${flagUrl ? `<img src="${esc(flagUrl)}" alt="${esc(country)}" loading="lazy" />` : ""}
                  <span>${esc(country)}</span>
                </span>
              </div>
            `;
          })
          .join("");
        return `
          <div class="roster-group">
            <div class="roster-group-head">${esc(g.label)} (${g.list.length})</div>
            ${rows}
          </div>
        `;
      })
      .join("");
  }

  function renderTeamScheduleRows(items, isUpcoming) {
    if (!items.length) {
      return `<div class="empty-state" style="padding:28px 16px"><p>${isUpcoming ? "Chưa có lịch thi đấu sắp tới." : "Chưa có dữ liệu trận đã đá trong mùa này."}</p></div>`;
    }
    const rowsHtml = items
      .map((it) => {
        const venueHtml = it.isHome
          ? `<span class="venue-tag home"><span class="hide-sm">S.Nhà</span><span class="show-sm">N</span></span>`
          : `<span class="venue-tag"><span class="hide-sm">Khách</span><span class="show-sm">K</span></span>`;
        const scoreCell = isUpcoming
          ? `<span class="mono" style="font-weight:700;color:var(--brand)">${esc(it.timeVn)}</span>`
          : `<span class="dot-res res-${it.result || "D"}" style="display:inline-grid;margin-right:4px">${resLetterVN(it.result)}</span><strong class="mono">${it.myScore !== null ? `${it.myScore}-${it.oppScore}` : "—"}</strong>`;

        return `
          <tr>
            <td class="mono" style="white-space:nowrap;width:74px">
              <div>${esc(it.dateVn)}</div>
              <div style="font-size:10px;color:var(--ink-muted)">${esc(it.leagueName || "")}</div>
            </td>
            <td>
              ${venueHtml}
              <button type="button" class="sched-opp-btn" data-opp-id="${esc(it.oppId)}" data-opp-name="${esc(it.oppName)}" data-opp-short="${esc(it.oppShort)}" data-opp-logo="${esc(it.oppLogo)}" data-opp-league="${esc(it.leagueSlug || "")}">${esc(it.oppName)}</button>
            </td>
            <td class="cell-center" style="white-space:nowrap;width:72px">${scoreCell}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Ngày / Giải</th>
              <th>Đối thủ</th>
              <th class="cell-center">${isUpcoming ? "Giờ (VN)" : "Tỉ số"}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderTeamProfileDrawer(ctx) {
    els.drawerLeague.innerHTML = `<span>${esc(ctx.flag || "⚽")}</span><span>Hồ sơ Đội bóng</span>${ctx.leagueName ? `<span style="color:var(--ink-muted)">· ${esc(ctx.leagueName)}</span>` : ""}`;

    const cacheKey = ctx.id ? `${ctx.leagueSlug}:${ctx.id}` : `name:${ctx.name}`;
    const entry = state.teamCache.get(cacheKey);
    const info = (entry && entry.info) || {};
    const displayName = info.displayName || ctx.name;
    const logo = info.logo || ctx.logo;
    const standing = info.standingSummary || "";
    const record = info.recordSummary || "";
    const season = info.seasonSummary || "";

    const upcoming = (entry && entry.upcoming) || [];
    const finished = (entry && entry.finished) || [];
    const roster = (entry && entry.roster) || [];
    const last10Sum = (ctx.last10 && ctx.last10.summary) || null;
    const clubMeta = state.clubMetaCache.get((ctx.name || "").trim().toLowerCase()) || {};

    const backBar = `
      <div class="team-back-bar">
        ${
          ctx.prevMatch
            ? `<button type="button" class="team-back-btn" id="team-back-btn">← Quay lại trận đấu</button>`
            : `<span></span>`
        }
        <button type="button" class="live-refresh-btn" id="team-reload-btn" ${entry && entry.loading ? "disabled" : ""}>
          <span>${entry && entry.loading ? "Đang tải..." : "Làm mới dữ liệu"}</span>
        </button>
      </div>
    `;

    const hero = `
      <div class="team-profile-hero">
        ${logo ? `<img class="team-profile-logo" src="${esc(logo)}" alt="${esc(displayName)}" />` : ""}
        <div class="team-profile-info">
          <h2 class="team-profile-name" id="drawer-title">${esc(displayName)}</h2>
          <div class="team-profile-meta">
            ${standing ? `<span class="team-profile-badge">🏆 ${esc(standing)}</span>` : ""}
            ${record ? `<span>Thành tích mùa: <strong class="mono">${esc(record)}</strong></span>` : ""}
            ${season ? `<span>Mùa: <strong>${esc(season)}</strong></span>` : ""}
          </div>
          ${
            last10Sum
              ? `<div class="team-profile-meta" style="margin-top:8px">
                  <span>10 trận gần nhất: <strong>${last10Sum.wins}T-${last10Sum.draws}H-${last10Sum.losses}B</strong> (${last10Sum.win_pct}%)</span>
                  <span>Kèo Á: <strong class="${last10Sum.ah_profit >= 0 ? "text-win" : "text-loss"}">${last10Sum.ah_win_pct}% (${fmtSigned(last10Sum.ah_profit, "u")})</strong></span>
                </div>`
              : ""
          }
        </div>
      </div>
    `;

    const venueText = clubMeta.venue ? `${clubMeta.venue}${clubMeta.capacity ? ` (${clubMeta.capacity} chỗ)` : ""}` : clubMeta.loading ? "Đang tải..." : "—";
    const factsGrid = `
      <div class="club-facts-grid">
        <div class="club-fact-box">
          <div class="club-fact-label">Huấn luyện viên</div>
          <div class="club-fact-val">${esc(clubMeta.manager || (clubMeta.loading ? "Đang tải..." : "—"))}</div>
        </div>
        <div class="club-fact-box">
          <div class="club-fact-label">Chủ tịch CLB</div>
          <div class="club-fact-val">${esc(clubMeta.chair || (clubMeta.loading ? "Đang tải..." : "—"))}</div>
        </div>
        <div class="club-fact-box">
          <div class="club-fact-label">Sân vận động</div>
          <div class="club-fact-val">${esc(venueText)}</div>
        </div>
        <div class="club-fact-box">
          <div class="club-fact-label">Thành phố</div>
          <div class="club-fact-val">${esc(clubMeta.city || (clubMeta.loading ? "Đang tải..." : "—"))}</div>
        </div>
      </div>
    `;

    const tabs = `
      <div class="detail-tabs" role="tablist">
        <button type="button" class="detail-tab ${state.teamTab === "upcoming" ? "active" : ""}" data-team-tab="upcoming">
          Lịch sắp tới (${upcoming.length})
        </button>
        <button type="button" class="detail-tab ${state.teamTab === "history" ? "active" : ""}" data-team-tab="history">
          Lịch sử đấu (${finished.length})
        </button>
        <button type="button" class="detail-tab ${state.teamTab === "squad" ? "active" : ""}" data-team-tab="squad">
          Cầu thủ (${roster.length})
        </button>
      </div>
    `;

    let bodyHtml = "";
    if (!entry || (entry.loading && !entry.info)) {
      bodyHtml = `<div class="empty-state" style="padding:36px 16px"><p>Đang tải thông tin, lịch đấu &amp; danh sách cầu thủ của ${esc(displayName)}...</p></div>`;
    } else if (entry.error && !entry.info) {
      bodyHtml = `<div class="empty-state" style="padding:32px 16px"><h3>Chưa tải được dữ liệu đội bóng</h3><p>${esc(entry.error)}</p></div>`;
    } else if (state.teamTab === "upcoming") {
      bodyHtml = renderTeamScheduleRows(upcoming, true);
    } else if (state.teamTab === "squad") {
      bodyHtml = renderTeamRosterTab(roster);
    } else {
      const seasonListHtml = renderTeamScheduleRows(finished, false);
      const last10Html = ctx.last10
        ? `<div style="margin-top:16px"><h4 style="margin:0 0 10px;font-size:13px;color:var(--ink-secondary)">Thống kê 10 trận VĐQG gần nhất (kèm Kèo 1X2 &amp; Kèo Châu Á)</h4>${renderLast10Tab(displayName, ctx.last10)}</div>`
        : "";
      bodyHtml = `${seasonListHtml}${last10Html}`;
    }

    els.drawerBody.innerHTML = `${backBar}${hero}${factsGrid}${tabs}${bodyHtml}`;

    const backBtn = els.drawerBody.querySelector("#team-back-btn");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        state.teamView = null;
        if (ctx.prevMatch) {
          state.selectedMatch = ctx.prevMatch;
          state.selectedIsResult = ctx.prevIsResult;
          renderDrawerContent();
        } else {
          closeDrawer();
        }
      });
    }

    const reloadBtn = els.drawerBody.querySelector("#team-reload-btn");
    if (reloadBtn) {
      reloadBtn.addEventListener("click", () => fetchTeamSchedule(ctx, true));
    }

    els.drawerBody.querySelectorAll("[data-team-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.teamTab = btn.dataset.teamTab;
        renderDrawerContent();
      });
    });

    els.drawerBody.querySelectorAll(".sched-opp-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const oppName = btn.dataset.oppName;
        openTeamProfile({
          id: btn.dataset.oppId || "",
          name: oppName,
          shortName: btn.dataset.oppShort || oppName,
          logo: btn.dataset.oppLogo || "",
          leagueSlug: btn.dataset.oppLeague || ctx.leagueSlug,
          leagueName: ctx.leagueName,
          flag: ctx.flag,
          dateUtc: "",
          last10: findLast10ByTeamName(oppName),
          prevMatch: ctx.prevMatch,
          prevIsResult: ctx.prevIsResult,
        });
      });
    });
  }

  function renderDrawerContent() {
    if (state.teamView) {
      renderTeamProfileDrawer(state.teamView);
      return;
    }

    const m = state.selectedMatch;
    if (!m) return;

    els.drawerLeague.innerHTML = `<span>${esc(m.flag)}</span><span>${esc(m.league_name)}</span><span style="color:var(--ink-muted)">· ${esc(m.country)}</span>`;

    const hasHistoryTabs = !state.selectedIsResult && Boolean(m.h2h);
    const h2hCnt = (m.h2h && m.h2h.summary && m.h2h.summary.total) || 0;
    const h10Cnt = (m.home_last10 && m.home_last10.matches && m.home_last10.matches.length) || 0;
    const a10Cnt = (m.away_last10 && m.away_last10.matches && m.away_last10.matches.length) || 0;

    let tabsHtml = `
      <button type="button" class="detail-tab ${state.detailTab === "lineup" ? "active" : ""}" data-tab="lineup">
        Đội hình &amp; Diễn biến
      </button>
    `;
    if (hasHistoryTabs) {
      tabsHtml += `
        <button type="button" class="detail-tab ${state.detailTab === "h2h" ? "active" : ""}" data-tab="h2h">
          Đối đầu từ 2005 (${h2hCnt})
        </button>
        <button type="button" class="detail-tab ${state.detailTab === "home10" ? "active" : ""}" data-tab="home10">
          10 trận · ${esc(m.home_short)} (${h10Cnt})
        </button>
        <button type="button" class="detail-tab ${state.detailTab === "away10" ? "active" : ""}" data-tab="away10">
          10 trận · ${esc(m.away_short)} (${a10Cnt})
        </button>
        <button type="button" class="detail-tab ${state.detailTab === "compare" ? "active" : ""}" data-tab="compare">
          So sánh 2 đội
        </button>
      `;
    }

    let tabBody = "";
    if (state.detailTab === "lineup" || !hasHistoryTabs) tabBody = renderLineupTab(m);
    else if (state.detailTab === "h2h") tabBody = renderH2HTab(m);
    else if (state.detailTab === "home10") tabBody = renderLast10Tab(m.home_name, m.home_last10);
    else if (state.detailTab === "away10") tabBody = renderLast10Tab(m.away_name, m.away_last10);
    else tabBody = renderCompareTab(m);

    els.drawerBody.innerHTML = `
      ${renderHero(m)}
      <div class="detail-tabs" role="tablist">${tabsHtml}</div>
      <div id="detail-tab-panel">${tabBody}</div>
    `;

    els.drawerBody.querySelectorAll("[data-hero-team]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openTeamProfile(buildTeamCtxFromMatch(m, btn.dataset.heroTeam, m, state.selectedIsResult));
      });
    });

    els.drawerBody.querySelectorAll(".detail-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.detailTab = btn.dataset.tab;
        renderDrawerContent();
        if (state.detailTab === "lineup") {
          fetchMatchSummary(m, false);
        }
      });
    });

    const reloadBtn = els.drawerBody.querySelector("#reload-lineup-btn");
    if (reloadBtn) {
      reloadBtn.addEventListener("click", () => fetchMatchSummary(m, true));
    }

    els.drawerBody.querySelectorAll("[data-h2h-venue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.h2hSameVenue = btn.dataset.h2hVenue === "same";
        renderDrawerContent();
      });
    });
  }

  function renderAll() {
    renderDayTabs();
    renderResultsDateBar();
    renderMetaStrip();
    renderLeaguePills();
    renderMatches();
  }

  function getVnMatchdayIso() {
    const vnMs = Date.now() + 7 * 3600 * 1000;
    const vnDt = new Date(vnMs);
    const vnHour = vnDt.getUTCHours();
    if (vnHour < 6) {
      vnDt.setUTCDate(vnDt.getUTCDate() - 1);
    }
    return vnDt.toISOString().slice(0, 10);
  }

  function alignDayLabelsToTodayVN() {
    const days = (state.data && state.data.days) || [];
    if (!days.length) return;
    const vnToday = getVnMatchdayIso();
    const idx = days.findIndex((d) => d.key === vnToday);
    if (idx > 0) {
      state.activeDayIdx = idx;
      for (let i = 0; i < days.length; i++) {
        if (i === idx) days[i].label = "Hôm nay";
        else if (i === idx - 1) days[i].label = "Hôm qua";
        else if (i === idx + 1) days[i].label = "Ngày mai";
      }
    }
  }

  async function loadData() {
    const isHttp = location.protocol === "http:" || location.protocol === "https:";
    const bust = Date.now();

    if (isHttp) {
      try {
        const res = await fetch(`data/today.json?t=${bust}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        state.data = await res.json();
      } catch (err) {
        if (window.__BDS_DATA__) {
          state.data = window.__BDS_DATA__;
        } else {
          els.matchesRoot.innerHTML = `
            <div class="empty-state">
              <h3>Chưa tải được dữ liệu trận đấu</h3>
              <p>Hãy chạy lệnh <code>python3 scripts/update_bds.py</code> (hoặc <code>/updatebds</code>) để cập nhật dữ liệu mới nhất.</p>
              <p style="font-size:12px;color:var(--ink-muted)">Chi tiết lỗi: ${esc(err.message)}</p>
            </div>
          `;
          return;
        }
      }
    } else if (window.__BDS_DATA__) {
      state.data = window.__BDS_DATA__;
    }

    if (isHttp) {
      try {
        const rres = await fetch(`data/results_10d.json?t=${bust}`, { cache: "no-store" });
        if (rres.ok) state.resultsData = await rres.json();
      } catch (_) {
        state.resultsData = window.__BDS_RESULTS__ || { days: [] };
      }
    } else {
      state.resultsData = window.__BDS_RESULTS__ || { days: [] };
    }

    alignDayLabelsToTodayVN();
    renderAll();
    // Immediately sync live scores & status from ESPN on load, then every 45 seconds
    syncLiveScores(false);
    setInterval(() => {
      if (!document.hidden && state.viewMode === "upcoming") {
        syncLiveScores(false);
      }
    }, 45000);
  }

  function bindGlobalEvents() {
    els.searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderMatches();
    });

    els.sortSelect.addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      renderMatches();
    });

    els.liveRefreshBtn.addEventListener("click", () => syncLiveScores(true));
    els.drawerClose.addEventListener("click", closeDrawer);
    els.drawerBackdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.selectedMatch) closeDrawer();
    });
  }

  initTheme();
  bindGlobalEvents();
  loadData();
})();
