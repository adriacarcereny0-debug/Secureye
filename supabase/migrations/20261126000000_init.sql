-- Centinela · esquema inicial
-- Ejecutar en Supabase (SQL editor) o con `supabase db push`.

create extension if not exists pgcrypto;

-- Tú (el instalador) eres admin y ves todos los locales
create table public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  contact_email text,
  monthly_fee numeric(8,2) default 60,
  retention_days int not null default 30 check (retention_days between 1 and 30),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.shop_members (
  shop_id uuid references public.shops(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','staff')),
  primary key (shop_id, user_id)
);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  token_hash text not null unique,          -- sha256 del token; el token en claro solo se muestra al crearlo
  last_seen timestamptz,
  cameras jsonb not null default '{}'::jsonb,
  pending_uploads int not null default 0,
  created_at timestamptz not null default now()
);

create type public.event_status as enum ('nueva','robo_confirmado','falsa_alarma','descartada_ia');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  camera_id text not null,
  camera_name text,
  type text not null check (type in ('ocultacion','merodeo','salida_sin_caja')),
  score numeric(3,2) not null,
  description text,
  occurred_at timestamptz not null,
  ai_review jsonb,
  status public.event_status not null default 'nueva',
  video_path text,
  thumb_path text,
  notes text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index events_shop_time on public.events (shop_id, occurred_at desc);
create index events_created on public.events (created_at);

-- ── Helpers ──────────────────────────────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid());
$$;

create or replace function public.is_member(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from shop_members where shop_id = p_shop and user_id = auth.uid());
$$;

-- ── RLS ──────────────────────────────────────────────────────
alter table public.app_admins enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.devices enable row level security;
alter table public.events enable row level security;

create policy "admins se ven" on public.app_admins for select using (user_id = auth.uid());

create policy "ver mis locales" on public.shops for select using (public.is_member(id));
create policy "admin gestiona locales" on public.shops for all using (public.is_admin()) with check (public.is_admin());

create policy "ver miembros" on public.shop_members for select using (public.is_member(shop_id));
create policy "admin gestiona miembros" on public.shop_members for all using (public.is_admin()) with check (public.is_admin());

create policy "ver cajitas" on public.devices for select using (public.is_member(shop_id));
create policy "admin gestiona cajitas" on public.devices for all using (public.is_admin()) with check (public.is_admin());

create policy "ver alertas" on public.events for select using (public.is_member(shop_id));
create policy "revisar alertas" on public.events for update using (public.is_member(shop_id)) with check (public.is_member(shop_id));

-- token_hash no debe salir nunca hacia el navegador
revoke select on public.devices from anon, authenticated;
grant select (id, shop_id, name, last_seen, cameras, pending_uploads, created_at) on public.devices to authenticated;

-- El panel solo puede cambiar estado y notas de una alerta
revoke update on public.events from authenticated;
grant update (status, notes, reviewed_by, reviewed_at) on public.events to authenticated;

-- ── Storage: clips privados, carpeta = shop_id ───────────────
insert into storage.buckets (id, name, public) values ('clips', 'clips', false)
on conflict (id) do nothing;

create policy "ver clips de mis locales" on storage.objects for select
  using (bucket_id = 'clips' and public.is_member(((storage.foldername(name))[1])::uuid));

-- Realtime para que las alertas aparezcan solas en el panel
alter publication supabase_realtime add table public.events;
