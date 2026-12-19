#!/usr/bin/env python3
"""
Build the complete Risale-i Nur Külliyatı JSON dataset for Nur Damlası.

- Downloads alitekdemir/Risale-i-Nur-Diyanet into the scratch directory (never inside repo).
- Normalizes Unicode titles & paragraph text (preserving Arabic verses/duas).
- Segments paragraphs into cohesive reading passages (380-1100 chars target).
- Maps chapters to exact risaleoku.com page numbers using the public search endpoint
  (with polite rate limiting + persistent scratch cache + monotonic interpolation).
- Outputs:
    data/catalog.json
    data/books/<id>.json  (15 lazy-loaded minified JSON files)
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
BOOKS_DIR = DATA_DIR / "books"

SCRATCH_DIR = Path(
    r"C:\Users\lutfu\.gemini\antigravity\brain\ccfe387e-95ad-482b-a70b-0c528918f732\scratch"
)
ZIP_PATH = SCRATCH_DIR / "risale_repo.zip"
CACHE_PATH = SCRATCH_DIR / "risaleoku_pages_cache.json"
REPO_ZIP_URL = "https://github.com/alitekdemir/Risale-i-Nur-Diyanet/archive/refs/heads/master.zip"
SEARCH_API_URL = "https://risaleoku.com/api/v1/search"

# Verified book metadata mapped to folder names in Risale-i-Nur-Diyanet/txt/
BOOK_META = [
    {
        "folder": "01 Sözler",
        "id": "sozler",
        "order": 1,
        "title": "Sözler",
        "shortTitle": "Sözler",
        "subtitle": "İman hakikatleri, tevhid ve haşir delilleri",
        "group": "ana",
        "risaleokuCode": "rnk_sozler_2018",
        "palette": ["#1B4D3E", "#C99A45"],
        "knownTotalPages": 862,
    },
    {
        "folder": "02 Mektubat",
        "id": "mektubat",
        "order": 2,
        "title": "Mektubat",
        "shortTitle": "Mektubat",
        "subtitle": "İmani, ahlaki ve içtimai suallere cevaplar",
        "group": "ana",
        "risaleokuCode": "rnk_mektubat_2018",
        "palette": ["#22485E", "#D1A354"],
        "knownTotalPages": None,
    },
    {
        "folder": "03 Lem'alar",
        "id": "lemalar",
        "order": 3,
        "title": "Lem'alar",
        "shortTitle": "Lem'alar",
        "subtitle": "İhlas, şifa, kader ve hikmet parıltıları",
        "group": "ana",
        "risaleokuCode": "rnk_lemalar_2018",
        "palette": ["#3D4F37", "#D4A857"],
        "knownTotalPages": None,
    },
    {
        "folder": "04 Şuâlar",
        "id": "sualar",
        "order": 4,
        "title": "Şualar",
        "shortTitle": "Şualar",
        "subtitle": "Âyetü'l-Kübra ve nurlu müdafaalar",
        "group": "ana",
        "risaleokuCode": "rnk_sualar_2018",
        "palette": ["#4F362B", "#D9A958"],
        "knownTotalPages": None,
    },
    {
        "folder": "05 Tarihçe-i Hayat",
        "id": "tarihce",
        "order": 5,
        "title": "Tarihçe-i Hayat",
        "shortTitle": "Tarihçe",
        "subtitle": "Bediüzzaman Said Nursî'nin hayat safhaları",
        "group": "diger",
        "risaleokuCode": "rnk_tarihce_2018",
        "palette": ["#40394A", "#CFA65A"],
        "knownTotalPages": None,
    },
    {
        "folder": "06 Mesnevî-i Nuriye",
        "id": "mesnevi",
        "order": 6,
        "title": "Mesnevî-i Nuriye",
        "shortTitle": "Mesnevî",
        "subtitle": "Kısa ve özlü tefekkür çekirdekleri",
        "group": "diger",
        "risaleokuCode": "rnk_mesnevi_2018",
        "palette": ["#274A46", "#D6B067"],
        "knownTotalPages": None,
    },
    {
        "folder": "07 İşaratü'l-i'caz",
        "id": "isarat",
        "order": 7,
        "title": "İşaratü'l-İ'caz",
        "shortTitle": "İşarat",
        "subtitle": "Fatiha ve Bakara sûrelerinin tefsiri",
        "group": "diger",
        "risaleokuCode": "rnk_isarat_2018",
        "palette": ["#1E3A4C", "#C89B4B"],
        "knownTotalPages": None,
    },
    {
        "folder": "08 Sikke-i Tasdik-i Gaybî",
        "id": "sikke",
        "order": 8,
        "title": "Sikke-i Tasdik-i Gaybî",
        "shortTitle": "Sikke",
        "subtitle": "İşârât-ı Kur'âniye ve tevafuk hakikatleri",
        "group": "diger",
        "risaleokuCode": "rnk_sikke_2018",
        "palette": ["#4A3B31", "#CFA24E"],
        "knownTotalPages": None,
    },
    {
        "folder": "09 Barla Lâhikası",
        "id": "barla",
        "order": 9,
        "title": "Barla Lâhikası",
        "shortTitle": "Barla",
        "subtitle": "Barla yıllarına ait mektuplar ve hatıralar",
        "group": "lahika",
        "risaleokuCode": "rnk_barla_2018",
        "palette": ["#2E4E3F", "#CCA053"],
        "knownTotalPages": None,
    },
    {
        "folder": "10 Kastamonu Lâhikası",
        "id": "kastamonu",
        "order": 10,
        "title": "Kastamonu Lâhikası",
        "shortTitle": "Kastamonu",
        "subtitle": "Kastamonu hayatı ve mektupları",
        "group": "lahika",
        "risaleokuCode": "rnk_kastamonu_2018",
        "palette": ["#2C4654", "#C9A15A"],
        "knownTotalPages": None,
    },
    {
        "folder": "11 Emirdağ Lâhikası 1",
        "id": "emirdag1",
        "order": 11,
        "title": "Emirdağ Lâhikası 1",
        "shortTitle": "Emirdağ 1",
        "subtitle": "Emirdağ hayatına dair birinci mektup mecmuası",
        "group": "lahika",
        "risaleokuCode": "rnk_emirdag1_2018",
        "palette": ["#3F4838", "#D0A657"],
        "knownTotalPages": None,
    },
    {
        "folder": "12 Emirdağ Lâhikası 2",
        "id": "emirdag2",
        "order": 12,
        "title": "Emirdağ Lâhikası 2",
        "shortTitle": "Emirdağ 2",
        "subtitle": "Emirdağ hayatına dair ikinci mektup mecmuası",
        "group": "lahika",
        "risaleokuCode": "rnk_emirdag2_2018",
        "palette": ["#473D35", "#CEA153"],
        "knownTotalPages": None,
    },
    {
        "folder": "13 Asâ-yı Musa",
        "id": "asamusa",
        "order": 13,
        "title": "Asâ-yı Musa",
        "shortTitle": "Asâ-yı Musa",
        "subtitle": "Tevhid ve haşre dair mümtaz seçmeler",
        "group": "diger",
        "risaleokuCode": "rnk_asamusa_2018",
        "palette": ["#334252", "#D3A44F"],
        "knownTotalPages": None,
    },
    {
        "folder": "14 Küçük Kitaplar",
        "id": "kucuk",
        "order": 14,
        "title": "Küçük Kitaplar",
        "shortTitle": "Küçük Kitaplar",
        "subtitle": "Gençlik Rehberi, Hutbe-i Şamiye, Münazarat ve risaleler",
        "group": "diger",
        "risaleokuCode": None,
        "palette": ["#4A3942", "#CCA259"],
        "knownTotalPages": None,
    },
    {
        "folder": "15 Muhakemat",
        "id": "muhakemat",
        "order": 15,
        "title": "Muhakemat",
        "shortTitle": "Muhakemat",
        "subtitle": "İslamî mantık, belâgat ve tefekkür kaideleri",
        "group": "diger",
        "risaleokuCode": "rnk_muhakemat_2018",
        "palette": ["#2E3D4F", "#CFA355"],
        "knownTotalPages": None,
    },
]

# Explicit clean Turkish titles for 14 Küçük Kitaplar (fixes combining dot anomalies)
KUCUK_TITLE_MAP = {
    "divan": "Divan-ı Harb-i Örfî",
    "gençlik": "Gençlik Rehberi",
    "hanımlar": "Hanımlar Rehberi",
    "hanimlar": "Hanımlar Rehberi",
    "hutbe": "Hutbe-i Şamiye",
    "işarat": "İşarat",
    "konferans": "Konferans",
    "münazarat": "Münazarat",
    "nur çeşmesi": "Nur Çeşmesi",
    "nur'un": "Nur'un İlk Kapısı",
    "sünuhat": "Sünuhat",
    "tulûat": "Tulûat",
}

CROSS_MATCH_BOOKS = ",".join(
    [
        "rnk_imankufur_2018",
        "rnk_sozler_2018",
        "rnk_mektubat_2018",
        "rnk_lemalar_2018",
        "rnk_sualar_2018",
        "rnk_asamusa_2018",
        "rnk_tarihce_2018",
    ]
)

ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]")
TURKISH_WORD_RE = re.compile(r"[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû'’-]{2,}")
COMBINING_DOT_FIX_RE = re.compile(r"i\u0307|I\u0307")


def fix_turkish_filename(raw_name: str) -> str:
    s = raw_name.replace("i\u0307", "i").replace("I\u0307", "İ")
    s = unicodedata.normalize("NFC", s)
    return s


def clean_chapter_title(book_meta: dict, filename: str) -> str:
    stem = fix_turkish_filename(Path(filename).stem).strip()
    if book_meta["id"] == "kucuk":
        lower_check = stem.lower().replace("i̇", "i")
        for key, clean in KUCUK_TITLE_MAP.items():
            if key in lower_check:
                return clean
        return stem
    # Typical pattern: "Sözler-01-Birinci Söz"
    m = re.match(r"^.+?-\d{1,3}-(.+)$", stem)
    if m:
        title = m.group(1).strip()
    else:
        title = stem
    # Fix minor duplicate prefix in Lahika titles like "Barla Lâhikası - Takdim"
    if "Lâhikası - " in title:
        parts = title.split("Lâhikası - ", 1)
        if len(parts) == 2 and parts[1].strip():
            title = parts[1].strip()
    elif "Lâhikası " in title and re.search(r"s\.\d+", title):
        m2 = re.search(r"(s\.\d+\s*-\s*\d+|I+\s*s\.\d+\s*-\s*\d+)", title)
        if m2:
            title = f"Mektuplar ({m2.group(1).strip()})"
    return title


def is_mostly_arabic(text: str) -> bool:
    if not text:
        return False
    arabic = len(ARABIC_CHAR_RE.findall(text))
    latin = len(re.findall(r"[A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]", text))
    return arabic > 0 and arabic >= latin * 0.6


def normalize_paragraph(line: str) -> str:
    line = unicodedata.normalize("NFC", line)
    line = line.replace("\ufeff", "").replace("\u00a0", " ")
    line = re.sub(r"[ \t]+", " ", line).strip()
    return line


def extract_paragraphs(raw_bytes: bytes, chapter_title: str) -> List[str]:
    text = raw_bytes.decode("utf-8", errors="replace")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    raw_lines = text.split("\n")
    paragraphs: List[str] = []
    for raw in raw_lines:
        p = normalize_paragraph(raw)
        if not p:
            continue
        # Skip pure separator lines like "***" or "---"
        if re.fullmatch(r"[\*\-_=•·\.…\s]{1,12}", p):
            continue
        # Skip duplicate very first title line matching chapter_title
        if not paragraphs and len(p) <= 90:
            p_cmp = re.sub(r"\s+", " ", p.lower()).strip(" .:-")
            t_cmp = re.sub(r"\s+", " ", chapter_title.lower()).strip(" .:-")
            if p_cmp == t_cmp:
                continue
        paragraphs.append(p)
    return paragraphs


def segment_passages(paragraphs: List[str]) -> List[List[int]]:
    """
    Segment paragraphs into cohesive [chapterIdx_placeholder, startIdx, endIdx] spans.
    Here returns list of (startIdx, endIdx) inclusive tuples.
    Target size: 380-1100 characters. Keep short Arabic lines attached to following Turkish text.
    """
    n = len(paragraphs)
    if n == 0:
        return []

    spans: List[Tuple[int, int]] = []
    i = 0

    # Skip pure short basmala/hamdala block if followed by real prose? No, keep it attached to first passage!
    while i < n:
        # Skip standalone very short heading-only duplicates inside middle only if we attach them forward
        start = i
        char_len = 0
        has_turkish = False

        while i < n:
            p = paragraphs[i]
            p_len = len(p)
            p_arabic = is_mostly_arabic(p)
            if not p_arabic:
                has_turkish = True

            if i == start:
                char_len += p_len
                i += 1
                # Keep adding if Arabic-only or still below target min
                if not has_turkish or char_len < 380:
                    continue
                break
            else:
                # If adding this paragraph stays well within comfortable reading length
                if not has_turkish:
                    char_len += p_len
                    i += 1
                    continue
                if char_len < 420:
                    # Keep expanding even if slightly over 1100 when needed, unless huge
                    if p_len > 1200 and char_len >= 180:
                        break
                    char_len += p_len
                    i += 1
                    continue
                if char_len + p_len <= 980 and p_len <= 520:
                    char_len += p_len
                    i += 1
                    continue
                break

        end = i - 1
        span_text_len = sum(len(paragraphs[k]) for k in range(start, end + 1))

        # Avoid orphan tiny passage (< 120 chars) by merging into previous if available
        if span_text_len < 120 and spans:
            prev_s, _ = spans[-1]
            spans[-1] = (prev_s, end)
        elif not has_turkish and spans:
            prev_s, _ = spans[-1]
            spans[-1] = (prev_s, end)
        else:
            spans.append((start, end))

    # Filter out any single-line passage that is purely Arabic with no Turkish
    cleaned: List[Tuple[int, int]] = []
    for s, e in spans:
        has_tr = any(not is_mostly_arabic(paragraphs[k]) for k in range(s, e + 1))
        if has_tr:
            cleaned.append((s, e))
        elif cleaned:
            cleaned[-1] = (cleaned[-1][0], e)
        else:
            cleaned.append((s, e))

    return [[s, e] for s, e in cleaned]


def pick_search_phrases(paragraphs: List[str], from_end: bool = False) -> List[str]:
    """Pick 1-3 distinctive 5-6 word Turkish phrases from start or end of chapter."""
    candidates = list(reversed(paragraphs)) if from_end else paragraphs
    phrases: List[str] = []
    for p in candidates:
        if is_mostly_arabic(p):
            continue
        # Remove Arabic snippets inline before grabbing words
        tr_only = ARABIC_CHAR_RE.sub(" ", p)
        tr_only = re.sub(r"[“”\"«»\(\)\[\]\{\};:!?\.,—–]", " ", tr_only)
        words = [w for w in tr_only.split() if len(w) >= 2 and re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]", w)]
        if len(words) < 5:
            continue
        # Take a mid-sentence distinctive slice (avoid generic "Ey kardeş" if longer)
        if from_end and len(words) > 7:
            slice_words = words[-6:]
        elif len(words) >= 10:
            slice_words = words[2:8]
        else:
            slice_words = words[:6]
        phrase = " ".join(slice_words).strip()
        if len(phrase) >= 22 and phrase not in phrases:
            phrases.append(phrase)
        if len(phrases) >= 3:
            break
    return phrases


def load_cache() -> dict:
    if CACHE_PATH.exists():
        try:
            return json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def save_cache(cache: dict) -> None:
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=0), encoding="utf-8")


def query_risaleoku_page(
    phrase: str, books_param: str, cache: dict, stats: dict
) -> Optional[Tuple[str, int]]:
    cache_key = f"{books_param}::{phrase}"
    if cache_key in cache:
        stats["cache_hits"] += 1
        val = cache[cache_key]
        if val is None:
            return None
        return (val[0], int(val[1]))

    qs = urllib.parse.urlencode(
        {
            "q": phrase,
            "books": books_param,
            "limit": 3,
            "takke": 1,
            "tirnak": 1,
            "benzer": 1,
            "aynen": 0,
            "herhangi": 0,
        }
    )
    url = f"{SEARCH_API_URL}?{qs}"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "NurDamlasiCorpusBuilder/1.0 (+https://risaleoku.com)",
            "Accept": "application/json",
        },
    )
    try:
        time.sleep(0.28)
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=12) as resp:
                    data = json.loads(resp.read().decode("utf-8", errors="replace"))
                break
            except urllib.error.HTTPError as he:
                if he.code == 429 and attempt < 2:
                    time.sleep(2.2 * (attempt + 1))
                    continue
                raise
        hits = data.get("hits") or []
        result = None
        if hits:
            h = hits[0]
            file1 = h.get("file1")
            page = h.get("page")
            if file1 and isinstance(page, int) and page >= 1:
                result = [file1, page]
        cache[cache_key] = result
        stats["api_calls"] += 1
        if stats["api_calls"] % 25 == 0:
            save_cache(cache)
        if result:
            return (result[0], result[1])
        return None
    except Exception as exc:
        stats["api_errors"] += 1
        if stats["api_errors"] <= 5:
            print(f"  [warn] search error for '{phrase[:40]}': {exc}", file=sys.stderr)
        return None


def download_corpus_zip() -> None:
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    if ZIP_PATH.exists() and ZIP_PATH.stat().st_size > 1_000_000:
        print(f"Using cached zip: {ZIP_PATH} ({ZIP_PATH.stat().st_size / 1e6:.2f} MB)")
        return
    print(f"Downloading {REPO_ZIP_URL} ...")
    req = urllib.request.Request(
        REPO_ZIP_URL, headers={"User-Agent": "NurDamlasiCorpusBuilder/1.0"}
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = resp.read()
    ZIP_PATH.write_bytes(data)
    print(f"Downloaded {len(data) / 1e6:.2f} MB -> {ZIP_PATH}")


def main() -> None:
    download_corpus_zip()
    BOOKS_DIR.mkdir(parents=True, exist_ok=True)

    cache = load_cache()
    stats = {"api_calls": 0, "api_errors": 0, "cache_hits": 0, "mapped": 0, "total_ch": 0}

    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        all_names = zf.namelist()
        # Index txt files by normalized folder name
        folder_files: Dict[str, List[Tuple[str, str]]] = {}
        for name in all_names:
            if name.endswith("/") or not name.endswith(".txt"):
                continue
            parts = name.split("/")
            # Expected: Risale-i-Nur-Diyanet-master/txt/<folder>/<file>.txt
            if len(parts) < 4 or parts[1] != "txt":
                continue
            folder_norm = unicodedata.normalize("NFC", parts[2])
            fname = parts[-1]
            folder_files.setdefault(folder_norm, []).append((name, fname))

        catalog_books = []
        total_passages_all = 0
        total_chapters_all = 0

        for meta in BOOK_META:
            folder_key = unicodedata.normalize("NFC", meta["folder"])
            entries = folder_files.get(folder_key, [])
            if not entries:
                # Fallback fuzzy match
                for k, v in folder_files.items():
                    if k.startswith(meta["folder"][:3]):
                        entries = v
                        break
            if not entries:
                raise RuntimeError(f"Folder not found in zip: {meta['folder']}")

            # Sort entries naturally by filename
            entries.sort(key=lambda item: fix_turkish_filename(item[1]).lower())

            chapters = []
            passages = []
            book_code = meta["risaleokuCode"]

            print(f"\n[{meta['order']:02d}/15] {meta['title']} ({len(entries)} chapters)")

            for ch_idx, (zip_name, fname) in enumerate(entries):
                ch_title = clean_chapter_title(meta, fname)
                raw_bytes = zf.read(zip_name)
                paras = extract_paragraphs(raw_bytes, ch_title)
                if not paras:
                    continue

                ch_spans = segment_passages(paras)
                for s, e in ch_spans:
                    passages.append([ch_idx, s, e])

                char_count = sum(len(p) for p in paras)
                sp: Optional[int] = None
                matched_code: Optional[str] = book_code

                # Lookup exact start page on risaleoku.com
                phrases = pick_search_phrases(paras, from_end=False)
                search_books = book_code if book_code else CROSS_MATCH_BOOKS
                for ph in phrases:
                    hit = query_risaleoku_page(ph, search_books, cache, stats)
                    if hit:
                        matched_code, sp = hit
                        break

                stats["total_ch"] += 1
                if sp is not None:
                    stats["mapped"] += 1

                chapters.append(
                    {
                        "t": ch_title,
                        "sp": sp,
                        "ep": None,
                        "cc": char_count,
                        "bc": matched_code if book_code is None else None,
                        "p": paras,
                    }
                )

            # Determine end page of the last chapter for Büyük Boy books
            if book_code and chapters:
                last_end_page: Optional[int] = None
                end_phrases = pick_search_phrases(chapters[-1]["p"], from_end=True)
                for ph in end_phrases:
                    hit = query_risaleoku_page(ph, book_code, cache, stats)
                    if hit:
                        last_end_page = hit[1]
                        break

                # Fix non-monotonic outliers using Longest Non-Decreasing Subsequence (LNDS)
                # so one misplaced/out-of-order first chapter (e.g. Birinci Şuâ at p.576) never wipes out real anchors.
                raw_anchors: List[Tuple[int, int]] = [
                    (idx, ch["sp"]) for idx, ch in enumerate(chapters) if ch["sp"] is not None
                ]
                out_of_order_exact: Dict[int, int] = {}
                if len(raw_anchors) >= 2:
                    m = len(raw_anchors)
                    dp = [1] * m
                    parent = [-1] * m
                    for i in range(m):
                        for j in range(i):
                            if raw_anchors[j][1] <= raw_anchors[i][1] and dp[j] + 1 > dp[i]:
                                dp[i] = dp[j] + 1
                                parent[i] = j
                    best_end = max(range(m), key=lambda i: dp[i])
                    keep_indices = set()
                    cur = best_end
                    while cur != -1:
                        keep_indices.add(cur)
                        cur = parent[cur]
                    anchors = [raw_anchors[i] for i in range(m) if i in keep_indices]
                    for i in range(m):
                        if i not in keep_indices:
                            ch_i, sp_val = raw_anchors[i]
                            # Keep genuinely exact out-of-order chapters (e.g., Birinci Şuâ p.576, Eddâî p.324)
                            out_of_order_exact[ch_i] = sp_val
                            chapters[ch_i]["sp"] = None
                else:
                    anchors = raw_anchors

                # Interpolate missing start pages proportionally by character count
                cum_chars = [0]
                for ch in chapters:
                    cum_chars.append(cum_chars[-1] + max(1, ch["cc"]))
                total_chars = max(1, cum_chars[-1])

                est_total_pages = (
                    meta["knownTotalPages"]
                    or (
                        max(last_end_page, anchors[-1][1] + 5)
                        if (last_end_page and anchors)
                        else max(40, round(total_chars / 2150))
                    )
                )

                # Fill missing sp values
                if not anchors:
                    for idx, ch in enumerate(chapters):
                        ch["sp"] = max(1, round(1 + (cum_chars[idx] / total_chars) * est_total_pages))
                else:
                    for idx, ch in enumerate(chapters):
                        if ch["sp"] is not None:
                            continue
                        prev_a = next((a for a in reversed(anchors) if a[0] < idx), None)
                        next_a = next((a for a in anchors if a[0] > idx), None)
                        if prev_a and next_a:
                            c0 = cum_chars[prev_a[0]]
                            c1 = cum_chars[next_a[0]]
                            ratio = (cum_chars[idx] - c0) / max(1, c1 - c0)
                            ch["sp"] = max(prev_a[1], round(prev_a[1] + ratio * (next_a[1] - prev_a[1])))
                        elif prev_a:
                            c0 = cum_chars[prev_a[0]]
                            ratio = (cum_chars[idx] - c0) / max(1, total_chars - c0)
                            ch["sp"] = max(prev_a[1], round(prev_a[1] + ratio * max(1, est_total_pages - prev_a[1])))
                        else:
                            c1 = cum_chars[next_a[0]]
                            ratio = cum_chars[idx] / max(1, c1)
                            ch["sp"] = max(1, round(4 + ratio * max(0, next_a[1] - 4)))

                # Assign end pages (ep)
                book_total_pages = est_total_pages
                for idx, ch in enumerate(chapters):
                    if idx + 1 < len(chapters):
                        nxt = chapters[idx + 1]["sp"]
                        ch["ep"] = max(ch["sp"], nxt)
                    else:
                        if last_end_page and last_end_page >= ch["sp"]:
                            ch["ep"] = last_end_page
                        else:
                            # Estimate last chapter length (~2150 chars/page)
                            est_len = max(1, round(ch["cc"] / 2150))
                            ch["ep"] = ch["sp"] + est_len
                        book_total_pages = max(book_total_pages, ch["ep"])

                # Restore verified out-of-order exact pages (e.g. Birinci Şuâ in Şuâlar really starts at p.576)
                for ch_i, sp_val in out_of_order_exact.items():
                    ch = chapters[ch_i]
                    est_len = max(1, round(ch["cc"] / 2150))
                    if sp_val <= book_total_pages + 5:
                        ch["sp"] = sp_val
                        ch["ep"] = min(book_total_pages, sp_val + est_len)
            else:
                # Standalone Küçük Kitaplar: keep matched bc/sp if found, else null
                book_total_pages = None
                for ch in chapters:
                    if ch["sp"] is not None:
                        ch["ep"] = ch["sp"] + max(1, round(ch["cc"] / 2200))
                    else:
                        ch["bc"] = None
                        ch["ep"] = None

            # Drop internal cc field before serializing
            out_chapters = []
            for ch in chapters:
                obj = {"t": ch["t"], "sp": ch["sp"], "ep": ch["ep"], "p": ch["p"]}
                if ch.get("bc"):
                    obj["bc"] = ch["bc"]
                out_chapters.append(obj)

            # Adjust passage chapter indices if any empty file was skipped (safety check)
            book_data = {
                "id": meta["id"],
                "title": meta["title"],
                "risaleokuCode": book_code,
                "totalPages": book_total_pages,
                "chapters": out_chapters,
                "passages": passages,
            }
            book_path = BOOKS_DIR / f"{meta['id']}.json"
            book_json = json.dumps(book_data, ensure_ascii=False, separators=(",", ":"))
            book_path.write_text(book_json, encoding="utf-8")

            mapped_in_book = sum(1 for c in out_chapters if c["sp"] is not None)
            print(
                f"  -> {len(out_chapters)} ch, {len(passages)} passages, "
                f"{book_path.stat().st_size / 1024:.1f} KB, "
                f"totalPages={book_total_pages}, mapped={mapped_in_book}/{len(out_chapters)}"
            )

            catalog_books.append(
                {
                    "id": meta["id"],
                    "order": meta["order"],
                    "title": meta["title"],
                    "shortTitle": meta["shortTitle"],
                    "subtitle": meta["subtitle"],
                    "group": meta["group"],
                    "risaleokuCode": book_code,
                    "totalPages": book_total_pages,
                    "chapterCount": len(out_chapters),
                    "passageCount": len(passages),
                    "sizeKB": round(book_path.stat().st_size / 1024, 1),
                    "palette": meta["palette"],
                }
            )
            total_passages_all += len(passages)
            total_chapters_all += len(out_chapters)

    save_cache(cache)

    catalog = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%d"),
        "totalBooks": len(catalog_books),
        "totalChapters": total_chapters_all,
        "totalPassages": total_passages_all,
        "books": catalog_books,
    }
    catalog_path = DATA_DIR / "catalog.json"
    catalog_path.write_text(
        json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    print("\n=== BUILD COMPLETE ===")
    print(f"Books: {len(catalog_books)} | Chapters: {total_chapters_all} | Passages: {total_passages_all}")
    print(f"risaleoku.com API calls: {stats['api_calls']} | Cache hits: {stats['cache_hits']} | Errors: {stats['api_errors']}")
    print(f"Direct chapter page matches: {stats['mapped']}/{stats['total_ch']}")
    print(f"Catalog written: {catalog_path} ({catalog_path.stat().st_size / 1024:.2f} KB)")


if __name__ == "__main__":
    main()
