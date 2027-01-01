-- Hanzi sentence cards migration
create table if not exists public.sentence_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chinese_sentence text not null,
  pinyin text not null default '',
  turkish text not null default '',
  created_at timestamptz not null default now()
);
alter table public.sentence_cards enable row level security;
grant select, insert, update, delete on public.sentence_cards to authenticated;
drop policy if exists "Users can view own sentence cards" on public.sentence_cards;
create policy "Users can view own sentence cards" on public.sentence_cards for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can insert own sentence cards" on public.sentence_cards;
create policy "Users can insert own sentence cards" on public.sentence_cards for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own sentence cards" on public.sentence_cards;
create policy "Users can update own sentence cards" on public.sentence_cards for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own sentence cards" on public.sentence_cards;
create policy "Users can delete own sentence cards" on public.sentence_cards for delete to authenticated using (auth.uid() = user_id);
