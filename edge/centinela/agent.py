"""Bucle principal: un hilo por cámara -> pose + tracking -> reglas -> clip -> aviso."""
from __future__ import annotations

import logging
import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from .config import Camera, Settings
from .media import ClipRecorder, blur_faces
from .notify import Notifier
from .rules import RuleEngine

os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
log = logging.getLogger("centinela")

ZONE_COLORS = {"estanteria": (60, 200, 255), "caja": (90, 220, 90), "salida": (80, 80, 255), "sensible": (220, 120, 255)}
SKELETON = [(5, 7), (7, 9), (6, 8), (8, 10), (5, 6), (5, 11), (6, 12), (11, 12), (11, 13), (13, 15), (12, 14), (14, 16)]


def is_file_source(src: str) -> bool:
    return not src.isdigit() and "://" not in src


class LiveReader:
    """Lee la cámara en su propio hilo y se queda siempre con el último fotograma (evita retrasos)."""

    def __init__(self, src: str):
        self.src = src
        self.frame = None
        self.ok = False
        self.lock = threading.Lock()
        self.stop = False
        threading.Thread(target=self._run, daemon=True).start()

    def _open(self):
        return cv2.VideoCapture(int(self.src) if self.src.isdigit() else self.src)

    def _run(self):
        backoff = 2
        while not self.stop:
            cap = self._open()
            if not cap.isOpened():
                self.ok = False
                log.warning("No se puede abrir %s, reintento en %ss", self.src.split("@")[-1], backoff)
                time.sleep(backoff)
                backoff = min(backoff * 2, 60)
                continue
            backoff = 2
            while not self.stop:
                ok, f = cap.read()
                if not ok:
                    self.ok = False
                    break
                with self.lock:
                    self.frame, self.ok = f, True
            cap.release()

    def latest(self):
        with self.lock:
            f, self.frame = self.frame, None
            return f


class CameraWorker(threading.Thread):
    def __init__(self, s: Settings, cam: Camera, notifier: Notifier, debug_out: str | None = None,
                 max_seconds: float | None = None):
        super().__init__(daemon=True, name=f"cam-{cam.id}")
        self.s, self.cam, self.notifier = s, cam, notifier
        self.debug_out, self.max_seconds = debug_out, max_seconds
        self.engine = RuleEngine(s.rules, cam.zones)
        self.clips = ClipRecorder(s.data_dir / "clips", s.clip_pre_s, s.clip_post_s, s.process_fps, s.clip_width)
        self.status = {"online": False, "last_frame": None, "people": 0, "events": 0}
        self.events_log: list = []
        from ultralytics import YOLO
        self.model = YOLO(s.model)

    # ------------------------------------------------------------------
    def _infer(self, frame) -> list[dict]:
        h, w = frame.shape[:2]
        res = self.model.track(frame, persist=True, imgsz=self.s.imgsz, conf=0.35, classes=[0],
                               tracker="bytetrack.yaml", verbose=False)[0]
        people = []
        if res.boxes is None or res.boxes.id is None or res.keypoints is None:
            return people
        ids = res.boxes.id.int().tolist()
        boxes = res.boxes.xyxyn.cpu().numpy()
        kxy = res.keypoints.xyn.cpu().numpy()
        kc = res.keypoints.conf.cpu().numpy() if res.keypoints.conf is not None else np.ones(kxy.shape[:2])
        for i, tid in enumerate(ids):
            k = np.concatenate([kxy[i], kc[i][:, None]], axis=1)
            k[(k[:, 0] == 0) & (k[:, 1] == 0), 2] = 0
            people.append({"id": tid, "bbox": tuple(map(float, boxes[i])), "kpts": k})
        return people

    def _on_clip(self, event, video: Path, thumb: Path):
        self.notifier.submit(self.cam, event, video, thumb)

    def _draw_debug(self, img, people, events):
        h, w = img.shape[:2]
        for z in self.cam.zones:
            pts = np.array([[int(x * w), int(y * h)] for x, y in z.points], np.int32)
            cv2.polylines(img, [pts], True, ZONE_COLORS[z.type], 2)
            cv2.putText(img, z.name, tuple(pts[0]), cv2.FONT_HERSHEY_SIMPLEX, 0.5, ZONE_COLORS[z.type], 1)
        for p in people:
            k = p["kpts"]
            for a, b in SKELETON:
                if k[a, 2] > 0.35 and k[b, 2] > 0.35:
                    cv2.line(img, (int(k[a, 0] * w), int(k[a, 1] * h)), (int(k[b, 0] * w), int(k[b, 1] * h)), (255, 220, 0), 2)
            x1, y1, x2, y2 = p["bbox"]
            cv2.putText(img, f"#{p['id']}", (int(x1 * w), int(y1 * h) - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        for e in events:
            cv2.putText(img, f"ALERTA {e.type} #{e.track_id}", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 255), 2)
        return img

    # ------------------------------------------------------------------
    def run(self):
        src = self.cam.source
        file_mode = is_file_source(src)
        dbg = None
        period = 1.0 / self.s.process_fps
        if file_mode:
            cap = cv2.VideoCapture(src)
            src_fps = cap.get(cv2.CAP_PROP_FPS) or 25
            step = max(1, round(src_fps / self.s.process_fps))
            base_t = time.time()
            idx = 0
        else:
            reader = LiveReader(src)
        last_t = None
        alert_banner = []
        log.info("Cámara '%s' arrancada (%s)", self.cam.name, "vídeo" if file_mode else "en directo")
        while True:
            if file_mode:
                ok = True
                for _ in range(step):
                    ok, frame = cap.read()
                    idx += 1
                    if not ok:
                        break
                if not ok:
                    break
                t = base_t + idx / src_fps
            else:
                t0 = time.time()
                frame = reader.latest()
                self.status["online"] = reader.ok
                if frame is None:
                    time.sleep(0.05)
                    continue
                t = time.time()
            if self.max_seconds and file_mode and idx / src_fps > self.max_seconds:
                break
            dt = 0.0 if last_t is None else min(t - last_t, 2.0)
            last_t = t
            self.status.update(online=True, last_frame=time.time())

            people = self._infer(frame)
            self.status["people"] = len(people)
            events = self.engine.update(t, dt, people)

            small = self.clips.resize(frame.copy())
            if self.s.blur_faces:
                small = blur_faces(small, people)
            self.clips.push(t, small, {p["id"]: p["bbox"] for p in people})
            for ev in events:
                self.status["events"] += 1
                self.events_log.append(ev)
                log.info("[%s] %s persona #%s score=%.2f", self.cam.name, ev.type, ev.track_id, ev.score)
                self.clips.trigger(ev, self._on_clip)

            if self.debug_out:
                if events:
                    alert_banner = [(e, t + 2) for e in events]
                alert_banner = [(e, until) for e, until in alert_banner if until > t]
                img = self._draw_debug(small.copy(), people, [e for e, _ in alert_banner])
                if dbg is None:
                    hh, ww = img.shape[:2]
                    dbg = cv2.VideoWriter(self.debug_out, cv2.VideoWriter_fourcc(*"mp4v"), self.s.process_fps, (ww, hh))
                dbg.write(img)
            if not file_mode:
                time.sleep(max(0.0, period - (time.time() - t0)))
        self.clips.flush()
        if dbg is not None:
            dbg.release()
        self.status["online"] = False
        log.info("Cámara '%s' terminada", self.cam.name)


def cleanup_loop(s: Settings):
    while True:
        limit = time.time() - s.local_retention_days * 86400
        for f in (s.data_dir / "clips").glob("*"):
            try:
                if f.stat().st_mtime < limit:
                    f.unlink()
            except OSError:
                pass
        time.sleep(3600)


def run(s: Settings, debug_out: str | None = None, max_seconds: float | None = None, wait_notifier: float = 0):
    (s.data_dir / "clips").mkdir(parents=True, exist_ok=True)
    notifier = Notifier(s)
    workers = []
    for i, cam in enumerate([c for c in s.cameras if c.enabled]):
        out = None
        if debug_out:
            out = debug_out if len(s.cameras) == 1 else str(Path(debug_out).with_stem(f"{Path(debug_out).stem}_{cam.id}"))
        w = CameraWorker(s, cam, notifier, out, max_seconds)
        w.start()
        workers.append(w)
    threading.Thread(target=cleanup_loop, args=(s,), daemon=True).start()
    try:
        while any(w.is_alive() for w in workers):
            notifier.heartbeat({w.cam.id: {"name": w.cam.name, **{k: v for k, v in w.status.items()}} for w in workers})
            for _ in range(s.heartbeat_s * 2):
                if not any(w.is_alive() for w in workers):
                    break
                time.sleep(0.5)
    except KeyboardInterrupt:
        log.info("Parando…")
    # deja terminar los avisos pendientes (útil al probar con un vídeo)
    end = time.time() + wait_notifier
    while time.time() < end and not notifier.q.empty():
        time.sleep(0.5)
    if wait_notifier:
        time.sleep(1)
    return workers
