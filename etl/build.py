#!/usr/bin/env python3
"""Gera os dados do app a partir das planilhas em dados/<programa>/.

Uso:  python etl/build.py                 (todos os programas configurados)
      python etl/build.py entrada-garantida
Requer: pandas, openpyxl.
"""
import importlib
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))


def main(alvos):
    cfgs = sorted((RAIZ / "etl" / "config").glob("*.json"))
    if alvos:
        cfgs = [c for c in cfgs if c.stem in alvos]
    if not cfgs:
        raise SystemExit("Nenhum programa configurado em etl/config/.")
    for p in cfgs:
        cfg = json.loads(p.read_text(encoding="utf-8"))
        mod = importlib.import_module("programas." + cfg["id"].replace("-", "_"))
        mod.build(RAIZ, cfg)


if __name__ == "__main__":
    main(sys.argv[1:])
