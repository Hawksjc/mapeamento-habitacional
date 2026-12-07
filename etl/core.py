"""Funções compartilhadas pelos ETLs de cada programa da DPH.

Cada programa (Entrada Garantida, Reforma no Lar, MCMV...) tem seu próprio módulo em
etl/programas/. Este arquivo concentra o que é comum: normalização de texto,
codificação colunar, gravação de arquivos e atualização do registro de programas.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import unicodedata
import warnings
from datetime import datetime
from pathlib import Path

import pandas as pd

MINUSCULAS = {"de", "da", "do", "das", "dos", "e", "em", "a", "o"}


class ETLError(ValueError):
    """Erro de dados/validação do ETL. Herda de ValueError (e NÃO de SystemExit) para que a API
    consiga capturá-lo, registrar o motivo real e preservar a última base válida."""


def sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn")


def chave(s) -> str:
    """Chave de comparação: sem acento, maiúscula, espaços colapsados."""
    return re.sub(r"\s+", " ", sem_acento(s).upper()).strip()


def limpa(s):
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return None
    t = re.sub(r"\s+", " ", str(s)).strip()
    return t or None


def titulo(s):
    """Capitaliza nomes próprios (municípios, bairros) respeitando preposições."""
    s = limpa(s)
    if s is None:
        return None
    palavras = s.lower().split(" ")
    out = []
    for i, p in enumerate(palavras):
        if i > 0 and p in MINUSCULAS:
            out.append(p)
        else:
            out.append("-".join(x[:1].upper() + x[1:] for x in p.split("-")))
    return " ".join(out)


_MESES = {m: i + 1 for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split())}
_PAT_JS = re.compile(r"^\w{3} (\w{3}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2})")
_PAT_BR = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$")
_PAT_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?")


def parse_data(v):
    """Aceita datetime do Excel ou texto em um dos formatos:
    JS ('Mon Jul 24 2023 19:31:09 GMT-0300 ...'), dd/mm/aaaa [hh:mm[:ss]] (CSV do Google Sheets em pt-BR)
    ou ISO (aaaa-mm-dd [hh:mm[:ss]]). Qualquer outro valor vira NaT."""
    if v is None or (isinstance(v, float) and pd.isna(v)):
        return pd.NaT
    if isinstance(v, (datetime, pd.Timestamp)):
        return pd.Timestamp(v).tz_localize(None) if getattr(v, "tzinfo", None) else pd.Timestamp(v)
    s = str(v).strip()
    try:
        m = _PAT_JS.match(s)
        if m and m[1] in _MESES:
            return pd.Timestamp(int(m[3]), _MESES[m[1]], int(m[2]), int(m[4]), int(m[5]), int(m[6]))
        m = _PAT_BR.match(s)
        if m:
            return pd.Timestamp(int(m[3]), int(m[2]), int(m[1]), int(m[4] or 0), int(m[5] or 0), int(m[6] or 0))
        m = _PAT_ISO.match(s)
        if m:
            return pd.Timestamp(int(m[1]), int(m[2]), int(m[3]), int(m[4] or 0), int(m[5] or 0), int(m[6] or 0))
    except ValueError:  # data impossível (ex.: 31/02)
        return pd.NaT
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return pd.to_datetime(s, errors="coerce", dayfirst=True)


_PAT_MILHAR_DECIMAL = re.compile(r"^-?\d{1,3}(\.\d{3})+,\d+$")   # 1.234,56
_PAT_MILHAR = re.compile(r"^-?\d{1,3}(\.\d{3}){2,}$")             # 1.234.567


def para_numero(v):
    """Converte para float; textos e datas (erro de digitação no Excel) viram None.
    Aceita '1500', '1500.5', '1500,5', 'R$ 1.500,00' e '1.234.567'. (Um '1.500' isolado continua
    sendo lido como 1,5 — comportamento original do ETL.)"""
    if v is None or isinstance(v, (datetime, pd.Timestamp)):
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        x = float(v)
    else:
        t = str(v).strip().replace("R$", "").replace("\u00a0", "").replace(" ", "")
        if not t:
            return None
        if _PAT_MILHAR_DECIMAL.match(t):
            t = t.replace(".", "").replace(",", ".")
        elif _PAT_MILHAR.match(t):
            t = t.replace(".", "")
        else:
            t = t.replace(",", ".")
        try:
            x = float(t)
        except ValueError:
            return None
    return None if (pd.isna(x) or not math.isfinite(x)) else x


def dia_epoch(ts):
    return None if pd.isna(ts) else int((ts.normalize() - pd.Timestamp("1970-01-01")).days)


class ColunasCategoricas:
    """Codificação por dicionário: cada coluna vira (dict, codes); -1 = vazio."""

    def __init__(self):
        self.cols: dict[str, dict] = {}

    def add(self, nome: str, serie: pd.Series, ordem: list | None = None):
        s = pd.Series([None if pd.isna(v) else v for v in serie], dtype=object)
        valores = [v for v in s.unique() if v is not None]
        if ordem:
            extras = sorted(v for v in valores if v not in ordem)
            dic = [v for v in ordem if v in valores] + extras
        else:
            freq = s.value_counts()
            dic = list(freq.index)
        idx = {v: i for i, v in enumerate(dic)}
        self.cols[nome] = {"dict": dic, "codes": [idx[v] if v is not None else -1 for v in s]}
        return dic


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def grava_json(path: Path, obj) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return path.stat().st_size


def registra_programa(public_dir: Path, entrada: dict):
    """Mantém public/data/programas.json — o registro que alimenta a navegação do app."""
    p = public_dir / "data" / "programas.json"
    atual = {"programas": []}
    if p.exists():
        atual = json.loads(p.read_text(encoding="utf-8"))
    atual["programas"] = [x for x in atual["programas"] if x["id"] != entrada["id"]] + [entrada]
    atual["programas"].sort(key=lambda x: x.get("ordem", 99))
    atual["atualizado_em"] = datetime.now().isoformat(timespec="seconds")
    grava_json(p, atual)
