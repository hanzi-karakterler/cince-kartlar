-- User-owned study sets for AI-discovered vocabulary
create table if not exists public.study_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table public.study_sets enable row level security;
grant select, insert, update, delete on public.study_sets to authenticated;
drop policy if exists "Users can view own study sets" on public.study_sets;
create policy "Users can view own study sets" on public.study_sets for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can insert own study sets" on public.study_sets;
create policy "Users can insert own study sets" on public.study_sets for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own study sets" on public.study_sets;
create policy "Users can update own study sets" on public.study_sets for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own study sets" on public.study_sets;
create policy "Users can delete own study sets" on public.study_sets for delete to authenticated using (auth.uid() = user_id);

-- Existing flashcards already use deck_name to group cards.
alter table public.flashcards add column if not exists deck_name text;
