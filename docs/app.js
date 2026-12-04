(function () {
  "use strict";

  const state = {
    data: null,
    activeDayIdx: 0,
    activeLeague: "ALL",
    search: "",
    sortBy: "league",
    selectedMatch: null,
    detailTab: "h2h", // h2h | home10 | away10 | compare
    h2hSameVenue: false,
  };

  const els = {
    subtitleMeta: document.getElementById("subtitle-meta"),
    dayTabs: document.getElementById("day-tabs"),
    metaItems: document.getElementById("meta-items"),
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
    if (v === 0) return "0";
    return v > 0 ? `+${v}` : `${v}`;
  }

  function fmtAhMatchLabel(ahHome) {
    if (typeof ahHome !== "number" || !Number.isFinite(ahHome)) return "—";
    if (ahHome === 0) return "Đồng banh (0)";
    if (ahHome < 0) return `Chủ ${ahHome}`;
    return `Khách -${ahHome}`;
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

  function renderH2HAhOutcome(item) {
    const r = item.ah_home_res;
    if (!r) return `<span class="badge-bet neutral">—</span>`;
    if (r === "W") return `<span class="badge-bet won">Chủ ăn Á</span>`;
    if (r === "HW") return `<span class="badge-bet won">Chủ ăn ½</span>`;
    if (r === "P") return `<span class="badge-bet push">Hòa tiền</span>`;
    if (r === "HL") return `<span class="badge-bet lost">Khách ăn ½</span>`;
    return `<span class="badge-bet lost">Khách ăn Á</span>`;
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
    if (!state.data || !state.data.days || !state.data.days.length) return null;
    return state.data.days[state.activeDayIdx] || state.data.days[0];
  }

  function renderDayTabs() {
    const days = (state.data && state.data.days) || [];
    els.dayTabs.innerHTML = days
      .map((d, idx) => {
        const active = idx === state.activeDayIdx ? "active" : "";
        const shortDate = d.display_date ? d.display_date.slice(0, 5) : d.key;
        return `<button type="button" class="day-tab ${active}" data-day-idx="${idx}">
          <span>${esc(d.label)} (${esc(shortDate)})</span>
          <span class="count">${d.match_count}</span>
        </button>`;
      })
      .join("");

    els.dayTabs.querySelectorAll(".day-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeDayIdx = Number(btn.dataset.dayIdx);
        state.activeLeague = "ALL";
        renderAll();
      });
    });
  }

  function renderMetaStrip() {
    const day = getActiveDay();
    const db = (state.data && state.data.db_stats) || {};
    const matches = (day && day.matches) || [];
    const leagueSet = new Set(matches.map((m) => m.league_slug));
    const withOdds = matches.filter((m) => m.odds && m.odds.h).length;
    const withAh = matches.filter((m) => m.odds && m.odds.ah_line !== null && m.odds.ah_line !== undefined).length;
    const totalHist = db.total_matches ? db.total_matches.toLocaleString("vi-VN") : "—";
    const minY = db.min_date ? db.min_date.slice(0, 4) : "2005";
    const maxD = db.max_date ? fmtDateVN(db.max_date) : "—";

    els.subtitleMeta.textContent = `Cập nhật: ${state.data.generated_at_vn || ""} · 1X2 & Kèo Châu Á · Lịch sử ${minY}–nay (${totalHist} trận)`;

    els.metaItems.innerHTML = `
      <span class="meta-item">Ngày: <strong>${esc(day ? day.display_date : "—")}</strong></span>
      <span class="meta-item">Trận đấu: <strong class="mono">${matches.length}</strong> (${leagueSet.size} giải)</span>
      <span class="meta-item">Châu Âu 1X2: <strong class="mono">${withOdds}/${matches.length}</strong></span>
      <span class="meta-item">Kèo Châu Á: <strong class="mono">${withAh}/${matches.length}</strong></span>
      <span class="meta-item">Kho lịch sử: <strong class="mono">${totalHist}</strong> trận (${esc(minY)} → ${esc(maxD)})</span>
    `;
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

    let html = `<button type="button" class="pill ${state.activeLeague === "ALL" ? "active" : ""}" data-league="ALL">
      Tất cả <span class="pill-cnt">${matches.length}</span>
    </button>`;

    if (top5Count > 0) {
      html += `<button type="button" class="pill ${state.activeLeague === "TOP5" ? "active" : ""}" data-league="TOP5">
        ⭐ Top 5 &amp; Cúp C1/C2 <span class="pill-cnt">${top5Count}</span>
      </button>`;
    }

    const sortedLeagues = Array.from(counts.keys()).sort((a, b) => {
      const ma = meta.get(a);
      const mb = meta.get(b);
      return ma.tier - mb.tier || ma.name.localeCompare(mb.name);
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
      if (state.activeLeague === "TOP5" && !top5Slugs.has(m.league_slug)) return false;
      if (state.activeLeague !== "ALL" && state.activeLeague !== "TOP5" && m.league_slug !== state.activeLeague) {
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
      sorted.sort((a, b) => (a.ts_ms || 0) - (b.ts_ms || 0) || a.tier - b.tier);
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
      sorted.sort((a, b) => a.tier - b.tier || a.league_name.localeCompare(b.league_name) || (a.ts_ms || 0) - (b.ts_ms || 0));
    }
    return sorted;
  }

  function renderMatchRow(m) {
    const o = m.odds || {};
    const fav = getFavSide(o);
    const prob = o.prob;

    let statusHtml = "";
    if (m.state === "in") {
      statusHtml = `<span class="status-badge status-live">${esc(m.status_detail || "LIVE")}</span>`;
    } else if (m.state === "post") {
      statusHtml = `<span class="status-badge status-post">FT</span>`;
    }

    const showScores = m.state !== "pre" && m.home_score !== null && m.away_score !== null;
    const h2hTotal = (m.h2h && m.h2h.summary && m.h2h.summary.total) || 0;
    const hasAh = o.ah_line !== null && o.ah_line !== undefined;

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
              <div class="team-id">
                ${renderLogo(m.home_logo, m.home_name)}
                <span class="team-name">${esc(m.home_name)}</span>
              </div>
              <div class="team-meta-right">
                ${renderMiniForm(m.home_last10)}
                ${showScores ? `<span class="score-num">${m.home_score}</span>` : ""}
              </div>
            </div>
            <div class="team-line">
              <div class="team-id">
                ${renderLogo(m.away_logo, m.away_name)}
                <span class="team-name">${esc(m.away_name)}</span>
              </div>
              <div class="team-meta-right">
                ${renderMiniForm(m.away_last10)}
                ${showScores ? `<span class="score-num">${m.away_score}</span>` : ""}
              </div>
            </div>
          </div>
        </div>

        <div class="odds-1x2" title="Tỷ lệ Châu Âu 1X2 (${esc(o.provider || "Chưa có")})">
          <div class="odd-box ${fav === "H" ? "is-fav" : ""}">
            <span class="odd-val">${fmtOdd(o.h)} ${moveIndicator(o.h, o.open_h)}</span>
            <span class="odd-sub">${prob ? `${prob.h}%` : "1"}</span>
          </div>
          <div class="odd-box">
            <span class="odd-val">${fmtOdd(o.d)} ${moveIndicator(o.d, o.open_d)}</span>
            <span class="odd-sub">${prob ? `${prob.d}%` : "X"}</span>
          </div>
          <div class="odd-box ${fav === "A" ? "is-fav" : ""}">
            <span class="odd-val">${fmtOdd(o.a)} ${moveIndicator(o.a, o.open_a)}</span>
            <span class="odd-sub">${prob ? `${prob.a}%` : "2"}</span>
          </div>
        </div>

        <div class="ah-col" title="Kèo Châu Á (Handicap): Chủ ${fmtAhLine(o.ah_line)} (${fmtOdd(o.ah_h)}) vs Khách ${fmtAhLine(hasAh ? -o.ah_line : null)} (${fmtOdd(o.ah_a)})">
          ${
            hasAh
              ? `<div class="ah-line-label">${esc(fmtAhMatchLabel(o.ah_line))}</div>
                 <div class="ah-odds-pair">
                   <span>Chủ <strong>${fmtOdd(o.ah_h)}</strong></span>
                   <span>·</span>
                   <span>Khách <strong>${fmtOdd(o.ah_a)}</strong></span>
                 </div>`
              : `<span style="color:var(--ink-muted)">—</span>`
          }
        </div>

        <div class="ou-col">
          ${
            o.ou_line
              ? `<div class="ou-line">T/X ${o.ou_line}</div><div>${fmtOdd(o.over)} / ${fmtOdd(o.under)}</div>`
              : `<span style="color:var(--ink-muted)">—</span>`
          }
        </div>

        <div class="action-col">
          <span class="h2h-chip ${h2hTotal === 0 ? "empty" : ""}">${h2hTotal > 0 ? `${h2hTotal} H2H` : "10 trận"}</span>
        </div>
      </div>
    `;
  }

  function renderMatches() {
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

    const headerCols = `
      <div class="col-head-group">
        <span>1 (Chủ)</span>
        <span>X (Hòa)</span>
        <span>2 (Khách)</span>
      </div>
      <div class="col-head-single">Kèo Châu Á</div>
      <div class="col-head-single hide-md">Tài/Xỉu</div>
      <div class="col-head-single hide-md">Lịch sử</div>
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

    const matchById = new Map(matches.map((m) => [m.id, m]));
    els.matchesRoot.querySelectorAll(".match-row").forEach((row) => {
      const open = () => {
        const m = matchById.get(row.dataset.matchId);
        if (m) openDrawer(m);
      };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  /* ================== MATCH DETAIL DRAWER ================== */

  function openDrawer(match) {
    state.selectedMatch = match;
    state.detailTab = "h2h";
    state.h2hSameVenue = false;
    renderDrawerContent();
    els.drawerBackdrop.classList.add("open");
    els.drawer.classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeDrawer() {
    els.drawerBackdrop.classList.remove("open");
    els.drawer.classList.remove("open");
    document.body.style.overflow = "";
    state.selectedMatch = null;
  }

  function renderHero(m) {
    const o = m.odds || {};
    const fav = getFavSide(o);
    const prob = o.prob;
    const showScores = m.state !== "pre" && m.home_score !== null && m.away_score !== null;
    const hasAh = o.ah_line !== null && o.ah_line !== undefined;
    const awayAhLine = hasAh ? (o.ah_line === 0 ? 0 : -o.ah_line) : null;

    const extras = [];
    if (o.provider) extras.push(`Nguồn kèo: <strong>${esc(o.provider)}</strong>`);
    if (o.fd_avg_h) {
      extras.push(`TB Châu Âu: <strong class="mono">${fmtOdd(o.fd_avg_h)} · ${fmtOdd(o.fd_avg_d)} · ${fmtOdd(o.fd_avg_a)}</strong>`);
    }
    if (o.open_ah_line !== null && o.open_ah_line !== undefined && o.open_ah_line !== o.ah_line) {
      extras.push(`Kèo Á mở: <strong class="mono">${esc(fmtAhMatchLabel(o.open_ah_line))}</strong>`);
    }

    return `
      <div class="hero-card">
        <div class="hero-teams">
          <div class="hero-team">
            ${m.home_logo ? `<img src="${esc(m.home_logo)}" alt="${esc(m.home_name)}" />` : ""}
            <div class="hero-team-name" id="drawer-title">${esc(m.home_name)}</div>
            <div class="hero-role">Sân nhà (1)</div>
          </div>
          <div class="hero-center">
            ${
              showScores
                ? `<div class="hero-score">${m.home_score} - ${m.away_score}</div>`
                : `<div class="hero-kickoff">${esc(m.time_vn)}</div>`
            }
            <div class="hero-sub">${esc(m.date_vn)} (GMT+7) · ${esc(m.time_utc)} UTC</div>
            ${m.status_detail && m.state !== "pre" ? `<div class="hero-sub">${esc(m.status_detail)}</div>` : ""}
          </div>
          <div class="hero-team">
            ${m.away_logo ? `<img src="${esc(m.away_logo)}" alt="${esc(m.away_name)}" />` : ""}
            <div class="hero-team-name">${esc(m.away_name)}</div>
            <div class="hero-role">Sân khách (2)</div>
          </div>
        </div>

        <div class="hero-odds-grid">
          <div class="hero-odd-card ${fav === "H" ? "is-fav" : ""}">
            <div class="hero-odd-label">1 · ${esc(m.home_short)} thắng</div>
            <div class="hero-odd-val">${fmtOdd(o.h)} ${moveIndicator(o.h, o.open_h)}</div>
            <div class="hero-odd-meta">${prob ? `Xác suất ~${prob.h}%` : ""}${o.open_h ? ` · Mở ${fmtOdd(o.open_h)}` : ""}</div>
          </div>
          <div class="hero-odd-card">
            <div class="hero-odd-label">X · Hòa</div>
            <div class="hero-odd-val">${fmtOdd(o.d)} ${moveIndicator(o.d, o.open_d)}</div>
            <div class="hero-odd-meta">${prob ? `Xác suất ~${prob.d}%` : ""}${o.open_d ? ` · Mở ${fmtOdd(o.open_d)}` : ""}</div>
          </div>
          <div class="hero-odd-card ${fav === "A" ? "is-fav" : ""}">
            <div class="hero-odd-label">2 · ${esc(m.away_short)} thắng</div>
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

        <div class="hero-markets-grid">
          <div class="hero-market-box">
            <div class="hero-market-title">
              <span>Kèo Châu Á (Handicap)</span>
              <span class="mono" style="color:var(--brand)">${hasAh ? esc(fmtAhMatchLabel(o.ah_line)) : "Chưa có"}</span>
            </div>
            ${
              hasAh
                ? `<div class="hero-market-row">
                    <div class="hero-market-cell ${o.ah_line < 0 ? "is-upper" : ""}">
                      <span>${esc(m.home_short)} <span class="mono">(${fmtAhLine(o.ah_line)})</span></span>
                      <strong>${fmtOdd(o.ah_h)} ${moveIndicator(o.ah_h, o.open_ah_h)}</strong>
                    </div>
                    <div class="hero-market-cell ${o.ah_line > 0 ? "is-upper" : ""}">
                      <span>${esc(m.away_short)} <span class="mono">(${fmtAhLine(awayAhLine)})</span></span>
                      <strong>${fmtOdd(o.ah_a)} ${moveIndicator(o.ah_a, o.open_ah_a)}</strong>
                    </div>
                  </div>`
                : `<div style="font-size:12px;color:var(--ink-muted)">Chưa cập nhật kèo chấp cho trận này</div>`
            }
          </div>

          <div class="hero-market-box">
            <div class="hero-market-title">
              <span>Tài / Xỉu (Over / Under)</span>
              <span class="mono">${o.ou_line ? `Mốc ${o.ou_line}` : "Chưa có"}</span>
            </div>
            ${
              o.ou_line
                ? `<div class="hero-market-row">
                    <div class="hero-market-cell">
                      <span>Tài (Over ${o.ou_line})</span>
                      <strong>${fmtOdd(o.over)}</strong>
                    </div>
                    <div class="hero-market-cell">
                      <span>Xỉu (Under ${o.ou_line})</span>
                      <strong>${fmtOdd(o.under)}</strong>
                    </div>
                  </div>`
                : `<div style="font-size:12px;color:var(--ink-muted)">Chưa cập nhật kèo Tài/Xỉu</div>`
            }
          </div>
        </div>

        ${extras.length ? `<div class="hero-extra-odds">${extras.map((e) => `<span>${e}</span>`).join("")}</div>` : ""}
      </div>
    `;
  }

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
          <div class="kpi-sub">Ăn ${sum.ah_home_wins} · Hòa ${sum.ah_pushes} · Thua ${sum.ah_away_wins} (${sum.ah_total} trận có kèo)</div>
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
        const htStr = item.hthg !== null && item.htag !== null ? ` <span style="color:var(--ink-muted);font-size:11px">(${item.hthg}-${item.htag})</span>` : "";
        const hasAh = item.ah_line !== null && item.ah_line !== undefined;
        const ahInfo = hasAh
          ? `<div class="mono" style="font-weight:700">${fmtAhLine(item.ah_line)}</div>
             <div class="mono" style="font-size:11px;color:var(--ink-muted)">${fmtOdd(item.ah_h)} / ${fmtOdd(item.ah_a)}</div>`
          : `<span style="color:var(--ink-muted)">—</span>`;

        const winnerSide = item.ftr;
        return `
          <tr>
            <td class="mono" style="white-space:nowrap">
              <div>${fmtDateVN(item.date)}</div>
              <div style="font-size:11px;color:var(--ink-muted)">${esc(item.season)} · ${esc(item.league)}</div>
            </td>
            <td>
              <span style="${winnerSide === "H" ? "font-weight:700" : ""}">${esc(item.home)}</span>
              <span style="color:var(--ink-muted)"> vs </span>
              <span style="${winnerSide === "A" ? "font-weight:700" : ""}">${esc(item.away)}</span>
            </td>
            <td class="cell-center mono" style="white-space:nowrap">
              <strong>${item.fthg} - ${item.ftag}</strong>${htStr}
            </td>
            <td class="cell-center" style="white-space:nowrap">
              <span class="odd-pill ${winnerSide === "H" ? "hit" : ""}">${fmtOdd(item.odd_h)}</span>
              <span class="odd-pill ${winnerSide === "D" ? "hit" : ""}">${fmtOdd(item.odd_d)}</span>
              <span class="odd-pill ${winnerSide === "A" ? "hit" : ""}">${fmtOdd(item.odd_a)}</span>
            </td>
            <td class="cell-center" style="white-space:nowrap">${ahInfo}</td>
            <td class="cell-center">${renderH2HAhOutcome(item)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      ${filterBar}
      ${kpis}
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Ngày / Giải</th>
              <th>Trận đấu</th>
              <th class="cell-center">Tỉ số (H1)</th>
              <th class="cell-center">Châu Âu 1-X-2</th>
              <th class="cell-center">Kèo Châu Á (Chủ)</th>
              <th class="cell-center">KQ Kèo Á</th>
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
          ? `<span class="venue-tag home">S.Nhà</span>`
          : `<span class="venue-tag">Khách</span>`;
        const roleTag =
          item.role === "fav"
            ? `<span class="role-tag role-fav">Trên</span>`
            : item.role === "dog"
            ? `<span class="role-tag role-dog">Dưới</span>`
            : "";

        let bet1x2Cell = `<span class="badge-bet neutral">—</span>`;
        if (item.team_odd) {
          if (item.bet_won) {
            bet1x2Cell = `<span class="badge-bet won">✓ Thắng (${fmtSigned(item.bet_profit, "u")})</span>`;
          } else {
            bet1x2Cell = `<span class="badge-bet lost">✕ Thua (-1.00u)</span>`;
          }
        }

        const hasAh = item.team_ah !== null && item.team_ah !== undefined;
        const ahLineCell = hasAh
          ? `<div class="mono" style="font-weight:700">${fmtAhLine(item.team_ah)}</div>
             <div class="mono" style="font-size:11px;color:var(--ink-muted)">@ ${fmtOdd(item.team_ah_odd)}</div>`
          : `<span style="color:var(--ink-muted)">—</span>`;

        return `
          <tr>
            <td class="mono" style="white-space:nowrap">
              <div>${fmtDateVN(item.date)}</div>
              <div style="font-size:11px;color:var(--ink-muted)">${esc(item.league)}</div>
            </td>
            <td>${venueHtml}<strong>${esc(item.opponent)}</strong></td>
            <td class="cell-center" style="white-space:nowrap">
              <span class="dot-res res-${item.result}" style="display:inline-grid;margin-right:5px">${resLetterVN(item.result)}</span>
              <span class="mono"><strong>${item.gf} - ${item.ga}</strong></span>
            </td>
            <td class="cell-center" style="white-space:nowrap">
              <div><span class="mono" style="font-weight:700">${fmtOdd(item.team_odd)}</span>${roleTag}</div>
              <div style="margin-top:3px">${bet1x2Cell}</div>
            </td>
            <td class="cell-center" style="white-space:nowrap">${ahLineCell}</td>
            <td class="cell-center">${renderAhBadge(item.ah_result, item.ah_profit)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      ${kpis}
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Ngày / Giải</th>
              <th>Đối thủ</th>
              <th class="cell-center">Tỉ số</th>
              <th class="cell-center">Châu Âu 1X2</th>
              <th class="cell-center">Kèo Châu Á</th>
              <th class="cell-center">KQ Kèo Á</th>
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

  function renderDrawerContent() {
    const m = state.selectedMatch;
    if (!m) return;

    els.drawerLeague.innerHTML = `<span>${esc(m.flag)}</span><span>${esc(m.league_name)}</span><span style="color:var(--ink-muted)">· ${esc(m.country)}</span>`;

    const h2hCnt = (m.h2h && m.h2h.summary && m.h2h.summary.total) || 0;
    const h10Cnt = (m.home_last10 && m.home_last10.matches && m.home_last10.matches.length) || 0;
    const a10Cnt = (m.away_last10 && m.away_last10.matches && m.away_last10.matches.length) || 0;

    let tabBody = "";
    if (state.detailTab === "h2h") tabBody = renderH2HTab(m);
    else if (state.detailTab === "home10") tabBody = renderLast10Tab(m.home_name, m.home_last10);
    else if (state.detailTab === "away10") tabBody = renderLast10Tab(m.away_name, m.away_last10);
    else tabBody = renderCompareTab(m);

    els.drawerBody.innerHTML = `
      ${renderHero(m)}
      <div class="detail-tabs" role="tablist">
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
      </div>
      <div id="detail-tab-panel">${tabBody}</div>
    `;

    els.drawerBody.querySelectorAll(".detail-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.detailTab = btn.dataset.tab;
        renderDrawerContent();
      });
    });

    els.drawerBody.querySelectorAll("[data-h2h-venue]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.h2hSameVenue = btn.dataset.h2hVenue === "same";
        renderDrawerContent();
      });
    });
  }

  function renderAll() {
    renderDayTabs();
    renderMetaStrip();
    renderLeaguePills();
    renderMatches();
  }

  async function loadData() {
    if (window.__BDS_DATA__) {
      state.data = window.__BDS_DATA__;
      renderAll();
      return;
    }
    try {
      const res = await fetch("data/today.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
      renderAll();
    } catch (err) {
      els.matchesRoot.innerHTML = `
        <div class="empty-state">
          <h3>Chưa tải được dữ liệu trận đấu</h3>
          <p>Hãy chạy lệnh <code>python3 scripts/update_bds.py</code> (hoặc <code>/updatebds</code>) để cập nhật dữ liệu mới nhất.</p>
          <p style="font-size:12px;color:var(--ink-muted)">Chi tiết lỗi: ${esc(err.message)}</p>
        </div>
      `;
    }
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
