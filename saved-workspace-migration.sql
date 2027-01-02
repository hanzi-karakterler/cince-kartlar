-- Saved files and AI analysis results: cross-device cloud sync
create table if not exists public.saved_workspace (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('files','text','grammar','practice')),
  record_id text not null,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, record_id)
);
alter table public.saved_workspace enable row level security;
drop policy if exists "Users can read own saved workspace" on public.saved_workspace;
create policy "Users can read own saved workspace" on public.saved_workspace for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can insert own saved workspace" on public.saved_workspace;
create policy "Users can insert own saved workspace" on public.saved_workspace for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own saved workspace" on public.saved_workspace;
create policy "Users can update own saved workspace" on public.saved_workspace for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own saved workspace" on public.saved_workspace;
create policy "Users can delete own saved workspace" on public.saved_workspace for delete to authenticated using (auth.uid() = user_id);

-- Supabase table privileges for authenticated app users
grant select, insert, update, delete on table public.saved_workspace to authenticated;
