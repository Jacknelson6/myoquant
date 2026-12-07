-- Optional profile fields for "How you compare" on a lift's progress (strength standards). All nullable: absent means
-- the lifter has not given them and sees a prompt instead of a comparison. Sex is used only to pick standards;
-- 'unspecified' (prefer not to say) hides comparisons. Bodyweight is in the profile's weight_unit.
-- Written through the outbox like every other profile field (ADR 0001). Existing owner RLS, grants, the
-- agent_track_write trigger and delete_my_data (which deletes the whole profiles row, ADR 0003) already cover them.
alter table public.profiles add column if not exists bodyweight numeric check (bodyweight is null or (bodyweight > 0 and bodyweight <= 1000));
alter table public.profiles add column if not exists sex text check (sex is null or sex in ('male', 'female', 'unspecified'));
alter table public.profiles add column if not exists birth_year integer check (birth_year is null or birth_year between 1900 and 2100);
