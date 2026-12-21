#!/usr/bin/env python3
"""Automatic 118-feed Turkish commodity-exchange + TCMB FX price updater for fiyatlar.json.

Uses Python 3 standard library only (zero pip dependencies).
Fetches live public data from:
  1. Polatli Commodity Exchange JSON API (daily with monthly fallback)
  2. Gaziantep Commodity Exchange HTML bulletin (daily with monthly fallback)
  3. TCMB official XML exchange rate feed (USD/TRY ForexSelling)

Pricing tiers (all 118 feeds covered, wholesale TRY/kg):
  - Direct ('direct'): volume-weighted exchange quotes & cross-exchange median
    with sanity bounds and single-run +/-55% anomaly guard.
  - Indexed ('indexed'): mechanical derivatives + bounded category/basket index
    for non-quoted domestic forages, grains, meals, byproducts, compound feeds
    (55% grain + 30% protein + 15% byproduct), and damped domestic minerals.
  - FX ('fx'): imported minerals, buffers, bypass fats, NPN, and amino acids
    scaled proportionally by TCMB USD/TRY movement (bounded +/-25% per run).
"""

from __future__ import annotations

import argparse
import datetime as dt
import html.parser
import json
import math
import pathlib
import re
import ssl
import statistics
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from typing import Dict, List, Optional, Set, Tuple

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36"
)
TIMEOUT_SEC = 20

POLATLI_DAILY_URL = "https://bulten.polatliborsa.org.tr/BultenGunluk.ashx"
POLATLI_MONTHLY_URL = "https://bulten.polatliborsa.org.tr/BultenAylik.ashx"
GTB_DAILY_URL = "https://www.gtb.org.tr/gunluk-bulten"
GTB_MONTHLY_URL = "https://www.gtb.org.tr/aylik-bulten"
TCMB_URL = "https://www.tcmb.gov.tr/kurlar/today.xml"

SOURCE_LABEL = "Otomatik Türkiye Piyasa Senkronizasyonu"
TRT_TZ = dt.timezone(dt.timedelta(hours=3))

# Complete 118-feed pricing partition (no duplicates, no omissions)
FX_FEEDS: Tuple[str, ...] = (
    "vitmin",
    "dcp",
    "mcp",
    "soda",
    "k2co3",
    "mgo",
    "anionic_salt",
    "yeast_buffer",
    "rp_met",
    "rp_lys",
    "choline",
    "niacin",
    "urea",
    "slow_urea",
    "veg_oil",
    "bypass_fat",
    "glycerol",
    "propylene_glycol",
    "blood_meal",
)

DOMESTIC_MINERAL_FEEDS: Tuple[str, ...] = (
    "salt",
    "limestone",
    "bentonite",
    "zeolite",
)

COMPOUND_FEEDS: Tuple[str, ...] = (
    "pellet16",
    "pellet18",
    "pellet19",
    "pellet21",
    "pellet22",
    "dry_cow_feed",
    "heifer_feed",
    "transition_feed",
    "calf_starter",
)

FORAGE_FEEDS: Tuple[str, ...] = (
    "corn_silage",
    "alfalfa_hay",
    "alfalfa_silage",
    "wheat_straw",
    "barley_straw",
    "oat_hay",
    "vetch_silage",
    "barley_silage",
    "wheat_silage",
    "triticale_silage",
    "meadow_hay",
    "ryegrass_hay",
    "ryegrass_silage",
    "sainfoin_hay",
    "sorghum_silage",
    "corn_stover",
    "fresh_alfalfa",
    "fresh_grass",
    "vetch_triticale_sil",
    "vetch_barley_sil",
    "oat_silage",
    "rye_silage",
    "earlage",
    "alfalfa_pellet",
    "vetch_hay",
    "lentil_straw",
    "chickpea_straw",
    "rice_straw",
    "fresh_ryegrass",
    "fodder_beet",
)

GRAIN_FEEDS: Tuple[str, ...] = (
    "barley",
    "barley_ground",
    "corn",
    "corn_flaked",
    "wheat_ground",
    "oats",
    "triticale",
    "rye",
    "sorghum_grain",
    "carob",
    "hm_corn",
    "barley_flaked",
    "broken_rice",
    "millet",
    "pea_grain",
    "faba_bean",
    "bakery_waste",
)

PROTEIN_FEEDS: Tuple[str, ...] = (
    "soy",
    "soy48",
    "fullfat_soy",
    "sunflower",
    "sunflower36",
    "csm28",
    "csm36",
    "cottonseed_whole",
    "canola_meal",
    "corn_gluten_feed",
    "corn_gluten_meal",
    "flax_meal",
    "bypass_soy",
    "bypass_canola",
    "peanut_meal",
    "sesame_meal",
    "safflower_meal",
    "hazelnut_meal",
    "wheat_ddgs",
)

BYPRODUCT_FEEDS: Tuple[str, ...] = (
    "beet_pulp",
    "beet_pulp_dry",
    "wheat_bran",
    "wheat_midds",
    "wheat_bonkalite",
    "corn_ddgs",
    "brewers_wet",
    "brewers_dry",
    "molasses",
    "grape_pomace",
    "soyhulls",
    "rice_bran",
    "rice_bran_defat",
    "corn_bran",
    "corn_germ_meal",
    "citrus_pulp_dry",
    "apple_pomace_wet",
    "tomato_pomace_dry",
    "malt_sprouts",
    "olive_pomace",
)

# Absolute sanity bounds in TRY/kg
SANITY_BOUNDS: Dict[str, Tuple[float, float]] = {
    "barley": (5.0, 40.0),
    "corn": (5.0, 40.0),
    "hm_corn": (4.0, 35.0),
    "wheat_ground": (6.0, 45.0),
    "oats": (5.0, 40.0),
    "rye": (4.0, 38.0),
    "triticale": (4.0, 38.0),
    "corn_silage": (1.5, 12.0),
    "wheat_straw": (1.2, 12.0),
    "barley_straw": (1.2, 12.0),
    "corn_stover": (0.8, 10.0),
    "alfalfa_hay": (4.0, 30.0),
    "soy": (12.0, 75.0),
    "fullfat_soy": (12.0, 75.0),
    "sunflower": (7.0, 45.0),
    "csm28": (6.0, 45.0),
    "canola_meal": (7.0, 45.0),
    "cottonseed_whole": (6.0, 45.0),
    "corn_gluten_meal": (15.0, 70.0),
    "corn_gluten_feed": (6.0, 35.0),
    "corn_ddgs": (7.0, 45.0),
    "wheat_bran": (4.0, 28.0),
    "wheat_midds": (5.0, 32.0),
    "wheat_bonkalite": (5.0, 32.0),
    "beet_pulp": (1.0, 12.0),
    "molasses": (3.0, 25.0),
}

# Minimum traded volume (kg) per feed for a valid quote
MIN_KG_MAJOR = 5000.0
MIN_KG_SMALL = 2000.0
MIN_VOLUME_KG: Dict[str, float] = {
    "cottonseed_whole": MIN_KG_SMALL,
    "oats": MIN_KG_SMALL,
    "rye": MIN_KG_SMALL,
    "triticale": MIN_KG_SMALL,
}

# Mechanically processed derivatives updated directly by anchor percentage ratio
DERIVATIVES: Dict[str, List[str]] = {
    "barley": ["barley_ground", "barley_flaked"],
    "corn": ["corn_flaked"],
    "soy": ["soy48", "bypass_soy"],
    "sunflower": ["sunflower36"],
    "csm28": ["csm36"],
    "wheat_straw": ["barley_straw"],
}

# Global negative exclusions to prevent non-feed retail/food products matching
GLOBAL_EXCLUDES = (
    "UN BUĞDAY",
    "UN MISIR",
    "UN BAKLAVALIK",
    "FİRİĞİ",
    "FIRIGI",
    "NİŞASTA",
    "NISASTA",
    "ÇEREZ",
    "CEREZ",
    "YAĞI",
    "YAGI",
    "STD.ROL",
    "PENYE",
    "ÇEK.PAMUK",
    "CEK.PAMUK",
    "PİRİNA",
    "PIRINA",
    "KEPEK KARIŞIK",
    "KEPEK KARISIK",
    "BULGUR",
)

# Max allowed single-run relative change vs previous price in fiyatlar.json
MAX_RATIO_LOW = 0.45
MAX_RATIO_HIGH = 1.55
INDEX_RATIO_LOW = 0.75
INDEX_RATIO_HIGH = 1.25


def tr_upper(text: str) -> str:
    """Uppercase Turkish text cleanly (i -> İ, ı -> I)."""
    if not text:
        return ""
    return text.replace("i", "İ").replace("ı", "I").upper().strip()


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def parse_tr_number(raw: object) -> float:
    """Parse Turkish or standard numeric strings like '15,361', '1.240.300', '48.953.916,000'."""
    if raw is None or isinstance(raw, bool):
        return 0.0
    if isinstance(raw, (int, float)):
        return float(raw) if math.isfinite(float(raw)) else 0.0
    s = str(raw).strip().replace("\xa0", "").replace(" ", "")
    if not s or s == "-":
        return 0.0
    s = re.sub(r"[^0-9,.\-]", "", s)
    if not s or s in ("-", ".", ",", "-.", "-,"):
        return 0.0
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        if s.count(",") > 1:
            s = s.replace(",", "")
        else:
            s = s.replace(",", ".")
    elif "." in s and s.count(".") > 1:
        s = s.replace(".", "")
    try:
        val = float(s)
        return val if math.isfinite(val) else 0.0
    except ValueError:
        return 0.0


def parse_tr_qty(raw: object) -> float:
    """Parse Turkish integer/quantity strings where '247.000' means 247000 kg."""
    if raw is None or isinstance(raw, bool):
        return 0.0
    if isinstance(raw, (int, float)):
        return float(raw) if math.isfinite(float(raw)) else 0.0
    s = str(raw).strip().replace("\xa0", "").replace(" ", "")
    s = re.sub(r"[^0-9,.\-]", "", s)
    if not s:
        return 0.0
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "." in s and "," not in s:
        parts = s.split(".")
        if len(parts) > 1 and all(len(p) == 3 for p in parts[1:]):
            s = "".join(parts)
    elif "," in s:
        if s.count(",") > 1:
            s = s.replace(",", "")
        else:
            s = s.replace(",", ".")
    try:
        val = float(s)
        return val if math.isfinite(val) else 0.0
    except ValueError:
        return 0.0


class TableRowParser(html.parser.HTMLParser):
    """Extract cleaned text cells from HTML <tr> elements."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: List[List[str]] = []
        self._in_tr = False
        self._in_cell = False
        self._current_row: List[str] = []
        self._current_cell: List[str] = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        if t == "tr":
            self._in_tr = True
            self._current_row = []
        elif self._in_tr and t in ("td", "th"):
            self._in_cell = True
            self._current_cell = []
        elif self._in_cell and t == "br":
            self._current_cell.append(" ")

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if self._in_cell and t in ("td", "th"):
            text = re.sub(r"\s+", " ", "".join(self._current_cell)).strip()
            self._current_row.append(text)
            self._in_cell = False
            self._current_cell = []
        elif t == "tr" and self._in_tr:
            if self._current_row:
                self.rows.append(self._current_row)
            self._in_tr = False
            self._current_row = []

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._current_cell.append(data)


def http_get_text(url: str, timeout: int = TIMEOUT_SEC) -> str:
    """Fetch URL content as UTF-8 text (with graceful latin-1/windows-1254 fallback)."""
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/json,application/xml,*/*;q=0.8",
            "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        try:
            return raw.decode(charset, errors="strict")
        except (LookupError, UnicodeDecodeError):
            for enc in ("utf-8", "windows-1254", "iso-8859-9"):
                try:
                    return raw.decode(enc)
                except UnicodeDecodeError:
                    continue
            return raw.decode("utf-8", errors="replace")


def classify_product(raw_name: str, sale_type: str = "") -> Optional[str]:
    """Map Turkish commodity exchange product names strictly to fiyatlar.json IDs."""
    name = re.sub(r"\s+", " ", tr_upper(raw_name))
    if not name:
        return None
    if any(ex in name for ex in GLOBAL_EXCLUDES):
        return None

    # Forages & straws
    if "MISIR" in name and ("SİLAJ" in name or "SILAJ" in name):
        return "corn_silage"
    if "MISIR" in name and ("SAPI" in name or "SAMAN" in name):
        return "corn_stover"
    if ("BUĞDAY" in name or "BUGDAY" in name) and ("SAPI" in name or "SAMAN" in name):
        return "wheat_straw"
    if "ARPA" in name and ("SAPI" in name or "SAMAN" in name):
        return "barley_straw"
    if "YONCA" in name and "SİLAJ" not in name and "SILAJ" not in name and "PELET" not in name and "TAZE" not in name:
        return "alfalfa_hay"

    # High-moisture corn vs dry corn vs corn byproducts
    if "MISIR" in name and "DDGS" in name:
        return "corn_ddgs"
    if "MISIR" in name and "GLUTEN" in name and ("YEM" in name or "FEED" in name):
        return "corn_gluten_feed"
    if "MISIR" in name and "GLUTEN" in name:
        return "corn_gluten_meal"
    if "MISIR" in name and ("RUTUBET" in name or "NEML" in name):
        return "hm_corn"
    if "MISIR" in name and not any(x in name for x in ("SİLAJ", "SILAJ", "SAPI", "SAMAN", "GLUTEN", "DDGS", "KEPEK", "ÖZ", "OZ")):
        return "corn"

    # Oilseed meals & seeds
    if "SOYA" in name and ("KÜSPE" in name or "KUSPE" in name):
        return "soy"
    if "SOYA" in name and "FASULYE" in name:
        return "fullfat_soy"
    if ("AYÇİÇE" in name or "AYCICE" in name) and ("KÜSPE" in name or "KUSPE" in name):
        return "sunflower"
    if "PAMUK" in name and ("KÜSPE" in name or "KUSPE" in name):
        return "csm28"
    if "KANOLA" in name and ("KÜSPE" in name or "KUSPE" in name):
        return "canola_meal"
    if "ÇİĞİT" in name or "CIGIT" in name:
        return "cottonseed_whole"

    # Milling byproducts
    if "BONKALİT" in name or "BONKALIT" in name:
        return "wheat_bonkalite"
    if "RAZMOL" in name:
        return "wheat_midds"
    if "KEPEK" in name and ("BUĞDAY" in name or "BUGDAY" in name or "İTHAL" in name or "ITHAL" in name):
        return "wheat_bran"
    if "PANCAR" in name and "POSA" in name and "KURU" not in name and "PELET" not in name:
        return "beet_pulp"
    if "MELAS" in name:
        return "molasses"

    # Grains
    if "ARPA" in name and not any(x in name for x in ("SİLAJ", "SILAJ", "SAPI", "SAMAN", "FLAKE", "EZME")):
        return "barley"
    if "YULAF" in name and not any(x in name for x in ("SİLAJ", "SILAJ", "SAPI", "SAMAN", "OT")):
        return "oats"
    if "ÇAVDAR" in name or "CAVDAR" in name:
        if not any(x in name for x in ("SİLAJ", "SILAJ", "SAPI", "SAMAN")):
            return "rye"
    if "TRİTİKALE" in name or "TRITIKALE" in name:
        if not any(x in name for x in ("SİLAJ", "SILAJ", "SAPI", "SAMAN")):
            return "triticale"
    if ("BUĞDAY" in name or "BUGDAY" in name) and not any(
        x in name
        for x in (
            "SİLAJ",
            "SILAJ",
            "SAPI",
            "SAMAN",
            "KEPEK",
            "KIRIK",
            "DDGS",
            "MAKARNA",
            "DURUM",
            "TOHUM",
        )
    ):
        _ = sale_type
        return "wheat_ground"

    return None


def unit_to_kg_divisor(unit: str) -> float:
    """Return divisor to convert price to TRY/kg."""
    u = tr_upper(unit)
    if "TON" in u:
        return 1000.0
    return 1.0


def accumulate_vwap(
    bucket: Dict[str, List[Tuple[float, float]]],
    feed_id: str,
    price_try_kg: float,
    qty_kg: float,
) -> None:
    if price_try_kg <= 0 or qty_kg <= 0:
        return
    bounds = SANITY_BOUNDS.get(feed_id)
    if bounds and not (bounds[0] <= price_try_kg <= bounds[1]):
        return
    bucket.setdefault(feed_id, []).append((price_try_kg, qty_kg))


def finalize_vwap(bucket: Dict[str, List[Tuple[float, float]]]) -> Dict[str, float]:
    out: Dict[str, float] = {}
    for feed_id, pairs in bucket.items():
        total_qty = sum(q for _, q in pairs)
        min_req = MIN_VOLUME_KG.get(feed_id, MIN_KG_MAJOR)
        if total_qty >= min_req:
            out[feed_id] = sum(p * q for p, q in pairs) / total_qty
    return out


def parse_polatli_payload(payload_text: str) -> Dict[str, float]:
    data = json.loads(payload_text)
    rows = data.get("Bulten") if isinstance(data, dict) else None
    if not isinstance(rows, list):
        return {}
    bucket: Dict[str, List[Tuple[float, float]]] = {}
    for item in rows:
        if not isinstance(item, dict):
            continue
        raw_name = str(item.get("UrunAdi") or "").strip()
        if not raw_name:
            continue
        price = parse_tr_number(item.get("OrtFiyat"))
        qty = parse_tr_qty(item.get("Miktar"))
        unit = str(item.get("Birimi") or "Kg")
        if price <= 0 or qty <= 0:
            continue
        feed_id = classify_product(raw_name, str(item.get("Satis") or ""))
        if not feed_id:
            continue
        div = unit_to_kg_divisor(unit)
        accumulate_vwap(bucket, feed_id, price / div, qty * div)
    return finalize_vwap(bucket)


def fetch_polatli() -> Tuple[Dict[str, float], List[str]]:
    logs: List[str] = []
    daily_quotes: Dict[str, float] = {}
    monthly_quotes: Dict[str, float] = {}

    try:
        daily_quotes = parse_polatli_payload(http_get_text(POLATLI_DAILY_URL))
        logs.append(f"Polatlı günlük: {len(daily_quotes)} yem")
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        logs.append(f"Polatlı günlük hata: {exc}")

    try:
        monthly_quotes = parse_polatli_payload(http_get_text(POLATLI_MONTHLY_URL))
        logs.append(f"Polatlı aylık: {len(monthly_quotes)} yem")
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        logs.append(f"Polatlı aylık hata: {exc}")

    merged = dict(monthly_quotes)
    merged.update(daily_quotes)
    return merged, logs


def parse_gtb_html(html_text: str) -> Dict[str, float]:
    parser = TableRowParser()
    parser.feed(html_text)
    bucket: Dict[str, List[Tuple[float, float]]] = {}
    for cells in parser.rows:
        if len(cells) < 6:
            continue
        raw_name = cells[0].strip()
        if not raw_name or tr_upper(raw_name) == "ÜRÜN ADI":
            continue
        price = parse_tr_number(cells[3])
        qty = parse_tr_qty(cells[4])
        unit = cells[5].strip()
        sale_type = cells[7].strip() if len(cells) > 7 else ""
        if price <= 0 or qty <= 0:
            continue
        feed_id = classify_product(raw_name, sale_type)
        if not feed_id:
            continue
        div = unit_to_kg_divisor(unit)
        accumulate_vwap(bucket, feed_id, price / div, qty * div)
    return finalize_vwap(bucket)


def fetch_gtb() -> Tuple[Dict[str, float], List[str]]:
    logs: List[str] = []
    daily_quotes: Dict[str, float] = {}
    monthly_quotes: Dict[str, float] = {}

    try:
        daily_quotes = parse_gtb_html(http_get_text(GTB_DAILY_URL))
        logs.append(f"Gaziantep günlük: {len(daily_quotes)} yem")
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        logs.append(f"Gaziantep günlük hata: {exc}")

    try:
        monthly_quotes = parse_gtb_html(http_get_text(GTB_MONTHLY_URL))
        logs.append(f"Gaziantep aylık: {len(monthly_quotes)} yem")
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as exc:
        logs.append(f"Gaziantep aylık hata: {exc}")

    merged = dict(monthly_quotes)
    merged.update(daily_quotes)
    return merged, logs


def fetch_tcmb_usd_try() -> Tuple[Optional[float], str]:
    """Fetch official USD/TRY ForexSelling rate from TCMB XML."""
    try:
        xml_text = http_get_text(TCMB_URL)
        root = ET.fromstring(xml_text)
        for cur in root.findall("Currency"):
            if cur.attrib.get("CurrencyCode") == "USD":
                raw = (cur.findtext("ForexSelling") or cur.findtext("ForexBuying") or "").strip()
                rate = parse_tr_number(raw)
                if 5.0 <= rate <= 500.0:
                    return round(rate, 4), f"TCMB USD/TRY: {rate:.4f}"
                return None, f"TCMB USD/TRY aralık dışı: {raw}"
        return None, "TCMB XML içinde USD bulunamadı"
    except (urllib.error.URLError, ET.ParseError, TimeoutError, ValueError, OSError) as exc:
        return None, f"TCMB kur hatası: {exc}"


def category_median_ratio(
    member_ids: Tuple[str, ...],
    direct_updated: Dict[str, float],
    old_prices: Dict[str, float],
) -> Tuple[float, int]:
    ratios: List[float] = []
    for fid in member_ids:
        if fid in direct_updated and old_prices.get(fid, 0.0) > 0:
            ratios.append(direct_updated[fid] / old_prices[fid])
    if not ratios:
        return 1.0, 0
    return clamp(statistics.median(ratios), INDEX_RATIO_LOW, INDEX_RATIO_HIGH), len(ratios)


def write_summary(
    summary_path: pathlib.Path,
    today_iso: str,
    logs: List[str],
    direct_changes: List[Tuple[str, float, float, str]],
    indexed_changes: List[Tuple[str, float, float, str]],
    fx_changes: List[Tuple[str, float, float, str]],
    rejected: List[str],
    tier_counts: Tuple[int, int, int],
    usd_rate: Optional[float],
    unchanged_note: Optional[str] = None,
) -> None:
    d_cnt, i_cnt, f_cnt = tier_counts
    lines: List[str] = [
        f"## Otomatik 118 Yem Fiyat Güncellemesi ({today_iso})",
        "",
        f"- **Kapsam Dağılımı:** {d_cnt} Borsa · {i_cnt} Endeks · {f_cnt} Kur"
        + (f" · **TCMB USD/TRY:** `{usd_rate:.4f}`" if usd_rate else ""),
        "",
        "### Kaynak Özeti",
    ]
    for entry in logs:
        lines.append(f"- {entry}")
    lines.append("")

    if unchanged_note:
        lines.append(f"> {unchanged_note}")
        lines.append("")

    if direct_changes:
        lines.append(f"### Doğrudan Borsa Güncellemeleri ({len(direct_changes)})")
        lines.append("| Yem ID | Eski (TL/kg) | Yeni (TL/kg) | Değişim | Kaynak |")
        lines.append("|---|---:|---:|---:|---|")
        for fid, old, new, src in direct_changes:
            pct = ((new - old) / old * 100.0) if old > 0 else 0.0
            lines.append(f"| `{fid}` | {old:.2f} | {new:.2f} | {pct:+.1f}% | {src} |")
        lines.append("")

    if indexed_changes:
        lines.append(f"### Alt Kategori / Karma Yem Endeks Güncellemeleri ({len(indexed_changes)})")
        lines.append("| Yem ID | Eski (TL/kg) | Yeni (TL/kg) | Değişim | Endeks |")
        lines.append("|---|---:|---:|---:|---|")
        for fid, old, new, basis in indexed_changes:
            pct = ((new - old) / old * 100.0) if old > 0 else 0.0
            lines.append(f"| `{fid}` | {old:.2f} | {new:.2f} | {pct:+.1f}% | {basis} |")
        lines.append("")

    if fx_changes:
        lines.append(f"### TCMB USD/TRY Kur Bazlı Güncellemeler ({len(fx_changes)})")
        lines.append("| Yem ID | Eski (TL/kg) | Yeni (TL/kg) | Değişim | Baz |")
        lines.append("|---|---:|---:|---:|---|")
        for fid, old, new, basis in fx_changes:
            pct = ((new - old) / old * 100.0) if old > 0 else 0.0
            lines.append(f"| `{fid}` | {old:.2f} | {new:.2f} | {pct:+.1f}% | {basis} |")
        lines.append("")

    if rejected:
        lines.append(f"### Anomali Filtresi ile Reddedilenler ({len(rejected)})")
        for item in rejected:
            lines.append(f"- {item}")
        lines.append("")

    summary_path.parent.mkdir(parents=True, exist_ok=True)
    with summary_path.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser(description="Update fiyatlar.json across all 118 feeds.")
    ap.add_argument("--file", default="fiyatlar.json", help="Path to fiyatlar.json")
    ap.add_argument("--dry-run", action="store_true", help="Do not modify fiyatlar.json")
    ap.add_argument("--summary-file", default="", help="Optional markdown summary path (e.g. $GITHUB_STEP_SUMMARY)")
    args = ap.parse_args()

    target = pathlib.Path(args.file)
    if not target.exists():
        print(f"ERROR: Target file not found: {target}", file=sys.stderr)
        return 1

    with target.open("r", encoding="utf-8") as fh:
        payload = json.load(fh)

    if not isinstance(payload, dict) or not isinstance(payload.get("prices"), dict):
        print("ERROR: Invalid fiyatlar.json schema (expected object with 'prices' dict).", file=sys.stderr)
        return 1

    old_prices: Dict[str, float] = {}
    for k, v in payload["prices"].items():
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)):
            old_prices[k] = float(v)
        else:
            old_prices[k] = 0.0

    prev_usd_raw = payload.get("usdTry")
    prev_usd: Optional[float] = (
        float(prev_usd_raw)
        if isinstance(prev_usd_raw, (int, float))
        and not isinstance(prev_usd_raw, bool)
        and 5.0 <= float(prev_usd_raw) <= 500.0
        else None
    )

    original_keys = list(payload["prices"].keys())
    original_set = set(original_keys)
    today_iso = dt.datetime.now(TRT_TZ).strftime("%Y-%m-%d")

    polatli_quotes, p_logs = fetch_polatli()
    gtb_quotes, g_logs = fetch_gtb()
    usd_now, fx_log = fetch_tcmb_usd_try()
    logs = p_logs + g_logs + [fx_log]
    for line in logs:
        print(f"[fetch] {line}")

    by_feed: Dict[str, List[Tuple[str, float]]] = {}
    for fid, price in polatli_quotes.items():
        by_feed.setdefault(fid, []).append(("Polatlı", price))
    for fid, price in gtb_quotes.items():
        by_feed.setdefault(fid, []).append(("Gaziantep", price))

    new_prices = dict(old_prices)
    direct_updated: Dict[str, float] = {}
    direct_changes: List[Tuple[str, float, float, str]] = []
    indexed_changes: List[Tuple[str, float, float, str]] = []
    fx_changes: List[Tuple[str, float, float, str]] = []
    rejected: List[str] = []

    tier_direct: List[str] = []
    tier_indexed_set: Set[str] = set()
    tier_fx_set: Set[str] = set()

    # 1. Direct exchange prices
    for fid in original_keys:
        quotes = by_feed.get(fid)
        if not quotes:
            continue
        candidate = statistics.median([p for _, p in quotes])
        if not math.isfinite(candidate) or candidate <= 0:
            rejected.append(f"`{fid}`: geçersiz değer ({candidate})")
            continue
        bounds = SANITY_BOUNDS.get(fid)
        if bounds and not (bounds[0] <= candidate <= bounds[1]):
            rejected.append(f"`{fid}`: sınır dışı ({candidate:.2f} TL/kg; beklenen {bounds[0]}–{bounds[1]})")
            continue
        old_val = old_prices.get(fid, 0.0)
        if old_val > 0:
            ratio = candidate / old_val
            if not (MAX_RATIO_LOW <= ratio <= MAX_RATIO_HIGH):
                rejected.append(
                    f"`{fid}`: aşırı değişim ({old_val:.2f} -> {candidate:.2f}, {(ratio - 1) * 100:+.1f}%)"
                )
                continue
        rounded = round(candidate, 2)
        if rounded <= 0:
            continue
        src_names = ", ".join(s for s, _ in quotes)
        new_prices[fid] = rounded
        direct_updated[fid] = rounded
        tier_direct.append(fid)
        if abs(rounded - old_val) >= 0.005:
            direct_changes.append((fid, old_val, rounded, src_names))

    # 2. Direct mechanical derivatives
    for anchor, children in DERIVATIVES.items():
        if anchor not in direct_updated:
            continue
        old_anchor = old_prices.get(anchor, 0.0)
        new_anchor = direct_updated[anchor]
        if old_anchor <= 0:
            continue
        ratio = new_anchor / old_anchor
        if not (MAX_RATIO_LOW <= ratio <= MAX_RATIO_HIGH):
            continue
        for child in children:
            if child in direct_updated or child not in old_prices:
                continue
            tier_indexed_set.add(child)
            old_child = old_prices[child]
            if old_child <= 0:
                continue
            cand_child = round(old_child * ratio, 2)
            bounds = SANITY_BOUNDS.get(child)
            if bounds and not (bounds[0] <= cand_child <= bounds[1]):
                rejected.append(f"`{child}` (türev): sınır dışı ({cand_child:.2f} TL/kg)")
                continue
            new_prices[child] = cand_child
            if abs(cand_child - old_child) >= 0.005:
                indexed_changes.append((child, old_child, cand_child, f"türev ({anchor})"))

    # 3. Category & compound basket indices
    forage_r, forage_n = category_median_ratio(FORAGE_FEEDS, direct_updated, old_prices)
    grain_r, grain_n = category_median_ratio(GRAIN_FEEDS, direct_updated, old_prices)
    protein_r, protein_n = category_median_ratio(PROTEIN_FEEDS, direct_updated, old_prices)
    byprod_r, byprod_n = category_median_ratio(BYPRODUCT_FEEDS, direct_updated, old_prices)
    compound_r = clamp(0.55 * grain_r + 0.30 * protein_r + 0.15 * byprod_r, INDEX_RATIO_LOW, INDEX_RATIO_HIGH)
    dom_min_r = clamp(1.0 + (((grain_r + forage_r) / 2.0) - 1.0) * 0.5, 0.85, 1.15)

    index_groups: List[Tuple[Tuple[str, ...], float, str, bool]] = [
        (FORAGE_FEEDS, forage_r, f"Kaba yem sepeti ({forage_n} çıpa)", forage_n > 0),
        (GRAIN_FEEDS, grain_r, f"Tahıl sepeti ({grain_n} çıpa)", grain_n > 0),
        (PROTEIN_FEEDS, protein_r, f"Küspe sepeti ({protein_n} çıpa)", protein_n > 0),
        (BYPRODUCT_FEEDS, byprod_r, f"Yan ürün sepeti ({byprod_n} çıpa)", byprod_n > 0),
        (COMPOUND_FEEDS, compound_r, "Karma yem sepeti (%55 tahıl/%30 küspe/%15 yan ürün)", (grain_n + protein_n + byprod_n) > 0),
        (DOMESTIC_MINERAL_FEEDS, dom_min_r, "Yerli mineral sönümlü endeks", (grain_n + forage_n) > 0),
    ]

    for group_ids, ratio, basis_label, has_signal in index_groups:
        for fid in group_ids:
            if fid not in original_set or fid in direct_updated or fid in tier_indexed_set:
                continue
            tier_indexed_set.add(fid)
            if not has_signal or abs(ratio - 1.0) < 1e-4:
                continue
            old_val = old_prices.get(fid, 0.0)
            if old_val <= 0:
                continue
            cand = round(old_val * ratio, 2)
            bounds = SANITY_BOUNDS.get(fid)
            if bounds:
                cand = round(clamp(cand, bounds[0], bounds[1]), 2)
            if cand > 0 and abs(cand - old_val) >= 0.005:
                new_prices[fid] = cand
                indexed_changes.append((fid, old_val, cand, basis_label))

    # 4. TCMB USD/TRY FX indexing for imported minerals, additives, bypass fats & NPN
    fx_ratio = 1.0
    fx_active = False
    if usd_now is not None and prev_usd is not None and prev_usd > 0:
        raw_fx_ratio = usd_now / prev_usd
        if INDEX_RATIO_LOW <= raw_fx_ratio <= INDEX_RATIO_HIGH:
            fx_ratio = raw_fx_ratio
            fx_active = abs(fx_ratio - 1.0) >= 0.0005
        else:
            rejected.append(
                f"`TCMB USD/TRY`: aşırı kur hareketi ({prev_usd:.4f} -> {usd_now:.4f}, {(raw_fx_ratio - 1) * 100:+.1f}%)"
            )

    for fid in FX_FEEDS:
        if fid not in original_set or fid in direct_updated:
            continue
        tier_fx_set.add(fid)
        if not fx_active:
            continue
        old_val = old_prices.get(fid, 0.0)
        if old_val <= 0:
            continue
        cand = round(old_val * fx_ratio, 2)
        if cand > 0 and abs(cand - old_val) >= 0.005:
            new_prices[fid] = cand
            fx_changes.append((fid, old_val, cand, f"USD/TRY ({prev_usd:.2f} -> {usd_now:.2f})"))

    # Any custom/unknown key in fiyatlar.json falls back cleanly to indexed tier
    for fid in original_keys:
        if fid not in tier_direct and fid not in tier_indexed_set and fid not in tier_fx_set:
            tier_indexed_set.add(fid)

    tier_indexed = [fid for fid in original_keys if fid in tier_indexed_set]
    tier_fx = [fid for fid in original_keys if fid in tier_fx_set]
    tier_counts = (len(tier_direct), len(tier_indexed), len(tier_fx))

    total_price_changes = len(direct_changes) + len(indexed_changes) + len(fx_changes)
    sources_reached = (len(polatli_quotes) > 0) or (len(gtb_quotes) > 0) or (usd_now is not None)
    metadata_missing = ("usdTry" not in payload and usd_now is not None) or ("priceSourceTier" not in payload)

    print(
        f"[summary] direct_changed={len(direct_changes)} indexed_changed={len(indexed_changes)} "
        f"fx_changed={len(fx_changes)} tiers={tier_counts} rejected={len(rejected)}"
    )
    for r in rejected:
        print(f"[reject] {r}")

    if not sources_reached and total_price_changes == 0:
        msg = "Hiçbir kaynaktan veri alınamadı; mevcut fiyatlar.json korundu."
        print(f"[warn] {msg}")
        if args.summary_file:
            write_summary(
                pathlib.Path(args.summary_file),
                today_iso,
                logs,
                [],
                [],
                [],
                rejected,
                tier_counts,
                usd_now or prev_usd,
                unchanged_note=msg,
            )
        return 0

    if total_price_changes == 0 and not metadata_missing and usd_now == prev_usd:
        msg = "Tüm 118 yem fiyatı ve kur sabit; değişiklik yazılmadı."
        print(f"[info] {msg}")
        if args.summary_file:
            write_summary(
                pathlib.Path(args.summary_file),
                today_iso,
                logs,
                [],
                [],
                [],
                rejected,
                tier_counts,
                usd_now or prev_usd,
                unchanged_note=msg,
            )
        return 0

    if args.summary_file:
        write_summary(
            pathlib.Path(args.summary_file),
            today_iso,
            logs,
            direct_changes,
            indexed_changes,
            fx_changes,
            rejected,
            tier_counts,
            usd_now or prev_usd,
        )

    if args.dry_run:
        print("[dry-run] fiyatlar.json değiştirilmedi.")
        return 0

    out_prices = {k: round(float(new_prices[k]), 2) for k in original_keys}
    updated_payload: Dict[str, object] = {
        "updatedAt": today_iso,
        "source": SOURCE_LABEL,
        "currency": "TRY/kg",
    }
    effective_usd = usd_now if usd_now is not None else prev_usd
    if effective_usd is not None:
        updated_payload["usdTry"] = round(effective_usd, 4)
    updated_payload["autoUpdatedCount"] = total_price_changes
    updated_payload["priceSourceTier"] = {
        "direct": tier_direct,
        "indexed": tier_indexed,
        "fx": tier_fx,
    }
    updated_payload["prices"] = out_prices

    target.write_text(json.dumps(updated_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[ok] Wrote {len(out_prices)} keys ({total_price_changes} changed) to {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
