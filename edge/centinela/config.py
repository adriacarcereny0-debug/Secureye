"""Carga y valida la configuración del agente (config.yaml)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

import yaml

ZONE_TYPES = ("estanteria", "caja", "salida", "sensible")


@dataclass
class Zone:
    name: str
    type: str
    points: list[tuple[float, float]]  # coordenadas normalizadas 0..1


@dataclass
class Camera:
    id: str
    name: str
    source: str  # rtsp://... , ruta a vídeo o índice de webcam
    zones: list[Zone] = field(default_factory=list)
    enabled: bool = True


@dataclass
class Rules:
    concealment_enabled: bool = True
    concealment_reach_window_s: float = 3.0   # tiempo máx. entre coger de la estantería y llevar la mano al cuerpo
    concealment_hold_s: float = 0.8           # tiempo que la mano debe quedarse en bolsillo/cintura
    concealment_min_reach_s: float = 0.25     # tiempo mínimo con la mano en la estantería (coger, no rozar)
    concealment_max_elbow_deg: float = 135.0  # el codo tiene que estar doblado (brazo colgando ≈ 170°)
    concealment_min_person_height: float = 0.28  # ignora personas muy lejanas (fracción de la altura de imagen)
    concealment_min_hits: int = 1             # nº de gestos antes de avisar
    loiter_enabled: bool = True
    loiter_seconds: float = 90.0
    exit_without_checkout_enabled: bool = True
    exit_min_shelf_seconds: float = 4.0       # para no avisar de quien solo entra y sale
    track_cooldown_s: float = 60.0            # no repetir alertas de la misma persona
    min_score_to_alert: float = 0.5


@dataclass
class Settings:
    shop_name: str
    device_token: str
    backend_url: str
    cameras: list[Camera]
    rules: Rules
    model: str = "yolo11n-pose.pt"
    process_fps: float = 8.0
    imgsz: int = 640
    clip_pre_s: float = 6.0
    clip_post_s: float = 4.0
    clip_width: int = 960
    blur_faces: bool = True
    data_dir: Path = Path("./data")
    local_retention_days: int = 30
    telegram_bot_token: str = ""
    telegram_chat_ids: list[str] = field(default_factory=list)
    ai_verify_enabled: bool = False
    anthropic_api_key: str = ""
    ai_model: str = "claude-haiku-5-5"
    ai_min_confidence: float = 0.55
    heartbeat_s: int = 60


def _env(value):
    """Permite escribir ${VARIABLE} en el yaml para no dejar claves en texto plano."""
    if isinstance(value, str) and value.startswith("${") and value.endswith("}"):
        return os.environ.get(value[2:-1], "")
    return value


def load(path: str | Path) -> Settings:
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    cams = []
    for c in raw.get("cameras", []):
        zones = []
        for z in c.get("zones", []):
            if z["type"] not in ZONE_TYPES:
                raise ValueError(f"Zona '{z.get('name')}' con tipo desconocido: {z['type']} (usa {ZONE_TYPES})")
            pts = [(float(x), float(y)) for x, y in z["points"]]
            if len(pts) < 3:
                raise ValueError(f"La zona '{z.get('name')}' necesita al menos 3 puntos")
            zones.append(Zone(name=z.get("name", z["type"]), type=z["type"], points=pts))
        cams.append(Camera(id=str(c["id"]), name=c.get("name", str(c["id"])), source=str(_env(c["source"])),
                           zones=zones, enabled=c.get("enabled", True)))
    if not cams:
        raise ValueError("No hay cámaras en config.yaml")

    r = raw.get("rules", {}) or {}
    rules = Rules(**{k: v for k, v in r.items() if k in Rules.__dataclass_fields__})

    tg = raw.get("telegram", {}) or {}
    ai = raw.get("ai_verify", {}) or {}
    clip = raw.get("clips", {}) or {}
    return Settings(
        shop_name=raw.get("shop_name", "Mi tienda"),
        device_token=_env(raw.get("device_token", "")),
        backend_url=str(_env(raw.get("backend_url", ""))).rstrip("/"),
        cameras=cams,
        rules=rules,
        model=raw.get("model", "yolo11n-pose.pt"),
        process_fps=float(raw.get("process_fps", 8)),
        imgsz=int(raw.get("imgsz", 640)),
        clip_pre_s=float(clip.get("pre_seconds", 6)),
        clip_post_s=float(clip.get("post_seconds", 4)),
        clip_width=int(clip.get("width", 960)),
        blur_faces=bool(raw.get("blur_faces", True)),
        data_dir=Path(raw.get("data_dir", "./data")),
        local_retention_days=int(raw.get("local_retention_days", 30)),
        telegram_bot_token=_env(tg.get("bot_token", "")),
        telegram_chat_ids=[str(x) for x in (tg.get("chat_ids") or [])],
        ai_verify_enabled=bool(ai.get("enabled", False)),
        anthropic_api_key=_env(ai.get("api_key", "")),
        ai_model=ai.get("model", "claude-haiku-5-5"),
        ai_min_confidence=float(ai.get("min_confidence", 0.55)),
        heartbeat_s=int(raw.get("heartbeat_seconds", 60)),
    )
