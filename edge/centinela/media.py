"""Difuminado de caras, buffer circular y grabación de clips."""
from __future__ import annotations

import shutil
import subprocess
import time
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

FFMPEG = shutil.which("ffmpeg")


def blur_faces(frame: np.ndarray, people: list[dict]) -> np.ndarray:
    """Difumina la cabeza de cada persona usando los puntos de la pose (no hay reconocimiento facial)."""
    h, w = frame.shape[:2]
    for p in people:
        k = p["kpts"]
        x1, y1, x2, y2 = p["bbox"]
        head = [(k[i, 0], k[i, 1]) for i in range(5) if k[i, 2] > 0.3]
        if head:
            xs, ys = zip(*head)
            sho_w = abs(k[5, 0] - k[6, 0]) if k[5, 2] > 0.3 and k[6, 2] > 0.3 else (x2 - x1) * 0.5
            r = max(sho_w * 0.55, (x2 - x1) * 0.22, 0.012)
            cx, cy = float(np.mean(xs)), float(np.mean(ys))
            hx1, hy1, hx2, hy2 = cx - r, cy - r * 1.25, cx + r, cy + r * 1.05
        else:  # sin puntos de cabeza: parte superior de la persona
            hx1, hy1, hx2, hy2 = x1, y1, x2, y1 + (y2 - y1) * 0.2
        a, b = max(0, int(hx1 * w)), max(0, int(hy1 * h))
        c, d = min(w, int(hx2 * w)), min(h, int(hy2 * h))
        if c - a > 2 and d - b > 2:
            roi = frame[b:d, a:c]
            small = cv2.resize(roi, (max(1, (c - a) // 10), max(1, (d - b) // 10)), interpolation=cv2.INTER_LINEAR)
            frame[b:d, a:c] = cv2.GaussianBlur(cv2.resize(small, (c - a, d - b), interpolation=cv2.INTER_NEAREST), (0, 0), 3)
    return frame


@dataclass
class BufFrame:
    t: float
    img: np.ndarray
    boxes: dict  # track_id -> bbox normalizado


@dataclass
class PendingClip:
    event: object
    frames: list
    until: float
    on_done: object
    created: float = field(default_factory=time.time)


class ClipRecorder:
    def __init__(self, out_dir: Path, pre_s: float, post_s: float, fps: float, width: int):
        self.out_dir = out_dir
        self.out_dir.mkdir(parents=True, exist_ok=True)
        self.pre_s, self.post_s, self.fps, self.width = pre_s, post_s, fps, width
        self.buf: deque[BufFrame] = deque()
        self.pending: list[PendingClip] = []

    def resize(self, frame: np.ndarray) -> np.ndarray:
        h, w = frame.shape[:2]
        if w <= self.width:
            return frame
        nh = int(h * self.width / w) // 2 * 2
        return cv2.resize(frame, (self.width, nh), interpolation=cv2.INTER_AREA)

    def push(self, t: float, frame: np.ndarray, boxes: dict):
        bf = BufFrame(t, frame, boxes)
        self.buf.append(bf)
        while self.buf and t - self.buf[0].t > self.pre_s:
            self.buf.popleft()
        done = []
        for pc in self.pending:
            pc.frames.append(bf)
            if t >= pc.until:
                done.append(pc)
        for pc in done:
            self.pending.remove(pc)
            pc.on_done(pc.event, *self._write(pc))

    def trigger(self, event, on_done):
        self.pending.append(PendingClip(event, list(self.buf), event.t + self.post_s, on_done))

    def flush(self):
        for pc in self.pending:
            pc.on_done(pc.event, *self._write(pc))
        self.pending.clear()

    def _write(self, pc: PendingClip) -> tuple[Path, Path]:
        ev = pc.event
        stamp = time.strftime("%Y%m%d-%H%M%S", time.localtime(pc.created))
        base = self.out_dir / f"{stamp}_{ev.type}_{ev.track_id}"
        frames = []
        for bf in pc.frames:
            img = bf.img.copy()
            h, w = img.shape[:2]
            b = bf.boxes.get(ev.track_id)
            if b:
                x1, y1, x2, y2 = int(b[0] * w), int(b[1] * h), int(b[2] * w), int(b[3] * h)
                cv2.rectangle(img, (x1, y1), (x2, y2), (40, 90, 255), 2)
            ts = time.strftime("%d/%m %H:%M:%S", time.localtime(bf.t if bf.t > 1e9 else pc.created))
            cv2.putText(img, ts, (10, h - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 0, 0), 3, cv2.LINE_AA)
            cv2.putText(img, ts, (10, h - 12), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1, cv2.LINE_AA)
            frames.append(img)
        if not frames:
            raise RuntimeError("clip sin fotogramas")
        # miniatura: el fotograma del momento del evento
        mid = min(range(len(pc.frames)), key=lambda i: abs(pc.frames[i].t - ev.t))
        thumb = base.with_suffix(".jpg")
        cv2.imwrite(str(thumb), frames[mid], [cv2.IMWRITE_JPEG_QUALITY, 82])
        video = base.with_suffix(".mp4")
        h, w = frames[0].shape[:2]
        if FFMPEG:
            cmd = [FFMPEG, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "bgr24",
                   "-s", f"{w}x{h}", "-r", f"{self.fps:.2f}", "-i", "-",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p",
                   "-movflags", "+faststart", str(video)]
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
            for f in frames:
                proc.stdin.write(f.tobytes())
            proc.stdin.close()
            proc.wait()
        else:
            vw = cv2.VideoWriter(str(video), cv2.VideoWriter_fourcc(*"mp4v"), self.fps, (w, h))
            for f in frames:
                vw.write(f)
            vw.release()
        return video, thumb
