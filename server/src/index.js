// Centinela · servidor (Express en Railway)
// - Recibe alertas y latidos de las cajitas (token por dispositivo)
// - Endpoints de administración para ti (crear locales, cajitas, invitar dueños)
// - Borra alertas y clips pasados los días de retención de cada local
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';

const {
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  PANEL_URL = 'http://localhost:5173',
  PORT = 8080,
} = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: PANEL_URL.split(',') }));
app.use(express.json({ limit: '256kb' }));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024, files: 2 } });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const EVENT_TYPES = new Set(['ocultacion', 'merodeo', 'salida_sin_caja']);

// ── Autenticación ──────────────────────────────────────────────
async function deviceAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return res.status(401).json({ error: 'sin token' });
  const { data, error } = await db.from('devices').select('id, shop_id').eq('token_hash', sha256(token)).maybeSingle();
  if (error || !data) return res.status(401).json({ error: 'token no válido' });
  req.device = data;
  next();
}

async function adminAuth(req, res, next) {
  const jwt = (req.headers.authorization || '').replace(/^Bearer /, '');
  const { data: { user } = {}, error } = await db.auth.getUser(jwt);
  if (error || !user) return res.status(401).json({ error: 'sesión no válida' });
  const { data: admin } = await db.from('app_admins').select('user_id').eq('user_id', user.id).maybeSingle();
  if (!admin) return res.status(403).json({ error: 'solo administradores' });
  req.user = user;
  next();
}

const deviceLimiter = rateLimit({ windowMs: 60_000, limit: 60 });

// ── Rutas de dispositivo ───────────────────────────────────────
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.post('/api/device/heartbeat', deviceLimiter, deviceAuth, async (req, res) => {
  const { cameras = {}, pending_uploads = 0 } = req.body || {};
  await db.from('devices').update({
    last_seen: new Date().toISOString(),
    cameras,
    pending_uploads: Number(pending_uploads) || 0,
  }).eq('id', req.device.id);
  res.json({ ok: true });
});

app.post('/api/device/events', deviceLimiter, deviceAuth,
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]),
  async (req, res) => {
    let p;
    try { p = JSON.parse(req.body.payload || '{}'); } catch { return res.status(400).json({ error: 'payload no es JSON' }); }
    if (!EVENT_TYPES.has(p.type)) return res.status(400).json({ error: 'tipo desconocido' });
    const video = req.files?.video?.[0];
    const thumb = req.files?.thumb?.[0];
    if (!video || !thumb) return res.status(400).json({ error: 'faltan video o miniatura' });

    const id = crypto.randomUUID();
    const base = `${req.device.shop_id}/${new Date().toISOString().slice(0, 10)}/${id}`;
    const up1 = await db.storage.from('clips').upload(`${base}.mp4`, video.buffer, { contentType: 'video/mp4' });
    const up2 = await db.storage.from('clips').upload(`${base}.jpg`, thumb.buffer, { contentType: 'image/jpeg' });
    if (up1.error || up2.error) return res.status(500).json({ error: 'no se pudo guardar el clip' });

    const { error } = await db.from('events').insert({
      id,
      shop_id: req.device.shop_id,
      device_id: req.device.id,
      camera_id: String(p.camera_id).slice(0, 64),
      camera_name: String(p.camera_name || '').slice(0, 120),
      type: p.type,
      score: Math.max(0, Math.min(1, Number(p.score) || 0)),
      description: String(p.description || '').slice(0, 300),
      occurred_at: p.occurred_at || new Date().toISOString(),
      ai_review: p.ai_review ?? null,
      status: p.status === 'descartada_ia' ? 'descartada_ia' : 'nueva',
      video_path: `${base}.mp4`,
      thumb_path: `${base}.jpg`,
    });
    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ id });
  });

// ── Rutas de administración (tú) ───────────────────────────────
app.post('/api/admin/shops', adminAuth, async (req, res) => {
  const { name, address, contact_email, monthly_fee } = req.body || {};
  if (!name) return res.status(400).json({ error: 'falta el nombre' });
  const { data, error } = await db.from('shops')
    .insert({ name, address, contact_email, monthly_fee }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

app.post('/api/admin/shops/:id/invite', adminAuth, async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json({ error: 'falta el email' });
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo: PANEL_URL.split(',')[0].replace(/\/$/, '') + '/admin' });
  let userId = data?.user?.id;
  if (error) {
    // ya existe: lo buscamos y solo lo añadimos al local
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
    userId = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase())?.id;
    if (!userId) return res.status(500).json({ error: error.message });
  }
  const { error: e2 } = await db.from('shop_members').upsert({ shop_id: req.params.id, user_id: userId, role: 'owner' });
  if (e2) return res.status(500).json({ error: e2.message });
  res.json({ ok: true });
});

app.post('/api/admin/shops/:id/devices', adminAuth, async (req, res) => {
  const token = `cnt_${crypto.randomBytes(24).toString('base64url')}`;
  const { data, error } = await db.from('devices').insert({
    shop_id: req.params.id,
    name: req.body?.name || 'Cajita',
    token_hash: sha256(token),
  }).select('id, name').single();
  if (error) return res.status(500).json({ error: error.message });
  // el token en claro solo se devuelve esta vez
  res.status(201).json({ ...data, token });
});

app.delete('/api/admin/devices/:id', adminAuth, async (req, res) => {
  const { error } = await db.from('devices').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// ── Retención: borra alertas y clips antiguos ──────────────────
async function purgeOld() {
  const { data: shops } = await db.from('shops').select('id, retention_days');
  for (const s of shops || []) {
    const limit = new Date(Date.now() - s.retention_days * 86400_000).toISOString();
    const { data: old } = await db.from('events').select('id, video_path, thumb_path')
      .eq('shop_id', s.id).lt('occurred_at', limit).limit(500);
    if (!old?.length) continue;
    const paths = old.flatMap((e) => [e.video_path, e.thumb_path]).filter(Boolean);
    if (paths.length) await db.storage.from('clips').remove(paths);
    await db.from('events').delete().in('id', old.map((e) => e.id));
    console.log(`Retención: borradas ${old.length} alertas de ${s.id}`);
  }
}
setInterval(() => purgeOld().catch((e) => console.error('purga', e)), 3600_000);
setTimeout(() => purgeOld().catch(() => {}), 10_000);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'error interno' });
});

app.listen(PORT, () => console.log(`Centinela server en :${PORT}`));
