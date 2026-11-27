// Capa de datos: Neon (Managed Better Auth + Data API) o modo demostración si no hay configuración.
// El cliente de Neon es compatible con la API de supabase-js, por eso las consultas usan from()/select().
import { createClient } from '@neon/neon-js/supabase';

const NEON_URL = import.meta.env.VITE_NEON_URL; // https://<host del endpoint>/<base de datos>
// El "servidor" son funciones de Vercel en el mismo dominio (/api/...).
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const forceDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo');
export const DEMO = forceDemo || !NEON_URL;
const db = DEMO ? null : createClient(NEON_URL);

export const TYPES = {
  ocultacion: { label: 'Posible ocultación', short: 'Ocultación', line: 'l1' },
  salida_sin_caja: { label: 'Salida sin pasar por caja', short: 'Sin caja', line: 'l4' },
  merodeo: { label: 'Merodeo en zona sensible', short: 'Merodeo', line: 'l5' },
};

export const STATUS = {
  nueva: 'Pendiente',
  robo_confirmado: 'Robo confirmado',
  falsa_alarma: 'Falsa alarma',
  descartada_ia: 'Descartada por la IA',
};

// ── Demo ────────────────────────────────────────────────────────
function demoState() {
  const today = new Date();
  const at = (h, m) => { const d = new Date(today); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const yesterday = (h, m) => { const d = new Date(today); d.setDate(d.getDate() - 1); d.setHours(h, m, 0, 0); return d.toISOString(); };
  const clipA = { video_url: '/demo/ocultacion.mp4', thumb_url: '/demo/ocultacion.jpg' };
  const clipB = { video_url: '/demo/salida.mp4', thumb_url: '/demo/salida.jpg' };
  const shop = { id: 'demo-shop', name: 'Colmado Verdi', address: 'C/ Verdi 42, Gràcia', contact_email: 'dueno@ejemplo.com', monthly_fee: 60, retention_days: 30, active: true };
  const now = Date.now();
  return {
    isAdmin: true,
    user: { email: 'adria@demo.local' },
    shops: [shop, { id: 'demo-2', name: 'Bodega Can Rius', address: 'C/ de Sants 118', contact_email: 'rius@ejemplo.com', monthly_fee: 75, retention_days: 30, active: true }],
    devices: [
      { id: 'd1', shop_id: 'demo-shop', name: 'Cajita trastienda', last_seen: new Date(now - 40e3).toISOString(), pending_uploads: 0,
        cameras: { cam1: { name: 'Pasillo vajilla', online: true, people: 3 }, cam2: { name: 'Entrada y caja', online: true, people: 1 } } },
      { id: 'd2', shop_id: 'demo-2', name: 'Cajita bodega', last_seen: new Date(now - 26 * 60e3).toISOString(), pending_uploads: 2,
        cameras: { cam1: { name: 'Licores', online: false, people: 0 } } },
    ],
    events: [
      { id: 'e1', shop_id: 'demo-shop', camera_name: 'Pasillo vajilla', type: 'ocultacion', score: 0.7, occurred_at: at(19, 42),
        description: 'Coge algo y se lleva la mano al bolsillo, cintura o bolsa', status: 'nueva',
        ai_review: { sospechoso: false, confianza: 0.62, motivo: 'Sostiene una pieza cerca del cuerpo para mirarla; no se ve que la guarde.' }, ...clipA },
      { id: 'e2', shop_id: 'demo-shop', camera_name: 'Entrada y caja', type: 'salida_sin_caja', score: 0.85, occurred_at: at(18, 5),
        description: 'Sale sin pasar por caja después de un gesto de ocultación', status: 'nueva',
        ai_review: { sospechoso: true, confianza: 0.81, motivo: 'Guarda un objeto pequeño en el bolsillo de la chaqueta y se dirige a la salida.' }, ...clipB },
      { id: 'e3', shop_id: 'demo-shop', camera_name: 'Pasillo vajilla', type: 'merodeo', score: 0.5, occurred_at: at(16, 20),
        description: 'Lleva más de 90 s en una zona sensible', status: 'falsa_alarma', notes: 'Era un repartidor esperando.',
        ai_review: null, ...clipA },
      { id: 'e4', shop_id: 'demo-shop', camera_name: 'Pasillo vajilla', type: 'ocultacion', score: 0.8, occurred_at: at(12, 51),
        description: 'Coge algo y se lleva la mano al bolsillo, cintura o bolsa', status: 'robo_confirmado', notes: 'Dos latas de conserva. Avisado a la Guardia Urbana.',
        ai_review: { sospechoso: true, confianza: 0.88, motivo: 'Coge un producto del estante y lo mete en la mochila.' }, ...clipA },
      { id: 'e5', shop_id: 'demo-shop', camera_name: 'Entrada y caja', type: 'ocultacion', score: 0.7, occurred_at: at(10, 14),
        description: 'Coge algo y se lleva la mano al bolsillo, cintura o bolsa', status: 'descartada_ia',
        ai_review: { sospechoso: false, confianza: 0.9, motivo: 'Saca el móvil del bolsillo.' }, ...clipB },
      { id: 'e6', shop_id: 'demo-shop', camera_name: 'Pasillo vajilla', type: 'ocultacion', score: 0.7, occurred_at: yesterday(20, 3),
        description: 'Coge algo y se lleva la mano al bolsillo, cintura o bolsa', status: 'falsa_alarma',
        ai_review: { sospechoso: false, confianza: 0.58, motivo: 'Se coloca la chaqueta.' }, ...clipA },
    ],
  };
}
const demo = DEMO ? demoState() : null;
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));

// ── API pública ─────────────────────────────────────────────────
export async function getSession() {
  if (DEMO) return { user: demo.user };
  const { data } = await db.auth.getSession();
  return data.session;
}

export function onAuthChange(cb) {
  if (DEMO) return () => {};
  const { data } = db.auth.onAuthStateChange((_e, s) => cb(s));
  return () => data.subscription.unsubscribe();
}

// Entrar con un código de 6 cifras que llega por email (sin contraseñas).
export async function sendCode(email) {
  const { error } = await db.auth.signInWithOtp({ email: email.trim().toLowerCase() });
  if (error) throw new Error('No hemos podido enviar el código. Revisa el email.');
}

export async function verifyCode(email, code) {
  const { error } = await db.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
  if (error) throw new Error('El código no es correcto o ha caducado.');
  // Si el administrador le había invitado a un local, se le da acceso ahora.
  await db.rpc('claim_invites').then(() => {}, () => {});
}

export async function signOut() { if (!DEMO) await db.auth.signOut(); }

export async function isAdmin() {
  if (DEMO) return demo.isAdmin;
  const { data: { user } } = await db.auth.getUser();
  const { data } = await db.from('app_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  return !!data;
}

export async function listShops() {
  if (DEMO) { await wait(); return structuredClone(demo.shops); }
  const { data, error } = await db.from('shops').select('*').order('name');
  if (error) throw error;
  return data;
}

export async function listDevices(shopId) {
  if (DEMO) { await wait(); return structuredClone(demo.devices.filter((d) => !shopId || d.shop_id === shopId)); }
  let q = db.from('devices').select('id, shop_id, name, last_seen, cameras, pending_uploads, created_at').order('name');
  if (shopId) q = q.eq('shop_id', shopId);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

async function signed(paths) {
  const list = [...new Set(paths.filter(Boolean))];
  if (!list.length) return {};
  try { return (await apiFetch('/api/clips/sign', { paths: list })).urls || {}; } catch { return {}; }
}

export async function listEvents(shopId, { days = 30 } = {}) {
  if (DEMO) { await wait(350); return structuredClone(demo.events.filter((e) => e.shop_id === shopId)); }
  const since = new Date(Date.now() - days * 86400e3).toISOString();
  const { data, error } = await db.from('events').select('*')
    .eq('shop_id', shopId).gte('occurred_at', since).order('occurred_at', { ascending: false }).limit(300);
  if (error) throw error;
  const urls = await signed(data.flatMap((e) => [e.thumb_path, e.video_path]));
  return data.map((e) => ({ ...e, thumb_url: urls[e.thumb_path], video_url: urls[e.video_path] }));
}

export async function reviewEvent(id, status, notes) {
  if (DEMO) {
    await wait(200);
    const e = demo.events.find((x) => x.id === id);
    Object.assign(e, { status, notes, reviewed_at: new Date().toISOString() });
    return;
  }
  const { data: { user } } = await db.auth.getUser();
  const { error } = await db.from('events')
    .update({ status, notes, reviewed_by: user.id, reviewed_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error('No se ha podido guardar. Inténtalo de nuevo.');
}

// Sin canal en tiempo real: comprobamos cada 20 s si hay avisos nuevos.
export function subscribeEvents(shopId, cb) {
  if (DEMO) return () => {};
  let last = null;
  const tick = async () => {
    const { data } = await db.from('events').select('created_at').eq('shop_id', shopId)
      .order('created_at', { ascending: false }).limit(1);
    const top = data?.[0]?.created_at || '';
    if (last !== null && top && top !== last) cb();
    last = top;
  };
  tick();
  const t = setInterval(() => { if (!document.hidden) tick().catch(() => {}); }, 20e3);
  return () => clearInterval(t);
}

// ── Llamadas a las funciones de Vercel (/api) ───────────────────
async function apiFetch(path, body, method = 'POST') {
  const { data } = await db.auth.getSession();
  const r = await fetch(API_URL + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error || 'Error del servidor');
  return json;
}

async function adminFetch(path, body, method = 'POST') {
  if (DEMO) {
    await wait(400);
    if (path.endsWith('/devices')) return { id: 'nuevo', name: body.name, token: 'cnt_demo_' + Math.random().toString(36).slice(2, 14) };
    if (path === '/api/admin/shops') {
      const s = { id: 'demo-' + Date.now(), retention_days: 30, active: true, ...body };
      demo.shops.push(s);
      return s;
    }
    return { ok: true, message: 'Invitación guardada (demo).' };
  }
  return apiFetch(path, body, method);
}
export const createShop = (b) => adminFetch('/api/admin/shops', b);
export const inviteOwner = (shopId, email) => adminFetch(`/api/admin/shops/${shopId}/invite`, { email });
export const createDevice = (shopId, name) => adminFetch(`/api/admin/shops/${shopId}/devices`, { name });

// ── Web pública: solicitudes de contacto ────────────────────────
export async function submitLead(lead) {
  if (DEMO) { await new Promise((r) => setTimeout(r, 500)); return { demo: true }; }
  const r = await fetch(API_URL + '/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lead) });
  if (!r.ok) throw new Error('No se ha podido enviar. Inténtalo de nuevo en un momento.');
  return {};
}

export async function listLeads() {
  if (DEMO) {
    const d = (h) => new Date(Date.now() - h * 3600e3).toISOString();
    return [
      { id: 'l1', created_at: d(3), name: 'Marta', shop: 'Perfumería Lluna', phone: '600 000 000', email: '', zone: 'Gràcia', cameras: '2', message: 'Nos roban sobre todo en la zona de perfumes.', handled: false },
      { id: 'l2', created_at: d(30), name: 'Jordi', shop: 'Bodega del Clot', phone: '', email: 'jordi@ejemplo.com', zone: 'El Clot', cameras: 'No tengo', message: '', handled: true },
    ];
  }
  const { data, error } = await db.from('leads').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data;
}

export async function setLeadHandled(id, handled) {
  if (DEMO) return;
  const { error } = await db.from('leads').update({ handled }).eq('id', id);
  if (error) throw error;
}
