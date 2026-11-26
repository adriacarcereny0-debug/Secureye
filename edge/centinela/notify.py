"""Revisión con IA, avisos por Telegram y envío al servidor (con cola si no hay internet)."""
from __future__ import annotations

import base64
import json
import logging
import queue
import threading
import time
from pathlib import Path

import cv2
import requests

from .config import Settings

log = logging.getLogger("centinela.notify")

TYPE_LABEL = {
    "ocultacion": "Posible ocultación de producto",
    "merodeo": "Merodeo en zona sensible",
    "salida_sin_caja": "Salida sin pasar por caja",
}

AI_PROMPT = """Eres un asistente que ayuda al dueño de una tienda pequeña a revisar alertas de su sistema de cámaras.
Te paso fotogramas en orden de un clip de pocos segundos. La persona marcada con un recuadro ha activado la alerta: "{desc}".
Las caras están difuminadas a propósito: no intentes identificar a nadie ni describir rasgos físicos.

Valora SOLO el comportamiento: ¿se ve que coja un producto y lo esconda (bolsillo, bolsa, mochila, ropa) o algo claramente sospechoso?
Ser prudente: coger y mirar un producto, usar el móvil o colocarse la ropa NO es sospechoso.

Responde únicamente con JSON: {{"sospechoso": true|false, "confianza": 0.0-1.0, "motivo": "frase corta en castellano"}}"""


def sample_frames(video: Path, n: int = 6, width: int = 640) -> list[bytes]:
    cap = cv2.VideoCapture(str(video))
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
    out = []
    for i in range(n):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(total * (i + 0.5) / n))
        ok, f = cap.read()
        if not ok:
            continue
        h, w = f.shape[:2]
        if w > width:
            f = cv2.resize(f, (width, int(h * width / w)))
        out.append(cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes())
    cap.release()
    return out


def ai_review(s: Settings, video: Path, desc: str) -> dict | None:
    if not (s.ai_verify_enabled and s.anthropic_api_key):
        return None
    content = []
    for jpg in sample_frames(video):
        content.append({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                                    "data": base64.b64encode(jpg).decode()}})
    content.append({"type": "text", "text": AI_PROMPT.format(desc=desc)})
    try:
        r = requests.post("https://api.anthropic.com/v1/messages", timeout=45, headers={
            "x-api-key": s.anthropic_api_key, "anthropic-version": "2023-06-01", "content-type": "application/json",
        }, json={"model": s.ai_model, "max_tokens": 200, "messages": [{"role": "user", "content": content}]})
        r.raise_for_status()
        text = "".join(b.get("text", "") for b in r.json().get("content", []))
        data = json.loads(text[text.find("{"): text.rfind("}") + 1])
        return {"sospechoso": bool(data.get("sospechoso")), "confianza": float(data.get("confianza", 0)),
                "motivo": str(data.get("motivo", ""))[:300]}
    except Exception as e:  # si la IA falla, se avisa igualmente (mejor un aviso de más que uno de menos)
        log.warning("Revisión IA no disponible: %s", e)
        return None


class Notifier:
    def __init__(self, s: Settings):
        self.s = s
        self.q: queue.Queue = queue.Queue()
        self.outbox = s.data_dir / "outbox"
        self.outbox.mkdir(parents=True, exist_ok=True)
        threading.Thread(target=self._worker, daemon=True).start()
        threading.Thread(target=self._retry_loop, daemon=True).start()

    def submit(self, camera, event, video: Path, thumb: Path):
        self.q.put((camera, event, video, thumb))

    # ---------------------------------------------------------------
    def _worker(self):
        while True:
            camera, ev, video, thumb = self.q.get()
            try:
                self._handle(camera, ev, video, thumb)
            except Exception:
                log.exception("Error procesando alerta")

    def _handle(self, camera, ev, video: Path, thumb: Path):
        review = ai_review(self.s, video, ev.description)
        discarded = bool(review and not review["sospechoso"] and review["confianza"] >= self.s.ai_min_confidence)
        payload = {
            "camera_id": camera.id, "camera_name": camera.name, "type": ev.type, "score": round(ev.score, 2),
            "description": ev.description, "occurred_at": time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(ev.t)),
            "ai_review": review, "status": "descartada_ia" if discarded else "nueva",
        }
        log.info("Alerta %s cámara=%s score=%.2f ia=%s", ev.type, camera.name, ev.score, review)
        if not discarded:
            self._telegram(camera, ev, video, review)
        meta = video.with_suffix(".json")
        meta.write_text(json.dumps(payload, ensure_ascii=False))
        if not self._upload(payload, video, thumb):
            for f in (video, thumb, meta):
                f.replace(self.outbox / f.name)

    def _telegram(self, camera, ev, video: Path, review):
        if not (self.s.telegram_bot_token and self.s.telegram_chat_ids):
            return
        caption = (f"⚠️ {TYPE_LABEL.get(ev.type, ev.type)}\n"
                   f"📍 {self.s.shop_name} · {camera.name}\n"
                   f"🕒 {time.strftime('%H:%M:%S', time.localtime(ev.t))}\n"
                   f"{ev.description}")
        if review:
            caption += f"\n🤖 IA: {review['motivo']} ({int(review['confianza'] * 100)}%)"
        caption += "\n\nRevísalo antes de actuar: es un aviso, no una prueba."
        url = f"https://api.telegram.org/bot{self.s.telegram_bot_token}/sendVideo"
        for chat in self.s.telegram_chat_ids:
            try:
                with open(video, "rb") as fh:
                    requests.post(url, data={"chat_id": chat, "caption": caption[:1000], "supports_streaming": True},
                                  files={"video": (video.name, fh, "video/mp4")}, timeout=60).raise_for_status()
            except Exception as e:
                log.warning("Telegram falló (%s): %s", chat, e)

    def _upload(self, payload: dict, video: Path, thumb: Path) -> bool:
        if not (self.s.backend_url and self.s.device_token):
            return True  # modo solo-local
        try:
            with open(video, "rb") as fv, open(thumb, "rb") as ft:
                r = requests.post(f"{self.s.backend_url}/api/device/events", timeout=90,
                                  headers={"Authorization": f"Bearer {self.s.device_token}"},
                                  data={"payload": json.dumps(payload, ensure_ascii=False)},
                                  files={"video": (video.name, fv, "video/mp4"), "thumb": (thumb.name, ft, "image/jpeg")})
            r.raise_for_status()
            return True
        except Exception as e:
            log.warning("Sin conexión con el servidor, se reintentará: %s", e)
            return False

    def _retry_loop(self):
        while True:
            time.sleep(120)
            for meta in sorted(self.outbox.glob("*.json")):
                video, thumb = meta.with_suffix(".mp4"), meta.with_suffix(".jpg")
                if not (video.exists() and thumb.exists()):
                    continue
                if self._upload(json.loads(meta.read_text()), video, thumb):
                    for f in (video, thumb, meta):
                        f.replace(self.s.data_dir / "clips" / f.name)
                else:
                    break

    def heartbeat(self, cameras_status: dict):
        if not (self.s.backend_url and self.s.device_token):
            return
        try:
            requests.post(f"{self.s.backend_url}/api/device/heartbeat", timeout=15,
                          headers={"Authorization": f"Bearer {self.s.device_token}"},
                          json={"cameras": cameras_status, "pending_uploads": len(list(self.outbox.glob('*.json')))})
        except Exception as e:
            log.debug("heartbeat falló: %s", e)
