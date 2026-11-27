import { useState } from 'react';
import { ArrowRight, BellRing, Camera, Cpu, EyeOff, Clock3, ShieldCheck, Sparkles, UserX, Wifi, Smartphone } from 'lucide-react';
import { DEMO, submitLead } from '../lib/data.js';
import './site.css';

const TYPES = [
  { n: 1, cls: 'l1', title: 'Posible ocultación', text: 'Alguien coge un producto de la estantería y se lo lleva al bolsillo, a la cintura o dentro de la chaqueta.' },
  { n: 4, cls: 'l4', title: 'Salida sin pasar por caja', text: 'Ha estado un rato entre las estanterías y se va directo a la puerta sin acercarse al mostrador.' },
  { n: 5, cls: 'l5', title: 'Merodeo en zona cara', text: 'Más de minuto y medio dando vueltas delante de licores, perfumes o lo que tú marques como sensible.' },
];

const STEPS = [
  { icon: Cpu, title: 'Instalamos una cajita', text: 'Un ordenador pequeño que se conecta a las cámaras que ya tienes. No hace falta cambiar nada ni pasar cables nuevos.' },
  { icon: Sparkles, title: 'Mira gestos, no caras', text: 'Sigue la postura de las manos y el cuerpo. Antes de avisarte, una IA revisa el clip para descartar falsas alarmas.' },
  { icon: BellRing, title: 'Te llega un vídeo al móvil', text: 'Un clip corto por Telegram. Tú decides si fue un robo o no, y lo marcas en el panel con un toque.' },
];

const PRIVACY = [
  { icon: UserX, title: 'Sin reconocimiento facial', text: 'No identifica a nadie ni guarda listas de caras. Solo ve puntos del esqueleto.' },
  { icon: EyeOff, title: 'Caras difuminadas', text: 'Se difuminan antes de guardar o enviar cualquier imagen.' },
  { icon: Clock3, title: 'Borrado a los 30 días', text: 'Los clips se borran solos, salvo que necesites guardar uno para la policía.' },
  { icon: ShieldCheck, title: 'Avisa, no acusa', text: 'Un aviso no es una prueba. La decisión siempre es tuya.' },
];

const FAQ = [
  ['¿Necesito cámaras nuevas?', 'Normalmente no. Funciona con la mayoría de cámaras IP (Hikvision, Dahua, Reolink…). Si no tienes, te recomendamos unas sencillas.'],
  ['¿Sustituye a una alarma?', 'No. Centinela te avisa de comportamientos raros mientras la tienda está abierta. No es una alarma homologada ni está conectada a una central receptora.'],
  ['¿Y las falsas alarmas?', 'La primera semana ajustamos las zonas de tu local mirando juntos los avisos. Además, la IA descarta antes de molestarte los casos que claramente no son nada.'],
  ['¿Sirve para vigilar a mis empleados?', 'No, y no lo configuramos para eso. Por ley tienes que informar a tu equipo de que hay cámaras, y te ayudamos con ello.'],
  ['¿Qué pasa si se va internet?', 'La cajita sigue funcionando, guarda los avisos y los envía en cuanto vuelve la conexión.'],
  ['¿Y la parte legal?', 'Te ayudamos con el cartel de zona videovigilada y con la documentación de protección de datos que necesita tu tienda.'],
];

const STOPS = [['10:14', 14, 'l5'], ['12:51', 36, 'l1'], ['16:20', 62, 'l4'], ['19:42', 86, 'l1']];

function Brand() {
  return <a className="brand" href="/"><span className="rhombus" aria-hidden="true" /><span className="name">Centinela</span></a>;
}

function Contact() {
  const [f, setF] = useState({ name: '', shop: '', zone: '', phone: '', email: '', cameras: '', message: '', consent: false, website: '' });
  const [state, setState] = useState('idle');
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!f.phone.trim() && !f.email.trim()) return setErr('Déjanos un teléfono o un email para poder contestarte.');
    setState('sending');
    try { await submitLead(f); setState('done'); } catch (e2) { setErr(e2.message); setState('idle'); }
  }

  if (state === 'done') {
    return (
      <div className="contact-done" role="status">
        <span className="roundel l1-bg">✓</span>
        <h3>Recibido, gracias</h3>
        <p>Te contactamos en uno o dos días laborables para pasar a ver tu local.{DEMO && ' (Modo demostración: no se ha enviado nada.)'}</p>
      </div>
    );
  }
  return (
    <form className="contact-form" onSubmit={submit} noValidate>
      <div className="grid-2">
        <div className="form-row"><label htmlFor="c-name">Tu nombre</label><input id="c-name" className="input" required maxLength={120} autoComplete="name" value={f.name} onChange={set('name')} /></div>
        <div className="form-row"><label htmlFor="c-shop">Nombre de la tienda</label><input id="c-shop" className="input" maxLength={160} autoComplete="organization" value={f.shop} onChange={set('shop')} /></div>
        <div className="form-row"><label htmlFor="c-phone">Teléfono</label><input id="c-phone" className="input" type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></div>
        <div className="form-row"><label htmlFor="c-email">Email</label><input id="c-email" className="input" type="email" maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></div>
        <div className="form-row"><label htmlFor="c-zone">Barrio o ciudad</label><input id="c-zone" className="input" maxLength={120} value={f.zone} onChange={set('zone')} /></div>
        <div className="form-row"><label htmlFor="c-cams">¿Cuántas cámaras tienes?</label>
          <select id="c-cams" className="input" value={f.cameras} onChange={set('cameras')}>
            <option value="">Elige una opción</option><option>No tengo</option><option>1</option><option>2</option><option>3–4</option><option>5 o más</option><option>No lo sé</option>
          </select>
        </div>
      </div>
      <div className="form-row"><label htmlFor="c-msg">¿Qué te preocupa? <span className="opt">(opcional)</span></label><textarea id="c-msg" className="input" rows={3} maxLength={2000} value={f.message} onChange={set('message')} placeholder="Por ejemplo: nos roban sobre todo en la zona de licores por la tarde." /></div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hp" value={f.website} onChange={set('website')} />
      <label className="check"><input type="checkbox" required checked={f.consent} onChange={set('consent')} /><span>Acepto que usen estos datos solo para contactarme sobre Centinela. Puedo pedir que los borren cuando quiera.</span></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn primary big" disabled={state === 'sending' || !f.name.trim() || !f.consent}>{state === 'sending' ? 'Enviando…' : 'Quiero que me llaméis'}<ArrowRight size={18} /></button>
    </form>
  );
}

export default function Landing() {
  return (
    <div className="site">
      <header className="site-top">
        <Brand />
        <nav aria-label="Secciones de la web">
          <a href="#como">Cómo funciona</a><a href="#detecta">Qué detecta</a><a href="#privacidad">Privacidad</a><a href="#preguntas">Preguntas</a>
        </nav>
        <span className="spacer" />
        <a className="site-login" href="/admin">Entrar al panel</a>
        <a className="btn primary small" href="#contacto">Pedir información</a>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Para tiendas de barrio</p>
          <h1>Te avisamos cuando alguien se lleva algo sin pagar.</h1>
          <p className="lead">Una cajita mira las cámaras que ya tienes y te manda un vídeo corto al móvil cuando ve algo raro. Sin estar pendiente de la pantalla.</p>
          <div className="hero-cta">
            <a className="btn accent big" href="#contacto">Pedir información<ArrowRight size={18} /></a>
            <a className="btn ghost big" href="/admin?demo">Ver el panel de ejemplo</a>
          </div>
        </div>
        <div className="phone" aria-label="Ejemplo de aviso en el móvil">
          <div className="phone-bar"><span className="dot-live" />Centinela · ahora</div>
          <div className="msg">
            <img src="/demo/ocultacion.jpg" alt="Fotograma de un aviso de ejemplo, con la cara difuminada" width="640" height="360" />
            <div className="msg-body">
              <span className="tag l1">1 · Ocultación</span>
              <b>Posible ocultación en Pasillo vajilla</b>
              <span>16:20 · La IA lo considera sospechoso</span>
              <span className="msg-link">Ver el vídeo y decidir →</span>
            </div>
          </div>
        </div>
        <div className="hero-line" aria-hidden="true">
          <div className="rail" />
          {STOPS.map(([t, x, c]) => <span key={t} className="stop" style={{ left: `${x}%` }}><i className={c} /><em>{t}</em></span>)}
          <span className="line-label">Un día cualquiera: 4 avisos, tú decides cuáles importan</span>
        </div>
      </section>

      <section id="como" className="band">
        <div className="wrap">
          <h2>Cómo funciona</h2>
          <ol className="steps">
            {STEPS.map(({ icon: Icon, title, text }, i) => (
              <li key={title}><span className="step-n">{i + 1}</span><Icon size={22} aria-hidden="true" /><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section id="detecta" className="band alt">
        <div className="wrap">
          <h2>Qué detecta</h2>
          <p className="sub">Tres comportamientos, cada uno con su color, como las líneas del metro.</p>
          <div className="types">
            {TYPES.map((t) => (
              <article key={t.title} className="type-card">
                <span className={`roundel ${t.cls}-bg`}>{t.n}</span>
                <h3>{t.title}</h3><p>{t.text}</p>
              </article>
            ))}
          </div>
          <figure className="demo-clip">
            <video src="/demo/ocultacion.mp4" poster="/demo/ocultacion.jpg" controls muted playsInline preload="none" />
            <figcaption>Un aviso real de prueba: el sistema marca la mano en la estantería y luego en el bolsillo.</figcaption>
          </figure>
        </div>
      </section>

      <section id="privacidad" className="band dark">
        <div className="wrap">
          <h2>Pensado para respetar a tus clientes</h2>
          <div className="privacy">
            {PRIVACY.map(({ icon: Icon, title, text }) => (
              <div key={title}><Icon size={22} aria-hidden="true" /><h3>{title}</h3><p>{text}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap needs">
          <div>
            <h2>Qué necesitas</h2>
            <p className="sub">El precio depende del número de cámaras. Te lo decimos después de ver tu local, sin compromiso.</p>
          </div>
          <ul>
            <li><Camera size={20} aria-hidden="true" />Cámaras IP (o te recomendamos unas)</li>
            <li><Wifi size={20} aria-hidden="true" />Conexión a internet en la tienda</li>
            <li><Smartphone size={20} aria-hidden="true" />Telegram en tu móvil</li>
          </ul>
        </div>
      </section>

      <section id="preguntas" className="band alt">
        <div className="wrap narrow">
          <h2>Preguntas frecuentes</h2>
          <div className="faq">
            {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </div>
      </section>

      <section id="contacto" className="band">
        <div className="wrap contact">
          <div>
            <h2>Hablemos de tu tienda</h2>
            <p className="sub">Déjanos tus datos y te llamamos para pasar a verla. La visita es gratis.</p>
          </div>
          <Contact />
        </div>
      </section>

      <footer className="site-foot">
        <Brand />
        <p>Avisos de hurto para tiendas pequeñas. Un aviso no es una prueba: la decisión es siempre del dueño.</p>
        <a href="/admin">Acceso clientes</a>
      </footer>
    </div>
  );
}
