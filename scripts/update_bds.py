#!/usr/bin/env python3
"""
/updatebds — Daily European Football Fixtures, European 1X2 Odds, Historical H2H (2005->present)
and Last-10 Form + Betting Win/Loss Analytics generator.

Fetches today's (and tomorrow's) European matches and live European 1X2 decimal odds,
enriches each fixture with full Head-to-Head history since 2005 and Last 10 match form/odds
from data/history.sqlite, and outputs static web data to docs/data/.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import sqlite3
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))

from build_history import DB_PATH, LEAGUES, build_database, parse_float, parse_signed_float  # noqa: E402
from team_names import TeamResolver, normalize_basic  # noqa: E402

BASE_DIR = SCRIPT_DIR.parent
DOCS_DIR = BASE_DIR / "docs"
DOCS_DATA_DIR = DOCS_DIR / "data"

VN_TZ = timezone(timedelta(hours=7))

# Ordered by priority / popularity in European football
ESPN_LEAGUES: List[Dict[str, Any]] = [
    {"slug": "uefa.champions", "name": "UEFA Champions League", "country": "Châu Âu", "flag": "🇪🇺", "tier": 0, "div": None},
    {"slug": "uefa.europa", "name": "UEFA Europa League", "country": "Châu Âu", "flag": "🇪🇺", "tier": 0, "div": None},
    {"slug": "uefa.europa.conf", "name": "UEFA Conference League", "country": "Châu Âu", "flag": "🇪🇺", "tier": 0, "div": None},
    {"slug": "eng.1", "name": "Premier League", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "tier": 1, "div": "E0"},
    {"slug": "esp.1", "name": "La Liga", "country": "Tây Ban Nha", "flag": "🇪🇸", "tier": 1, "div": "SP1"},
    {"slug": "ger.1", "name": "Bundesliga", "country": "Đức", "flag": "🇩🇪", "tier": 1, "div": "D1"},
    {"slug": "ita.1", "name": "Serie A", "country": "Ý", "flag": "🇮🇹", "tier": 1, "div": "I1"},
    {"slug": "fra.1", "name": "Ligue 1", "country": "Pháp", "flag": "🇫🇷", "tier": 1, "div": "F1"},
    {"slug": "ned.1", "name": "Eredivisie", "country": "Hà Lan", "flag": "🇳🇱", "tier": 2, "div": "N1"},
    {"slug": "por.1", "name": "Primeira Liga", "country": "Bồ Đào Nha", "flag": "🇵🇹", "tier": 2, "div": "P1"},
    {"slug": "bel.1", "name": "Jupiler Pro League", "country": "Bỉ", "flag": "🇧🇪", "tier": 2, "div": "B1"},
    {"slug": "tur.1", "name": "Süper Lig", "country": "Thổ Nhĩ Kỳ", "flag": "🇹🇷", "tier": 2, "div": "T1"},
    {"slug": "sco.1", "name": "Scottish Premiership", "country": "Scotland", "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "tier": 2, "div": "SC0"},
    {"slug": "gre.1", "name": "Super League Greece", "country": "Hy Lạp", "flag": "🇬🇷", "tier": 2, "div": "G1"},
    {"slug": "eng.2", "name": "Championship", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "tier": 3, "div": "E1"},
    {"slug": "esp.2", "name": "La Liga 2", "country": "Tây Ban Nha", "flag": "🇪🇸", "tier": 3, "div": "SP2"},
    {"slug": "ger.2", "name": "2. Bundesliga", "country": "Đức", "flag": "🇩🇪", "tier": 3, "div": "D2"},
    {"slug": "ita.2", "name": "Serie B", "country": "Ý", "flag": "🇮🇹", "tier": 3, "div": "I2"},
    {"slug": "fra.2", "name": "Ligue 2", "country": "Pháp", "flag": "🇫🇷", "tier": 3, "div": "F2"},
    {"slug": "eng.3", "name": "League One", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "tier": 4, "div": "E2"},
    {"slug": "eng.4", "name": "League Two", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "tier": 4, "div": "E3"},
    {"slug": "sco.2", "name": "Scottish Championship", "country": "Scotland", "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "tier": 4, "div": "SC1"},
]

DIV_NAMES: Dict[str, str] = {k: v["name"] for k, v in LEAGUES.items()}


def american_to_decimal(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip().upper()
    if not s:
        return None
    if s == "EVEN":
        return 2.0
    try:
        num = float(s.replace("+", ""))
    except ValueError:
        return None
    if num == 0:
        return None
    if num > 0:
        return round(1.0 + (num / 100.0), 2)
    return round(1.0 + (100.0 / abs(num)), 2)


def implied_probabilities(h: Optional[float], d: Optional[float], a: Optional[float]) -> Optional[Dict[str, float]]:
    if not (h and d and a and h > 1 and d > 1 and a > 1):
        return None
    inv_h, inv_d, inv_a = 1.0 / h, 1.0 / d, 1.0 / a
    total = inv_h + inv_d + inv_a
    if total <= 0:
        return None
    return {
        "h": round((inv_h / total) * 100.0, 1),
        "d": round((inv_d / total) * 100.0, 1),
        "a": round((inv_a / total) * 100.0, 1),
        "margin": round((total - 1.0) * 100.0, 2),
    }


BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}


def fetch_fd_fixtures() -> Dict[Tuple[str, str, str], Dict[str, Any]]:
    """
    Fetch football-data.co.uk/fixtures.csv for supplemental Market Avg & Bet365 European odds.
    Returns dict keyed by (date_iso, norm_home, norm_away).
    """
    out: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
    url = "https://www.football-data.co.uk/fixtures.csv"
    try:
        req = urllib.request.Request(url, headers=BROWSER_HEADERS)
        raw = urllib.request.urlopen(req, timeout=15).read().decode("utf-8-sig", errors="replace")
        for row in csv.DictReader(io.StringIO(raw)):
            d_str = (row.get("Date") or "").strip()
            if not d_str:
                continue
            try:
                date_iso = datetime.strptime(d_str, "%d/%m/%Y").strftime("%Y-%m-%d")
            except ValueError:
                continue
            home = (row.get("HomeTeam") or "").strip()
            away = (row.get("AwayTeam") or "").strip()
            if not home or not away:
                continue
            avg_h = parse_float(row.get("AvgH")) or parse_float(row.get("B365H"))
            avg_d = parse_float(row.get("AvgD")) or parse_float(row.get("B365D"))
            avg_a = parse_float(row.get("AvgA")) or parse_float(row.get("B365A"))
            b365_h = parse_float(row.get("B365H"))
            b365_d = parse_float(row.get("B365D"))
            b365_a = parse_float(row.get("B365A"))
            o25 = parse_float(row.get("Avg>2.5")) or parse_float(row.get("B365>2.5"))
            u25 = parse_float(row.get("Avg<2.5")) or parse_float(row.get("B365<2.5"))
            ah_line = parse_signed_float(row.get("AHh"))
            ah_h = parse_float(row.get("AvgAHH")) or parse_float(row.get("B365AHH"))
            ah_a = parse_float(row.get("AvgAHA")) or parse_float(row.get("B365AHA"))
            if avg_h and avg_d and avg_a:
                out[(date_iso, normalize_basic(home), normalize_basic(away))] = {
                    "avg_h": round(avg_h, 2),
                    "avg_d": round(avg_d, 2),
                    "avg_a": round(avg_a, 2),
                    "b365_h": round(b365_h, 2) if b365_h else None,
                    "b365_d": round(b365_d, 2) if b365_d else None,
                    "b365_a": round(b365_a, 2) if b365_a else None,
                    "o25": round(o25, 2) if o25 else None,
                    "u25": round(u25, 2) if u25 else None,
                    "ah_line": ah_line,
                    "ah_h": round(ah_h, 2) if ah_h else None,
                    "ah_a": round(ah_a, 2) if ah_a else None,
                }
    except Exception as e:
        print(f"[warn] Could not fetch football-data fixtures.csv: {e}")
    return out


def fetch_espn_scoreboard(league_meta: Dict[str, Any], date_yyyymmdd: str) -> List[Dict[str, Any]]:
    slug = league_meta["slug"]
    url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates={date_yyyymmdd}"
    req = urllib.request.Request(url, headers=BROWSER_HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as e:
        print(f"[warn] ESPN {slug} ({date_yyyymmdd}) failed: {e}")
        return []

    matches: List[Dict[str, Any]] = []
    for ev in data.get("events", []):
        comps = ev.get("competitions") or []
        if not comps:
            continue
        comp = comps[0]
        competitors = comp.get("competitors") or []
        home_c = next((c for c in competitors if c.get("homeAway") == "home"), None)
        away_c = next((c for c in competitors if c.get("homeAway") == "away"), None)
        if not home_c or not away_c:
            continue

        kickoff_iso = ev.get("date") or comp.get("date") or ""
        try:
            dt_utc = datetime.fromisoformat(kickoff_iso.replace("Z", "+00:00"))
            dt_vn = dt_utc.astimezone(VN_TZ)
            time_vn = dt_vn.strftime("%H:%M")
            date_vn = dt_vn.strftime("%d/%m")
            date_utc = dt_utc.strftime("%Y-%m-%d")
            time_utc = dt_utc.strftime("%H:%M")
            ts_ms = int(dt_utc.timestamp() * 1000)
        except Exception:
            time_vn, date_vn, date_utc, time_utc, ts_ms = "--:--", "--/--", date_yyyymmdd, "--:--", 0

        status_obj = comp.get("status") or ev.get("status") or {}
        st_type = status_obj.get("type") or {}
        state = st_type.get("state", "pre")  # pre / in / post
        status_detail = st_type.get("shortDetail") or st_type.get("description") or ""
        completed = bool(st_type.get("completed", False))

        home_team_obj = home_c.get("team") or {}
        away_team_obj = away_c.get("team") or {}
        home_name = home_team_obj.get("displayName") or home_team_obj.get("name") or ""
        away_name = away_team_obj.get("displayName") or away_team_obj.get("name") or ""
        home_short = home_team_obj.get("shortDisplayName") or home_name
        away_short = away_team_obj.get("shortDisplayName") or away_name

        home_score = int(home_c["score"]) if (state != "pre" and str(home_c.get("score", "")).isdigit()) else None
        away_score = int(away_c["score"]) if (state != "pre" and str(away_c.get("score", "")).isdigit()) else None

        # Parse odds
        odds_list = [o for o in (comp.get("odds") or []) if isinstance(o, dict)]
        odds_info: Dict[str, Any] = {
            "h": None,
            "d": None,
            "a": None,
            "open_h": None,
            "open_d": None,
            "open_a": None,
            "ou_line": None,
            "over": None,
            "under": None,
            "ah_line": None,
            "ah_h": None,
            "ah_a": None,
            "open_ah_line": None,
            "open_ah_h": None,
            "open_ah_a": None,
            "provider": None,
        }
        if odds_list:
            o0 = odds_list[0]
            provider = (o0.get("provider") or {}).get("displayName") or (o0.get("provider") or {}).get("name") or "DraftKings"
            ml = o0.get("moneyline") or {}
            h_close = american_to_decimal((ml.get("home") or {}).get("close", {}).get("odds"))
            d_close = american_to_decimal((ml.get("draw") or {}).get("close", {}).get("odds"))
            a_close = american_to_decimal((ml.get("away") or {}).get("close", {}).get("odds"))
            h_open = american_to_decimal((ml.get("home") or {}).get("open", {}).get("odds"))
            d_open = american_to_decimal((ml.get("draw") or {}).get("open", {}).get("odds"))
            a_open = american_to_decimal((ml.get("away") or {}).get("open", {}).get("odds"))

            # Fallback to top-level homeTeamOdds/awayTeamOdds/drawOdds if moneyline block missing
            if not h_close:
                h_close = american_to_decimal((o0.get("homeTeamOdds") or {}).get("moneyLine"))
            if not a_close:
                a_close = american_to_decimal((o0.get("awayTeamOdds") or {}).get("moneyLine"))
            if not d_close:
                d_close = american_to_decimal((o0.get("drawOdds") or {}).get("moneyLine"))

            total_blk = o0.get("total") or {}
            ou_line = o0.get("overUnder")
            over_dec = american_to_decimal((total_blk.get("over") or {}).get("close", {}).get("odds"))
            under_dec = american_to_decimal((total_blk.get("under") or {}).get("close", {}).get("odds"))

            spread_blk = o0.get("pointSpread") or {}
            ah_line_raw = (spread_blk.get("home") or {}).get("close", {}).get("line")
            try:
                ah_line = float(str(ah_line_raw).replace("+", "")) if ah_line_raw is not None else None
            except ValueError:
                ah_line = None
            open_ah_raw = (spread_blk.get("home") or {}).get("open", {}).get("line")
            try:
                open_ah_line = float(str(open_ah_raw).replace("+", "")) if open_ah_raw is not None else None
            except ValueError:
                open_ah_line = None
            ah_h = american_to_decimal((spread_blk.get("home") or {}).get("close", {}).get("odds"))
            ah_a = american_to_decimal((spread_blk.get("away") or {}).get("close", {}).get("odds"))
            open_ah_h = american_to_decimal((spread_blk.get("home") or {}).get("open", {}).get("odds"))
            open_ah_a = american_to_decimal((spread_blk.get("away") or {}).get("open", {}).get("odds"))

            odds_info.update(
                {
                    "h": h_close,
                    "d": d_close,
                    "a": a_close,
                    "open_h": h_open,
                    "open_d": d_open,
                    "open_a": a_open,
                    "ou_line": ou_line,
                    "over": over_dec,
                    "under": under_dec,
                    "ah_line": ah_line,
                    "ah_h": ah_h,
                    "ah_a": ah_a,
                    "open_ah_line": open_ah_line,
                    "open_ah_h": open_ah_h,
                    "open_ah_a": open_ah_a,
                    "provider": provider,
                }
            )

        matches.append(
            {
                "id": str(ev.get("id") or f"{slug}_{date_yyyymmdd}_{home_name}_{away_name}"),
                "league_slug": slug,
                "league_name": league_meta["name"],
                "country": league_meta["country"],
                "flag": league_meta["flag"],
                "tier": league_meta["tier"],
                "kickoff_utc": kickoff_iso,
                "date_utc": date_utc,
                "time_utc": time_utc,
                "time_vn": time_vn,
                "date_vn": date_vn,
                "ts_ms": ts_ms,
                "state": state,
                "completed": completed,
                "status_detail": status_detail,
                "home_name": home_name,
                "home_short": home_short,
                "home_logo": home_team_obj.get("logo") or "",
                "away_name": away_name,
                "away_short": away_short,
                "away_logo": away_team_obj.get("logo") or "",
                "home_score": home_score,
                "away_score": away_score,
                "odds": odds_info,
            }
        )
    return matches


def evaluate_ah(gf: int, ga: int, ah_line: Optional[float]) -> Optional[str]:
    """Evaluate Asian Handicap result from team's perspective: W, HW, P, HL, L."""
    if ah_line is None:
        return None
    diff = (gf - ga) + ah_line
    if diff > 0.25:
        return "W"
    if abs(diff - 0.25) < 1e-6:
        return "HW"
    if abs(diff) < 1e-6:
        return "P"
    if abs(diff + 0.25) < 1e-6:
        return "HL"
    return "L"


def flip_ah_result(res: Optional[str]) -> Optional[str]:
    mapping = {"W": "L", "HW": "HL", "P": "P", "HL": "HW", "L": "W"}
    return mapping.get(res) if res else None


def calc_ah_profit(res: Optional[str], odd: Optional[float]) -> Optional[float]:
    """Calculate 1-unit profit/loss for Asian Handicap (Decimal odds)."""
    if not res or not odd:
        return None
    if res == "W":
        return round(odd - 1.0, 2)
    if res == "HW":
        return round((odd - 1.0) / 2.0, 2)
    if res == "P":
        return 0.0
    if res == "HL":
        return -0.5
    if res == "L":
        return -1.0
    return None


def query_h2h(
    conn: sqlite3.Connection,
    home_aliases: List[str],
    away_aliases: List[str],
) -> Dict[str, Any]:
    if not home_aliases or not away_aliases:
        return {"summary": _empty_h2h_summary(), "same_venue_summary": _empty_h2h_summary(), "matches": []}

    ph_h = ",".join("?" for _ in home_aliases)
    ph_a = ",".join("?" for _ in away_aliases)
    sql = f"""
        SELECT div, season, match_date, home_team, away_team, fthg, ftag, ftr,
               hthg, htag, odd_h, odd_d, odd_a, over_25, under_25, ah_line, ah_h, ah_a
        FROM matches
        WHERE (home_team IN ({ph_h}) AND away_team IN ({ph_a}))
           OR (home_team IN ({ph_a}) AND away_team IN ({ph_h}))
        ORDER BY match_date DESC
    """
    params = home_aliases + away_aliases + away_aliases + home_aliases
    rows = conn.execute(sql, params).fetchall()

    home_set = set(home_aliases)
    matches_out: List[Dict[str, Any]] = []
    for r in rows:
        div, season, mdate, h_team, a_team, fthg, ftag, ftr, hthg, htag, oh, od, oa, o25, u25, ah, ahh, aha = r
        same_venue = h_team in home_set
        if same_venue:
            today_home_res = "W" if ftr == "H" else ("L" if ftr == "A" else "D")
        else:
            today_home_res = "W" if ftr == "A" else ("L" if ftr == "H" else "D")

        fav = None
        fav_won = None
        if oh and oa:
            if abs(oh - oa) < 0.05:
                fav = "E"
            elif oh < oa:
                fav = "H"
                fav_won = ftr == "H"
            else:
                fav = "A"
                fav_won = ftr == "A"

        ah_home_res = evaluate_ah(fthg, ftag, ah) if ah is not None else None
        today_home_ah_res = ah_home_res if same_venue else flip_ah_result(ah_home_res)
        # Did the Asian Handicap favorite (team giving handicap) cover?
        ah_upper_res = None
        if ah is not None and ah_home_res is not None:
            if ah < 0:
                ah_upper_res = ah_home_res
            elif ah > 0:
                ah_upper_res = flip_ah_result(ah_home_res)

        total_g = fthg + ftag
        matches_out.append(
            {
                "date": mdate,
                "season": season,
                "div": div,
                "league": DIV_NAMES.get(div, div),
                "home": h_team,
                "away": a_team,
                "fthg": fthg,
                "ftag": ftag,
                "hthg": hthg,
                "htag": htag,
                "ftr": ftr,
                "same_venue": same_venue,
                "today_home_res": today_home_res,
                "odd_h": round(oh, 2) if oh else None,
                "odd_d": round(od, 2) if od else None,
                "odd_a": round(oa, 2) if oa else None,
                "fav": fav,
                "fav_won": fav_won,
                "over_25": round(o25, 2) if o25 else None,
                "under_25": round(u25, 2) if u25 else None,
                "ah_line": ah,
                "ah_h": round(ahh, 2) if ahh else None,
                "ah_a": round(aha, 2) if aha else None,
                "ah_home_res": ah_home_res,
                "today_home_ah_res": today_home_ah_res,
                "ah_upper_res": ah_upper_res,
                "total_goals": total_g,
            }
        )

    return {
        "summary": _summarize_h2h(matches_out),
        "same_venue_summary": _summarize_h2h([m for m in matches_out if m["same_venue"]]),
        "matches": matches_out,
    }


def _empty_h2h_summary() -> Dict[str, Any]:
    return {
        "total": 0,
        "home_wins": 0,
        "draws": 0,
        "away_wins": 0,
        "home_win_pct": 0.0,
        "draw_pct": 0.0,
        "away_win_pct": 0.0,
        "avg_goals": 0.0,
        "over25_count": 0,
        "over25_pct": 0.0,
        "btts_count": 0,
        "btts_pct": 0.0,
        "fav_won": 0,
        "fav_total": 0,
        "fav_win_pct": 0.0,
        "ah_total": 0,
        "ah_home_wins": 0,
        "ah_away_wins": 0,
        "ah_pushes": 0,
        "ah_home_win_pct": 0.0,
        "ah_upper_wins": 0,
        "ah_upper_total": 0,
        "ah_upper_win_pct": 0.0,
        "since_year": None,
    }


def _summarize_h2h(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    n = len(items)
    if n == 0:
        return _empty_h2h_summary()
    hw = sum(1 for m in items if m["today_home_res"] == "W")
    dr = sum(1 for m in items if m["today_home_res"] == "D")
    aw = sum(1 for m in items if m["today_home_res"] == "L")
    goals = sum(m["total_goals"] for m in items)
    o25 = sum(1 for m in items if m["total_goals"] >= 3)
    btts = sum(1 for m in items if m["fthg"] > 0 and m["ftag"] > 0)
    fav_items = [m for m in items if m["fav_won"] is not None]
    fav_won = sum(1 for m in fav_items if m["fav_won"])

    ah_items = [m for m in items if m["today_home_ah_res"] is not None]
    ah_hw = sum(1 for m in ah_items if m["today_home_ah_res"] in ("W", "HW"))
    ah_aw = sum(1 for m in ah_items if m["today_home_ah_res"] in ("L", "HL"))
    ah_p = sum(1 for m in ah_items if m["today_home_ah_res"] == "P")
    ah_decided = ah_hw + ah_aw

    ah_upper_items = [m for m in items if m["ah_upper_res"] in ("W", "HW", "L", "HL")]
    ah_upper_wins = sum(1 for m in ah_upper_items if m["ah_upper_res"] in ("W", "HW"))

    earliest = items[-1]["date"][:4] if items else None
    return {
        "total": n,
        "home_wins": hw,
        "draws": dr,
        "away_wins": aw,
        "home_win_pct": round(hw * 100.0 / n, 1),
        "draw_pct": round(dr * 100.0 / n, 1),
        "away_win_pct": round(aw * 100.0 / n, 1),
        "avg_goals": round(goals / n, 2),
        "over25_count": o25,
        "over25_pct": round(o25 * 100.0 / n, 1),
        "btts_count": btts,
        "btts_pct": round(btts * 100.0 / n, 1),
        "fav_won": fav_won,
        "fav_total": len(fav_items),
        "fav_win_pct": round(fav_won * 100.0 / len(fav_items), 1) if fav_items else 0.0,
        "ah_total": len(ah_items),
        "ah_home_wins": ah_hw,
        "ah_away_wins": ah_aw,
        "ah_pushes": ah_p,
        "ah_home_win_pct": round(ah_hw * 100.0 / ah_decided, 1) if ah_decided else 0.0,
        "ah_upper_wins": ah_upper_wins,
        "ah_upper_total": len(ah_upper_items),
        "ah_upper_win_pct": round(ah_upper_wins * 100.0 / len(ah_upper_items), 1) if ah_upper_items else 0.0,
        "since_year": earliest,
    }


def query_last_n(
    conn: sqlite3.Connection,
    team_aliases: List[str],
    limit: int = 10,
) -> Dict[str, Any]:
    if not team_aliases:
        return {"summary": _empty_form_summary(), "matches": []}

    ph = ",".join("?" for _ in team_aliases)
    sql = f"""
        SELECT div, season, match_date, home_team, away_team, fthg, ftag, ftr,
               hthg, htag, odd_h, odd_d, odd_a, over_25, under_25, ah_line, ah_h, ah_a
        FROM matches
        WHERE home_team IN ({ph}) OR away_team IN ({ph})
        ORDER BY match_date DESC
        LIMIT ?
    """
    rows = conn.execute(sql, team_aliases + team_aliases + [limit]).fetchall()
    team_set = set(team_aliases)
    matches_out: List[Dict[str, Any]] = []

    for r in rows:
        div, season, mdate, h_team, a_team, fthg, ftag, ftr, hthg, htag, oh, od, oa, o25, u25, ah, ahh, aha = r
        is_home = h_team in team_set
        opponent = a_team if is_home else h_team
        gf = fthg if is_home else ftag
        ga = ftag if is_home else fthg
        res = "W" if gf > ga else ("L" if gf < ga else "D")

        team_odd = round(oh, 2) if (is_home and oh) else (round(oa, 2) if (not is_home and oa) else None)
        opp_odd = round(oa, 2) if (is_home and oa) else (round(oh, 2) if (not is_home and oh) else None)

        role = "unknown"
        if team_odd and opp_odd:
            if abs(team_odd - opp_odd) < 0.08:
                role = "even"
            elif team_odd < opp_odd:
                role = "fav"
            else:
                role = "dog"

        bet_won = res == "W"
        bet_profit = None
        implied_win = None
        if team_odd:
            bet_profit = round(team_odd - 1.0, 2) if bet_won else -1.0
            implied_win = round(100.0 / team_odd, 1)

        team_ah = None
        team_ah_odd = None
        opp_ah_odd = None
        ah_res = None
        ah_profit = None
        if ah is not None:
            team_ah = round(ah, 2) if is_home else round(-ah, 2)
            # Avoid -0.0
            if team_ah == 0:
                team_ah = 0.0
            team_ah_odd = round(ahh, 2) if (is_home and ahh) else (round(aha, 2) if (not is_home and aha) else None)
            opp_ah_odd = round(aha, 2) if (is_home and aha) else (round(ahh, 2) if (not is_home and ahh) else None)
            ah_res = evaluate_ah(gf, ga, team_ah)
            ah_profit = calc_ah_profit(ah_res, team_ah_odd or 1.90)

        matches_out.append(
            {
                "date": mdate,
                "season": season,
                "div": div,
                "league": DIV_NAMES.get(div, div),
                "is_home": is_home,
                "opponent": opponent,
                "gf": gf,
                "ga": ga,
                "fthg": fthg,
                "ftag": ftag,
                "ftr": ftr,
                "result": res,
                "odd_h": round(oh, 2) if oh else None,
                "odd_d": round(od, 2) if od else None,
                "odd_a": round(oa, 2) if oa else None,
                "team_odd": team_odd,
                "opp_odd": opp_odd,
                "implied_win_pct": implied_win,
                "role": role,
                "bet_won": bet_won,
                "bet_profit": bet_profit,
                "team_ah": team_ah,
                "team_ah_odd": team_ah_odd,
                "opp_ah_odd": opp_ah_odd,
                "ah_result": ah_res,
                "ah_profit": ah_profit,
            }
        )

    return {"summary": _summarize_form(matches_out), "matches": matches_out}


def _empty_form_summary() -> Dict[str, Any]:
    return {
        "played": 0,
        "wins": 0,
        "draws": 0,
        "losses": 0,
        "win_pct": 0.0,
        "unbeaten_pct": 0.0,
        "gf": 0,
        "ga": 0,
        "gd": 0,
        "form": [],
        "avg_odd": None,
        "bet_won": 0,
        "bet_total": 0,
        "bet_profit": 0.0,
        "bet_roi_pct": 0.0,
        "fav_played": 0,
        "fav_won": 0,
        "fav_win_pct": 0.0,
        "dog_played": 0,
        "dog_won": 0,
        "dog_unbeaten": 0,
        "over25_count": 0,
        "btts_count": 0,
        "ah_played": 0,
        "ah_w": 0,
        "ah_hw": 0,
        "ah_p": 0,
        "ah_hl": 0,
        "ah_l": 0,
        "ah_win_count": 0,
        "ah_loss_count": 0,
        "ah_win_pct": 0.0,
        "ah_profit": 0.0,
        "ah_roi_pct": 0.0,
        "ah_form": [],
    }


def _summarize_form(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    n = len(items)
    if n == 0:
        return _empty_form_summary()
    w = sum(1 for m in items if m["result"] == "W")
    d = sum(1 for m in items if m["result"] == "D")
    l = sum(1 for m in items if m["result"] == "L")
    gf = sum(m["gf"] for m in items)
    ga = sum(m["ga"] for m in items)
    with_odds = [m for m in items if m["team_odd"] is not None]
    bet_total = len(with_odds)
    bet_won = sum(1 for m in with_odds if m["bet_won"])
    bet_profit = round(sum(m["bet_profit"] for m in with_odds), 2) if bet_total else 0.0
    bet_roi = round(bet_profit * 100.0 / bet_total, 1) if bet_total else 0.0
    avg_odd = round(sum(m["team_odd"] for m in with_odds) / bet_total, 2) if bet_total else None

    favs = [m for m in with_odds if m["role"] == "fav"]
    fav_won = sum(1 for m in favs if m["result"] == "W")
    dogs = [m for m in with_odds if m["role"] == "dog"]
    dog_won = sum(1 for m in dogs if m["result"] == "W")
    dog_unbeaten = sum(1 for m in dogs if m["result"] in ("W", "D"))

    o25 = sum(1 for m in items if (m["gf"] + m["ga"]) >= 3)
    btts = sum(1 for m in items if m["gf"] > 0 and m["ga"] > 0)

    ah_items = [m for m in items if m["ah_result"] is not None]
    ah_played = len(ah_items)
    ah_w = sum(1 for m in ah_items if m["ah_result"] == "W")
    ah_hw = sum(1 for m in ah_items if m["ah_result"] == "HW")
    ah_p = sum(1 for m in ah_items if m["ah_result"] == "P")
    ah_hl = sum(1 for m in ah_items if m["ah_result"] == "HL")
    ah_l = sum(1 for m in ah_items if m["ah_result"] == "L")
    ah_win_count = ah_w + ah_hw
    ah_loss_count = ah_l + ah_hl
    ah_decided = ah_win_count + ah_loss_count
    ah_win_pct = round(ah_win_count * 100.0 / ah_decided, 1) if ah_decided else 0.0
    ah_profit_total = round(sum(m["ah_profit"] for m in ah_items if m["ah_profit"] is not None), 2) if ah_played else 0.0
    ah_roi = round(ah_profit_total * 100.0 / ah_played, 1) if ah_played else 0.0

    return {
        "played": n,
        "wins": w,
        "draws": d,
        "losses": l,
        "win_pct": round(w * 100.0 / n, 1),
        "unbeaten_pct": round((w + d) * 100.0 / n, 1),
        "gf": gf,
        "ga": ga,
        "gd": gf - ga,
        "form": [m["result"] for m in items],
        "avg_odd": avg_odd,
        "bet_won": bet_won,
        "bet_total": bet_total,
        "bet_profit": bet_profit,
        "bet_roi_pct": bet_roi,
        "fav_played": len(favs),
        "fav_won": fav_won,
        "fav_win_pct": round(fav_won * 100.0 / len(favs), 1) if favs else 0.0,
        "dog_played": len(dogs),
        "dog_won": dog_won,
        "dog_unbeaten": dog_unbeaten,
        "over25_count": o25,
        "btts_count": btts,
        "ah_played": ah_played,
        "ah_w": ah_w,
        "ah_hw": ah_hw,
        "ah_p": ah_p,
        "ah_hl": ah_hl,
        "ah_l": ah_l,
        "ah_win_count": ah_win_count,
        "ah_loss_count": ah_loss_count,
        "ah_win_pct": ah_win_pct,
        "ah_profit": ah_profit_total,
        "ah_roi_pct": ah_roi,
        "ah_form": [m["ah_result"] for m in ah_items],
    }


def enrich_day_matches(
    date_dt: datetime,
    conn: sqlite3.Connection,
    resolver: TeamResolver,
    fd_fixtures: Dict[Tuple[str, str, str], Dict[str, Any]],
) -> List[Dict[str, Any]]:
    date_yyyymmdd = date_dt.strftime("%Y%m%d")
    raw_matches: List[Dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=12) as ex:
        futs = {ex.submit(fetch_espn_scoreboard, lg, date_yyyymmdd): lg for lg in ESPN_LEAGUES}
        for fut in as_completed(futs):
            raw_matches.extend(fut.result())

    # Deduplicate by match id
    seen = set()
    unique_matches = []
    for m in raw_matches:
        if m["id"] not in seen:
            seen.add(m["id"])
            unique_matches.append(m)

    # Sort by league tier, then kickoff time
    unique_matches.sort(key=lambda m: (m["tier"], m["league_name"], m["ts_ms"], m["home_name"]))

    enriched: List[Dict[str, Any]] = []
    for m in unique_matches:
        home_aliases = resolver.resolve(m["home_name"], m["league_slug"])
        away_aliases = resolver.resolve(m["away_name"], m["league_slug"])

        # Cross-check football-data.co.uk fixtures.csv for Market Avg / B365 odds
        fd_hit = None
        for h_cand in [m["home_name"]] + home_aliases:
            for a_cand in [m["away_name"]] + away_aliases:
                key = (m["date_utc"], normalize_basic(h_cand), normalize_basic(a_cand))
                if key in fd_fixtures:
                    fd_hit = fd_fixtures[key]
                    break
            if fd_hit:
                break

        odds = m["odds"]
        if fd_hit:
            odds["fd_avg_h"] = fd_hit["avg_h"]
            odds["fd_avg_d"] = fd_hit["avg_d"]
            odds["fd_avg_a"] = fd_hit["avg_a"]
            odds["b365_h"] = fd_hit["b365_h"]
            odds["b365_d"] = fd_hit["b365_d"]
            odds["b365_a"] = fd_hit["b365_a"]
            if fd_hit.get("ah_line") is not None:
                odds["fd_ah_line"] = fd_hit["ah_line"]
                odds["fd_ah_h"] = fd_hit.get("ah_h")
                odds["fd_ah_a"] = fd_hit.get("ah_a")
                # Prefer true Asian Handicap (with 0.25/0.75 quarter lines) from football-data.co.uk when available
                odds["ah_line"] = fd_hit["ah_line"]
                if fd_hit.get("ah_h") and fd_hit.get("ah_a"):
                    odds["ah_h"] = fd_hit["ah_h"]
                    odds["ah_a"] = fd_hit["ah_a"]
            # Prefer Market Avg / Bet365 if ESPN lacked odds
            if not (odds["h"] and odds["d"] and odds["a"]):
                odds["h"] = fd_hit["avg_h"]
                odds["d"] = fd_hit["avg_d"]
                odds["a"] = fd_hit["avg_a"]
                odds["provider"] = "Market Avg (EU)"
            if not odds["over"] and fd_hit["o25"]:
                odds["ou_line"] = 2.5
                odds["over"] = fd_hit["o25"]
                odds["under"] = fd_hit["u25"]

        odds["prob"] = implied_probabilities(odds.get("h"), odds.get("d"), odds.get("a"))

        h2h = query_h2h(conn, home_aliases, away_aliases)
        home_last10 = query_last_n(conn, home_aliases, limit=10)
        away_last10 = query_last_n(conn, away_aliases, limit=10)

        m["home_db_names"] = home_aliases
        m["away_db_names"] = away_aliases
        m["h2h"] = h2h
        m["home_last10"] = home_last10
        m["away_last10"] = away_last10
        enriched.append(m)

    return enriched


def main() -> None:
    parser = argparse.ArgumentParser(description="Update today's European football matches, 1X2 odds & historical analytics.")
    parser.add_argument("--date", help="Target date YYYY-MM-DD (default: today UTC)")
    parser.add_argument("--skip-history", action="store_true", help="Skip refreshing current-season history CSVs")
    parser.add_argument("--full-history", action="store_true", help="Force full rebuild of 2005->present DB")
    parser.add_argument("--days", type=int, default=2, help="Number of days to fetch starting from target date (default: 2 = Today + Tomorrow)")
    args = parser.parse_args()

    # 1. Ensure historical DB is ready & fresh
    if args.full_history or not DB_PATH.exists():
        db_stats = build_database(start_year=2005, current_only=False, force=args.full_history)
    elif not args.skip_history:
        db_stats = build_database(start_year=2005, current_only=True, force=False)
    else:
        conn_tmp = sqlite3.connect(DB_PATH)
        total_rows = conn_tmp.execute("SELECT COUNT(*) FROM matches").fetchone()[0]
        min_date, max_date = conn_tmp.execute("SELECT MIN(match_date), MAX(match_date) FROM matches").fetchone()
        team_count = conn_tmp.execute("SELECT COUNT(DISTINCT home_team) FROM matches").fetchone()[0]
        conn_tmp.close()
        db_stats = {"total_matches": total_rows, "teams": team_count, "min_date": min_date, "max_date": max_date}

    now_utc = datetime.now(timezone.utc)
    now_vn = now_utc.astimezone(VN_TZ)

    if args.date:
        base_date = datetime.strptime(args.date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    else:
        base_date = now_utc

    print(f"[updatebds] Fetching European fixtures & odds starting {base_date.strftime('%Y-%m-%d')} ({args.days} day(s))...")
    fd_fixtures = fetch_fd_fixtures()
    conn = sqlite3.connect(DB_PATH)
    resolver = TeamResolver(conn)

    days_payload: List[Dict[str, Any]] = []
    for offset in range(max(1, args.days)):
        dt = base_date + timedelta(days=offset)
        day_matches = enrich_day_matches(dt, conn, resolver, fd_fixtures)
        label = "Hôm nay" if offset == 0 else ("Ngày mai" if offset == 1 else dt.strftime("%d/%m"))
        days_payload.append(
            {
                "key": dt.strftime("%Y-%m-%d"),
                "label": label,
                "display_date": dt.strftime("%d/%m/%Y"),
                "match_count": len(day_matches),
                "matches": day_matches,
            }
        )
        matched_home = sum(1 for m in day_matches if m["home_db_names"])
        matched_away = sum(1 for m in day_matches if m["away_db_names"])
        with_odds = sum(1 for m in day_matches if m["odds"].get("h"))
        print(
            f"[updatebds] {label} ({dt.strftime('%Y-%m-%d')}): {len(day_matches)} matches | "
            f"{with_odds} with 1X2 odds | DB matched: home {matched_home}/{len(day_matches)}, away {matched_away}/{len(day_matches)}"
        )

    conn.close()

    payload = {
        "generated_at_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generated_at_vn": now_vn.strftime("%H:%M · %d/%m/%Y (GMT+7)"),
        "db_stats": db_stats,
        "days": days_payload,
    }

    DOCS_DATA_DIR.mkdir(parents=True, exist_ok=True)
    json_path = DOCS_DATA_DIR / "today.json"
    js_path = DOCS_DATA_DIR / "today_data.js"

    json_str = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    json_path.write_text(json_str, encoding="utf-8")
    js_path.write_text(f"window.__BDS_DATA__ = {json_str};\n", encoding="utf-8")

    print(
        f"[updatebds] Wrote {json_path} ({json_path.stat().st_size / 1024:.1f} KB) "
        f"and {js_path.name}"
    )


if __name__ == "__main__":
    main()
