-- Progress seen: what the lifter has already been shown (claimed celebrations, trainer lessons, opened "New" tags)
-- and the trainer tips switch. Streak, XP, levels and badges are derived from Session history and never stored.
-- The app writes it through the preferences outbox kind and merges two devices by union (src/lib/progress/seen.ts).
-- Existing owner RLS, grants, the agent_track_write epoch trigger and app_read_state (to_jsonb of the row) already
-- cover a new column, and delete_my_data removes the whole user_preferences row, so neither needs replacing.
alter table public.user_preferences add column if not exists progress_seen jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
