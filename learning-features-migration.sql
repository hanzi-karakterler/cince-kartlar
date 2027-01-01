-- Hanzi: explicit vocabulary knowledge status and HSK metadata
alter table public.flashcards
  add column if not exists knowledge_status text not null default 'new'
    check (knowledge_status in ('new','learning','learned')),
  add column if not exists hsk text;

-- Backfill status for cards with an established review history.
update public.flashcards
set knowledge_status = case
  when state = 2 and reps >= 3 then 'learned'
  when reps > 0 then 'learning'
  else 'new'
end
where knowledge_status = 'new' and reps > 0;
