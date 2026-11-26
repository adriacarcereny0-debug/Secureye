"""Uso:
  python -m centinela run -c config.yaml                     # arranca la vigilancia
  python -m centinela run -c config.yaml --debug-out d.mp4   # además guarda un vídeo con esqueletos y zonas
  python -m centinela snapshot -c config.yaml --camera caja1 -o foto.jpg   # foto para dibujar zonas en el panel
  python -m centinela test-telegram -c config.yaml
"""
from __future__ import annotations

import argparse
import logging
import sys

import cv2

from . import agent
from .config import load


def main(argv=None):
    ap = argparse.ArgumentParser(prog="centinela")
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("-c", "--config", default="config.yaml")
    r.add_argument("--debug-out")
    r.add_argument("--max-seconds", type=float)
    sn = sub.add_parser("snapshot")
    sn.add_argument("-c", "--config", default="config.yaml")
    sn.add_argument("--camera", required=True)
    sn.add_argument("-o", "--out", default="snapshot.jpg")
    tg = sub.add_parser("test-telegram")
    tg.add_argument("-c", "--config", default="config.yaml")
    a = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    s = load(a.config)

    if a.cmd == "run":
        file_test = all(agent.is_file_source(c.source) for c in s.cameras)
        agent.run(s, debug_out=a.debug_out, max_seconds=a.max_seconds, wait_notifier=120 if file_test else 0)
    elif a.cmd == "snapshot":
        cam = next((c for c in s.cameras if c.id == a.camera), None)
        if not cam:
            sys.exit(f"No existe la cámara {a.camera}")
        cap = cv2.VideoCapture(int(cam.source) if cam.source.isdigit() else cam.source)
        ok, frame = cap.read()
        if not ok:
            sys.exit("No se pudo leer la cámara")
        cv2.imwrite(a.out, frame)
        print(f"Guardado {a.out}. Súbelo en el panel > Zonas para dibujarlas.")
    elif a.cmd == "test-telegram":
        import requests
        for chat in s.telegram_chat_ids:
            r = requests.post(f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage",
                              data={"chat_id": chat, "text": f"✅ Centinela conectado en {s.shop_name}"}, timeout=15)
            print(chat, r.status_code, r.text[:200])


if __name__ == "__main__":
    main()
