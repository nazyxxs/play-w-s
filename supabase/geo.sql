-- Онлайн-кімнати гри "Де ми?".
-- Таблиці лежать в окремій схемі geo, її не видно через API: доступ тільки через функції geo_*.
-- Прибрати все: drop schema geo cascade; і drop function для public.geo_*.

create schema if not exists geo;
revoke all on schema geo from public, anon, authenticated;

create table if not exists geo.rooms (
  code text primary key,
  cfg jsonb not null,
  round int not null default 0,     -- 0 = лобі, 1..5 = раунд
  rev int not null default 0,       -- росте з кожною зміною місця
  closed int not null default 0,    -- останній завершений раунд
  locs jsonb not null default '[]',
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists geo.players (
  id uuid primary key default gen_random_uuid(),  -- секрет гравця, іншим не показується
  code text not null references geo.rooms on delete cascade,
  n int not null,
  name text not null,
  unique (code, n)
);
create table if not exists geo.guesses (
  player uuid not null references geo.players on delete cascade,
  round int not null,
  lat float8, lng float8, km float8,
  points int not null check (points between 0 and 5000),
  primary key (player, round)
);
alter table geo.rooms enable row level security;
alter table geo.players enable row level security;
alter table geo.guesses enable row level security;

-- Кімната гравця, заблокована до кінця запиту
create or replace function geo.room_of(p_id uuid) returns geo.rooms
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms;
begin
  select g.* into r from geo.rooms g join geo.players p on p.code = g.code where p.id = p_id for update of g;
  if r.code is null then raise exception 'NO_ROOM'; end if;
  return r;
end $$;

-- Раунд завершено, коли відповіли всі, хто є в кімнаті
create or replace function geo.settle(p_code text) returns void
language sql security definer set search_path = '' as $$
  update geo.rooms r set closed = r.round
  where r.code = p_code and r.round > r.closed
    and not exists (select 1 from geo.players p where p.code = r.code
      and not exists (select 1 from geo.guesses g where g.player = p.id and g.round = r.round));
$$;

create or replace function public.geo_state(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r geo.rooms; me int;
begin
  select p.n into me from geo.players p where p.id = p_id;
  if me is null then raise exception 'NO_ROOM'; end if;
  select g.* into r from geo.rooms g join geo.players p on p.code = g.code where p.id = p_id;
  return jsonb_build_object(
    'code', r.code, 'cfg', r.cfg, 'round', r.round, 'rev', r.rev, 'closed', r.closed, 'locs', r.locs, 'me', me,
    'elapsed', coalesce(extract(epoch from now() - r.started_at), 0),
    'players', (select jsonb_agg(jsonb_build_object('n', p.n, 'name', p.name,
        'done', exists (select 1 from geo.guesses g where g.player = p.id and g.round = r.round)) order by p.n)
      from geo.players p where p.code = r.code),
    -- чужі відповіді видно тільки після завершення раунду
    'guesses', (select coalesce(jsonb_agg(jsonb_build_object('n', p.n, 'round', g.round, 'lat', g.lat, 'lng', g.lng,
        'km', g.km, 'points', g.points)), '[]'::jsonb)
      from geo.guesses g join geo.players p on p.id = g.player where p.code = r.code and g.round <= r.closed));
end $$;

create or replace function public.geo_join(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms; pid uuid; cnt int; nxt int;
begin
  select * into r from geo.rooms where code = upper(trim(p_code)) for update;
  if r.code is null then raise exception 'NO_ROOM'; end if;
  if r.round > 0 then raise exception 'STARTED'; end if;
  select count(*), coalesce(max(n), 0) + 1 into cnt, nxt from geo.players where code = r.code;
  if cnt >= 8 then raise exception 'FULL'; end if;
  insert into geo.players (code, n, name)
    values (r.code, nxt, left(coalesce(nullif(trim(p_name), ''), 'Гравець ' || nxt), 16)) returning id into pid;
  return jsonb_build_object('id', pid, 'state', public.geo_state(pid));
end $$;

create or replace function public.geo_create(p_name text, p_cfg jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ'; c text;
begin
  delete from geo.rooms where created_at < now() - interval '1 day';
  if (select count(*) from geo.rooms) >= 500 then raise exception 'BUSY'; end if;
  if length(p_cfg::text) > 300 then raise exception 'BAD'; end if;
  loop
    select string_agg(substr(abc, 1 + floor(random() * 23)::int, 1), '') into c from generate_series(1, 4);
    begin
      insert into geo.rooms (code, cfg) values (c, p_cfg);
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return public.geo_join(c, p_name);
end $$;

-- Почати раунд p_round або, поки ніхто не відповів, замінити в ньому місце.
-- Якщо хтось уже встиг першим, просто повертає поточний стан.
create or replace function public.geo_round(p_id uuid, p_round int, p_rev int, p_loc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms := geo.room_of(p_id);
begin
  if length(p_loc::text) > 8000 then raise exception 'BAD'; end if;
  if r.rev = p_rev and p_round between 1 and 5 then
    if p_round = r.round + 1 and r.closed = r.round then
      update geo.rooms set round = p_round, rev = rev + 1, locs = locs || jsonb_build_array(p_loc), started_at = now() where code = r.code;
    elsif p_round = r.round and r.closed < r.round and not exists (
      select 1 from geo.guesses g join geo.players p on p.id = g.player where p.code = r.code and g.round = p_round) then
      update geo.rooms set rev = rev + 1, locs = jsonb_set(locs, array[(p_round - 1)::text], p_loc), started_at = now() where code = r.code;
    end if;
  end if;
  return public.geo_state(p_id);
end $$;

create or replace function public.geo_guess(p_id uuid, p_rev int, p_lat float8, p_lng float8, p_km float8, p_points int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms := geo.room_of(p_id);
begin
  if r.rev = p_rev and r.closed < r.round then
    insert into geo.guesses values (p_id, r.round, p_lat, p_lng, p_km, p_points) on conflict do nothing;
    perform geo.settle(r.code);
  end if;
  return public.geo_state(p_id);
end $$;

-- Не чекати на тих, хто не відповідає (може лише той, хто вже відповів)
create or replace function public.geo_close(p_id uuid, p_round int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms := geo.room_of(p_id);
begin
  if r.round = p_round and exists (select 1 from geo.guesses where player = p_id and round = p_round) then
    update geo.rooms set closed = p_round where code = r.code;
  end if;
  return public.geo_state(p_id);
end $$;

create or replace function public.geo_restart(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms := geo.room_of(p_id);
begin
  if r.closed = 5 then
    delete from geo.guesses g using geo.players p where p.id = g.player and p.code = r.code;
    update geo.rooms set round = 0, closed = 0, rev = rev + 1, locs = '[]', created_at = now() where code = r.code;
  end if;
  return public.geo_state(p_id);
end $$;

create or replace function public.geo_leave(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r geo.rooms := geo.room_of(p_id);
begin
  delete from geo.players where id = p_id;
  if exists (select 1 from geo.players where code = r.code) then perform geo.settle(r.code);
  else delete from geo.rooms where code = r.code;
  end if;
end $$;

revoke execute on all functions in schema geo from public, anon, authenticated;
grant execute on function public.geo_state(uuid), public.geo_join(text, text), public.geo_create(text, jsonb),
  public.geo_round(uuid, int, int, jsonb), public.geo_guess(uuid, int, float8, float8, float8, int),
  public.geo_close(uuid, int), public.geo_restart(uuid), public.geo_leave(uuid) to anon;
