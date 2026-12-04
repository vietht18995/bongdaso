#!/usr/bin/env python3
"""
Download and index European football historical results & betting odds (2005/06 -> present)
from football-data.co.uk into a fast local SQLite database.

Historical seasons (finished) are cached on disk and never re-downloaded unless --force is passed.
Only the current active season is refreshed on incremental updates (--current-only).
"""

from __future__ import annotations

import argparse
import csv
import io
import os
import sqlite3
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
CACHE_DIR = DATA_DIR / "csv_cache"
DB_PATH = DATA_DIR / "history.sqlite"

# All major European leagues covered by football-data.co.uk (2005/06 -> present)
LEAGUES: Dict[str, Dict[str, str]] = {
    "E0": {"name": "Premier League", "country": "Anh", "espn": "eng.1"},
    "E1": {"name": "Championship", "country": "Anh", "espn": "eng.2"},
    "E2": {"name": "League One", "country": "Anh", "espn": "eng.3"},
    "E3": {"name": "League Two", "country": "Anh", "espn": "eng.4"},
    "SP1": {"name": "La Liga", "country": "Tây Ban Nha", "espn": "esp.1"},
    "SP2": {"name": "La Liga 2", "country": "Tây Ban Nha", "espn": "esp.2"},
    "D1": {"name": "Bundesliga", "country": "Đức", "espn": "ger.1"},
    "D2": {"name": "2. Bundesliga", "country": "Đức", "espn": "ger.2"},
    "I1": {"name": "Serie A", "country": "Ý", "espn": "ita.1"},
    "I2": {"name": "Serie B", "country": "Ý", "espn": "ita.2"},
    "F1": {"name": "Ligue 1", "country": "Pháp", "espn": "fra.1"},
    "F2": {"name": "Ligue 2", "country": "Pháp", "espn": "fra.2"},
    "N1": {"name": "Eredivisie", "country": "Hà Lan", "espn": "ned.1"},
    "B1": {"name": "Pro League", "country": "Bỉ", "espn": "bel.1"},
    "P1": {"name": "Primeira Liga", "country": "Bồ Đào Nha", "espn": "por.1"},
    "T1": {"name": "Süper Lig", "country": "Thổ Nhĩ Kỳ", "espn": "tur.1"},
    "G1": {"name": "Super League", "country": "Hy Lạp", "espn": "gre.1"},
    "SC0": {"name": "Scottish Premiership", "country": "Scotland", "espn": "sco.1"},
    "SC1": {"name": "Scottish Championship", "country": "Scotland", "espn": "sco.2"},
}


def current_season_start_year(ref_date: Optional[datetime] = None) -> int:
    dt = ref_date or datetime.now(timezone.utc)
    # European football season starts around July/August
    return dt.year if dt.month >= 7 else dt.year - 1


def season_code(start_year: int) -> str:
    return f"{start_year % 100:02d}{(start_year + 1) % 100:02d}"


def season_label(start_year: int) -> str:
    return f"{start_year}/{str(start_year + 1)[-2:]}"


def get_seasons(start_year: int = 2005, end_year: Optional[int] = None) -> List[int]:
    if end_year is None:
        end_year = current_season_start_year()
    return list(range(start_year, end_year + 1))


def parse_date(raw: str) -> Optional[str]:
    if not raw:
        return None
    raw = raw.strip()
    for fmt in ("%d/%m/%Y", "%d/%m/%y", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(raw, fmt)
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def parse_int(val: Optional[str]) -> Optional[int]:
    if val is None:
        return None
    val = val.strip()
    if not val:
        return None
    try:
        return int(float(val))
    except ValueError:
        return None


def parse_float(val: Optional[str]) -> Optional[float]:
    if val is None:
        return None
    val = val.strip()
    if not val:
        return None
    try:
        v = float(val)
        return round(v, 3) if v > 0 else None
    except ValueError:
        return None


def parse_signed_float(val: Optional[str]) -> Optional[float]:
    if val is None:
        return None
    val = val.strip()
    if not val:
        return None
    try:
        return round(float(val), 2)
    except ValueError:
        return None


def pick_odds_triple(
    row: Dict[str, str],
    candidates: List[Tuple[str, str, str]],
) -> Tuple[Optional[float], Optional[float], Optional[float], Optional[str]]:
    for h_col, d_col, a_col in candidates:
        h = parse_float(row.get(h_col))
        d = parse_float(row.get(d_col))
        a = parse_float(row.get(a_col))
        if h and d and a:
            src = h_col[:-1]
            return h, d, a, src
    return None, None, None, None


def pick_odds_pair(
    row: Dict[str, str],
    candidates: List[Tuple[str, str]],
) -> Tuple[Optional[float], Optional[float]]:
    for c1, c2 in candidates:
        v1 = parse_float(row.get(c1))
        v2 = parse_float(row.get(c2))
        if v1 and v2:
            return v1, v2
    return None, None


ODDS_1X2_PRIORITY = [
    ("AvgH", "AvgD", "AvgA"),
    ("BbAvH", "BbAvD", "BbAvA"),
    ("B365H", "B365D", "B365A"),
    ("PSH", "PSD", "PSA"),
    ("BWH", "BWD", "BWA"),
    ("WHH", "WHD", "WHA"),
    ("IWH", "IWD", "IWA"),
    ("VCH", "VCD", "VCA"),
    ("LBH", "LBD", "LBA"),
    ("GBH", "GBD", "GBA"),
]

ODDS_OU25_PRIORITY = [
    ("Avg>2.5", "Avg<2.5"),
    ("BbAv>2.5", "BbAv<2.5"),
    ("B365>2.5", "B365<2.5"),
    ("P>2.5", "P<2.5"),
]

ODDS_AH_PRIORITY = [
    ("AvgAHH", "AvgAHA"),
    ("BbAvAHH", "BbAvAHA"),
    ("B365AHH", "B365AHA"),
    ("PAHH", "PAHA"),
]


def download_csv(start_year: int, div: str, force: bool = False) -> Tuple[int, str, Optional[Path], str]:
    scode = season_code(start_year)
    season_dir = CACHE_DIR / scode
    season_dir.mkdir(parents=True, exist_ok=True)
    target = season_dir / f"{div}.csv"

    if target.exists() and not force and target.stat().st_size > 100:
        return start_year, div, target, "cached"

    url = f"https://www.football-data.co.uk/mmz4281/{scode}/{div}.csv"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (compatible; BongDaSoBot/1.0)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            content = resp.read()
        if len(content) < 50 or b"<html" in content[:300].lower():
            return start_year, div, None, "empty"
        target.write_bytes(content)
        return start_year, div, target, "downloaded"
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return start_year, div, None, "404"
        return start_year, div, None, f"http_{e.code}"
    except Exception as e:
        return start_year, div, None, f"err:{type(e).__name__}"


def parse_csv_file(path: Path, start_year: int, div: str) -> List[Tuple]:
    raw_bytes = path.read_bytes()
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    # Clean NUL bytes if any exist in old CSVs
    text = text.replace("\x00", "")
    reader = csv.DictReader(io.StringIO(text))
    s_label = season_label(start_year)
    rows_out: List[Tuple] = []

    for row in reader:
        if not row:
            continue
        date_iso = parse_date(row.get("Date") or "")
        home = (row.get("HomeTeam") or row.get("Home") or "").strip()
        away = (row.get("AwayTeam") or row.get("Away") or "").strip()
        fthg = parse_int(row.get("FTHG") or row.get("HG"))
        ftag = parse_int(row.get("FTAG") or row.get("AG"))
        if not date_iso or not home or not away or fthg is None or ftag is None:
            continue

        ftr = (row.get("FTR") or row.get("Res") or "").strip().upper()
        if ftr not in ("H", "D", "A"):
            ftr = "H" if fthg > ftag else ("A" if ftag > fthg else "D")

        hthg = parse_int(row.get("HTHG"))
        htag = parse_int(row.get("HTAG"))
        match_time = (row.get("Time") or "").strip() or None

        odd_h, odd_d, odd_a, odd_src = pick_odds_triple(row, ODDS_1X2_PRIORITY)
        b365_h = parse_float(row.get("B365H"))
        b365_d = parse_float(row.get("B365D"))
        b365_a = parse_float(row.get("B365A"))

        over_25, under_25 = pick_odds_pair(row, ODDS_OU25_PRIORITY)
        ah_line = parse_signed_float(row.get("AHh") or row.get("BbAHh"))
        ah_h, ah_a = pick_odds_pair(row, ODDS_AH_PRIORITY)

        rows_out.append(
            (
                div,
                s_label,
                date_iso,
                match_time,
                home,
                away,
                fthg,
                ftag,
                ftr,
                hthg,
                htag,
                odd_h,
                odd_d,
                odd_a,
                odd_src,
                b365_h,
                b365_d,
                b365_a,
                over_25,
                under_25,
                ah_line,
                ah_h,
                ah_a,
            )
        )
    return rows_out


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;

        CREATE TABLE IF NOT EXISTS matches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            div TEXT NOT NULL,
            season TEXT NOT NULL,
            match_date TEXT NOT NULL,
            match_time TEXT,
            home_team TEXT NOT NULL,
            away_team TEXT NOT NULL,
            fthg INTEGER NOT NULL,
            ftag INTEGER NOT NULL,
            ftr TEXT NOT NULL,
            hthg INTEGER,
            htag INTEGER,
            odd_h REAL,
            odd_d REAL,
            odd_a REAL,
            odd_src TEXT,
            b365_h REAL,
            b365_d REAL,
            b365_a REAL,
            over_25 REAL,
            under_25 REAL,
            ah_line REAL,
            ah_h REAL,
            ah_a REAL,
            UNIQUE(div, match_date, home_team, away_team)
        );

        CREATE INDEX IF NOT EXISTS idx_matches_home_date ON matches(home_team, match_date DESC);
        CREATE INDEX IF NOT EXISTS idx_matches_away_date ON matches(away_team, match_date DESC);
        CREATE INDEX IF NOT EXISTS idx_matches_pair ON matches(home_team, away_team, match_date DESC);
        CREATE INDEX IF NOT EXISTS idx_matches_season_div ON matches(season, div);
        CREATE INDEX IF NOT EXISTS idx_matches_date ON matches(match_date DESC);
        """
    )


def build_database(
    start_year: int = 2005,
    current_only: bool = False,
    force: bool = False,
    workers: int = 6,
) -> Dict[str, int]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    cur_year = current_season_start_year()
    if current_only and DB_PATH.exists():
        seasons = [cur_year]
        force_download = True
    else:
        seasons = get_seasons(start_year, cur_year)
        force_download = force

    tasks = [(yr, div) for yr in seasons for div in LEAGUES.keys()]
    downloaded = 0
    cached = 0
    missing = 0
    files_to_ingest: List[Tuple[int, str, Path]] = []

    print(
        f"[history] Syncing {len(seasons)} season(s) ({seasons[0]}-{seasons[-1]+1}) "
        f"x {len(LEAGUES)} European leagues ({len(tasks)} CSVs)..."
    )
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {
            ex.submit(
                download_csv,
                yr,
                div,
                force_download or (yr == cur_year),
            ): (yr, div)
            for yr, div in tasks
        }
        for fut in as_completed(futs):
            yr, div, path, status = fut.result()
            if status == "downloaded":
                downloaded += 1
            elif status == "cached":
                cached += 1
            else:
                missing += 1
            if path is not None:
                files_to_ingest.append((yr, div, path))

    print(f"[history] CSVs ready: {downloaded} downloaded, {cached} cached, {missing} unavailable.")

    conn = sqlite3.connect(DB_PATH)
    init_db(conn)

    if not current_only and force:
        conn.execute("DELETE FROM matches")
        conn.commit()
    elif current_only:
        cur_lbl = season_label(cur_year)
        conn.execute("DELETE FROM matches WHERE season = ?", (cur_lbl,))
        conn.commit()

    inserted = 0
    insert_sql = """
        INSERT OR REPLACE INTO matches (
            div, season, match_date, match_time, home_team, away_team,
            fthg, ftag, ftr, hthg, htag,
            odd_h, odd_d, odd_a, odd_src,
            b365_h, b365_d, b365_a,
            over_25, under_25, ah_line, ah_h, ah_a
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """

    files_to_ingest.sort(key=lambda x: (x[0], x[1]))
    with conn:
        for yr, div, path in files_to_ingest:
            rows = parse_csv_file(path, yr, div)
            if rows:
                conn.executemany(insert_sql, rows)
                inserted += len(rows)

    total_rows = conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0]
    min_date, max_date = conn.execute("SELECT MIN(match_date), MAX(match_date) FROM matches").fetchone()
    team_count = conn.execute(
        "SELECT COUNT(DISTINCT home_team) FROM matches"
    ).fetchone()[0]
    conn.close()

    size_mb = DB_PATH.stat().st_size / (1024 * 1024)
    print(
        f"[history] SQLite ready: {total_rows:,} matches | {team_count} teams | "
        f"{min_date} -> {max_date} | {size_mb:.1f} MB ({DB_PATH})"
    )
    return {
        "total_matches": total_rows,
        "teams": team_count,
        "min_date": min_date or "",
        "max_date": max_date or "",
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build European football historical database (2005 -> present).")
    parser.add_argument("--start-year", type=int, default=2005, help="First season start year (default: 2005)")
    parser.add_argument("--current-only", action="store_true", help="Only refresh current season CSVs")
    parser.add_argument("--force", action="store_true", help="Force re-download all CSVs and rebuild DB")
    parser.add_argument("--workers", type=int, default=16, help="Concurrent download threads")
    args = parser.parse_args()
    build_database(
        start_year=args.start_year,
        current_only=args.current_only,
        force=args.force,
        workers=args.workers,
    )


if __name__ == "__main__":
    main()
