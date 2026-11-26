-- Solicitudes de contacto desde la web pública (/)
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

-- Cualquiera puede enviar el formulario, pero nadie de fuera puede leerlo
create policy "web envía solicitudes" on public.leads for insert to anon, authenticated with check (handled = false);
create policy "admin lee solicitudes" on public.leads for select using (public.is_admin());
create policy "admin marca solicitudes" on public.leads for update using (public.is_admin()) with check (public.is_admin());
revoke all on public.leads from anon;
grant insert (name, shop, phone, email, zone, cameras, message, consent) on public.leads to anon, authenticated;
grant select, update (handled) on public.leads to authenticated;
