"""Reglas de comportamiento sospechoso a partir de la pose de cada persona.

Importante: aquí NO se identifica a nadie. Solo se usan posiciones de
articulaciones (muñecas, hombros, caderas) y la posición de la persona en la
imagen, con un identificador temporal que desaparece cuando sale de cámara.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .config import Rules, Zone

# Índices de keypoints COCO
L_SHO, R_SHO, L_ELB, R_ELB, L_WRI, R_WRI, L_HIP, R_HIP = 5, 6, 7, 8, 9, 10, 11, 12
KP_CONF = 0.35


def point_in_poly(x: float, y: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-9) + xi:
            inside = not inside
        j = i
    return inside


@dataclass
class Event:
    type: str          # ocultacion | merodeo | salida_sin_caja
    score: float
    track_id: int
    t: float
    bbox: tuple[float, float, float, float]  # normalizado x1,y1,x2,y2
    description: str


@dataclass
class TrackState:
    first_t: float
    last_t: float
    last_reach_t: dict = field(default_factory=lambda: {L_WRI: -1e9, R_WRI: -1e9})
    hold_start: dict = field(default_factory=lambda: {L_WRI: None, R_WRI: None})
    reach_start: dict = field(default_factory=lambda: {L_WRI: None, R_WRI: None})
    concealment_hits: int = 0
    shelf_time: float = 0.0
    sensitive_time: float = 0.0
    visited_checkout: bool = False
    in_exit: bool = False
    last_alert_t: dict = field(default_factory=dict)
    alerted_exit: bool = False


class RuleEngine:
    def __init__(self, rules: Rules, zones: list[Zone]):
        self.r = rules
        self.zones = zones
        self.tracks: dict[int, TrackState] = {}

    def _zones_of(self, x: float, y: float) -> set[str]:
        return {z.type for z in self.zones if point_in_poly(x, y, z.points)}

    def _can_alert(self, st: TrackState, kind: str, t: float) -> bool:
        return t - st.last_alert_t.get(kind, -1e9) >= self.r.track_cooldown_s

    def update(self, t: float, dt: float, people: list[dict]) -> list[Event]:
        """people: [{id, bbox(norm x1y1x2y2), kpts: ndarray (17,3) normalizado x,y,conf}]"""
        events: list[Event] = []
        has_shelf_zones = any(z.type == "estanteria" for z in self.zones)

        for p in people:
            tid = p["id"]
            st = self.tracks.get(tid)
            if st is None:
                st = self.tracks[tid] = TrackState(first_t=t, last_t=t)
            st.last_t = t
            x1, y1, x2, y2 = p["bbox"]
            foot = ((x1 + x2) / 2, y2)
            here = self._zones_of(*foot)
            if "estanteria" in here:
                st.shelf_time += dt
            if "sensible" in here:
                st.sensitive_time += dt
            else:
                st.sensitive_time = max(0.0, st.sensitive_time - dt * 0.5)
            if "caja" in here:
                st.visited_checkout = True

            # --- Ocultación: mano a la estantería y después al bolsillo/cintura/bolsa ---
            if self.r.concealment_enabled:
                k = p["kpts"]
                big_enough = (y2 - y1) >= self.r.concealment_min_person_height
                torso_ok = big_enough and all(k[i, 2] > KP_CONF for i in (L_SHO, R_SHO, L_HIP, R_HIP))
                if torso_ok:
                    sho_y = (k[L_SHO, 1] + k[R_SHO, 1]) / 2
                    hip_y = (k[L_HIP, 1] + k[R_HIP, 1]) / 2
                    torso_h = max(hip_y - sho_y, 1e-3)
                    xs = [k[i, 0] for i in (L_SHO, R_SHO, L_HIP, R_HIP)]
                    tx1, tx2 = min(xs), max(xs)
                    tw = max(tx2 - tx1, torso_h * 0.35)
                    # zona "bolsillos / cintura / interior chaqueta"
                    bx1, bx2 = tx1 - tw * 0.25, tx2 + tw * 0.25
                    by1, by2 = sho_y + torso_h * 0.35, hip_y + torso_h * 0.45
                    for w, sho, elb in ((L_WRI, L_SHO, L_ELB), (R_WRI, R_SHO, R_ELB)):
                        if k[w, 2] < KP_CONF:
                            st.hold_start[w] = None
                            st.reach_start[w] = None
                            continue
                        wx, wy = float(k[w, 0]), float(k[w, 1])
                        # "coger": brazo estirado (lejos del hombro) y la mano en la estantería
                        # o, si no hay estanterías dibujadas, hacia un lado y por encima de la cadera
                        arm_len = float(np.hypot(wx - k[sho, 0], wy - k[sho, 1]))
                        extended = arm_len > torso_h * 0.75
                        if has_shelf_zones:
                            reaching = extended and "estanteria" in self._zones_of(wx, wy)
                        else:
                            reaching = abs(wx - k[sho, 0]) > tw * 0.9 + torso_h * 0.25 and wy < hip_y
                        if reaching:
                            if st.reach_start[w] is None:
                                st.reach_start[w] = t
                            if t - st.reach_start[w] >= self.r.concealment_min_reach_s:
                                st.last_reach_t[w] = t
                            st.hold_start[w] = None
                            continue
                        st.reach_start[w] = None
                        # "esconder": mano pegada al cuerpo con el codo doblado.
                        # Un brazo que simplemente cuelga está recto y no cuenta.
                        bent = True
                        if k[elb, 2] > KP_CONF:
                            v1 = np.array([k[sho, 0] - k[elb, 0], k[sho, 1] - k[elb, 1]])
                            v2 = np.array([wx - k[elb, 0], wy - k[elb, 1]])
                            cos = float(v1 @ v2 / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9))
                            bent = np.degrees(np.arccos(np.clip(cos, -1, 1))) < self.r.concealment_max_elbow_deg
                        core = tx1 - tw * 0.05 <= wx <= tx2 + tw * 0.05
                        in_body = bent and core and by1 <= wy <= by2
                        recent = t - st.last_reach_t[w] <= self.r.concealment_reach_window_s
                        if in_body and recent:
                            if st.hold_start[w] is None:
                                st.hold_start[w] = t
                            elif t - st.hold_start[w] >= self.r.concealment_hold_s:
                                st.concealment_hits += 1
                                st.last_reach_t[w] = -1e9
                                st.hold_start[w] = None
                                if (st.concealment_hits >= self.r.concealment_min_hits
                                        and self._can_alert(st, "ocultacion", t)):
                                    st.last_alert_t["ocultacion"] = t
                                    score = min(0.95, 0.7 + 0.1 * (st.concealment_hits - 1))
                                    events.append(Event("ocultacion", score, tid, t, p["bbox"],
                                                        "Coge algo y se lleva la mano al bolsillo, cintura o bolsa"))
                        elif not in_body:
                            st.hold_start[w] = None

            # --- Merodeo en zona sensible ---
            if (self.r.loiter_enabled and st.sensitive_time >= self.r.loiter_seconds
                    and self._can_alert(st, "merodeo", t)):
                st.last_alert_t["merodeo"] = t
                events.append(Event("merodeo", 0.5, tid, t, p["bbox"],
                                    f"Lleva más de {int(self.r.loiter_seconds)} s en una zona sensible"))

            # --- Sale sin pasar por caja ---
            if self.r.exit_without_checkout_enabled:
                entering_exit = "salida" in here and not st.in_exit
                st.in_exit = "salida" in here
                if (entering_exit and not st.visited_checkout and not st.alerted_exit
                        and st.shelf_time >= self.r.exit_min_shelf_seconds):
                    st.alerted_exit = True
                    score = 0.55 + (0.3 if st.concealment_hits else 0.0)
                    desc = "Sale sin pasar por caja"
                    if st.concealment_hits:
                        desc += " después de un gesto de ocultación"
                    events.append(Event("salida_sin_caja", score, tid, t, p["bbox"], desc))

        # limpiar personas que ya no se ven
        for tid in [k for k, s in self.tracks.items() if t - s.last_t > 15]:
            del self.tracks[tid]
        return [e for e in events if e.score >= self.r.min_score_to_alert]
