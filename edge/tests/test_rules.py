"""Pruebas de las reglas con poses sintéticas: python -m pytest tests -q"""
import numpy as np

from centinela.config import Rules, Zone
from centinela.rules import RuleEngine

SHELF = Zone("estanteria", "estanteria", [(0.0, 0.0), (0.3, 0.0), (0.3, 1.0), (0.0, 1.0)])
CAJA = Zone("caja", "caja", [(0.6, 0.0), (1.0, 0.0), (1.0, 0.4), (0.6, 0.4)])
SALIDA = Zone("salida", "salida", [(0.4, 0.85), (0.7, 0.85), (0.7, 1.0), (0.4, 1.0)])


def person(wrist, elbow, foot_x=0.45, foot_y=0.8):
    """Persona de pie (hombros y=0.3, caderas y=0.55) con la muñeca IZQUIERDA en `wrist` (x,y)."""
    k = np.zeros((17, 3))
    k[:, 2] = 0.9
    k[0] = (0.45, 0.2, 0.9)
    k[5] = (0.40, 0.30, 0.9); k[6] = (0.50, 0.30, 0.9)
    k[11] = (0.41, 0.55, 0.9); k[12] = (0.49, 0.55, 0.9)
    k[7] = (*elbow, 0.9); k[9] = (*wrist, 0.9)
    k[8] = (0.52, 0.42, 0.9); k[10] = (0.52, 0.55, 0.9)
    return {"id": 1, "bbox": (0.36, 0.15, 0.54, foot_y), "kpts": k}


def run(engine, frames, fps=8):
    out = []
    for i, p in enumerate(frames):
        out += engine.update(i / fps, 1 / fps, [p])
    return out


REACH = person(wrist=(0.14, 0.33), elbow=(0.27, 0.32))          # brazo estirado hacia la estantería
POCKET = person(wrist=(0.43, 0.52), elbow=(0.36, 0.44))         # mano a la cintura con el codo doblado
HANGING = person(wrist=(0.40, 0.56), elbow=(0.40, 0.43))        # brazo colgando recto


def test_coger_y_esconder_avisa():
    ev = run(RuleEngine(Rules(), [SHELF]), [REACH] * 4 + [POCKET] * 10)
    assert [e.type for e in ev] == ["ocultacion"]


def test_coger_y_dejar_caer_el_brazo_no_avisa():
    assert run(RuleEngine(Rules(), [SHELF]), [REACH] * 4 + [HANGING] * 20) == []


def test_rozar_la_estanteria_no_avisa():
    assert run(RuleEngine(Rules(), [SHELF]), [REACH] * 1 + [POCKET] * 10) == []


def test_mano_al_bolsillo_sin_coger_nada_no_avisa():
    assert run(RuleEngine(Rules(), [SHELF]), [POCKET] * 30) == []


def test_salida_sin_caja():
    r = Rules(exit_min_shelf_seconds=1.0)
    browsing = person(wrist=(0.38, 0.5), elbow=(0.38, 0.4), foot_x=0.2, foot_y=0.8)
    browsing["bbox"] = (0.1, 0.2, 0.3, 0.8)
    leaving = person(wrist=(0.38, 0.5), elbow=(0.38, 0.4))
    leaving["bbox"] = (0.45, 0.4, 0.6, 0.95)
    ev = run(RuleEngine(r, [SHELF, SALIDA]), [browsing] * 16 + [leaving] * 3)
    assert [e.type for e in ev] == ["salida_sin_caja"]


def test_pasa_por_caja_no_avisa():
    r = Rules(exit_min_shelf_seconds=1.0)
    browsing = person(wrist=(0.38, 0.5), elbow=(0.38, 0.4)); browsing["bbox"] = (0.1, 0.2, 0.3, 0.8)
    paying = person(wrist=(0.38, 0.5), elbow=(0.38, 0.4)); paying["bbox"] = (0.7, 0.1, 0.8, 0.35)
    leaving = person(wrist=(0.38, 0.5), elbow=(0.38, 0.4)); leaving["bbox"] = (0.45, 0.4, 0.6, 0.95)
    assert run(RuleEngine(r, [SHELF, CAJA, SALIDA]), [browsing] * 16 + [paying] * 4 + [leaving] * 3) == []
