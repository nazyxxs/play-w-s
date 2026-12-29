-- База гри "Шашки". Запускати ТІЛЬКИ в окремому проєкті Supabase для цієї гри.
-- Таблиці лежать у схемі sh, якої не видно через API. Сайт може лише викликати функції public.sh_*.
-- Забутий пароль: select sh.set_password('нік', 'новий пароль');

create extension if not exists pgcrypto with schema extensions;
create schema if not exists sh;
revoke all on schema sh from public, anon, authenticated;

create table if not exists sh.players (
  id uuid primary key default gen_random_uuid(),
  nick text not null,
  key text not null unique,              -- нік малими літерами: "Влад" і "влад" - той самий гравець
  pass text not null,                    -- bcrypt, сам пароль ніде не зберігається
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists sh.sessions (
  token bytea primary key,               -- sha256 від токена, сам токен є тільки в браузері гравця
  player uuid not null references sh.players on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists sh.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  white uuid references sh.players on delete cascade,
  black uuid references sh.players on delete cascade,
  status text not null default 'wait' check (status in ('wait', 'play', 'over')),
  moves text[] not null default '{}',    -- білі ходять першими, тож черга видна з кількості ходів
  result text check (result in ('w', 'b', 'd')),
  reason text,
  draw_by text check (draw_by in ('w', 'b')),
  rev int not null default 0,
  rematch uuid references sh.games on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists games_white on sh.games (white, updated_at desc);
create index if not exists games_black on sh.games (black, updated_at desc);
alter table sh.players enable row level security;
alter table sh.sessions enable row level security;
alter table sh.games enable row level security;

-- ---------- службові функції (недоступні з сайту) ----------

create or replace function sh.who(p_token text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid;
begin
  select player into pid from sh.sessions
    where token = extensions.digest(coalesce(p_token, ''), 'sha256') and created_at > now() - interval '180 days';
  if pid is null then raise exception 'AUTH'; end if;
  return pid;
end $$;

create or replace function sh.open_session(p_player uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from sh.sessions where created_at < now() - interval '180 days';
  insert into sh.sessions (token, player) values (extensions.digest(t, 'sha256'), p_player);
  return jsonb_build_object('token', t, 'nick', (select nick from sh.players where id = p_player));
end $$;

create or replace function sh.set_password(p_nick text, p_pass text) returns text
language plpgsql security definer set search_path = '' as $$
declare pid uuid;
begin
  update sh.players set pass = extensions.crypt(p_pass, extensions.gen_salt('bf', 10)), fails = 0, locked_until = null
    where key = lower(trim(p_nick)) returning id into pid;
  if pid is null then return 'Такого ніка немає'; end if;
  delete from sh.sessions where player = pid;
  return 'Пароль змінено';
end $$;

create or replace function sh.new_game(p_white uuid, p_black uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ'; c text; gid uuid;
begin
  loop
    select string_agg(substr(abc, 1 + floor(random() * 23)::int, 1), '') into c from generate_series(1, 5);
    begin
      insert into sh.games (code, white, black, status)
        values (c, p_white, p_black, case when p_white is null or p_black is null then 'wait' else 'play' end) returning id into gid;
      return gid;
    exception when unique_violation then null;
    end;
  end loop;
end $$;

create or replace function sh.view(p_game sh.games, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p_game.id, 'code', p_game.code, 'status', p_game.status, 'moves', to_jsonb(p_game.moves),
    'result', p_game.result, 'reason', p_game.reason, 'draw_by', p_game.draw_by, 'rev', p_game.rev, 'rematch', p_game.rematch,
    'me', case when p_game.white = p_me then 'w' else 'b' end,
    'white', (select nick from sh.players where id = p_game.white),
    'black', (select nick from sh.players where id = p_game.black));
$$;

-- Партія, в якій грає власник токена, заблокована до кінця запиту
create or replace function sh.mine(p_me uuid, p_id uuid) returns sh.games
language plpgsql security definer set search_path = '' as $$
declare g sh.games;
begin
  select * into g from sh.games where id = p_id and p_me in (white, black) for update;
  if g.id is null then raise exception 'NO_GAME'; end if;
  return g;
end $$;

-- ---------- функції для сайту ----------

create or replace function public.sh_register(p_nick text, p_pass text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n text := trim(p_nick); pid uuid;
begin
  if n !~ '^[[:alnum:]_-]{2,16}$' then raise exception 'BAD_NICK'; end if;
  if length(p_pass) not between 6 and 72 then raise exception 'BAD_PASS'; end if;
  if (select count(*) from sh.players) >= 1000 then raise exception 'BUSY'; end if;
  insert into sh.players (nick, key, pass) values (n, lower(n), extensions.crypt(p_pass, extensions.gen_salt('bf', 10)))
    on conflict (key) do nothing returning id into pid;
  if pid is null then raise exception 'NICK_TAKEN'; end if;
  return sh.open_session(pid);
end $$;

-- Помилку повертаємо, а не кидаємо: інакше лічильник невдалих спроб відкотиться
create or replace function public.sh_login(p_nick text, p_pass text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p sh.players;
begin
  select * into p from sh.players where key = lower(trim(p_nick)) for update;
  if p.id is null then return jsonb_build_object('error', 'BAD_LOGIN'); end if;
  if p.locked_until > now() then return jsonb_build_object('error', 'LOCKED'); end if;
  if p.pass <> extensions.crypt(left(coalesce(p_pass, ''), 72), p.pass) then
    update sh.players set fails = case when p.fails >= 9 then 0 else p.fails + 1 end,
      locked_until = case when p.fails >= 9 then now() + interval '10 minutes' end where id = p.id;
    return jsonb_build_object('error', 'BAD_LOGIN');
  end if;
  update sh.players set fails = 0, locked_until = null where id = p.id;
  return sh.open_session(p.id);
end $$;

create or replace function public.sh_logout(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from sh.sessions where token = extensions.digest(coalesce(p_token, ''), 'sha256');
$$;

create or replace function public.sh_home(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := sh.who(p_token);
begin
  return (
    with g as (
      select x.*, case when white = me then 'w' else 'b' end as side, case when white = me then black else white end as rival
      from sh.games x where me in (white, black)
    ), r as (
      select p.nick, count(*) filter (where g.result = g.side) as won, count(*) filter (where g.result = 'd') as drawn,
        count(*) filter (where g.result not in (g.side, 'd')) as lost, max(g.updated_at) as last
      from g join sh.players p on p.id = g.rival group by p.nick
    )
    select jsonb_build_object(
      'nick', (select nick from sh.players where id = me),
      'rivals', (select coalesce(jsonb_agg(jsonb_build_object('nick', nick, 'won', won, 'drawn', drawn, 'lost', lost) order by last desc), '[]') from r),
      'active', (select coalesce(jsonb_agg(sh.brief(g.id, me) order by g.updated_at desc), '[]') from g where status <> 'over'),
      'over', (select coalesce(jsonb_agg(sh.brief(o.id, me) order by o.updated_at desc), '[]')
        from (select id, updated_at from g where status = 'over' order by updated_at desc limit 20) o)));
end $$;

create or replace function sh.brief(p_id uuid, p_me uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'code', g.code, 'status', g.status, 'result', g.result, 'count', cardinality(g.moves),
    'me', case when g.white = p_me then 'w' else 'b' end, 'at', g.updated_at,
    'rival', (select nick from sh.players where id = case when g.white = p_me then g.black else g.white end))
  from sh.games g where g.id = p_id;
$$;

-- p_rival порожній - партія чекає на того, хто відкриє посилання
create or replace function public.sh_create(p_token text, p_rival text, p_side text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := sh.who(p_token); rival uuid; gid uuid;
  white_me boolean := case p_side when 'w' then true when 'b' then false else random() < 0.5 end;
begin
  if (select count(*) from sh.games where me in (white, black) and status <> 'over') >= 20 then raise exception 'TOO_MANY'; end if;
  if trim(coalesce(p_rival, '')) <> '' then
    select id into rival from sh.players where key = lower(trim(p_rival));
    if rival is null then raise exception 'NO_PLAYER'; end if;
    if rival = me then raise exception 'SELF'; end if;
  end if;
  gid := sh.new_game(case when white_me then me else rival end, case when white_me then rival else me end);
  return (select sh.view(g, me) from sh.games g where g.id = gid);
end $$;

create or replace function public.sh_join(p_token text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := sh.who(p_token); g sh.games;
begin
  select * into g from sh.games where code = upper(trim(p_code)) for update;
  if g.id is null then raise exception 'NO_GAME'; end if;
  if me is distinct from g.white and me is distinct from g.black then
    if g.status <> 'wait' then raise exception 'FULL'; end if;
    update sh.games set white = coalesce(white, me), black = coalesce(black, me), status = 'play', rev = rev + 1, updated_at = now()
      where id = g.id returning * into g;
  end if;
  return sh.view(g, me);
end $$;

create or replace function public.sh_game(p_token text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := sh.who(p_token); g sh.games;
begin
  select * into g from sh.games where id = p_id and me in (white, black);
  if g.id is null then raise exception 'NO_GAME'; end if;
  return sh.view(g, me);
end $$;

-- p_count - скільки ходів було до цього. Повторно надісланий хід просто повертає поточний стан.
-- Правила перевіряють обидва браузери, база стежить за чергою ходів.
create or replace function public.sh_move(p_token text, p_id uuid, p_count int, p_move text, p_result text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := sh.who(p_token); g sh.games := sh.mine(me, p_id); side text;
begin
  side := case when cardinality(g.moves) % 2 = 0 then 'w' else 'b' end;
  if g.status = 'play' and cardinality(g.moves) = p_count and me = (case side when 'w' then g.white else g.black end) then
    if p_move !~ '^[a-h][1-8]([-:][a-h][1-8]){1,12}$' or cardinality(g.moves) >= 600 then raise exception 'BAD_MOVE'; end if;
    if p_result is not null and p_result not in (side, 'd') then raise exception 'BAD_MOVE'; end if;
    update sh.games set moves = moves || p_move, draw_by = null, rev = rev + 1, updated_at = now(),
      status = case when p_result is null then 'play' else 'over' end, result = p_result,
      reason = case when p_reason in ('moves', 'repeat', 'kings') then p_reason end
      where id = g.id returning * into g;
  end if;
  return sh.view(g, me);
end $$;

create or replace function public.sh_act(p_token text, p_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := sh.who(p_token); g sh.games := sh.mine(me, p_id); side text; foe text; nid uuid;
begin
  side := case when g.white = me then 'w' else 'b' end;
  foe := case side when 'w' then 'b' else 'w' end;
  if p_action = 'cancel' and g.status = 'wait' then
    delete from sh.games where id = g.id;
    return null;
  elsif p_action = 'resign' and g.status = 'play' then
    update sh.games set status = 'over', result = foe, reason = 'resign', draw_by = null, rev = rev + 1, updated_at = now() where id = g.id returning * into g;
  elsif p_action = 'draw' and g.status = 'play' and g.draw_by = foe then
    update sh.games set status = 'over', result = 'd', reason = 'agreed', draw_by = null, rev = rev + 1, updated_at = now() where id = g.id returning * into g;
  elsif p_action = 'draw' and g.status = 'play' and g.draw_by is null then
    update sh.games set draw_by = side, rev = rev + 1 where id = g.id returning * into g;
  elsif p_action = 'decline' and g.status = 'play' and g.draw_by = foe then
    update sh.games set draw_by = null, rev = rev + 1 where id = g.id returning * into g;
  elsif p_action = 'rematch' and g.status = 'over' then
    if g.rematch is null then
      nid := sh.new_game(g.black, g.white);
      update sh.games set rematch = nid, rev = rev + 1 where id = g.id;
    else nid := g.rematch;
    end if;
    select * into g from sh.games where id = nid;
  end if;
  return sh.view(g, me);
end $$;

revoke execute on all functions in schema sh from public, anon, authenticated;
grant execute on function public.sh_register(text, text), public.sh_login(text, text), public.sh_logout(text), public.sh_home(text),
  public.sh_create(text, text, text), public.sh_join(text, text), public.sh_game(text, uuid),
  public.sh_move(text, uuid, int, text, text, text), public.sh_act(text, uuid, text) to anon;
