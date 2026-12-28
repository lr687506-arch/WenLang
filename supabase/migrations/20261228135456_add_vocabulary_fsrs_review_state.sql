alter table public.saved_vocabulary
  add column if not exists fsrs_card jsonb,
  add column if not exists fsrs_review_log jsonb not null default '[]'::jsonb,
  add column if not exists due_at timestamptz,
  add column if not exists last_review_at timestamptz;

create index if not exists saved_vocabulary_user_due_idx
  on public.saved_vocabulary (user_id, due_at);

comment on column public.saved_vocabulary.fsrs_card is 'Persisted FSRS card memory state used to schedule spaced reviews.';
comment on column public.saved_vocabulary.fsrs_review_log is 'Append-only FSRS review log for this vocabulary card.';
comment on column public.saved_vocabulary.due_at is 'Next scheduled review timestamp calculated by FSRS.';
comment on column public.saved_vocabulary.last_review_at is 'Timestamp of the most recent FSRS review.';
