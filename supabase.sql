-- اطعام: run once in Supabase SQL editor (same project as the other apps, all objects prefixed at_ / ataam-)
create table if not exists public.at_admins(user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.at_admins enable row level security;
create or replace function public.at_is_admin() returns boolean language sql security definer stable set search_path=public as $$ select exists(select 1 from public.at_admins where user_id=auth.uid()) $$;
drop policy if exists "at_admins self" on public.at_admins;
create policy "at_admins self" on public.at_admins for select to authenticated using (user_id=auth.uid());
-- Mido's account: already admin in Mido Face, or the Google identity with his email
insert into public.at_admins(user_id)
  select id from public.profiles where is_admin on conflict do nothing;
insert into public.at_admins(user_id)
  select u.id from auth.users u join auth.identities i on i.user_id=u.id and i.provider='google'
  where lower(u.email)='dlymydw386@gmail.com' on conflict do nothing;

create table if not exists public.at_wallets(
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 40),
  number text not null default '' check (char_length(number) <= 60),
  holder text not null default '' check (char_length(holder) <= 60),
  sort int not null default 0
);
alter table public.at_wallets enable row level security;
drop policy if exists "wallets read" on public.at_wallets;
drop policy if exists "wallets admin all" on public.at_wallets;
create policy "wallets read" on public.at_wallets for select to anon, authenticated using (number<>'' or public.at_is_admin());
create policy "wallets admin all" on public.at_wallets for all to authenticated using (public.at_is_admin()) with check (public.at_is_admin());
insert into public.at_wallets(name,sort)
  select v.n, v.s from (values ('فودافون كاش',1),('أورانج كاش',2),('اتصالات كاش',3),('إنستاباي',4)) v(n,s)
  where not exists(select 1 from public.at_wallets w where w.name=v.n);

create table if not exists public.at_donations(
  id uuid primary key default gen_random_uuid(),
  donor_name text not null default '' check (char_length(donor_name) <= 60),
  amount numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  wallet text not null check (char_length(wallet) between 1 and 40),
  receipt_path text not null check (receipt_path like 'r/%' and char_length(receipt_path) < 120),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reject_reason text not null default '' check (char_length(reject_reason) <= 200),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists at_donations_status on public.at_donations(status, created_at desc);
alter table public.at_donations enable row level security;
drop policy if exists "donations insert" on public.at_donations;
drop policy if exists "donations admin read" on public.at_donations;
drop policy if exists "donations admin update" on public.at_donations;
drop policy if exists "donations admin delete" on public.at_donations;
create policy "donations insert" on public.at_donations for insert to anon, authenticated with check (status='pending' and decided_at is null and reject_reason='');
create policy "donations admin read" on public.at_donations for select to authenticated using (public.at_is_admin());
create policy "donations admin update" on public.at_donations for update to authenticated using (public.at_is_admin()) with check (public.at_is_admin());
create policy "donations admin delete" on public.at_donations for delete to authenticated using (public.at_is_admin());

create or replace function public.at_stats() returns json language sql security definer stable set search_path=public as $$
  select json_build_object('total', coalesce(sum(amount),0), 'count', count(*)) from at_donations where status='approved' $$;
create or replace function public.at_status(ids uuid[]) returns table(id uuid, status text, amount numeric, created_at timestamptz, reject_reason text)
  language sql security definer stable set search_path=public as $$
  select d.id, d.status, d.amount, d.created_at, d.reject_reason from at_donations d where d.id = any(ids) limit 50 $$;
revoke all on function public.at_stats(), public.at_status(uuid[]) from public;
grant execute on function public.at_stats(), public.at_status(uuid[]) to anon, authenticated;
revoke all on function public.at_is_admin() from public;
grant execute on function public.at_is_admin() to anon, authenticated;

create table if not exists public.at_gallery(
  id bigint generated always as identity primary key,
  image_path text not null check (char_length(image_path) < 120),
  caption text not null default '' check (char_length(caption) <= 300),
  created_at timestamptz not null default now()
);
alter table public.at_gallery enable row level security;
drop policy if exists "gallery read" on public.at_gallery;
drop policy if exists "gallery admin all" on public.at_gallery;
create policy "gallery read" on public.at_gallery for select to anon, authenticated using (true);
create policy "gallery admin all" on public.at_gallery for all to authenticated using (public.at_is_admin()) with check (public.at_is_admin());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('ataam-receipts','ataam-receipts',false,3145728,array['image/jpeg','image/png','image/webp']),
  ('ataam-gallery','ataam-gallery',true,3145728,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "ataam receipts insert" on storage.objects;
drop policy if exists "ataam receipts admin read" on storage.objects;
drop policy if exists "ataam receipts admin delete" on storage.objects;
drop policy if exists "ataam gallery admin insert" on storage.objects;
drop policy if exists "ataam gallery admin delete" on storage.objects;
create policy "ataam receipts insert" on storage.objects for insert to anon, authenticated with check (bucket_id='ataam-receipts' and name like 'r/%');
create policy "ataam receipts admin read" on storage.objects for select to authenticated using (bucket_id='ataam-receipts' and public.at_is_admin());
create policy "ataam receipts admin delete" on storage.objects for delete to authenticated using (bucket_id='ataam-receipts' and public.at_is_admin());
create policy "ataam gallery admin insert" on storage.objects for insert to authenticated with check (bucket_id='ataam-gallery' and public.at_is_admin());
create policy "ataam gallery admin delete" on storage.objects for delete to authenticated using (bucket_id='ataam-gallery' and public.at_is_admin());

-- table privileges (RLS above decides who can actually do what)
grant select on public.at_wallets, public.at_gallery to anon, authenticated;
grant insert, update, delete on public.at_wallets, public.at_gallery to authenticated;
grant insert on public.at_donations to anon;
grant select, insert, update, delete on public.at_donations to authenticated;
grant select on public.at_admins to authenticated;
grant usage, select on all sequences in schema public to authenticated;
