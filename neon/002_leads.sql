-- Solicitudes de contacto desde la web pública (/).
-- Las inserta la función /api/leads (con la conexión del servidor); el navegador nunca escribe aquí.
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  shop text check (char_length(shop) <= 160),
  phone text check (char_length(phone) <= 40),
  email text check (char_length(email) <= 200),
  zone text check (char_length(zone) <= 120),
  cameras text check (char_length(cameras) <= 40),
  message text check (char_length(message) <= 2000),
  consent boolean not null check (consent),
  handled boolean not null default false,
  check (coalesce(phone, '') <> '' or coalesce(email, '') <> '')
);
alter table public.leads enable row level security;
create policy "admin lee solicitudes" on public.leads for select to authenticated using (public.is_admin());
create policy "admin marca solicitudes" on public.leads for update to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, update (handled) on public.leads to authenticated;
