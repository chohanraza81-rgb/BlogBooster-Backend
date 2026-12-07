-- ══════════════════════════════════════════════════════════════
-- Phase A: Auto Worker System Schema
-- Run in Supabase SQL Editor
-- Safe to re-run (idempotent)
-- ══════════════════════════════════════════════════════════════

-- ─── 1. OPPORTUNITIES (Opportunity Engine output) ─────────
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  keyword text not null,
  search_volume int default 0,
  keyword_difficulty numeric(5,2) default 0,
  cpc numeric(8,2) default 0,
  intent text,                                 -- informational | commercial | transactional | navigational
  serp_insight jsonb default '{}'::jsonb,      -- top 3 results analysis
  why_winnable text,                           -- AI-generated reasoning
  suggested_angle text,                        -- content format/angle
  ranking_probability text,                    -- high | medium | low
  status text default 'pending'
    check (status in ('pending','approved','rejected','used','expired')),
  expires_at timestamptz default (now() + interval '7 days'),
  created_at timestamptz default now()
);

create index if not exists idx_opportunities_user_status
  on public.opportunities(user_id, status, created_at desc);

alter table public.opportunities enable row level security;
drop policy if exists "opportunities_owner" on public.opportunities;
create policy "opportunities_owner" on public.opportunities
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 2. BACKLINK_OPPORTUNITIES ─────────────────────────────
create table if not exists public.backlink_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  opportunity_type text not null
    check (opportunity_type in ('competitor_gap','broken_link','guest_post','resource_page')),
  target_url text not null,                    -- page where backlink can go
  target_domain text not null,
  target_da int default 0,                     -- domain authority
  context text,                                -- what the page is about
  outreach_subject text,
  outreach_body text,                          -- AI-generated email
  status text default 'pending'
    check (status in ('pending','sent','replied','won','lost','rejected')),
  sent_at timestamptz,
  replied_at timestamptz,
  notes text,
  created_at timestamptz default now()
);

create index if not exists idx_backlinks_user_status
  on public.backlink_opportunities(user_id, status, created_at desc);

alter table public.backlink_opportunities enable row level security;
drop policy if exists "backlinks_owner" on public.backlink_opportunities;
create policy "backlinks_owner" on public.backlink_opportunities
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 3. CONTENT_QUEUE (jobs in pipeline) ───────────────────
create table if not exists public.content_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  job_type text not null
    check (job_type in ('article','pinterest','backlink_outreach','adsense_scan','opportunity')),
  input jsonb not null default '{}'::jsonb,
  output_id uuid,                              -- FK to the created resource (article_id, etc.)
  status text default 'queued'
    check (status in ('queued','running','completed','failed')),
  error text,
  scheduled_for timestamptz default now(),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now()
);

create index if not exists idx_queue_status_scheduled
  on public.content_queue(status, scheduled_for);
create index if not exists idx_queue_user
  on public.content_queue(user_id, created_at desc);

alter table public.content_queue enable row level security;
drop policy if exists "queue_owner" on public.content_queue;
create policy "queue_owner" on public.content_queue
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 4. GSC_CONNECTIONS (Google Search Console) ────────────
create table if not exists public.gsc_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  site_url text not null,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  sync_status text default 'active'
    check (sync_status in ('active','expired','revoked')),
  created_at timestamptz default now(),
  unique(user_id, site_url)
);

alter table public.gsc_connections enable row level security;
drop policy if exists "gsc_owner" on public.gsc_connections;
create policy "gsc_owner" on public.gsc_connections
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 5. GSC_PERFORMANCE (daily metrics) ────────────────────
create table if not exists public.gsc_performance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  connection_id uuid references public.gsc_connections(id) on delete cascade,
  page_url text not null,
  query text,
  clicks int default 0,
  impressions int default 0,
  ctr numeric(5,2) default 0,
  position numeric(5,2) default 0,
  date date not null,
  created_at timestamptz default now()
);

create index if not exists idx_gsc_perf_user_date
  on public.gsc_performance(user_id, date desc);
create index if not exists idx_gsc_perf_page
  on public.gsc_performance(user_id, page_url, date desc);

alter table public.gsc_performance enable row level security;
drop policy if exists "gsc_perf_owner" on public.gsc_performance;
create policy "gsc_perf_owner" on public.gsc_performance
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 6. NOTIFICATIONS ──────────────────────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,                          -- opportunity_ready | article_ready | backlink_ready | milestone | alert
  title text not null,
  message text,
  action_url text,
  is_read boolean default false,
  created_at timestamptz default now()
);

create index if not exists idx_notif_user_unread
  on public.notifications(user_id, is_read, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists "notif_owner" on public.notifications;
create policy "notif_owner" on public.notifications
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 7. Export settings (WordPress) ────────────────────────
create table if not exists public.export_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('wordpress','ghost','hashnode','custom')),
  site_url text,
  username text,
  app_password text,       -- encrypted in production
  default_status text default 'draft' check (default_status in ('draft','publish','pending')),
  default_author int,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(user_id, platform)
);

alter table public.export_settings enable row level security;
drop policy if exists "export_owner" on public.export_settings;
create policy "export_owner" on public.export_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── 8. Verify ─────────────────────────────────────────────
select 'phase A tables' as check,
  count(*) as created
from information_schema.tables
where table_schema='public'
  and table_name in (
    'opportunities','backlink_opportunities','content_queue',
    'gsc_connections','gsc_performance','notifications','export_settings'
  );
-- Expected: 7
