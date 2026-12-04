#!/usr/bin/env python3
"""
Team name normalization and resolver between live fixture feeds (ESPN / football-data)
and the historical football-data.co.uk SQLite database.
"""

from __future__ import annotations

import difflib
import re
import sqlite3
import unicodedata
from typing import Dict, Iterable, List, Optional, Set, Tuple

# Country / league grouping so fuzzy matches prefer teams from the same country
ESPN_TO_DIVS: Dict[str, List[str]] = {
    "eng.1": ["E0", "E1", "E2", "E3"],
    "eng.2": ["E1", "E0", "E2", "E3"],
    "eng.3": ["E2", "E1", "E3", "E0"],
    "eng.4": ["E3", "E2", "E1", "E0"],
    "esp.1": ["SP1", "SP2"],
    "esp.2": ["SP2", "SP1"],
    "ger.1": ["D1", "D2"],
    "ger.2": ["D2", "D1"],
    "ita.1": ["I1", "I2"],
    "ita.2": ["I2", "I1"],
    "fra.1": ["F1", "F2"],
    "fra.2": ["F2", "F1"],
    "ned.1": ["N1"],
    "bel.1": ["B1"],
    "por.1": ["P1"],
    "tur.1": ["T1"],
    "gre.1": ["G1"],
    "sco.1": ["SC0", "SC1"],
    "sco.2": ["SC1", "SC0"],
}

# Explicit aliases: normalized_input -> exact football-data.co.uk team name (or list of variants)
EXPLICIT_ALIASES: Dict[str, List[str]] = {
    # England
    "manchester city": ["Man City"],
    "manchester united": ["Man United"],
    "tottenham hotspur": ["Tottenham"],
    "wolverhampton wanderers": ["Wolves"],
    "nottingham forest": ["Nott'm Forest"],
    "west ham united": ["West Ham"],
    "newcastle united": ["Newcastle"],
    "brighton hove albion": ["Brighton"],
    "brighton and hove albion": ["Brighton"],
    "leicester city": ["Leicester"],
    "leeds united": ["Leeds"],
    "ipswich town": ["Ipswich"],
    "queens park rangers": ["QPR"],
    "west bromwich albion": ["West Brom"],
    "sheffield wednesday": ["Sheffield Weds"],
    "sheffield united": ["Sheffield United"],
    "blackburn rovers": ["Blackburn"],
    "norwich city": ["Norwich"],
    "coventry city": ["Coventry"],
    "cardiff city": ["Cardiff"],
    "swansea city": ["Swansea"],
    "hull city": ["Hull"],
    "stoke city": ["Stoke"],
    "bristol city": ["Bristol City"],
    "birmingham city": ["Birmingham"],
    "preston north end": ["Preston"],
    "plymouth argyle": ["Plymouth"],
    "oxford united": ["Oxford"],
    "derby county": ["Derby"],
    "luton town": ["Luton"],
    "huddersfield town": ["Huddersfield"],
    "rotherham united": ["Rotherham"],
    "bolton wanderers": ["Bolton"],
    "wigan athletic": ["Wigan"],
    "charlton athletic": ["Charlton"],
    "peterborough united": ["Peterboro"],
    "wycombe wanderers": ["Wycombe"],
    "milton keynes dons": ["Milton Keynes Dons"],
    "mk dons": ["Milton Keynes Dons"],
    "afc wimbledon": ["AFC Wimbledon", "Wimbledon"],
    "cambridge united": ["Cambridge"],
    "colchester united": ["Colchester"],
    "carlisle united": ["Carlisle"],
    "doncaster rovers": ["Doncaster"],
    "bristol rovers": ["Bristol Rvs"],
    "burton albion": ["Burton"],
    "crewe alexandra": ["Crewe"],
    "exeter city": ["Exeter"],
    "lincoln city": ["Lincoln"],
    "northampton town": ["Northampton"],
    "shrewsbury town": ["Shrewsbury"],
    "stevenage": ["Stevenage"],
    "stockport county": ["Stockport"],
    "swindon town": ["Swindon"],
    "tranmere rovers": ["Tranmere"],
    "mansfield town": ["Mansfield"],
    "crawley town": ["Crawley Town"],
    "notts county": ["Notts County"],
    "grimsby town": ["Grimsby"],
    "harrogate town": ["Harrogate"],
    "accrington stanley": ["Accrington"],
    "barrow": ["Barrow"],
    "bradford city": ["Bradford"],
    "cheltenham town": ["Cheltenham"],
    "fleetwood town": ["Fleetwood Town"],
    "gillingham": ["Gillingham"],
    "morecambe": ["Morecambe"],
    "newport county": ["Newport County"],
    "port vale": ["Port Vale"],
    "salford city": ["Salford"],
    "walsall": ["Walsall"],
    "wrexham": ["Wrexham"],
    # Spain
    "atletico madrid": ["Ath Madrid"],
    "atletico de madrid": ["Ath Madrid"],
    "athletic club": ["Ath Bilbao"],
    "athletic bilbao": ["Ath Bilbao"],
    "espanyol": ["Espanol"],
    "rcd espanyol": ["Espanol"],
    "real sociedad": ["Sociedad"],
    "real betis": ["Betis"],
    "celta vigo": ["Celta"],
    "rc celta": ["Celta"],
    "rayo vallecano": ["Vallecano"],
    "deportivo alaves": ["Alaves"],
    "alaves": ["Alaves"],
    "real valladolid": ["Valladolid"],
    "real mallorca": ["Mallorca"],
    "rcd mallorca": ["Mallorca"],
    "ud las palmas": ["Las Palmas"],
    "cd leganes": ["Leganes"],
    "real oviedo": ["Oviedo"],
    "sporting gijon": ["Sp Gijon"],
    "real zaragoza": ["Zaragoza"],
    "deportivo la coruna": ["La Coruna"],
    "deportivo": ["La Coruna"],
    "racing santander": ["Santander"],
    "racing ferrol": ["Ferrol"],
    "sd eibar": ["Eibar"],
    "sd huesca": ["Huesca"],
    "cd mirandes": ["Mirandes"],
    "cd tenerife": ["Tenerife"],
    "elche cf": ["Elche"],
    "levante ud": ["Levante"],
    "almeria": ["Almeria"],
    "granada cf": ["Granada"],
    "cadiz cf": ["Cadiz"],
    "burgos cf": ["Burgos"],
    "albacete balompie": ["Albacete"],
    "fc cartagena": ["Cartagena"],
    "cd castello": ["Castellon"],
    "cd castellon": ["Castellon"],
    "cordoba cf": ["Cordoba"],
    "malaga cf": ["Malaga"],
    # Germany
    "bayern munich": ["Bayern Munich"],
    "fc bayern munchen": ["Bayern Munich"],
    "borussia dortmund": ["Dortmund"],
    "borussia monchengladbach": ["M'gladbach"],
    "eintracht frankfurt": ["Ein Frankfurt"],
    "bayer leverkusen": ["Leverkusen"],
    "bayer 04 leverkusen": ["Leverkusen"],
    "rb leipzig": ["RB Leipzig"],
    "vfb stuttgart": ["Stuttgart"],
    "sc freiburg": ["Freiburg"],
    "tsg hoffenheim": ["Hoffenheim"],
    "vfl wolfsburg": ["Wolfsburg"],
    "werder bremen": ["Werder Bremen"],
    "sv werder bremen": ["Werder Bremen"],
    "1 fc union berlin": ["Union Berlin"],
    "union berlin": ["Union Berlin"],
    "1 fsv mainz 05": ["Mainz"],
    "mainz": ["Mainz"],
    "mainz 05": ["Mainz"],
    "fc augsburg": ["Augsburg"],
    "1 fc heidenheim": ["Heidenheim"],
    "1 fc heidenheim 1846": ["Heidenheim"],
    "vfl bochum": ["Bochum"],
    "fc st pauli": ["St Pauli"],
    "holstein kiel": ["Holstein Kiel"],
    "1 fc koln": ["FC Koln"],
    "fc koln": ["FC Koln"],
    "fc cologne": ["FC Koln"],
    "cologne": ["FC Koln"],
    "hamburger sv": ["Hamburg"],
    "hertha bsc": ["Hertha"],
    "hertha berlin": ["Hertha"],
    "fc schalke 04": ["Schalke 04"],
    "fortuna dusseldorf": ["Fortuna Dusseldorf"],
    "hannover 96": ["Hannover"],
    "1 fc nurnberg": ["Nurnberg"],
    "1 fc kaiserslautern": ["Kaiserslautern"],
    "karlsruher sc": ["Karlsruhe"],
    "sc paderborn 07": ["Paderborn"],
    "paderborn": ["Paderborn"],
    "spvgg greuther furth": ["Greuther Furth"],
    "sv darmstadt 98": ["Darmstadt"],
    "sv elversberg": ["Elversberg"],
    "1 fc magdeburg": ["Magdeburg"],
    "eintracht braunschweig": ["Braunschweig"],
    "ssv jahn regensburg": ["Regensburg"],
    "ssv ulm 1846": ["Ulm"],
    "preussen munster": ["Preussen Munster"],
    "arminia bielefeld": ["Bielefeld"],
    "dynamo dresden": ["Dresden"],
    "energie cottbus": ["Cottbus"],
    "vfl osnabruck": ["Osnabruck"],
    "hansa rostock": ["Hansa Rostock"],
    "wehen wiesbaden": ["Wehen"],
    "stuttgarter kickers": ["Stuttgarter K"],
    "tsv 1860 munich": ["Munich 1860"],
    # Italy
    "internazionale": ["Inter"],
    "inter milan": ["Inter"],
    "ac milan": ["Milan"],
    "as roma": ["Roma"],
    "ss lazio": ["Lazio"],
    "ssc napoli": ["Napoli"],
    "hellas verona": ["Verona"],
    "atalanta bc": ["Atalanta"],
    "acf fiorentina": ["Fiorentina"],
    "bologna fc": ["Bologna"],
    "torino fc": ["Torino"],
    "udinese calcio": ["Udinese"],
    "genoa cfc": ["Genoa"],
    "cagliari calcio": ["Cagliari"],
    "empoli fc": ["Empoli"],
    "us lecce": ["Lecce"],
    "parma calcio": ["Parma"],
    "como 1907": ["Como"],
    "venezia fc": ["Venezia"],
    "ac monza": ["Monza"],
    "uc sampdoria": ["Sampdoria"],
    "pisa sc": ["Pisa"],
    "us sassuolo": ["Sassuolo"],
    "spezia calcio": ["Spezia"],
    "us cremonese": ["Cremonese"],
    "palermo fc": ["Palermo"],
    "brescia calcio": ["Brescia"],
    "ssc bari": ["Bari"],
    "frosinone calcio": ["Frosinone"],
    "salernitana": ["Salernitana"],
    "modena fc": ["Modena"],
    "cesena fc": ["Cesena"],
    "juve stabia": ["Juve Stabia"],
    "mantova": ["Mantova"],
    "carrarese": ["Carrarese"],
    "catanzaro": ["Catanzaro"],
    "cosenza": ["Cosenza"],
    "cittadella": ["Cittadella"],
    "reggiana": ["Reggiana"],
    "sudtirol": ["Sudtirol"],
    # France
    "paris saint germain": ["Paris SG"],
    "psg": ["Paris SG"],
    "olympique de marseille": ["Marseille"],
    "olympique marseille": ["Marseille"],
    "olympique lyonnais": ["Lyon"],
    "olympique lyon": ["Lyon"],
    "as monaco": ["Monaco"],
    "losc lille": ["Lille"],
    "ogc nice": ["Nice"],
    "stade rennais": ["Rennes"],
    "rc lens": ["Lens"],
    "stade brestois": ["Brest"],
    "stade brestois 29": ["Brest"],
    "stade de reims": ["Reims"],
    "rc strasbourg": ["Strasbourg"],
    "rc strasbourg alsace": ["Strasbourg"],
    "toulouse fc": ["Toulouse"],
    "fc nantes": ["Nantes"],
    "montpellier hsc": ["Montpellier"],
    "aj auxerre": ["Auxerre"],
    "angers sco": ["Angers"],
    "le havre ac": ["Le Havre"],
    "as saint etienne": ["St Etienne"],
    "saint etienne": ["St Etienne"],
    "clermont foot": ["Clermont"],
    "clermont foot 63": ["Clermont"],
    "fc metz": ["Metz"],
    "fc lorient": ["Lorient"],
    "paris fc": ["Paris FC"],
    "stade laval": ["Laval"],
    "stade lavallois": ["Laval"],
    "fc annecy": ["Annecy"],
    "pau": ["Pau FC"],
    "pau fc": ["Pau FC"],
    "us boulogne": ["Boulogne"],
    "boulogne": ["Boulogne"],
    "fc sochaux": ["Sochaux"],
    "sochaux": ["Sochaux"],
    "dijon fco": ["Dijon"],
    "en avant guingamp": ["Guingamp"],
    "grenoble foot 38": ["Grenoble"],
    "sc bastia": ["Bastia"],
    "sm caen": ["Caen"],
    "amiens sc": ["Amiens"],
    "ac ajaccio": ["Ajaccio"],
    "es troyes ac": ["Troyes"],
    "rodez aveyron": ["Rodez"],
    "usl dunkerque": ["Dunkerque"],
    "red star": ["Red Star"],
    "martigues": ["Martigues"],
    # Netherlands
    "psv eindhoven": ["PSV Eindhoven"],
    "psv": ["PSV Eindhoven"],
    "az alkmaar": ["AZ Alkmaar"],
    "az": ["AZ Alkmaar"],
    "fc twente": ["Twente"],
    "fc utrecht": ["Utrecht"],
    "fc groningen": ["Groningen"],
    "sc heerenveen": ["Heerenveen"],
    "nec nijmegen": ["Nijmegen", "NEC"],
    "nec": ["Nijmegen", "NEC"],
    "nac breda": ["NAC Breda"],
    "fortuna sittard": ["For Sittard"],
    "go ahead eagles": ["Go Ahead Eagles"],
    "sparta rotterdam": ["Sparta Rotterdam"],
    "pec zwolle": ["Zwolle"],
    "heracles almelo": ["Heracles"],
    "rkc waalwijk": ["Waalwijk"],
    "almere city": ["Almere City"],
    "willem ii": ["Willem II"],
    "sc telstar": ["Telstar"],
    "telstar": ["Telstar"],
    # Portugal
    "sporting cp": ["Sp Lisbon"],
    "sporting lisbon": ["Sp Lisbon"],
    "sporting braga": ["Sp Braga"],
    "sc braga": ["Sp Braga"],
    "sl benfica": ["Benfica"],
    "fc porto": ["Porto"],
    "vitoria guimaraes": ["Guimaraes"],
    "vitoria sc": ["Guimaraes"],
    "cs maritimo": ["Maritimo"],
    "maritimo": ["Maritimo"],
    "fc famalicao": ["Famalicao"],
    "casa pia ac": ["Casa Pia"],
    "gil vicente fc": ["Gil Vicente"],
    "rio ave fc": ["Rio Ave"],
    "estoril praia": ["Estoril"],
    "boavista fc": ["Boavista"],
    "moreirense fc": ["Moreirense"],
    "fc arouca": ["Arouca"],
    "cd santa clara": ["Santa Clara"],
    "cd nacional": ["Nacional"],
    "estrela amadora": ["Estrela"],
    "sc farense": ["Farense"],
    "avs": ["AVS"],
    # Belgium
    "club brugge": ["Club Brugge"],
    "rsc anderlecht": ["Anderlecht"],
    "krc genk": ["Genk"],
    "kaa gent": ["Gent"],
    "royal antwerp": ["Antwerp"],
    "standard liege": ["Standard"],
    "union saint gilloise": ["St. Gilloise"],
    "royale union saint gilloise": ["St. Gilloise"],
    "kv mechelen": ["Mechelen"],
    "cercle brugge": ["Cercle Brugge"],
    "sporting charleroi": ["Charleroi"],
    "oh leuven": ["Oud-Heverlee Leuven", "OH Leuven"],
    "sint truiden": ["St Truiden"],
    "kvc westerlo": ["Westerlo"],
    "kv kortrijk": ["Kortrijk"],
    "fcv dender": ["Dender"],
    "beerschot": ["Beerschot VA", "Beerschot"],
    # Turkey
    "caykur rizespor": ["Rizespor"],
    "istanbul basaksehir": ["Buyuksehyr", "Basaksehir"],
    "basaksehir": ["Buyuksehyr", "Basaksehir"],
    "fenerbahce": ["Fenerbahce"],
    "besiktas": ["Besiktas"],
    "galatasaray": ["Galatasaray"],
    "trabzonspor": ["Trabzonspor"],
    "goztepe": ["Goztep", "Goztepe"],
    "kasimpasa": ["Kasimpasa"],
    "sivasspor": ["Sivasspor"],
    "konyaspor": ["Konyaspor"],
    "alanyaspor": ["Alanyaspor"],
    "antalyaspor": ["Antalyaspor"],
    "gaziantep fk": ["Gaziantep"],
    "kayserispor": ["Kayserispor"],
    "samsunspor": ["Samsunspor"],
    "eyupspor": ["Eyupspor"],
    "bodrumspor": ["Bodrumspor"],
    "hatayspor": ["Hatayspor"],
    "adana demirspor": ["Ad. Demirspor"],
    "amed sfk": ["Amedspor"],
    "amed": ["Amedspor"],
    # Greece
    "olympiacos": ["Olympiakos"],
    "olympiakos": ["Olympiakos"],
    "aek athens": ["AEK"],
    "paok salonika": ["PAOK"],
    "paok": ["PAOK"],
    "aris thessaloniki": ["Aris"],
    "ofi crete": ["OFI Crete"],
    "asteras tripolis": ["Asteras Tripolis"],
    "atromitos": ["Atromitos"],
    "panetolikos": ["Panetolikos"],
    "volos nfc": ["Volos NFC"],
    "lamia": ["Lamia"],
    "panserraikos": ["Panserraikos"],
    "levadiakos": ["Levadiakos"],
    "kallithea": ["Athens Kallithea", "Kallithea"],
    # Scotland
    "heart of midlothian": ["Hearts"],
    "hearts": ["Hearts"],
    "hibernian": ["Hibernian"],
    "dundee united": ["Dundee United"],
    "st mirren": ["St Mirren"],
    "st johnstone": ["St Johnstone"],
    "ross county": ["Ross County"],
    "kilmarnock": ["Kilmarnock"],
    "motherwell": ["Motherwell"],
    "aberdeen": ["Aberdeen"],
    "inverness caledonian thistle": ["Inverness C"],
    "ayr united": ["Ayr"],
}

STRIP_TOKENS = {
    "fc", "cf", "sc", "sv", "vfl", "vfb", "tsg", "as", "ac", "ss", "us",
    "rc", "ogc", "aj", "sm", "cd", "ud", "sd", "rcd", "ad", "gd", "sk",
    "fk", "nk", "afc", "osc", "fco", "usl", "ssc", "cfc", "hsc", "sco",
    "ac", "uc", "bc", "acf", "sl", "krc", "kaa", "rsc", "kv", "kvc",
    "cs", "spvgg", "1", "04", "05", "07", "09", "96", "98", "29", "63",
    "1846", "1899", "1907", "1909", "de", "la", "club", "calcio", "foot",
}


def strip_accents(s: str) -> str:
    nfkd = unicodedata.normalize("NFKD", s)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def normalize_basic(name: str) -> str:
    s = strip_accents(name).lower()
    s = s.replace("&", " and ").replace("'", " ").replace("-", " ").replace(".", " ")
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def normalize_core(name: str) -> str:
    tokens = [t for t in normalize_basic(name).split() if t not in STRIP_TOKENS]
    return " ".join(tokens) if tokens else normalize_basic(name)


class TeamResolver:
    """Resolves external team names (e.g. ESPN) to exact `home_team`/`away_team` values in history.sqlite."""

    def __init__(self, conn: sqlite3.Connection) -> None:
        self.all_teams: Set[str] = set()
        self.teams_by_div: Dict[str, Set[str]] = {}
        self.norm_map_all: Dict[str, List[str]] = {}
        self.core_map_all: Dict[str, List[str]] = {}
        self.team_match_counts: Dict[str, int] = {}

        cur = conn.execute(
            """
            SELECT div, home_team, COUNT(*) as cnt
            FROM matches
            GROUP BY div, home_team
            """
        )
        for div, team, cnt in cur.fetchall():
            self.all_teams.add(team)
            self.teams_by_div.setdefault(div, set()).add(team)
            self.team_match_counts[team] = self.team_match_counts.get(team, 0) + cnt

        for team in self.all_teams:
            nb = normalize_basic(team)
            nc = normalize_core(team)
            self.norm_map_all.setdefault(nb, []).append(team)
            self.core_map_all.setdefault(nc, []).append(team)

    def _pick_best(self, candidates: Iterable[str], preferred_divs: Optional[List[str]] = None) -> Optional[str]:
        cands = list(set(candidates))
        if not cands:
            return None
        if len(cands) == 1:
            return cands[0]
        if preferred_divs:
            for d in preferred_divs:
                div_teams = self.teams_by_div.get(d, set())
                in_div = [c for c in cands if c in div_teams]
                if in_div:
                    return max(in_div, key=lambda t: self.team_match_counts.get(t, 0))
        return max(cands, key=lambda t: self.team_match_counts.get(t, 0))

    def resolve(self, raw_name: str, espn_league: Optional[str] = None) -> List[str]:
        """
        Return a list of matching DB team names (usually 1, occasionally 2 if football-data
        renamed a club across seasons, e.g. 'Buyuksehyr' & 'Basaksehir' or 'NEC' & 'Nijmegen').
        """
        if not raw_name:
            return []

        pref_divs = ESPN_TO_DIVS.get(espn_league or "", [])
        # Build search pool scoped to country first, then global fallback
        scoped_teams: Set[str] = set()
        for d in pref_divs:
            scoped_teams |= self.teams_by_div.get(d, set())

        # 1. Exact match in DB
        if raw_name in self.all_teams:
            return [raw_name]

        nb = normalize_basic(raw_name)
        nc = normalize_core(raw_name)

        # 2. Explicit alias table
        for key in (nb, nc):
            if key in EXPLICIT_ALIASES:
                found = [t for t in EXPLICIT_ALIASES[key] if t in self.all_teams]
                if found:
                    return found

        # 3. Exact normalized match
        if nb in self.norm_map_all:
            best = self._pick_best(self.norm_map_all[nb], pref_divs)
            if best:
                return [best]

        # 4. Core token normalized match (stripped FC/SC/AS/etc.)
        if nc in self.core_map_all:
            best = self._pick_best(self.core_map_all[nc], pref_divs)
            if best:
                return [best]

        # 5. Substring / fuzzy match inside scoped country first, then all teams
        for pool in ([scoped_teams, self.all_teams] if scoped_teams else [self.all_teams]):
            best_score = 0.0
            best_team: Optional[str] = None
            for cand in pool:
                c_nb = normalize_basic(cand)
                c_nc = normalize_core(cand)
                # Direct token match bonus
                if nc and c_nc and (nc == c_nc):
                    return [cand]
                s1 = difflib.SequenceMatcher(None, nb, c_nb).ratio()
                s2 = difflib.SequenceMatcher(None, nc, c_nc).ratio()
                score = max(s1, s2)
                # Bonus if shorter core name is a full token inside longer name
                if len(c_nc) >= 4 and (c_nc in nc.split() or nc in c_nc.split()):
                    score = max(score, 0.88)
                if score > best_score:
                    best_score = score
                    best_team = cand
            threshold = 0.74 if pool is scoped_teams else 0.84
            if best_team and best_score >= threshold:
                return [best_team]

        return []
