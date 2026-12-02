-- ============================================================
-- BlogBooster — Complete Schema (14 tables)
-- Run in Supabase SQL Editor, in order
-- ============================================================
create extension if not exists "pgcrypto";

-- ─── 1. PROFILES ─────────────────────────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  plan text not null default 'free' check (plan in ('free','pro')),
  is_paid boolean not null default false,
  credits_used int not null default 0,
  -- Layer 4: cost tracking for circuit breaker
  monthly_cost_usd numeric(10,4) not null default 0,
  cost_reset_at timestamptz not null default date_trunc('month', now()) + interval '1 month',
  -- Retention
  last_weekly_email_at timestamptz,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── 2. PROJECTS ─────────────────────────────────────────────
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_name text not null,
  website_url text,
  niche text,
  country text,
  target_traffic int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── 3. ARTICLES ─────────────────────────────────────────────
create table if not exists public.articles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  keywords text[] default '{}',
  content text not null,
  meta_title text,
  meta_description text,
  word_count int default 0,
  ai_score int default 0,
  human_score int default 0,
  is_humanized boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ─── 4. KEYWORDS_DATA (also cache table) ─────────────────────
create table if not exists public.keywords_data (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  seed_keyword text not null,
  country text not null default 'us',
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- ─── 5. COMPETITOR_ANALYSES (also cache) ─────────────────────
create table if not exists public.competitor_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  competitor_url text not null,
  domain text not null,
  analysis jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ─── 6. ADSENSE_SCANS (also cache) ───────────────────────────
create table if not exists public.adsense_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  url text not null,
  domain text not null,
  score int default 0,
  checks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ─── 7. ROADMAP_PROGRESS ─────────────────────────────────────
create table if not exists public.roadmap_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  month int not null check (month between 1 and 6),
  task_key text not null,
  task_title text not null,
  task_description text,
  is_completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(project_id, month, task_key)
);

-- ─── 8. REPURPOSE_IDEAS ──────────────────────────────────────
create table if not exists public.repurpose_ideas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  article_title text,
  ideas jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- ─── 9. MONETIZATION_PLANS ───────────────────────────────────
create table if not exists public.monetization_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  traffic_level text,
  niche text,
  plan jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ─── 10. CREDIT_LOGS (audit + cost tracking) ─────────────────
create table if not exists public.credit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tool_name text not null,
  credits_spent int not null default 0,
  estimated_cost_usd numeric(10,6) not null default 0,
  model_used text,
  cached boolean not null default false,
  created_at timestamptz not null default now()
);

-- ─── 11. RATE_LIMIT_BUCKETS (Layer 1) ────────────────────────
create table if not exists public.rate_limit_buckets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tool_name text not null,
  window_key text not null, -- e.g. "hour:2026-12-02T10"
  hit_count int not null default 0,
  updated_at timestamptz not null default now(),
  unique(user_id, tool_name, window_key)
);

-- ─── 12. EMAIL_LOGS (retention) ──────────────────────────────
create table if not exists public.email_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  email_type text not null, -- 'welcome','weekly_progress','milestone','churn_risk'
  subject text,
  sent_at timestamptz not null default now()
);

-- ─── 13. MILESTONES ──────────────────────────────────────────
create table if not exists public.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  milestone_key text not null, -- 'first_article','10_articles','adsense_ready'
  milestone_label text not null,
  achieved_at timestamptz not null default now(),
  unique(user_id, project_id, milestone_key)
);

-- ─── 14. CACHE_ENTRIES (Layer 2 - generic cache) ─────────────
create table if not exists public.cache_entries (
  cache_key text primary key,
  value jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ─── INDEXES ─────────────────────────────────────────────────
create index if not exists idx_projects_user        on public.projects(user_id);
create index if not exists idx_articles_user        on public.articles(user_id);
create index if not exists idx_articles_project     on public.articles(project_id);
create index if not exists idx_keywords_seed        on public.keywords_data(seed_keyword, country);
create index if not exists idx_competitor_domain    on public.competitor_analyses(domain);
create index if not exists idx_adsense_domain       on public.adsense_scans(domain);
create index if not exists idx_credit_user_date     on public.credit_logs(user_id, created_at desc);
create index if not exists idx_rate_bucket_lookup   on public.rate_limit_buckets(user_id, tool_name, window_key);
create index if not exists idx_cache_expires        on public.cache_entries(expires_at);

-- ─── updated_at trigger ──────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','projects','articles'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%s;', t, t);
    execute format('create trigger trg_%s_updated before update on public.%s
                    for each row execute procedure public.set_updated_at();', t, t);
  end loop;
end $$;

-- ─── auto-create profile on signup ──────────────────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name',''),
    coalesce(new.raw_user_meta_data->>'avatar_url',''))
  on conflict (id) do nothing;
  return new;
end; $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ─── RLS ─────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','projects','articles','keywords_data','competitor_analyses',
    'adsense_scans','roadmap_progress','repurpose_ideas','monetization_plans',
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

-- cache_entries is backend-only (service role bypasses RLS anyway)
alter table public.cache_entries enable row level security;
-- no policies → only service_role can access

-- ─── helper: reset monthly cost (run via cron) ──────────────
create or replace function public.reset_monthly_costs()
returns void language plpgsql security definer as $$
begin
  update public.profiles
  set monthly_cost_usd = 0,
      cost_reset_at = date_trunc('month', now()) + interval '1 month'
  where cost_reset_at <= now();
end; $$;
