-- ══════════════════════════════════════════════════════════════
-- BlogBooster — Complete Database Schema
-- 24 tables covering all 18 features
-- Run in Supabase SQL Editor
-- Idempotent — safe to re-run
-- ══════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ══════════════════════════════════════════════════════════════
-- CORE TABLES
-- ══════════════════════════════════════════════════════════════

-- ─── 1. PROFILES ────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  plan text not null default 'free' check (plan in ('free','pro','premium')),
  is_paid boolean not null default false,
  credits_used int not null default 0,
  monthly_cost_usd numeric(10,4) not null default 0,
  cost_reset_at timestamptz not null default (date_trunc('month', now()) + interval '1 month'),
  onboarding_completed boolean not null default false,
  last_weekly_email_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── 2. PROJECTS ────────────────────────────────────────────
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_name text not null,
  website_url text,
  niche text,
  country text default 'us',
  target_traffic int default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ══════════════════════════════════════════════════════════════
-- DECISION ENGINE TABLES (Features 1-3)
-- ══════════════════════════════════════════════════════════════

-- ─── 3. OPPORTUNITIES (Feature 1) ───────────────────────────
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  keyword text not null,
  search_volume int default 0,
  keyword_difficulty numeric(5,2) default 0,
  cpc numeric(8,2) default 0,
  intent text default 'informational',
  serp_insight jsonb default '{}'::jsonb,
  why_winnable text,
  suggested_angle text,
  ranking_probability text default 'medium',
  geo_ready boolean default false,
  ai_citation_ready boolean default false,
  status text default 'pending' check (status in ('pending','approved','rejected','used','expired')),
  expires_at timestamptz default (now() + interval '7 days'),
  created_at timestamptz default now()
);

-- ─── 4. ARTICLES (Features 2, 6, 7, 18) ─────────────────────
create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  title text not null,
  keywords text[] default '{}',
  content text,
  meta_title text,
  meta_description text,
  word_count int default 0,
  -- Humanizer scores
  ai_score int default 0,
  human_score int default 0,
  is_humanized boolean default false,
  -- GEO scores (Feature 18)
  geo_score int default 0,
  ai_citation_ready boolean default false,
  answer_first_intro text,
  schema_markup jsonb default '{}'::jsonb,
  -- Images
  images jsonb default '[]'::jsonb,
  featured_image_url text,
  -- Workflow
  workflow_status text default 'draft'
    check (workflow_status in ('draft','pending_review','approved','rejected','published')),
  -- Export tracking
  exported_to text,
  exported_at timestamptz,
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── 5. PINTEREST_KITS (Feature 3) ─────────────────────────
create table if not exists public.pinterest_kits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  article_id uuid references public.articles(id) on delete cascade,
  article_title text,
  article_url text,
  pin_titles text[] default '{}',
  description text,
  boards text[] default '{}',
  best_time text,
  affiliate_disclosure text,
  image_urls text[] default '{}',
  image_prompts text[] default '{}',
  image_model text default 'imagen-3.0-generate-002',
  trend_data jsonb default '{}'::jsonb,
  status text default 'generating' check (status in ('generating','ready','failed','posted')),
  workflow_status text default 'pending_review'
    check (workflow_status in ('pending_review','approved','rejected','posted')),
  created_at timestamptz default now()
);

-- ══════════════════════════════════════════════════════════════
-- CORE TOOL TABLES (Features 4-11)
-- ══════════════════════════════════════════════════════════════

-- ─── 6. KEYWORDS_DATA (Feature 4) ──────────────────────────
create table if not exists public.keywords_data (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  seed_keyword text not null,
  country text default 'us',
  results jsonb default '[]'::jsonb,
  cached_at timestamptz default now()
);

-- ─── 7. COMPETITOR_ANALYSES (Feature 5) ────────────────────
create table if not exists public.competitor_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  competitor_url text not null,
  domain text not null,
  analysis jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- ─── 8. ADSENSE_SCANS (Feature 8) ──────────────────────────
create table if not exists public.adsense_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  url text not null,
  domain text not null,
  score int default 0,
  approval_probability int default 0,
  checks jsonb default '{}'::jsonb,
  fixes jsonb default '[]'::jsonb,
  cached_at timestamptz default now()
);

-- ─── 9. ROADMAP_PROGRESS (Feature 9) ───────────────────────
create table if not exists public.roadmap_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  month int not null check (month between 1 and 6),
  task_key text not null,
  task_title text not null,
  task_description text,
  is_completed boolean default false,
  completed_at timestamptz,
  created_at timestamptz default now(),
  unique(project_id, month, task_key)
);

-- ─── 10. MONETIZATION_PLANS (Feature 10) ───────────────────
create table if not exists public.monetization_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  traffic_level text,
  niche text,
  plan jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- ─── 11. CHAT_MESSAGES (Feature 11) ────────────────────────
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  role text not null check (role in ('user','assistant')),
  content text not null,
  tokens_used int default 0,
  created_at timestamptz default now()
);

-- ══════════════════════════════════════════════════════════════
-- GROWTH TABLES (Features 12-18)
-- ══════════════════════════════════════════════════════════════

-- ─── 12. BACKLINK_OPPORTUNITIES (Feature 16) ──────────────
create table if not exists public.backlink_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  opportunity_type text not null
    check (opportunity_type in ('competitor_gap','broken_link','guest_post','resource_page')),
  target_url text not null,
  target_domain text not null,
  target_da int default 0,
  context text,
  outreach_subject text,
  outreach_body text,
  status text default 'pending'
    check (status in ('pending','sent','replied','won','lost','rejected')),
  sent_at timestamptz,
  replied_at timestamptz,
  notes text,
  created_at timestamptz default now()
);

-- ─── 13. AI_VISIBILITY_SCANS (Feature 17) ────────────────
create table if not exists public.ai_visibility_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  prompt text not null,
  platform text not null check (platform in ('chatgpt','perplexity','google_ai_overview','gemini','claude')),
  brand_mentioned boolean default false,
  brand_position int,
  competitors_mentioned text[] default '{}',
  citations jsonb default '[]'::jsonb,
  answer_excerpt text,
  scanned_at timestamptz default now()
);

-- ─── 14. GEO_OPTIMIZATIONS (Feature 18) ───────────────────
create table if not exists public.geo_optimizations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  article_id uuid references public.articles(id) on delete cascade,
  target_prompts text[] default '{}',
  geo_score_before int default 0,
  geo_score_after int default 0,
  improvements jsonb default '[]'::jsonb,
  schema_generated jsonb default '{}'::jsonb,
  llms_txt_content text,
  optimized_at timestamptz default now()
);

-- ══════════════════════════════════════════════════════════════
-- INTEGRATION TABLES (Features 12-15)
-- ══════════════════════════════════════════════════════════════

-- ─── 15. GSC_CONNECTIONS (Feature 12) ─────────────────────
create table if not exists public.gsc_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  site_url text not null,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  sync_status text default 'active' check (sync_status in ('active','expired','revoked')),
  created_at timestamptz default now(),
  unique(user_id, site_url)
);

-- ─── 16. GSC_PERFORMANCE (Feature 12) ─────────────────────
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

-- ─── 17. NOTIFICATIONS (Feature 14) ───────────────────────
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  message text,
  action_url text,
  is_read boolean default false,
  created_at timestamptz default now()
);

-- ─── 18. EXPORT_SETTINGS (WordPress export) ───────────────
create table if not exists public.export_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('wordpress','ghost','hashnode','custom')),
  site_url text,
  username text,
  app_password text,
  default_status text default 'draft' check (default_status in ('draft','publish','pending')),
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(user_id, platform)
);

-- ══════════════════════════════════════════════════════════════
-- AUTO WORKER TABLES
-- ══════════════════════════════════════════════════════════════

-- ─── 19. CONTENT_QUEUE ────────────────────────────────────
create table if not exists public.content_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  job_type text not null,
  input jsonb not null default '{}'::jsonb,
  output_id uuid,
  status text default 'queued' check (status in ('queued','running','completed','failed')),
  error text,
  scheduled_for timestamptz default now(),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz default now()
);

-- ══════════════════════════════════════════════════════════════
-- UTILITY TABLES
-- ══════════════════════════════════════════════════════════════

-- ─── 20. CREDIT_LOGS ─────────────────────────────────────
create table if not exists public.credit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tool_name text not null,
  credits_spent int default 0,
  estimated_cost_usd numeric(10,6) default 0,
  model_used text,
  cached boolean default false,
  created_at timestamptz default now()
);

-- ─── 21. RATE_LIMIT_BUCKETS ───────────────────────────────
create table if not exists public.rate_limit_buckets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tool_name text not null,
  window_key text not null,
  hit_count int default 0,
  updated_at timestamptz default now(),
  unique(user_id, tool_name, window_key)
);

-- ─── 22. EMAIL_LOGS ──────────────────────────────────────
create table if not exists public.email_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  email_type text not null,
  subject text,
  sent_at timestamptz default now()
);

-- ─── 23. MILESTONES ──────────────────────────────────────
create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  milestone_key text not null,
  milestone_label text not null,
  achieved_at timestamptz default now(),
  unique(user_id, project_id, milestone_key)
);

-- ─── 24. CACHE_ENTRIES ───────────────────────────────────
create table if not exists public.cache_entries (
  cache_key text primary key,
  value jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz default now()
);

-- ══════════════════════════════════════════════════════════════
-- INDEXES
-- ══════════════════════════════════════════════════════════════
create index if not exists idx_projects_user on public.projects(user_id);
create index if not exists idx_opportunities_user_status on public.opportunities(user_id, status, created_at desc);
create index if not exists idx_opportunities_project on public.opportunities(project_id);
create index if not exists idx_articles_user on public.articles(user_id);
create index if not exists idx_articles_project on public.articles(project_id);
create index if not exists idx_articles_workflow on public.articles(workflow_status);
create index if not exists idx_pinterest_user on public.pinterest_kits(user_id);
create index if not exists idx_keywords_seed on public.keywords_data(seed_keyword, country);
create index if not exists idx_competitor_domain on public.competitor_analyses(domain);
create index if not exists idx_adsense_domain on public.adsense_scans(domain);
create index if not exists idx_backlinks_user_status on public.backlink_opportunities(user_id, status);
create index if not exists idx_ai_visibility_user on public.ai_visibility_scans(user_id, scanned_at desc);
create index if not exists idx_geo_optimizations_article on public.geo_optimizations(article_id);
create index if not exists idx_gsc_perf_user_date on public.gsc_performance(user_id, date desc);
create index if not exists idx_notif_user_unread on public.notifications(user_id, is_read, created_at desc);
create index if not exists idx_queue_status_scheduled on public.content_queue(status, scheduled_for);
create index if not exists idx_queue_user on public.content_queue(user_id, created_at desc);
create index if not exists idx_credit_user_date on public.credit_logs(user_id, created_at desc);
create index if not exists idx_rate_bucket_lookup on public.rate_limit_buckets(user_id, tool_name, window_key);
create index if not exists idx_cache_expires on public.cache_entries(expires_at);
create index if not exists idx_chat_user_session on public.chat_messages(user_id, session_id, created_at);

-- ══════════════════════════════════════════════════════════════
-- TRIGGERS
-- ══════════════════════════════════════════════════════════════

-- Auto-update updated_at
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','projects','articles','export_settings'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%s;', t, t);
    execute format('create trigger trg_%s_updated before update on public.%s
                    for each row execute procedure public.set_updated_at();', t, t);
  end loop;
end $$;

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'avatar_url', '')
  )
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Reset monthly costs (called by cron)
create or replace function public.reset_monthly_costs()
returns void language plpgsql security definer as $$
begin
  update public.profiles
  set monthly_cost_usd = 0,
      cost_reset_at = date_trunc('month', now()) + interval '1 month'
  where cost_reset_at <= now();
end; $$;

-- ══════════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY
-- ══════════════════════════════════════════════════════════════
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','projects','opportunities','articles','pinterest_kits',
    'keywords_data','competitor_analyses','adsense_scans','roadmap_progress',
    'monetization_plans','chat_messages','backlink_opportunities',
    'ai_visibility_scans','geo_optimizations','gsc_connections',
    'gsc_performance','notifications','export_settings','content_queue',
    'credit_logs','rate_limit_buckets','email_logs','milestones'
  ] loop
    execute format('alter table public.%s enable row level security;', t);
    execute format('drop policy if exists "%s_owner" on public.%s;', t, t);
    if t = 'profiles' then
      execute format('create policy "%s_owner" on public.%s
        for all using (auth.uid() = id) with check (auth.uid() = id);', t, t);
    else
      execute format('create policy "%s_owner" on public.%s
        for all using (auth.uid() = user_id) with check (auth.uid() = user_id);', t, t);
    end if;
  end loop;
end $$;

-- cache_entries: backend only (service role bypasses RLS)
alter table public.cache_entries enable row level security;

-- ══════════════════════════════════════════════════════════════
-- VERIFY
-- ══════════════════════════════════════════════════════════════
select 'tables' as metric, count(*) as count
from information_schema.tables
where table_schema='public' and table_type='BASE TABLE'
union all
select 'policies', count(*)
from pg_policies where schemaname='public';
-- Expected: 24 tables, 23 policies
