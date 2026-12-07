-- Training days and days off (src/lib/training/day-schedule.ts): { logs: [{ date, reason, movedTo?, mesocycleId?,
-- workoutId?, at }], since: { <mesocycle id>: <local midnight the training days were set> } }. Existing rows default to
-- no logs and no training days, which keeps the streak on the inferred "any day you can skip" rule.
-- The app writes it through the preferences outbox kind and merges two devices per day (later log wins). Existing
-- owner RLS, grants, the agent_track_write epoch trigger and app_read_state (to_jsonb of the row) already cover a new
-- column, and delete_my_data removes the whole user_preferences row. agent_apply never writes it (the connector only
-- reads days off), so agent_apply, agent_apply_review_decisions and delete_my_data are left as they are.
-- The connector reads preferences through agent_preferences_json (agent_read_state and agent_read, latest in
-- 20261218200000_agent_rest_checkins.sql), so only that helper is replaced, from its latest body in
-- 20261209000000_agent_shared_rows.sql, and both reads carry daySchedule beside restCheckins unchanged.
alter table public.user_preferences add column if not exists day_schedule jsonb not null default '{}'::jsonb;

create or replace function public.agent_preferences_json(p public.user_preferences) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('favoriteExercises', coalesce(p.favorite_exercises,'[]'), 'customExercises', coalesce(p.custom_exercises,'[]'),
    'customSplits', coalesce(p.custom_splits,'[]'), 'onboardingComplete', coalesce(p.onboarding_complete,false), 'activeWorkout', p.active_workout)
    || case when coalesce(p.day_schedule,'{}'::jsonb) <> '{}'::jsonb then jsonb_build_object('daySchedule', p.day_schedule) else '{}'::jsonb end;
$$;

notify pgrst, 'reload schema';
