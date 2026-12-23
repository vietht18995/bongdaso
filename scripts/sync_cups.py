#!/usr/bin/env python3
"""
Sync UEFA competitions (Champions League, Europa League, Conference League)
and major domestic cups (FA Cup, Carabao Cup, Copa del Rey, DFB-Pokal, Coppa Italia, Coupe de France)
from ESPN public scoreboard API into data/history.sqlite.

Completed days older than 2 days are cached in data/espn_cups_cache/YYYYMMDD.json
so incremental daily runs only fetch the last 1-2 days in < 2 seconds.
"""

from __future__ import annotations

import json
import sqlite3
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent.parent
CACHE_DIR = BASE_DIR / "data" / "espn_cups_cache"

BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}

CUP_LEAGUES: List[Dict[str, str]] = [
    {"div": "UCL", "slug": "uefa.champions", "name": "Champions League", "country": "Châu Âu", "flag": "🇪🇺"},
    {"div": "UEL", "slug": "uefa.europa", "name": "Europa League", "country": "Châu Âu", "flag": "🇪🇺"},
    {"div": "UECL", "slug": "uefa.europa.conf", "name": "Conference League", "country": "Châu Âu", "flag": "🇪🇺"},
    {"div": "USC", "slug": "uefa.super_cup", "name": "UEFA Super Cup", "country": "Châu Âu", "flag": "🇪🇺"},
    {"div": "FAC", "slug": "eng.fa", "name": "FA Cup", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿"},
    {"div": "EFL", "slug": "eng.league_cup", "name": "Carabao Cup", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿"},
    {"div": "ECS", "slug": "eng.charity", "name": "FA Community Shield", "country": "Anh", "flag": "🏴󠁧󠁢󠁥󠁮󠁧󠁿"},
    {"div": "CDR", "slug": "esp.copa_del_rey", "name": "Copa del Rey", "country": "Tây Ban Nha", "flag": "🇪🇸"},
    {"div": "SSC", "slug": "esp.super_cup", "name": "Supercopa de España", "country": "Tây Ban Nha", "flag": "🇪🇸"},
    {"div": "DFB", "slug": "ger.dfb_pokal", "name": "DFB-Pokal", "country": "Đức", "flag": "🇩🇪"},
    {"div": "GSC", "slug": "ger.super_cup", "name": "DFL-Supercup", "country": "Đức", "flag": "🇩🇪"},
    {"div": "COI", "slug": "ita.coppa_italia", "name": "Coppa Italia", "country": "Ý", "flag": "🇮🇹"},
    {"div": "ISC", "slug": "ita.super_cup", "name": "Supercoppa Italiana", "country": "Ý", "flag": "🇮🇹"},
    {"div": "CDF", "slug": "fra.coupe_de_france", "name": "Coupe de France", "country": "Pháp", "flag": "🇫🇷"},
    {"div": "FSC", "slug": "fra.super_cup", "name": "Trophée des Champions", "country": "Pháp", "flag": "🇫🇷"},
    {"div": "KNV", "slug": "ned.cup", "name": "KNVB Beker", "country": "Hà Lan", "flag": "🇳🇱"},
    {"div": "SLC", "slug": "sco.cis", "name": "Scottish League Cup", "country": "Scotland", "flag": "🏴󠁧󠁢󠁳󠁣󠁴󠁿"},
]

CUP_DIV_NAMES: Dict[str, str] = {c["div"]: c["name"] for c in CUP_LEAGUES}


def _american_to_decimal(val: Any) -> Optional[float]:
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
        return round(1.0 + (num / 100.0), 3)
    return round(1.0 + (100.0 / abs(num)), 3)


def _season_for_date(dt: datetime) -> str:
    yr = dt.year if dt.month >= 7 else dt.year - 1
    return f"{yr}/{str(yr + 1)[-2:]}"


def _fetch_cup_day_slug(cup: Dict[str, str], date_yyyymmdd: str) -> List[Dict[str, Any]]:
    slug = cup["slug"]
    url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{slug}/scoreboard?dates={date_yyyymmdd}"
    req = urllib.request.Request(url, headers=BROWSER_HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return []

    out: List[Dict[str, Any]] = []
    for ev in data.get("events", []):
        comps = ev.get("competitions") or []
        if not comps:
            continue
        comp = comps[0]
        st_type = (comp.get("status") or {}).get("type") or {}
        if st_type.get("state") != "post":
            continue

        competitors = comp.get("competitors") or []
        hc = next((c for c in competitors if c.get("homeAway") == "home"), None)
        ac = next((c for c in competitors if c.get("homeAway") == "away"), None)
        if not hc or not ac:
            continue
        h_score_s = str(hc.get("score", ""))
        a_score_s = str(ac.get("score", ""))
        if not (h_score_s.isdigit() and a_score_s.isdigit()):
            continue

        fthg = int(h_score_s)
        ftag = int(a_score_s)
        ftr = "H" if fthg > ftag else ("A" if ftag > fthg else "D")

        h_team = ((hc.get("team") or {}).get("displayName") or "").strip()
        a_team = ((ac.get("team") or {}).get("displayName") or "").strip()
        if not h_team or not a_team:
            continue

        kickoff = ev.get("date") or comp.get("date") or ""
        try:
            dt_utc = datetime.fromisoformat(kickoff.replace("Z", "+00:00"))
            match_date = dt_utc.strftime("%Y-%m-%d")
            match_time = dt_utc.strftime("%H:%M")
            season = _season_for_date(dt_utc)
        except Exception:
            match_date = f"{date_yyyymmdd[:4]}-{date_yyyymmdd[4:6]}-{date_yyyymmdd[6:8]}"
            match_time = None
            season = _season_for_date(datetime.strptime(date_yyyymmdd, "%Y%m%d"))

        odd_h = odd_d = odd_a = over_25 = under_25 = ah_line = ah_h = ah_a = None
        odd_src = None
        odds_list = [o for o in (comp.get("odds") or []) if isinstance(o, dict)]
        if odds_list:
            o0 = odds_list[0]
            odd_src = (o0.get("provider") or {}).get("displayName") or "DraftKings"
            ml = o0.get("moneyline") or {}
            odd_h = _american_to_decimal((ml.get("home") or {}).get("close", {}).get("odds")) or _american_to_decimal((o0.get("homeTeamOdds") or {}).get("moneyLine"))
            odd_d = _american_to_decimal((ml.get("draw") or {}).get("close", {}).get("odds")) or _american_to_decimal((o0.get("drawOdds") or {}).get("moneyLine"))
            odd_a = _american_to_decimal((ml.get("away") or {}).get("close", {}).get("odds")) or _american_to_decimal((o0.get("awayTeamOdds") or {}).get("moneyLine"))

            tot = o0.get("total") or {}
            over_25 = _american_to_decimal((tot.get("over") or {}).get("close", {}).get("odds"))
            under_25 = _american_to_decimal((tot.get("under") or {}).get("close", {}).get("odds"))

            sp = o0.get("pointSpread") or {}
            ah_raw = (sp.get("home") or {}).get("close", {}).get("line")
            try:
                ah_line = float(str(ah_raw).replace("+", "")) if ah_raw is not None else None
            except ValueError:
                ah_line = None
            ah_h = _american_to_decimal((sp.get("home") or {}).get("close", {}).get("odds"))
            ah_a = _american_to_decimal((sp.get("away") or {}).get("close", {}).get("odds"))

        out.append(
            {
                "div": cup["div"],
                "slug": slug,
                "season": season,
                "match_date": match_date,
                "match_time": match_time,
                "home_team": h_team,
                "away_team": a_team,
                "fthg": fthg,
                "ftag": ftag,
                "ftr": ftr,
                "odd_h": odd_h,
                "odd_d": odd_d,
                "odd_a": odd_a,
                "odd_src": odd_src,
                "over_25": over_25,
                "under_25": under_25,
                "ah_line": ah_line,
                "ah_h": ah_h,
                "ah_a": ah_a,
            }
        )
    return out


def sync_cups_to_db(
    conn: sqlite3.Connection,
    resolver: Any,
    lookback_days: int = 160,
    workers: int = 24,
) -> int:
    """
    Sync finished UEFA & domestic cup matches over the past `lookback_days` into `history.sqlite`.
    Uses disk cache per day for days > 2 days old so incremental runs only fetch ~2 days.
    """
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    now_utc = datetime.now(timezone.utc)
    today_date = now_utc.date()

    # Check which days are missing from cache (always refresh today and yesterday)
    dates_to_fetch: List[str] = []
    cached_items: List[Dict[str, Any]] = []

    for offset in range(0, lookback_days + 1):
        d = today_date - timedelta(days=offset)
        ymd = d.strftime("%Y%m%d")
        cache_file = CACHE_DIR / f"{ymd}.json"
        if offset >= 2 and cache_file.exists():
            try:
                cached_items.extend(json.loads(cache_file.read_text(encoding="utf-8")))
                continue
            except Exception:
                pass
        dates_to_fetch.append(ymd)

    fetched_by_day: Dict[str, List[Dict[str, Any]]] = {ymd: [] for ymd in dates_to_fetch}
    if dates_to_fetch:
        tasks = [(cup, ymd) for ymd in dates_to_fetch for cup in CUP_LEAGUES]
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = {ex.submit(_fetch_cup_day_slug, cup, ymd): ymd for cup, ymd in tasks}
            for fut in as_completed(futs):
                ymd = futs[fut]
                items = fut.result()
                if items:
                    fetched_by_day[ymd].extend(items)

        today_ymd = today_date.strftime("%Y%m%d")
        yesterday_ymd = (today_date - timedelta(days=1)).strftime("%Y%m%d")
        for ymd, items in fetched_by_day.items():
            # Cache completed days older than yesterday
            if ymd not in (today_ymd, yesterday_ymd):
                try:
                    (CACHE_DIR / f"{ymd}.json").write_text(
                        json.dumps(items, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8",
                    )
                except Exception:
                    pass
            cached_items.extend(items)

    # Deduplicate and resolve team names into DB canonical names
    seen_keys = set()
    rows_to_insert: List[Tuple] = []
    for it in cached_items:
        h_aliases = resolver.resolve(it["home_team"], it["slug"])
        a_aliases = resolver.resolve(it["away_team"], it["slug"])
        h_db = h_aliases[0] if h_aliases else it["home_team"]
        a_db = a_aliases[0] if a_aliases else it["away_team"]

        ukey = (it["div"], it["match_date"], h_db, a_db)
        if ukey in seen_keys:
            continue
        seen_keys.add(ukey)

        rows_to_insert.append(
            (
                it["div"],
                it["season"],
                it["match_date"],
                it["match_time"],
                h_db,
                a_db,
                it["fthg"],
                it["ftag"],
                it["ftr"],
                None,
                None,
                it["odd_h"],
                it["odd_d"],
                it["odd_a"],
                it["odd_src"],
                None,
                None,
                None,
                it["over_25"],
                it["under_25"],
                it["ah_line"],
                it["ah_h"],
                it["ah_a"],
            )
        )

    if rows_to_insert:
        insert_sql = """
            INSERT OR REPLACE INTO matches (
                div, season, match_date, match_time, home_team, away_team,
                fthg, ftag, ftr, hthg, htag,
                odd_h, odd_d, odd_a, odd_src,
                b365_h, b365_d, b365_a,
                over_25, under_25, ah_line, ah_h, ah_a
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        with conn:
            conn.executemany(insert_sql, rows_to_insert)

    print(
        f"[cups] Synced {len(rows_to_insert)} UEFA & domestic cup matches "
        f"(fetched {len(dates_to_fetch)} day(s), cached {lookback_days + 1 - len(dates_to_fetch)} day(s))."
    )
    return len(rows_to_insert)
