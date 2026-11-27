import { useEffect, useRef, useState } from 'react';
import { Copy, ImagePlus, Plus, Trash2, Undo2, Check } from 'lucide-react';
import { createDevice, createShop, inviteOwner, listLeads, setLeadHandled } from '../lib/data.js';

const ago = (iso) => {
  if (!iso) return 'nunca';
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 90) return 'hace un momento';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return new Date(iso).toLocaleDateString('es-ES');
};

// ── Cajitas ─────────────────────────────────────────────────────
export function Devices({ devices, shop }) {
  return (
    <>
      <div className="page-head">
        <h1>Cajitas de {shop.name}</h1>
        <p>Cada cajita está en el local y analiza sus cámaras. Si una lleva más de 5 minutos sin dar señales, revisa que esté enchufada y con internet.</p>
      </div>
      <div className="panel">
        {devices.length === 0 ? (
          <div className="empty"><h3>Sin cajitas</h3><p>Créala desde Locales y pon su código en el config.yaml de la cajita.</p></div>
        ) : (
          <table>
            <thead><tr><th>Cajita</th><th>Estado</th><th>Cámaras</th><th>Pendiente de subir</th></tr></thead>
            <tbody>
              {devices.map((d) => {
                const on = d.last_seen && Date.now() - new Date(d.last_seen) < 5 * 60e3;
                return (
                  <tr key={d.id}>
                    <td><b>{d.name}</b></td>
                    <td><span className="cell-status"><span className={`dot ${on ? 'ok' : 'bad'}`} />{on ? 'Conectada' : 'Sin conexión'}</span><div className="hint">Última señal {ago(d.last_seen)}</div></td>
                    <td><div className="cams">{Object.entries(d.cameras || {}).map(([id, c]) => (
                      <span className="cam-chip" key={id}><span className={`dot ${c.online && on ? 'ok' : 'bad'}`} style={{ width: 8, height: 8 }} />{c.name}</span>
                    ))}</div></td>
                    <td>{d.pending_uploads ? `${d.pending_uploads} clips` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

// ── Editor de zonas ─────────────────────────────────────────────
const ZT = {
  estanteria: { label: 'Estantería', color: '#f7b500' },
  caja: { label: 'Caja', color: '#1d8a4c' },
  salida: { label: 'Salida', color: '#d9251d' },
  sensible: { label: 'Zona sensible', color: '#1f6fb8' },
};

export function Zones({ toast }) {
  const [img, setImg] = useState(null);
  const [type, setType] = useState('estanteria');
  const [zones, setZones] = useState([]);
  const [draft, setDraft] = useState([]);
  const [camId, setCamId] = useState('cam1');
  const [camName, setCamName] = useState('Pasillo');
  const [source, setSource] = useState('rtsp://usuario:${CAM1_PASSWORD}@192.168.1.64:554/Streaming/Channels/102');
  const canvas = useRef(null);
  const file = useRef(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const lw = Math.max(2, c.width / 400);
    const draw = (pts, color, closed) => {
      if (!pts.length) return;
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x * c.width, y * c.height) : g.moveTo(x * c.width, y * c.height)));
      if (closed) { g.closePath(); g.fillStyle = color + '40'; g.fill(); }
      g.strokeStyle = color; g.lineWidth = lw; g.stroke();
      pts.forEach(([x, y]) => { g.beginPath(); g.arc(x * c.width, y * c.height, lw * 2.2, 0, 7); g.fillStyle = color; g.fill(); });
    };
    zones.forEach((z) => draw(z.points, ZT[z.type].color, true));
    draw(draft, ZT[type].color, false);
  }, [img, zones, draft, type]);

  function loadFile(f) {
    if (!f) return;
    const im = new Image();
    im.onload = () => setImg(im);
    im.src = URL.createObjectURL(f);
  }
  function click(e) {
    const r = canvas.current.getBoundingClientRect();
    const x = +((e.clientX - r.left) / r.width).toFixed(3), y = +((e.clientY - r.top) / r.height).toFixed(3);
    if (draft.length >= 3) {
      const [fx, fy] = draft[0];
      if (Math.hypot(fx - x, fy - y) < 0.025) return close();
    }
    setDraft((d) => [...d, [x, y]]);
  }
  function close() {
    if (draft.length < 3) return;
    const n = zones.filter((z) => z.type === type).length + 1;
    setZones((z) => [...z, { name: `${ZT[type].label} ${n}`, type, points: draft }]);
    setDraft([]);
  }
  const yaml = `  - id: "${camId}"
    name: "${camName}"
    source: "${source}"
    zones:
${zones.map((z) => `      - name: "${z.name}"
        type: ${z.type}
        points: [${z.points.map(([x, y]) => `[${x.toFixed(3)}, ${y.toFixed(3)}]`).join(', ')}]`).join('\n') || '      []'}`;

  return (
    <>
      <div className="page-head">
        <h1>Zonas de una cámara</h1>
        <p>En la cajita, ejecuta <code>python -m centinela snapshot --camera cam1</code> y sube aquí la foto. Haz clic para marcar las esquinas de cada zona; pulsa sobre el primer punto (o "Cerrar zona") para terminarla. Copia el resultado en el config.yaml.</p>
      </div>
      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0, 1.6fr) minmax(280px, 1fr)' }}>
        <div className="stack">
          <div className="zone-tools" role="group" aria-label="Tipo de zona">
            {Object.entries(ZT).map(([k, v]) => (
              <button key={k} className="zone-type" aria-pressed={type === k} onClick={() => { setType(k); setDraft([]); }}>
                <i style={{ background: v.color }} />{v.label}
              </button>
            ))}
          </div>
          {img ? (
            <div className="canvas-wrap"><canvas ref={canvas} onClick={click} aria-label="Foto de la cámara: haz clic para añadir puntos" /></div>
          ) : (
            <button className="drop" onClick={() => file.current.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); }}>
              <ImagePlus size={28} />
              <b>Sube la foto de la cámara</b>
              <span className="hint">o arrástrala aquí (JPG o PNG)</span>
            </button>
          )}
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => loadFile(e.target.files[0])} />
          {img && (
            <div className="actions">
              <button className="btn small primary" disabled={draft.length < 3} onClick={close}><Check size={16} />Cerrar zona</button>
              <button className="btn small" disabled={!draft.length} onClick={() => setDraft((d) => d.slice(0, -1))}><Undo2 size={16} />Deshacer punto</button>
              <button className="btn small" onClick={() => file.current.click()}><ImagePlus size={16} />Otra foto</button>
            </div>
          )}
        </div>
        <div className="stack">
          <div className="form-row"><label htmlFor="cid">Id de la cámara</label><input id="cid" className="input" value={camId} onChange={(e) => setCamId(e.target.value)} /></div>
          <div className="form-row"><label htmlFor="cnm">Nombre</label><input id="cnm" className="input" value={camName} onChange={(e) => setCamName(e.target.value)} /></div>
          <div className="form-row"><label htmlFor="csrc">Dirección RTSP</label><input id="csrc" className="input" value={source} onChange={(e) => setSource(e.target.value)} /></div>
          <div className="zone-list">
            {zones.map((z, i) => (
              <div className="zone-li" key={i}>
                <span className="dot" style={{ background: ZT[z.type].color }} />
                <input aria-label="Nombre de la zona" value={z.name} onChange={(e) => setZones((zs) => zs.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)))} />
                <button className="btn small" aria-label={`Borrar ${z.name}`} onClick={() => setZones((zs) => zs.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
          <pre className="code">{yaml}</pre>
          <button className="btn primary" onClick={() => { navigator.clipboard.writeText(yaml).then(() => toast('Copiado'), () => toast('No se pudo copiar: selecciónalo a mano')); }}><Copy size={16} />Copiar para config.yaml</button>
          <p className="hint">Consejo: "Salida sin pasar por caja" solo funciona si la caja y la puerta se ven en la misma cámara.</p>
        </div>
      </div>
    </>
  );
}

// ── Locales (solo admin) ────────────────────────────────────────
export function Shops({ shops, reload, toast }) {
  const [form, setForm] = useState({ name: '', address: '', contact_email: '', monthly_fee: 60 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [token, setToken] = useState(null);
  const [inviteFor, setInviteFor] = useState(null);
  const [email, setEmail] = useState('');

  async function addShop(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const s = await createShop({ ...form, monthly_fee: Number(form.monthly_fee) });
      setForm({ name: '', address: '', contact_email: '', monthly_fee: 60 });
      await reload(); toast(`${s.name} creado`);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  async function addDevice(s) {
    try { const d = await createDevice(s.id, `Cajita ${s.name}`); setToken({ shop: s.name, ...d }); }
    catch (e) { toast(e.message); }
  }
  async function invite(e) {
    e.preventDefault();
    try { const r = await inviteOwner(inviteFor.id, email); toast(r.message || `Acceso dado a ${email}`); setInviteFor(null); setEmail(''); }
    catch (e2) { toast(e2.message); }
  }
  const mrr = shops.filter((s) => s.active).reduce((a, s) => a + Number(s.monthly_fee || 0), 0);

  return (
    <>
      <div className="page-head">
        <h1>Locales</h1>
        <p>{shops.length} {shops.length === 1 ? 'local' : 'locales'} activos · {mrr.toLocaleString('es-ES')} € al mes en cuotas.</p>
      </div>
      <div className="grid-2">
        <div className="panel">
          {shops.map((s) => (
            <div className="shop-item" key={s.id}>
              <div><b>{s.name}</b><small>{s.address || 'Sin dirección'} · {s.monthly_fee} €/mes</small></div>
              <button className="btn small" onClick={() => setInviteFor(s)}>Invitar dueño</button>
              <button className="btn small" onClick={() => addDevice(s)}><Plus size={15} />Cajita</button>
            </div>
          ))}
        </div>
        <div className="stack">
          {token && (
            <div className="panel pad stack">
              <h3>Código de la cajita para {token.shop}</h3>
              <p className="hint">Cópialo ahora en el .env de la cajita (CENTINELA_DEVICE_TOKEN). Por seguridad no se vuelve a mostrar.</p>
              <div className="token-box">{token.token}</div>
              <div className="actions">
                <button className="btn small primary" onClick={() => { navigator.clipboard.writeText(token.token).then(() => toast('Copiado'), () => toast('No se pudo copiar: selecciónalo a mano')); }}><Copy size={15} />Copiar</button>
                <button className="btn small" onClick={() => setToken(null)}>Hecho</button>
              </div>
            </div>
          )}
          {inviteFor && (
            <form className="panel pad stack" onSubmit={invite}>
              <h3>Invitar al dueño de {inviteFor.name}</h3>
              <div className="form-row"><label htmlFor="inv">Email</label><input id="inv" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <p className="hint">Dile que entre en <b>{window.location.origin}/admin</b> con este email: recibirá un código y verá solo su local.</p>
              <div className="actions"><button className="btn small primary">Dar acceso</button><button type="button" className="btn small" onClick={() => setInviteFor(null)}>Cancelar</button></div>
            </form>
          )}
          <form className="panel pad stack" onSubmit={addShop}>
            <h3>Nuevo local</h3>
            <div className="form-row"><label htmlFor="sn">Nombre</label><input id="sn" required className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="form-row"><label htmlFor="sa">Dirección</label><input id="sa" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <div className="form-row"><label htmlFor="se">Email de contacto</label><input id="se" type="email" className="input" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} /></div>
            <div className="form-row"><label htmlFor="sf">Cuota mensual (€)</label><input id="sf" type="number" min="0" className="input" value={form.monthly_fee} onChange={(e) => setForm({ ...form, monthly_fee: e.target.value })} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" disabled={busy}>{busy ? 'Creando…' : 'Crear local'}</button>
          </form>
        </div>
      </div>
    </>
  );
}

// ── Solicitudes desde la web ────────────────────────────────────
export function Leads({ toast }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { listLeads().then(setRows).catch(() => { setErr('No se han podido cargar las solicitudes.'); setRows([]); }); }, []);
  async function toggle(l) {
    try { await setLeadHandled(l.id, !l.handled); setRows((rs) => rs.map((r) => (r.id === l.id ? { ...r, handled: !l.handled } : r))); }
    catch { toast('No se ha podido guardar'); }
  }
  const pending = rows?.filter((r) => !r.handled).length || 0;
  return (
    <>
      <div className="page-head">
        <h1>Solicitudes</h1>
        <p>Tiendas que han pedido información desde la web. {rows && `${pending} sin atender.`}</p>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="panel">
        {rows && rows.length === 0 ? (
          <div className="empty"><h3>Aún no hay solicitudes</h3><p>Cuando alguien rellene el formulario de la web aparecerá aquí.</p></div>
        ) : (
          <table>
            <thead><tr><th>Fecha</th><th>Tienda</th><th>Contacto</th><th>Mensaje</th><th>Estado</th></tr></thead>
            <tbody>
              {(rows || []).map((l) => (
                <tr key={l.id}>
                  <td>{ago(l.created_at)}</td>
                  <td><b>{l.shop || '—'}</b><div className="hint">{[l.zone, l.cameras && `cámaras: ${l.cameras}`].filter(Boolean).join(' · ')}</div></td>
                  <td>{l.name}<div className="hint">{l.phone && <a href={`tel:${l.phone.replace(/\s/g, '')}`}>{l.phone}</a>}{l.phone && l.email && ' · '}{l.email && <a href={`mailto:${l.email}`}>{l.email}</a>}</div></td>
                  <td style={{ maxWidth: 320 }}>{l.message || '—'}</td>
                  <td><button className={`btn ${l.handled ? '' : 'primary'}`} onClick={() => toggle(l)}>{l.handled ? 'Atendida' : 'Marcar atendida'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
