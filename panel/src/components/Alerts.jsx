import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, Camera, Clock, ShieldAlert, ShieldCheck, ShieldQuestion, CheckCircle2, Circle } from 'lucide-react';
import { STATUS, TYPES, listEvents, reviewEvent, subscribeEvents } from '../lib/data.js';

const fmtTime = (iso) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const dayKey = (iso) => new Date(iso).toDateString();
const dayLabel = (iso) => {
  const d = new Date(iso), t = new Date();
  const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Hoy';
  if (d.toDateString() === y.toDateString()) return 'Ayer';
  return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
};

export function Roundel({ type }) {
  const t = TYPES[type] || { short: type, line: 'l1' };
  const letter = { l1: '1', l4: '4', l5: '5' }[t.line];
  return <span className="roundel"><i className={t.line} aria-hidden="true">{letter}</i>{t.short}</span>;
}

// ── Firma: los avisos del día dibujados como una línea de metro ──
function LineaDeHoy({ events, selected, onSelect }) {
  const START = 8, END = 22;
  const today = events.filter((e) => dayKey(e.occurred_at) === new Date().toDateString());
  const pos = (iso) => {
    const d = new Date(iso);
    const h = d.getHours() + d.getMinutes() / 60;
    return Math.min(100, Math.max(0, ((h - START) / (END - START)) * 100));
  };
  const now = new Date();
  const nowPos = pos(now.toISOString());
  const pending = today.filter((e) => e.status === 'nueva').length;
  const wrap = useRef(null);
  // en pantallas estrechas, deja a la vista la parte del día con los últimos avisos
  useLayoutEffect(() => {
    const w = wrap.current;
    if (!w || w.scrollWidth <= w.clientWidth) return;
    const last = today.length ? Math.max(...today.map((e) => pos(e.occurred_at))) : nowPos;
    w.scrollLeft = Math.max(0, (last / 100) * w.scrollWidth - w.clientWidth * 0.7);
  }, [today.length]);
  return (
    <section className="line-card" aria-labelledby="linea-h">
      <div className="line-head">
        <h2 id="linea-h">La línea de hoy</h2>
        <p>{today.length === 0 ? 'Sin avisos' : `${today.length} ${today.length === 1 ? 'aviso' : 'avisos'} · ${pending} sin revisar`}</p>
        <div className="legend" aria-hidden="true">
          <span><i style={{ background: 'var(--l1)' }} />Ocultación</span>
          <span><i style={{ background: 'var(--l4)' }} />Sin pasar por caja</span>
          <span><i style={{ background: 'var(--l5)' }} />Merodeo</span>
        </div>
      </div>
      <div className="track-wrap" ref={wrap}>
        <div className="track">
          <div className="rail" />
          {Array.from({ length: END - START + 1 }, (_, i) => START + i).map((h) => (
            <span key={h}>
              <span className="tick" style={{ left: `${((h - START) / (END - START)) * 100}%` }} />
              {h % 2 === 0 && <span className="hour" style={{ left: `${((h - START) / (END - START)) * 100}%` }}>{h}:00</span>}
            </span>
          ))}
          {now.getHours() >= START && now.getHours() < END && <span className="now" style={{ left: `${nowPos}%` }} />}
          {today.map((e) => (
            <button
              key={e.id}
              className={`station ${TYPES[e.type]?.line} ${e.status} ${selected === e.id ? 'sel' : ''}`}
              style={{ left: `${pos(e.occurred_at)}%` }}
              onClick={() => onSelect(e.id)}
              aria-label={`${TYPES[e.type]?.label} a las ${fmtTime(e.occurred_at)}, ${STATUS[e.status]}`}
              title={`${fmtTime(e.occurred_at)} · ${TYPES[e.type]?.label}`}
            >
              {e.status === 'nueva' && <span className="lbl">{fmtTime(e.occurred_at)}</span>}
            </button>
          ))}
        </div>
      </div>
      {today.length === 0 && <p className="line-empty">Cuando la cajita detecte algo aparecerá aquí como una estación, a su hora.</p>}
    </section>
  );
}

function AiBox({ ai }) {
  if (!ai) return (
    <div className="ai"><Bot size={18} /><b>Sin revisión de la IA</b><p>Este aviso no pasó por la revisión automática.</p></div>
  );
  const pct = Math.round(ai.confianza * 100);
  return (
    <div className={`ai ${ai.sospechoso ? 'yes' : 'no'}`}>
      {ai.sospechoso ? <ShieldAlert size={18} /> : <ShieldCheck size={18} />}
      <b>
        La IA lo ve {ai.sospechoso ? 'sospechoso' : 'normal'}
        <span className="conf" title={`Seguridad ${pct}%`}><span style={{ width: `${pct}%` }} /></span>
        <span className="hint"> {pct}%</span>
      </b>
      <p>{ai.motivo}</p>
    </div>
  );
}

function Detail({ ev, onBack, onSaved }) {
  const [notes, setNotes] = useState(ev.notes || '');
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { setNotes(ev.notes || ''); setErr(''); }, [ev.id]);

  async function mark(status) {
    setBusy(status); setErr('');
    try { await reviewEvent(ev.id, status, notes); onSaved(ev.id, status, notes); }
    catch (e) { setErr(e.message); }
    finally { setBusy(null); }
  }
  const reviewed = ev.status === 'robo_confirmado' || ev.status === 'falsa_alarma';
  return (
    <article className="detail" aria-label="Detalle del aviso">
      <video className="video" key={ev.id} src={ev.video_url} poster={ev.thumb_url} controls playsInline autoPlay muted loop />
      <div className="detail-body">
        <button className="btn small back" onClick={onBack}><ArrowLeft size={16} />Volver a la lista</button>
        <div className="detail-head">
          <h2>{TYPES[ev.type]?.label}</h2>
          <span className={`pill ${ev.status}`}>{STATUS[ev.status]}</span>
        </div>
        <div className="meta">
          <span><Clock size={15} />{dayLabel(ev.occurred_at)}, {fmtTime(ev.occurred_at)}</span>
          <span><Camera size={15} />{ev.camera_name}</span>
        </div>
        <p>{ev.description}.</p>
        <AiBox ai={ev.ai_review} />
        <div className="form-row">
          <label htmlFor="nota">Nota (opcional)</label>
          <textarea id="nota" className="note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Qué se llevó, si avisaste a alguien…" />
        </div>
        <div className="actions">
          <button className="btn danger grow" disabled={!!busy} onClick={() => mark('robo_confirmado')}>
            <ShieldAlert size={18} />{busy === 'robo_confirmado' ? 'Guardando…' : ev.status === 'robo_confirmado' ? 'Guardar nota' : 'Es un robo'}
          </button>
          <button className="btn grow" disabled={!!busy} onClick={() => mark('falsa_alarma')}>
            <ShieldQuestion size={18} />{busy === 'falsa_alarma' ? 'Guardando…' : ev.status === 'falsa_alarma' ? 'Guardar nota' : 'Falsa alarma'}
          </button>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
        <p className="hint">
          {reviewed ? 'Puedes cambiar la decisión cuando quieras. ' : ''}
          Es un aviso, no una prueba: revisa el vídeo antes de actuar. El clip se borra solo a los 30 días.
        </p>
      </div>
    </article>
  );
}

const FILTERS = [
  { id: 'pendientes', label: 'Pendientes', fn: (e) => e.status === 'nueva' },
  { id: 'todas', label: 'Todas', fn: (e) => e.status !== 'descartada_ia' },
  { id: 'robos', label: 'Robos', fn: (e) => e.status === 'robo_confirmado' },
  { id: 'falsas', label: 'Falsas alarmas', fn: (e) => e.status === 'falsa_alarma' },
  { id: 'ia', label: 'Descartadas por la IA', fn: (e) => e.status === 'descartada_ia' },
];

export default function Alerts({ shop, devices, toast }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pendientes');
  const [sel, setSel] = useState(null);
  const listRef = useRef(null);

  async function load() {
    try { setEvents(await listEvents(shop.id)); setError(''); }
    catch { setError('No se han podido cargar los avisos. Comprueba la conexión.'); }
  }
  useEffect(() => {
    setEvents(null); setSel(null); load();
    const off = subscribeEvents(shop.id, () => { load(); toast('Nuevo aviso'); });
    return off;
  }, [shop.id]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, (events || []).filter(f.fn).length])), [events]);
  const visible = useMemo(() => (events || []).filter(FILTERS.find((f) => f.id === filter).fn), [events, filter]);
  const selected = events?.find((e) => e.id === sel) || null;

  useEffect(() => {
    if (!sel && visible.length && window.matchMedia('(min-width: 921px)').matches) setSel(visible[0].id);
  }, [visible, sel]);

  function saved(id, status, notes) {
    setEvents((ev) => ev.map((e) => (e.id === id ? { ...e, status, notes } : e)));
    toast(status === 'robo_confirmado' ? 'Marcado como robo' : 'Marcado como falsa alarma');
    if (filter === 'pendientes') {
      const next = visible.find((e) => e.id !== id);
      setSel(next && window.matchMedia('(min-width: 921px)').matches ? next.id : null);
    }
  }
  function pickFromLine(id) {
    const e = events.find((x) => x.id === id);
    if (!FILTERS.find((f) => f.id === filter).fn(e)) setFilter(e.status === 'descartada_ia' ? 'ia' : 'todas');
    setSel(id);
  }

  const online = devices.filter((d) => d.last_seen && Date.now() - new Date(d.last_seen) < 5 * 60e3);
  const cams = devices.flatMap((d) => Object.entries(d.cameras || {}).map(([id, c]) => ({ id, ...c, deviceOnline: online.includes(d) })));
  const allOk = devices.length > 0 && online.length === devices.length && cams.every((c) => c.online && c.deviceOnline);

  let groups = [];
  for (const e of visible) {
    const k = dayKey(e.occurred_at);
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, label: dayLabel(e.occurred_at), items: [] });
    groups[groups.length - 1].items.push(e);
  }

  return (
    <>
      <section className="service" aria-label="Estado del servicio">
        <div className="service-main">
          <span className={`dot ${devices.length === 0 ? 'off' : allOk ? 'ok' : 'bad'}`} />
          {devices.length === 0 ? 'Aún no hay ninguna cajita instalada' : allOk ? 'Vigilancia en servicio' : 'Hay una cámara o cajita sin conexión'}
        </div>
        <div className="service-cams">
          {cams.map((c) => (
            <span key={c.id + c.name}>
              {c.online && c.deviceOnline ? <CheckCircle2 size={14} color="#3ccf7a" /> : <Circle size={14} color="#ff6a5f" />}
              {c.name}
            </span>
          ))}
        </div>
        <div className="count"><b>{counts.pendientes ?? '–'}</b> sin revisar</div>
      </section>

      {events ? <LineaDeHoy events={events} selected={sel} onSelect={pickFromLine} /> : <div className="skel" style={{ height: 132 }} />}

      <div className="tabs" role="tablist" aria-label="Filtrar avisos">
        {FILTERS.map((f) => (
          <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => { setFilter(f.id); setSel(null); }}>
            {f.label}
            <span className={`badge ${f.id === 'pendientes' && counts[f.id] ? 'hot' : ''}`}>{counts[f.id] ?? 0}</span>
          </button>
        ))}
      </div>

      {error && <p className="err" role="alert">{error} <button className="link-btn" onClick={load}>Reintentar</button></p>}

      <div className={`review ${selected ? 'has-sel' : ''}`}>
        <div className="list" ref={listRef}>
          {!events && Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="row" style={{ cursor: 'default' }}>
              <div className="skel" style={{ width: 96, aspectRatio: '16/9' }} />
              <div className="stack" style={{ gap: 6 }}><div className="skel" style={{ height: 14, width: '60%' }} /><div className="skel" style={{ height: 12, width: '40%' }} /></div>
            </div>
          ))}
          {events && visible.length === 0 && (
            <div className="empty">
              <CheckCircle2 size={28} />
              <h3>{filter === 'pendientes' ? 'Todo revisado' : 'Nada por aquí'}</h3>
              <p>{filter === 'pendientes' ? 'No tienes avisos pendientes. Cuando salte uno te llegará también por Telegram.' : 'No hay avisos con este filtro en los últimos 30 días.'}</p>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.k}>
              <div className="day-sep">{g.label}</div>
              {g.items.map((e) => (
                <button key={e.id} className="row" aria-current={sel === e.id} onClick={() => { setSel(e.id); if (window.matchMedia('(max-width: 920px)').matches) requestAnimationFrame(() => document.querySelector('.detail')?.scrollIntoView({ block: 'start' })); }}>
                  <img className="thumb" src={e.thumb_url} alt="" loading="lazy" />
                  <div>
                    <div className="row-top"><Roundel type={e.type} /><span className="row-time">{fmtTime(e.occurred_at)}</span></div>
                    <div className="row-sub">
                      <span>{e.camera_name}</span>
                      {filter !== 'pendientes' && <span className={`pill ${e.status}`}>{STATUS[e.status]}</span>}
                      {e.status === 'nueva' && e.ai_review && (
                        <span className="pill" style={e.ai_review.sospechoso ? { background: '#fdeceb', color: '#9b1c15' } : undefined}>
                          IA: {e.ai_review.sospechoso ? 'sospechoso' : 'parece normal'}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>
        {selected && <Detail ev={selected} onBack={() => setSel(null)} onSaved={saved} />}
      </div>
    </>
  );
}
