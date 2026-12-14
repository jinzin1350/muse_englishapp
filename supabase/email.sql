-- Muse English own email system (2026-12-13, approved by Alireza: "build all of it, on Resend's free
-- plan (100 a day) for now"). Same pattern as the push system (supabase/push.sql): tables + RPCs here,
-- sending in the `email` edge function (supabase/functions/email), a 15-minute pg_cron run.
-- Additive only: new tables, RPCs and one schedule. Nothing existing is changed, and rows here are
-- never deleted (an unsubscribe or a bounce is a flag on email_prefs, a cancelled send a status).
--
-- What goes out (all Persian, right to left; rules in email_claim_due):
--   welcome     once, soon after sign-up (07:00-22:59 learner's time)
--   comeback7   7-13 days away: "we miss you", once per absence
--   comeback21  21-45 days away: second and last try, once per absence
--   weekly      learners active in the last 7 days: their week in numbers, every 7 days
--   broadcast   written on /manage/email for a chosen audience; queued, then sent a little every day
--   test        admin's own test from /manage/email
-- Limits: the daily budget (email_settings.daily_budget, 90 = Resend free plan's 100 minus spare),
-- one email per learner per 20 hours and at most 3 a week, 09:00-20:59 learner's time, never to an
-- address that bounced, was marked as spam, or opted out (profile switch or the link in every email).
--
-- Secrets (Vault, made by Postgres, nobody sees them): email_token_secret signs unsubscribe links.
-- The cron job reuses push_cron_secret (same trust: Postgres -> our own edge function).
-- The Resend API key is an edge function secret (RESEND_API_KEY), set by Alireza in Supabase.
-- Applied as migration email_system (2026-12-13).

create table if not exists public.email_settings (
  id int primary key default 1 check (id = 1),
  daily_budget int not null default 90,          -- Resend free: 100 a day (rolling 24 h here) and 3,000 a month
  paused boolean not null default false,         -- stop everything (lifecycle + broadcasts)
  lifecycle_on boolean not null default true,    -- welcome / comeback / weekly
  from_name text not null default 'Muse English',
  from_addr text not null default 'hello@updates.museenglishapp.com',
  reply_to text not null default 'info@museenglishapp.com',
  postal_address text,                           -- Canada's anti-spam law: sender's mailing address in the footer
  updated_at timestamptz not null default now()
);
-- starts paused: Alireza turns it on from /manage/email once the test emails look right
insert into public.email_settings (id, paused) values (1, true) on conflict (id) do nothing;
alter table public.email_settings enable row level security;

create table if not exists public.email_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  learning boolean not null default true,        -- learning emails on/off (no row = on)
  changed_at timestamptz,
  changed_via text,                              -- profile | link | one-click | admin
  bounced_at timestamptz,                        -- the address doesn't work: never send again
  complained_at timestamptz,                     -- marked as spam: never send again
  updated_at timestamptz not null default now()
);
alter table public.email_prefs enable row level security;

create table if not exists public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  created_by uuid,
  created_at timestamptz not null default now(),
  subject text not null,
  preheader text,
  body text not null,
  cta_label text,
  cta_url text,
  audience jsonb not null default '{}'::jsonb,   -- {level, active_days, away_days, country: IR|XX}
  status text not null default 'queued',         -- queued | sending | done | cancelled
  total int not null default 0
);
alter table public.email_campaigns enable row level security;

create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,                            -- welcome | comeback7 | comeback21 | weekly | broadcast | test
  campaign_id uuid references public.email_campaigns(id) on delete set null,
  status text not null default 'queued',         -- queued | sending | sent | failed | cancelled | skipped
  subject text,
  provider_id text,                              -- Resend email id
  error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  clicked_at timestamptz
);
create unique index if not exists email_log_welcome_once on public.email_log (user_id) where kind = 'welcome' and status in ('sending', 'sent');
create unique index if not exists email_log_campaign_once on public.email_log (campaign_id, user_id) where campaign_id is not null;
create index if not exists email_log_user_time on public.email_log (user_id, created_at desc);
create index if not exists email_log_open on public.email_log (status) where status in ('queued', 'sending');
create index if not exists email_log_provider on public.email_log (provider_id) where provider_id is not null;
create index if not exists email_log_sent on public.email_log (sent_at);
alter table public.email_log enable row level security;

-- ---------------------------------------------------------------- shared

-- Who may get learning emails at all: a real-looking address, not opted out, not bounced, not spam.
create or replace function public.email_ok(p_user uuid, p_email text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_email, '') ~* '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$'
     and not exists (select 1 from email_prefs ep where ep.user_id = p_user
                       and (not ep.learning or ep.bounced_at is not null or ep.complained_at is not null));
$$;

-- Last time the learner used the app (any event, any study minute), else when they joined.
create or replace function public.email_last_seen(p_user uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  select greatest(
    (select max(e.created_at) from app_events e where e.user_id = p_user),
    (select max(ds.day)::timestamptz + interval '12 hours' from daily_stats ds
       where ds.user_id = p_user and (coalesce(ds.seconds_in_app, 0) > 0 or coalesce(ds.lessons_opened, 0) > 0 or coalesce(ds.quizzes_completed, 0) > 0)),
    (select p.created_at from profiles p where p.id = p_user));
$$;

-- Learners matching a broadcast audience (also used for the live count on /manage/email).
--   level: a1..c2 or 'none';  active_days: used the app in the last N days;  away_days: not for N+ days;
--   country: 'IR' (Iran) | 'XX' (outside Iran)
create or replace function public.email_audience(p_aud jsonb)
returns table (user_id uuid) language sql stable security definer set search_path = public as $$
  select p.id from profiles p
  where email_ok(p.id, p.email)
    and (coalesce(p_aud->>'level', '') = ''
         or (p_aud->>'level' = 'none' and coalesce(p.level, '') in ('', 'pending'))
         or lower(p.level) = lower(p_aud->>'level'))
    and (coalesce(p_aud->>'country', '') = ''
         or (p_aud->>'country' = 'IR' and upper(coalesce(p.country_code, '')) = 'IR')
         or (p_aud->>'country' = 'XX' and upper(coalesce(p.country_code, '')) <> 'IR'))
    and (coalesce(nullif(p_aud->>'active_days', '')::int, 0) = 0
         or email_last_seen(p.id) > now() - make_interval(days => nullif(p_aud->>'active_days', '')::int))
    and (coalesce(nullif(p_aud->>'away_days', '')::int, 0) = 0
         or email_last_seen(p.id) < now() - make_interval(days => nullif(p_aud->>'away_days', '')::int));
$$;

-- ---------------------------------------------------------------- the scheduler (edge function, service role)

-- Who gets which email now. Claims up to p_limit rows inside what is left of the daily budget and
-- returns them with everything the email needs. One email per learner per run, in this order:
-- welcome, comeback7, comeback21, weekly, then queued broadcasts (oldest campaign first).
create or replace function public.email_claim_due(p_limit int default 20)
returns table (log_id uuid, user_id uuid, kind text, email text, name text, level text, data jsonb, campaign_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  st email_settings;
  v_room int;
begin
  select * into st from email_settings where id = 1;
  if st.paused then return; end if;

  -- a claim that never got a result (the function died): failed, so the rules can try again later
  update email_log l set status = case when l.kind = 'broadcast' then 'queued' else 'failed' end,
         error = coalesce(l.error, 'no result from sender'), claimed_at = null
   where l.status = 'sending' and l.claimed_at < now() - interval '30 minutes';

  select greatest(0, st.daily_budget - count(*))::int into v_room from email_log l
   where l.status in ('sending', 'sent') and coalesce(l.sent_at, l.claimed_at) > now() - interval '24 hours';
  v_room := least(v_room, greatest(0, least(coalesce(p_limit, 20), 50)));
  if v_room <= 0 then return; end if;

  return query
  with u as (
    select p.id as uid, lower(trim(p.email)) as addr, p.display_name, p.level as lvl,
           coalesce(p.current_streak, 0) as streak, p.created_at as joined,
           coalesce(tz.name, 'Asia/Tehran') as zone
    from profiles p
    left join pg_timezone_names tz on tz.name = nullif(p.timezone, '')
    where email_ok(p.id, p.email)
      and not exists (select 1 from email_log l where l.user_id = p.id and l.kind <> 'test'
                        and l.status in ('sending', 'sent') and coalesce(l.sent_at, l.claimed_at) > now() - interval '20 hours')
      and (select count(*) from email_log l where l.user_id = p.id and l.kind <> 'test'
             and l.status = 'sent' and l.sent_at > now() - interval '7 days') < 3
  ), w as (
    select u.*, extract(hour from now() at time zone u.zone)::int as lh, (now() at time zone u.zone)::date as lday,
           email_last_seen(u.uid) as seen
    from u
  ), x as (
    select w.*, greatest(0, w.lday - (w.seen at time zone w.zone)::date) as idle from w
  ), cand as (
    select x.uid, 'welcome'::text as k, 1 as prio, null::uuid as lid, null::uuid as cid, null::timestamptz as corder from x
      where st.lifecycle_on and x.joined > now() - interval '3 days' and x.lh between 7 and 22
        and not exists (select 1 from email_log l where l.user_id = x.uid and l.kind = 'welcome' and l.status in ('sending', 'sent'))
        and (select count(*) from email_log l where l.user_id = x.uid and l.kind = 'welcome' and l.status = 'failed') < 3
    union all
    select x.uid, 'comeback7', 2, null, null, null from x
      where st.lifecycle_on and x.idle between 7 and 13 and x.joined < now() - interval '7 days' and x.lh between 9 and 20
        and not exists (select 1 from email_log l where l.user_id = x.uid and l.kind in ('comeback7', 'comeback21')
                          and l.status in ('sending', 'sent') and l.created_at > x.seen)
    union all
    select x.uid, 'comeback21', 3, null, null, null from x
      where st.lifecycle_on and x.idle between 21 and 45 and x.lh between 9 and 20
        and not exists (select 1 from email_log l where l.user_id = x.uid and l.kind = 'comeback21'
                          and l.status in ('sending', 'sent') and l.created_at > x.seen)
    union all
    select x.uid, 'weekly', 4, null, null, null from x
      where st.lifecycle_on and x.joined < now() - interval '5 days' and x.lh between 9 and 20
        and exists (select 1 from daily_stats ds where ds.user_id = x.uid and ds.day > x.lday - 7 and ds.day <= x.lday
                      and (coalesce(ds.seconds_in_app, 0) >= 60 or coalesce(ds.lessons_opened, 0) > 0 or coalesce(ds.quizzes_completed, 0) > 0))
        and not exists (select 1 from email_log l where l.user_id = x.uid and l.kind = 'weekly'
                          and l.status in ('sending', 'sent') and l.created_at > now() - interval '6 days 12 hours')
    union all
    select x.uid, 'broadcast', 5, l.id, l.campaign_id, c.created_at from x
      join email_log l on l.user_id = x.uid and l.kind = 'broadcast' and l.status = 'queued'
      join email_campaigns c on c.id = l.campaign_id and c.status in ('queued', 'sending')
      where x.lh between 9 and 20
  ), one as (
    select distinct on (cand.uid) cand.* from cand order by cand.uid, cand.prio, cand.corder nulls first
  ), top as (
    select one.* from one order by one.prio, one.corder nulls first, random() limit v_room
  ), ins as (
    insert into email_log (user_id, kind, status, claimed_at)
    select top.uid, top.k, 'sending', now() from top where top.k <> 'broadcast'
    on conflict do nothing
    returning email_log.id, email_log.user_id, email_log.kind, email_log.campaign_id
  ), upd as (
    update email_log l set status = 'sending', claimed_at = now()
    from top where top.k = 'broadcast' and l.id = top.lid and l.status = 'queued'
    returning l.id, l.user_id, l.kind, l.campaign_id
  ), got as (
    select * from ins union all select * from upd
  )
  select got.id, got.user_id, got.kind, x.addr, x.display_name, x.lvl,
    case
      when got.kind = 'weekly' then
        (select jsonb_build_object(
           'days', count(*) filter (where coalesce(ds.seconds_in_app, 0) >= 60 or coalesce(ds.lessons_opened, 0) > 0 or coalesce(ds.quizzes_completed, 0) > 0),
           'minutes', coalesce(sum(ds.seconds_in_app), 0) / 60,
           'lessons', coalesce(sum(ds.lessons_opened), 0),
           'quizzes', coalesce(sum(ds.quizzes_completed), 0),
           'podcast_min', coalesce(sum(ds.podcast_seconds), 0) / 60)
         from daily_stats ds where ds.user_id = got.user_id and ds.day > x.lday - 7 and ds.day <= x.lday)
        || jsonb_build_object(
           'words', (select count(*) from saved_words sw where sw.user_id = got.user_id and sw.created_at > now() - interval '7 days'),
           'due', (select count(*) from saved_words sw where sw.user_id = got.user_id and sw.srs_due is not null and sw.srs_due <= x.lday),
           'streak', x.streak)
      when got.kind in ('comeback7', 'comeback21') then
        jsonb_build_object('days', x.idle,
          'due', (select count(*) from saved_words sw where sw.user_id = got.user_id and sw.srs_due is not null and sw.srs_due <= x.lday),
          'words', (select count(*) from saved_words sw where sw.user_id = got.user_id))
      else '{}'::jsonb
    end,
    got.campaign_id
  from got join x on x.uid = got.user_id;
end $$;

-- Results from the edge function: [{id, ok, provider_id, error, subject, retry, bad_address}]
--   retry: a passing problem (rate limit, Resend down): a broadcast goes back in the queue,
--          a lifecycle email is marked failed and the rules pick it up again on a later run.
--   bad_address: Resend refused the address itself: never send to it again.
create or replace function public.email_results(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update email_log l set
    status = case when r.ok then 'sent' when coalesce(r.retry, false) and l.kind = 'broadcast' then 'queued' else 'failed' end,
    provider_id = coalesce(r.provider_id, l.provider_id),
    error = case when r.ok then null else left(r.error, 300) end,
    subject = coalesce(left(r.subject, 200), l.subject),
    sent_at = case when r.ok then now() else l.sent_at end,
    claimed_at = case when r.ok then l.claimed_at else null end
  from jsonb_to_recordset(p) as r(id uuid, ok boolean, provider_id text, error text, subject text, retry boolean, bad_address boolean)
  where l.id = r.id;

  insert into email_prefs (user_id, bounced_at, changed_via, updated_at)
  select l.user_id, now(), 'refused', now()
  from jsonb_to_recordset(p) as r(id uuid, bad_address boolean) join email_log l on l.id = r.id
  where coalesce(r.bad_address, false)
  on conflict (user_id) do update set bounced_at = coalesce(email_prefs.bounced_at, now()), updated_at = now();

  -- campaigns with nothing left to send are done
  update email_campaigns c set status = 'done'
   where c.status in ('queued', 'sending')
     and not exists (select 1 from email_log l where l.campaign_id = c.id and l.status in ('queued', 'sending'));
  update email_campaigns c set status = 'sending'
   where c.status = 'queued' and exists (select 1 from email_log l where l.campaign_id = c.id and l.status <> 'queued');
end $$;

-- Resend webhook events (edge function, after checking the signature).
create or replace function public.email_event(p_provider_id text, p_type text)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  update email_log set
    delivered_at = case when p_type = 'email.delivered' then coalesce(delivered_at, now()) else delivered_at end,
    bounced_at = case when p_type = 'email.bounced' then coalesce(bounced_at, now()) else bounced_at end,
    complained_at = case when p_type = 'email.complained' then coalesce(complained_at, now()) else complained_at end,
    clicked_at = case when p_type = 'email.clicked' then coalesce(clicked_at, now()) else clicked_at end
  where provider_id = p_provider_id
  returning user_id into v_user;
  if v_user is not null and p_type in ('email.bounced', 'email.complained') then
    insert into email_prefs (user_id, bounced_at, complained_at, changed_via, updated_at)
    values (v_user, case when p_type = 'email.bounced' then now() end, case when p_type = 'email.complained' then now() end, 'resend', now())
    on conflict (user_id) do update set
      bounced_at = coalesce(email_prefs.bounced_at, excluded.bounced_at),
      complained_at = coalesce(email_prefs.complained_at, excluded.complained_at), updated_at = now();
  end if;
end $$;

-- Unsubscribe / resubscribe from a signed link (edge function checks the signature first).
create or replace function public.email_set_pref_for(p_user uuid, p_on boolean, p_via text)
returns void language sql security definer set search_path = public as $$
  insert into email_prefs (user_id, learning, changed_at, changed_via, updated_at)
  values (p_user, p_on, now(), left(p_via, 20), now())
  on conflict (user_id) do update set learning = excluded.learning, changed_at = now(),
    changed_via = excluded.changed_via, updated_at = now();
$$;

create or replace function public.email_secret(p_name text)
returns text language sql security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name and p_name like 'email\_%';
$$;

-- ---------------------------------------------------------------- app (signed-in learner)

create or replace function public.email_my_pref()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'on', coalesce((select learning from email_prefs where user_id = auth.uid()), true),
    'blocked', exists (select 1 from email_prefs where user_id = auth.uid() and (bounced_at is not null or complained_at is not null)),
    'email', (select email from profiles where id = auth.uid()));
$$;

create or replace function public.email_set_pref(p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform email_set_pref_for(auth.uid(), p_on, 'profile');
end $$;

-- A link in an email was opened: the app reports it (?e=<email_log id>). Callable without sign-in:
-- the id is a random uuid only that email holds.
create or replace function public.email_click(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update email_log set clicked_at = coalesce(clicked_at, now()) where id = p_id;
$$;

-- ---------------------------------------------------------------- admin (/manage/email)

create or replace function public.email_admin_stats(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) from email_settings s where id = 1),
    'used_24h', (select count(*) from email_log where status in ('sending', 'sent') and coalesce(sent_at, claimed_at) > now() - interval '24 hours'),
    'used_month', (select count(*) from email_log where status = 'sent' and sent_at > date_trunc('month', now())),
    'queued', (select count(*) from email_log where status = 'queued'),
    'reachable', (select count(*) from profiles p where email_ok(p.id, p.email)),
    'opted_out', (select count(*) from email_prefs where not learning),
    'bounced', (select count(*) from email_prefs where bounced_at is not null),
    'complained', (select count(*) from email_prefs where complained_at is not null),
    'kinds', coalesce((select jsonb_agg(k order by k->>'kind') from (
        select jsonb_build_object('kind', kind,
          'sent', count(*) filter (where status = 'sent'),
          'failed', count(*) filter (where status = 'failed'),
          'delivered', count(*) filter (where delivered_at is not null),
          'clicked', count(*) filter (where clicked_at is not null),
          'bounced', count(*) filter (where bounced_at is not null),
          'complained', count(*) filter (where complained_at is not null)) as k
        from email_log where created_at > v_since and status in ('sent', 'failed') group by kind) t), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', t.day, 'sent', t.n) order by t.day) from (
        select (sent_at at time zone 'America/Toronto')::date as day, count(*) as n
        from email_log where status = 'sent' and sent_at > v_since group by 1) t), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(c order by c->>'created_at' desc) from (
        select jsonb_build_object('id', c.id, 'created_at', c.created_at, 'subject', c.subject, 'status', c.status,
          'audience', c.audience, 'total', c.total,
          'sent', count(l.*) filter (where l.status = 'sent'),
          'queued', count(l.*) filter (where l.status in ('queued', 'sending')),
          'failed', count(l.*) filter (where l.status = 'failed'),
          'skipped', count(l.*) filter (where l.status in ('skipped', 'cancelled')),
          'clicked', count(l.*) filter (where l.clicked_at is not null)) as c
        from email_campaigns c left join email_log l on l.campaign_id = c.id
        group by c.id order by c.created_at desc limit 20) t), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r) from (
        select l.created_at, l.sent_at, l.kind, l.status, l.subject, l.error, l.clicked_at, l.bounced_at,
               coalesce(nullif(p.display_name, ''), split_part(p.email, '@', 1)) as who
        from email_log l left join profiles p on p.id = l.user_id
        where l.status <> 'queued' order by coalesce(l.sent_at, l.claimed_at, l.created_at) desc limit 40) r), '[]'::jsonb)
  );
end $$;

create or replace function public.email_admin_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  update email_settings set
    daily_budget = coalesce(greatest(0, least((p->>'daily_budget')::int, 5000)), daily_budget),
    paused = coalesce((p->>'paused')::boolean, paused),
    lifecycle_on = coalesce((p->>'lifecycle_on')::boolean, lifecycle_on),
    from_name = coalesce(nullif(left(trim(p->>'from_name'), 60), ''), from_name),
    postal_address = case when p ? 'postal_address' then nullif(left(trim(p->>'postal_address'), 200), '') else postal_address end,
    updated_at = now()
  where id = 1;
  return (select to_jsonb(s) from email_settings s where id = 1);
end $$;

create or replace function public.email_audience_count(p_aud jsonb)
returns int language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  return (select count(*) from email_audience(coalesce(p_aud, '{}'::jsonb)));
end $$;

-- Queue an email for an audience. The scheduler sends it a little every day inside the budget.
create or replace function public.email_create_campaign(p_subject text, p_preheader text, p_body text,
  p_cta_label text, p_cta_url text, p_audience jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_n int;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  if coalesce(trim(p_subject), '') = '' or coalesce(trim(p_body), '') = '' then raise exception 'subject and body are required'; end if;
  if coalesce(p_cta_url, '') <> '' and p_cta_url !~ '^/[^[:space:]]*$' then raise exception 'button link must start with /'; end if;
  insert into email_campaigns (created_by, subject, preheader, body, cta_label, cta_url, audience)
  values (auth.uid(), left(trim(p_subject), 150), nullif(left(trim(p_preheader), 150), ''), left(p_body, 6000),
          nullif(left(trim(p_cta_label), 40), ''), nullif(trim(p_cta_url), ''), coalesce(p_audience, '{}'::jsonb))
  returning id into v_id;
  insert into email_log (user_id, kind, campaign_id, status, subject)
  select a.user_id, 'broadcast', v_id, 'queued', left(trim(p_subject), 150) from email_audience(coalesce(p_audience, '{}'::jsonb)) a;
  get diagnostics v_n = row_count;
  update email_campaigns set total = v_n, status = case when v_n = 0 then 'done' else 'queued' end where id = v_id;
  return jsonb_build_object('id', v_id, 'total', v_n);
end $$;

create or replace function public.email_cancel_campaign(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_n int;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  update email_log set status = 'cancelled' where campaign_id = p_id and status = 'queued';
  get diagnostics v_n = row_count;
  update email_campaigns set status = 'cancelled' where id = p_id and status in ('queued', 'sending');
  return v_n;
end $$;

-- Admin's own test email: logged like any send (it uses the budget too).
create or replace function public.email_claim_test(p_user uuid, p_kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into email_log (user_id, kind, status, claimed_at, subject) values (p_user, 'test', 'sending', now(), left(p_kind, 40))
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- grants

revoke all on function public.email_ok(uuid, text) from public, anon, authenticated;
revoke all on function public.email_last_seen(uuid) from public, anon, authenticated;
revoke all on function public.email_audience(jsonb) from public, anon, authenticated;
revoke all on function public.email_claim_due(int) from public, anon, authenticated;
revoke all on function public.email_results(jsonb) from public, anon, authenticated;
revoke all on function public.email_event(text, text) from public, anon, authenticated;
revoke all on function public.email_set_pref_for(uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.email_secret(text) from public, anon, authenticated;
revoke all on function public.email_claim_test(uuid, text) from public, anon, authenticated;
revoke all on function public.email_my_pref() from public, anon;
revoke all on function public.email_set_pref(boolean) from public, anon;
revoke all on function public.email_click(uuid) from public;
revoke all on function public.email_admin_stats(int) from public, anon;
revoke all on function public.email_admin_settings(jsonb) from public, anon;
revoke all on function public.email_audience_count(jsonb) from public, anon;
revoke all on function public.email_create_campaign(text, text, text, text, text, jsonb) from public, anon;
revoke all on function public.email_cancel_campaign(uuid) from public, anon;
grant execute on function public.email_claim_due(int) to service_role;
grant execute on function public.email_results(jsonb) to service_role;
grant execute on function public.email_event(text, text) to service_role;
grant execute on function public.email_set_pref_for(uuid, boolean, text) to service_role;
grant execute on function public.email_secret(text) to service_role;
grant execute on function public.email_claim_test(uuid, text) to service_role;
grant execute on function public.email_my_pref() to authenticated;
grant execute on function public.email_set_pref(boolean) to authenticated;
grant execute on function public.email_click(uuid) to anon, authenticated;
grant execute on function public.email_admin_stats(int) to authenticated;
grant execute on function public.email_admin_settings(jsonb) to authenticated;
grant execute on function public.email_audience_count(jsonb) to authenticated;
grant execute on function public.email_create_campaign(text, text, text, text, text, jsonb) to authenticated;
grant execute on function public.email_cancel_campaign(uuid) to authenticated;

-- ---------------------------------------------------------------- secrets + schedule

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'email_token_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'email_token_secret', 'Muse email: signs unsubscribe links');
  end if;
end $$;

select cron.schedule('muse-email', '*/15 * * * *', $cron$
  select net.http_post(
    url := 'https://hxkxowjbnbfyqiifuydn.supabase.co/functions/v1/email',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-push-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{"action":"scheduled"}'::jsonb,
    timeout_milliseconds := 10000);
$cron$);
