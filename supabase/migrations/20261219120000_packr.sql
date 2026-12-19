-- Packr for Android: a pair's trips, mirrored from the iPhone that owns them.
-- Nobody reads the tables directly. Everything goes through the functions below,
-- which only answer to someone holding the pair's secret link.


create table if not exists packr_spaces (
  id uuid primary key default gen_random_uuid(),
  token_hash text unique not null,
  created timestamptz not null default now()
);

create sequence if not exists packr_seq;

create table if not exists packr_items (
  space uuid not null references packr_spaces(id) on delete cascade,
  name text not null,
  payload jsonb,
  deleted boolean not null default false,
  source text not null,
  seq bigint not null default nextval('packr_seq'),
  updated timestamptz not null default now(),
  primary key (space, name)
);
create index if not exists packr_items_seq on packr_items(space, seq);

create table if not exists packr_filedata (
  space uuid not null references packr_spaces(id) on delete cascade,
  name text not null,
  data text not null,
  source text not null,
  seq bigint not null default nextval('packr_seq'),
  primary key (space, name)
);

alter table packr_spaces enable row level security;
alter table packr_items enable row level security;
alter table packr_filedata enable row level security;
revoke all on packr_spaces, packr_items, packr_filedata from anon, authenticated;

create or replace function packr_space(p_token text, p_create boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare found uuid; hashed text := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
begin
  if p_token is null or length(p_token) < 32 then raise exception 'bad link'; end if;
  select id into found from packr_spaces where token_hash = hashed;
  if found is null and p_create then
    insert into packr_spaces(token_hash) values (hashed) returning id into found;
  end if;
  if found is null then raise exception 'unknown link'; end if;
  return found;
end $$;

-- Opens (or starts) a pair's space. Only the iPhone starts one.
create or replace function packr_open(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
begin perform packr_space(p_token, true); return true; end $$;

-- Everything that changed since the last look.
create or replace function packr_pull(p_token text, p_since bigint default 0)
returns table(name text, payload jsonb, deleted boolean, source text, seq bigint)
language plpgsql security definer set search_path = public as $$
declare s uuid := packr_space(p_token);
begin
  return query select i.name, i.payload, i.deleted, i.source, i.seq from packr_items i
    where i.space = s and i.seq > p_since order by i.seq limit 5000;
end $$;

-- Saves records: [{"name": "...", "payload": {...}, "deleted": false}]
create or replace function packr_push(p_token text, p_source text, p_rows jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare s uuid := packr_space(p_token); r jsonb; last bigint := 0;
begin
  if jsonb_array_length(p_rows) > 2000 then raise exception 'too many'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if length(coalesce(r->>'payload', '')) > 400000 then continue; end if;
    insert into packr_items(space, name, payload, deleted, source)
      values (s, r->>'name', r->'payload', coalesce((r->>'deleted')::boolean, false), p_source)
    on conflict (space, name) do update set payload = excluded.payload, deleted = excluded.deleted,
      source = excluded.source, seq = nextval('packr_seq'), updated = now()
    returning packr_items.seq into last;
  end loop;
  return last;
end $$;

-- A photo, as base64 JPEG.
create or replace function packr_file_put(p_token text, p_source text, p_name text, p_data text) returns boolean
language plpgsql security definer set search_path = public as $$
declare s uuid := packr_space(p_token);
begin
  if length(p_data) > 3000000 then raise exception 'too big'; end if;
  insert into packr_filedata(space, name, data, source) values (s, p_name, p_data, p_source)
    on conflict (space, name) do update set data = excluded.data, source = excluded.source, seq = nextval('packr_seq');
  return true;
end $$;

create or replace function packr_file_get(p_token text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare s uuid := packr_space(p_token); d text;
begin select data into d from packr_filedata where space = s and name = p_name; return d; end $$;

create or replace function packr_files(p_token text) returns table(name text, source text)
language plpgsql security definer set search_path = public as $$
declare s uuid := packr_space(p_token);
begin return query select f.name, f.source from packr_filedata f where f.space = s; end $$;

revoke all on function packr_space(text, boolean) from public, anon, authenticated;
grant execute on function packr_open(text), packr_pull(text, bigint), packr_push(text, text, jsonb),
  packr_file_put(text, text, text, text), packr_file_get(text, text), packr_files(text) to anon, authenticated;
