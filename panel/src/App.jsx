import { useCallback, useEffect, useState } from 'react';
import { Bell, Building2, Cpu, Inbox, LogOut, Shapes } from 'lucide-react';
import { DEMO, getSession, isAdmin, listDevices, listShops, onAuthChange, sendCode, signOut, verifyCode } from './lib/data.js';
import Alerts from './components/Alerts.jsx';
import { Devices, Leads, Shops, Zones } from './components/Pages.jsx';

function Brand() {
  return <div className="brand"><span className="rhombus" aria-hidden="true" /><span className="name">Centinela</span></div>;
}

function Login() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e?.preventDefault(); setBusy(true); setErr('');
    try { await sendCode(email); setStep('code'); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  }
  async function verify(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try { await verifyCode(email, code); } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  const stops = [['10:14', 12], ['12:51', 34], ['16:20', 59], ['19:42', 84]];
  return (
    <div className="login">
      <aside className="login-side">
        <Brand />
        <div className="stack" style={{ gap: 14 }}>
          <h1>Lo que pasa en tu tienda, sin estar mirando la pantalla.</h1>
          <p>La cajita vigila tus cámaras y te avisa por Telegram con un vídeo corto cuando alguien hace algo raro. Tú decides si fue un robo.</p>
        </div>
        <div className="login-line" aria-hidden="true">
          <div className="rail" />
          {stops.map(([t, x]) => <span key={t}><i style={{ left: `${x}%` }} /><span style={{ left: `${x}%` }}>{t}</span></span>)}
        </div>
      </aside>
      <main className="login-form">
        {step === 'email' ? (
          <form onSubmit={send}>
            <h2>Entrar al panel</h2>
            <p className="hint">Te enviaremos un código de 6 cifras a tu email. No hace falta contraseña.</p>
            <div className="form-row"><label htmlFor="em">Email</label><input id="em" type="email" autoComplete="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" disabled={busy || !email}>{busy ? 'Enviando…' : 'Enviarme el código'}</button>
            <a className="link-btn" href="/">Volver a la web</a>
          </form>
        ) : (
          <form onSubmit={verify}>
            <h2>Escribe el código</h2>
            <p className="hint">Lo hemos enviado a <b>{email}</b>. Mira también en spam.</p>
            <div className="form-row"><label htmlFor="otp">Código</label><input id="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} required autoFocus className="input otp" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary" disabled={busy || code.length < 6}>{busy ? 'Entrando…' : 'Entrar'}</button>
            <button type="button" className="link-btn" onClick={() => { setStep('email'); setCode(''); setErr(''); }}>Usar otro email</button>
            <button type="button" className="link-btn" onClick={send} disabled={busy}>Enviar otro código</button>
          </form>
        )}
      </main>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState(undefined);
  const [admin, setAdmin] = useState(false);
  const [shops, setShops] = useState(null);
  const [shopId, setShopId] = useState(() => { try { return localStorage.getItem('centinela.shop') || ''; } catch { return ''; } });
  const [devices, setDevices] = useState([]);
  const [page, setPage] = useState('avisos');
  const [toastMsg, setToastMsg] = useState('');
  const [loadErr, setLoadErr] = useState('');

  const toast = useCallback((m) => { setToastMsg(m); clearTimeout(window.__t); window.__t = setTimeout(() => setToastMsg(''), 2600); }, []);

  useEffect(() => { getSession().then(setSession); return onAuthChange(setSession); }, []);

  const loadShops = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([listShops(), isAdmin()]);
      setShops(s); setAdmin(a); setLoadErr('');
      setShopId((cur) => (s.find((x) => x.id === cur) ? cur : s[0]?.id || ''));
    } catch { setLoadErr('No se han podido cargar tus locales.'); setShops([]); }
  }, []);
  useEffect(() => { if (session) loadShops(); }, [session, loadShops]);

  useEffect(() => {
    if (!shopId) return;
    try { localStorage.setItem('centinela.shop', shopId); } catch { /* sin almacenamiento */ }
    const tick = () => listDevices(shopId).then(setDevices).catch(() => {});
    tick();
    const t = setInterval(tick, 60e3);
    return () => clearInterval(t);
  }, [shopId]);

  if (session === undefined) return null;
  if (!session) return <Login />;

  const shop = shops?.find((s) => s.id === shopId);
  const nav = [
    ['avisos', 'Avisos', Bell],
    ['cajitas', 'Cajitas', Cpu],
    ['zonas', 'Zonas', Shapes],
    ...(admin ? [['locales', 'Locales', Building2], ['solicitudes', 'Solicitudes', Inbox]] : []),
  ];

  return (
    <div className="shell">
      <header className="topbar">
        <Brand />
        <nav className="nav" aria-label="Secciones">
          {nav.map(([id, label, Icon]) => (
            <button key={id} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}><Icon size={17} />{label}</button>
          ))}
        </nav>
        <span className="spacer" />
        {DEMO && <span className="demo-flag" title="Datos de demostración, no son reales">Demo</span>}
        {shops && shops.length > 1 && (
          <select className="shop-select" aria-label="Local" value={shopId} onChange={(e) => setShopId(e.target.value)}>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {!DEMO && <button className="icon-btn" onClick={signOut} aria-label="Cerrar sesión" title="Cerrar sesión"><LogOut size={18} /></button>}
      </header>
      <main className="main">
        {loadErr && <p className="err" role="alert">{loadErr}</p>}
        {shops && !shop && page !== 'locales' && page !== 'zonas' && page !== 'solicitudes' && (
          <div className="panel empty"><h3>Todavía no tienes ningún local</h3><p>{admin ? 'Crea el primero en Locales.' : 'Pide a tu instalador que te dé acceso.'}</p></div>
        )}
        {shop && page === 'avisos' && <Alerts shop={shop} devices={devices} toast={toast} />}
        {shop && page === 'cajitas' && <Devices devices={devices} shop={shop} />}
        {page === 'zonas' && <Zones toast={toast} />}
        {page === 'locales' && admin && shops && <Shops shops={shops} reload={loadShops} toast={toast} />}
        {page === 'solicitudes' && admin && <Leads toast={toast} />}
      </main>
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}
