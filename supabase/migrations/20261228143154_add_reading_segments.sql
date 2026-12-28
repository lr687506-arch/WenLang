alter table public.texts
  add column if not exists reading_segments jsonb not null default '[]'::jsonb,
  add column if not exists reading_segmentation_mode text not null default 'auto';

alter table public.texts
  drop constraint if exists texts_reading_segmentation_mode_check;

alter table public.texts
  add constraint texts_reading_segmentation_mode_check
  check (reading_segmentation_mode in ('auto', 'manual'));

comment on column public.texts.reading_segments is
  'Ordered sentence-level reading segments. Each item stores original text, optional translation, position, and source offsets.';
comment on column public.texts.reading_segmentation_mode is
  'Author preference for sentence segmentation: automatic or manually adjusted.';

notify pgrst, 'reload schema';
