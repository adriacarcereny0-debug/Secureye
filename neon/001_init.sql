-- Centinela · esquema (Neon)
-- Requisitos previos en la rama: Managed Better Auth + Data API (crean el esquema `auth`
-- con auth.uid() y los roles `authenticated` y `anonymous`).
-- Los usuarios viven en neon_auth."user"; aquí solo guardamos su id (uuid).

create extension if not exists pgcrypto;

-- Tú (el instalador) eres admin y ves todos los locales
create table public.app_admins (
  user_id uuid primary key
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
  user_id uuid not null,
  role text not null default 'owner' check (role in ('owner','staff')),
  primary key (shop_id, user_id)
);

-- Invitaciones: el dueño entra con su email y, si coincide (y está verificado), se le da acceso
create table public.shop_invites (
  shop_id uuid references public.shops(id) on delete cascade,
  email text not null check (email = lower(email)),
  role text not null default 'owner' check (role in ('owner','staff')),
  created_at timestamptz not null default now(),
  primary key (shop_id, email)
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
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index events_shop_time on public.events (shop_id, occurred_at desc);
create index events_shop_created on public.events (shop_id, created_at desc);

-- ── Helpers ──────────────────────────────────────────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid());
$$;

create or replace function public.is_member(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from shop_members where shop_id = p_shop and user_id = auth.uid());
$$;

-- Convierte las invitaciones pendientes del usuario actual en accesos (solo con email verificado)
create or replace function public.claim_invites() returns int
language plpgsql security definer set search_path = public as $$
declare v_email text; n int;
begin
  select lower(u.email) into v_email from neon_auth."user" u
   where u.id::text = auth.uid()::text and u."emailVerified";
  if v_email is null then return 0; end if;
  insert into shop_members (shop_id, user_id, role)
    select shop_id, auth.uid(), role from shop_invites where email = v_email
  on conflict do nothing;
  get diagnostics n = row_count;
  delete from shop_invites where email = v_email;
  return n;
end $$;
revoke all on function public.claim_invites() from public;
grant execute on function public.claim_invites() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_member(uuid) to authenticated;

-- ── RLS ──────────────────────────────────────────────────────
alter table public.app_admins enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.shop_invites enable row level security;
alter table public.devices enable row level security;
alter table public.events enable row level security;

create policy "admins se ven" on public.app_admins for select to authenticated using (user_id = auth.uid());

create policy "ver mis locales" on public.shops for select to authenticated using (public.is_member(id));
create policy "admin gestiona locales" on public.shops for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "ver miembros" on public.shop_members for select to authenticated using (public.is_member(shop_id));
create policy "admin gestiona miembros" on public.shop_members for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "admin ve invitaciones" on public.shop_invites for select to authenticated using (public.is_admin());

create policy "ver cajitas" on public.devices for select to authenticated using (public.is_member(shop_id));

create policy "ver alertas" on public.events for select to authenticated using (public.is_member(shop_id));
create policy "revisar alertas" on public.events for update to authenticated using (public.is_member(shop_id)) with check (public.is_member(shop_id));

-- ── Permisos para el Data API (rol authenticated). anonymous no ve nada. ──
grant usage on schema public to authenticated;
grant select on public.app_admins, public.shop_members, public.shop_invites to authenticated;
grant select, insert, update, delete on public.shops to authenticated;
grant insert, update, delete on public.shop_members to authenticated;
-- token_hash no debe salir nunca hacia el navegador
grant select (id, shop_id, name, last_seen, cameras, pending_uploads, created_at) on public.devices to authenticated;
-- El panel solo puede leer alertas y cambiar estado y notas
grant select on public.events to authenticated;
grant update (status, notes, reviewed_by, reviewed_at) on public.events to authenticated;
