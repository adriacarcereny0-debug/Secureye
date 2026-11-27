// Centinela · servidor (función de Vercel en /api, mismo dominio que la web y el panel)
// - Recibe alertas y latidos de las cajitas (token por dispositivo)
// - Endpoints de administración (crear locales, cajitas, dar acceso a dueños)
// - Firma URLs temporales para ver los clips (solo miembros del local)
// - Recibe el formulario de contacto de la web
// - Tarea diaria (cron de Vercel) que borra alertas y clips pasados los días de retención
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { S3Client, PutObjectCommand, DeleteObjectsCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const {
  DATABASE_URL,
  NEON_AUTH_URL, // p. ej. https://ep-xxx.neonauth.eu-central-1.aws.neon.tech/neondb/auth
  CLIPS_S3_ENDPOINT,
  CLIPS_S3_REGION = 'eu-central-1',
  CLIPS_S3_ACCESS_KEY_ID,
  CLIPS_S3_SECRET_ACCESS_KEY,
  CLIPS_BUCKET = 'clips',
  CRON_SECRET,
} = process.env;

const sql = DATABASE_URL ? neon(DATABASE_URL) : null;
const s3 = CLIPS_S3_ENDPOINT ? new S3Client({
  region: CLIPS_S3_REGION,
  endpoint: CLIPS_S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: CLIPS_S3_ACCESS_KEY_ID, secretAccessKey: CLIPS_S3_SECRET_ACCESS_KEY },
}) : null;
const AUTH_ORIGIN = NEON_AUTH_URL ? new URL(NEON_AUTH_URL).origin : null;
const JWKS = NEON_AUTH_URL ? createRemoteJWKSet(new URL(`${NEON_AUTH_URL.replace(/\/$/, '')}/.well-known/jwks.json`)) : null;

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));

// Los clips pesan ~0,5 MB; Vercel admite hasta 4,5 MB por petición
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 2 } });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const EVENT_TYPES = new Set(['ocultacion', 'merodeo', 'salida_sin_caja']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.use((req, res, next) => {
  if (!sql) return res.status(503).json({ error: 'servidor sin configurar (falta DATABASE_URL)' });
  next();
});

// ── Autenticación ──────────────────────────────────────────────
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer /, '');

const deviceAuth = wrap(async (req, res, next) => {
  const token = bearer(req);
  if (!token) return res.status(401).json({ error: 'sin token' });
  const [d] = await sql`select id, shop_id from devices where token_hash = ${sha256(token)}`;
  if (!d) return res.status(401).json({ error: 'token no válido' });
  req.device = d;
  next();
});

async function userFromJwt(req) {
  if (!JWKS) return null;
  try {
    const { payload } = await jwtVerify(bearer(req), JWKS, { algorithms: ['EdDSA'], issuer: AUTH_ORIGIN, audience: AUTH_ORIGIN });
    return payload.sub && UUID.test(payload.sub) ? payload : null;
  } catch { return null; }
}

const userAuth = wrap(async (req, res, next) => {
  const user = await userFromJwt(req);
  if (!user) return res.status(401).json({ error: 'sesión no válida' });
  const [a] = await sql`select 1 from app_admins where user_id = ${user.sub}`;
  req.user = user;
  req.isAdmin = !!a;
  next();
});
const adminOnly = (req, res, next) => (req.isAdmin ? next() : res.status(403).json({ error: 'solo administradores' }));

// ── Salud ──────────────────────────────────────────────────────
app.get('/api/health', wrap(async (_req, res) => {
  await sql`select 1`;
  res.json({ ok: true, auth: !!JWKS, storage: !!s3 });
}));

// ── Cajitas ────────────────────────────────────────────────────
app.post('/api/device/heartbeat', deviceAuth, wrap(async (req, res) => {
  const { cameras = {}, pending_uploads = 0 } = req.body || {};
  await sql`update devices set last_seen = now(), cameras = ${JSON.stringify(cameras)}::jsonb,
            pending_uploads = ${Number(pending_uploads) || 0} where id = ${req.device.id}`;
  res.json({ ok: true });
}));

app.post('/api/device/events', deviceAuth,
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]),
  wrap(async (req, res) => {
    if (!s3) return res.status(503).json({ error: 'almacenamiento sin configurar' });
    let p;
    try { p = JSON.parse(req.body.payload || '{}'); } catch { return res.status(400).json({ error: 'payload no es JSON' }); }
    if (!EVENT_TYPES.has(p.type)) return res.status(400).json({ error: 'tipo desconocido' });
    const video = req.files?.video?.[0];
    const thumb = req.files?.thumb?.[0];
    if (!video || !thumb) return res.status(400).json({ error: 'faltan video o miniatura' });

    const id = crypto.randomUUID();
    const base = `${req.device.shop_id}/${new Date().toISOString().slice(0, 10)}/${id}`;
    await Promise.all([
      s3.send(new PutObjectCommand({ Bucket: CLIPS_BUCKET, Key: `${base}.mp4`, Body: video.buffer, ContentType: 'video/mp4' })),
      s3.send(new PutObjectCommand({ Bucket: CLIPS_BUCKET, Key: `${base}.jpg`, Body: thumb.buffer, ContentType: 'image/jpeg' })),
    ]);
    const occurred = p.occurred_at && !Number.isNaN(Date.parse(p.occurred_at)) ? p.occurred_at : new Date().toISOString();
    await sql`insert into events (id, shop_id, device_id, camera_id, camera_name, type, score, description,
                occurred_at, ai_review, status, video_path, thumb_path)
              values (${id}, ${req.device.shop_id}, ${req.device.id}, ${String(p.camera_id).slice(0, 64)},
                ${String(p.camera_name || '').slice(0, 120)}, ${p.type}, ${Math.max(0, Math.min(1, Number(p.score) || 0))},
                ${String(p.description || '').slice(0, 300)}, ${occurred},
                ${p.ai_review == null ? null : JSON.stringify(p.ai_review)}::jsonb,
                ${p.status === 'descartada_ia' ? 'descartada_ia' : 'nueva'}, ${`${base}.mp4`}, ${`${base}.jpg`})`;
    res.status(201).json({ id });
  }));

// ── Clips: URLs firmadas de 1 h, solo para miembros del local ───
app.post('/api/clips/sign', userAuth, wrap(async (req, res) => {
  if (!s3) return res.json({ urls: {} });
  const paths = (req.body?.paths || []).filter((x) => typeof x === 'string').slice(0, 400);
  const shops = [...new Set(paths.map((x) => x.split('/')[0]).filter((x) => UUID.test(x)))];
  let allowed = new Set(shops);
  if (!req.isAdmin && shops.length) {
    const rows = await sql`select shop_id from shop_members where user_id = ${req.user.sub} and shop_id = any(${shops}::uuid[])`;
    allowed = new Set(rows.map((r) => r.shop_id));
  }
  const urls = {};
  await Promise.all(paths.filter((x) => allowed.has(x.split('/')[0])).map(async (key) => {
    urls[key] = await getSignedUrl(s3, new GetObjectCommand({ Bucket: CLIPS_BUCKET, Key: key }), { expiresIn: 3600 });
  }));
  res.json({ urls });
}));

// ── Administración ─────────────────────────────────────────────
app.post('/api/admin/shops', userAuth, adminOnly, wrap(async (req, res) => {
  const { name, address, contact_email, monthly_fee } = req.body || {};
  if (!name) return res.status(400).json({ error: 'falta el nombre' });
  const [s] = await sql`insert into shops (name, address, contact_email, monthly_fee)
                        values (${name}, ${address || null}, ${contact_email || null}, ${Number(monthly_fee) || 0}) returning *`;
  res.status(201).json(s);
}));

app.post('/api/admin/shops/:id/invite', userAuth, adminOnly, wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'email no válido' });
  if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'local no válido' });
  // Si ya tiene cuenta con ese email verificado, se le da acceso ya; si no, al entrar por primera vez.
  const [u] = await sql`select id from neon_auth."user" where lower(email) = ${email} and "emailVerified"`;
  if (u) {
    await sql`insert into shop_members (shop_id, user_id, role) values (${req.params.id}, ${u.id}, 'owner') on conflict do nothing`;
    return res.json({ ok: true, message: `${email} ya tiene acceso` });
  }
  await sql`insert into shop_invites (shop_id, email) values (${req.params.id}, ${email}) on conflict do nothing`;
  res.json({ ok: true, message: `Listo: cuando ${email} entre en el panel, verá su local` });
}));

app.post('/api/admin/shops/:id/devices', userAuth, adminOnly, wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'local no válido' });
  const token = `cnt_${crypto.randomBytes(24).toString('base64url')}`;
  const [d] = await sql`insert into devices (shop_id, name, token_hash)
                        values (${req.params.id}, ${String(req.body?.name || 'Cajita').slice(0, 80)}, ${sha256(token)})
                        returning id, name`;
  // el token en claro solo se devuelve esta vez
  res.status(201).json({ ...d, token });
}));

app.delete('/api/admin/devices/:id', userAuth, adminOnly, wrap(async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'cajita no válida' });
  await sql`delete from devices where id = ${req.params.id}`;
  res.json({ ok: true });
}));

// ── Formulario de contacto de la web ───────────────────────────
const hits = new Map();
app.post('/api/leads', wrap(async (req, res) => {
  const ip = req.ip || 'x';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  if (recent.length >= 5) return res.status(429).json({ error: 'demasiados envíos' });
  hits.set(ip, [...recent, now]);

  const b = req.body || {};
  if (b.website) return res.status(201).json({ ok: true }); // campo trampa para bots
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const lead = {
    name: str(b.name, 120), shop: str(b.shop, 160), phone: str(b.phone, 40), email: str(b.email, 200),
    zone: str(b.zone, 120), cameras: str(b.cameras, 40), message: str(b.message, 2000),
  };
  if (!lead.name || b.consent !== true || (!lead.phone && !lead.email)) return res.status(400).json({ error: 'faltan datos' });
  await sql`insert into leads (name, shop, phone, email, zone, cameras, message, consent)
            values (${lead.name}, ${lead.shop || null}, ${lead.phone || null}, ${lead.email || null},
                    ${lead.zone || null}, ${lead.cameras || null}, ${lead.message || null}, true)`;
  res.status(201).json({ ok: true });
}));

// ── Retención (cron diario de Vercel) ──────────────────────────
app.get('/api/cron/purge', wrap(async (req, res) => {
  if (!CRON_SECRET || bearer(req) !== CRON_SECRET) return res.status(401).json({ error: 'no autorizado' });
  let total = 0;
  for (;;) {
    const old = await sql`select e.id, e.video_path, e.thumb_path from events e join shops s on s.id = e.shop_id
                          where e.occurred_at < now() - make_interval(days => s.retention_days) limit 500`;
    if (!old.length) break;
    const keys = old.flatMap((e) => [e.video_path, e.thumb_path]).filter(Boolean);
    if (s3 && keys.length) {
      await s3.send(new DeleteObjectsCommand({ Bucket: CLIPS_BUCKET, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
    }
    await sql`delete from events where id = any(${old.map((e) => e.id)}::uuid[])`;
    total += old.length;
    if (old.length < 500) break;
  }
  // Las solicitudes de la web atendidas se borran al año
  await sql`delete from leads where handled and created_at < now() - interval '365 days'`;
  res.json({ ok: true, borradas: total });
}));

app.use((req, res) => res.status(404).json({ error: 'no existe' }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'clip demasiado grande' : 'error interno' });
});

export default app;
