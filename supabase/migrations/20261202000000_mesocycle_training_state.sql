-- RP progression engine state per block: adaptiveSets, decidedWeeks, recoveryWeeks, dismissedProposals.
-- Existing owner RLS, table grants and the agent_track_write trigger already cover new columns.
-- Agent (MCP) writes upsert named columns only, so they leave this column untouched.
alter table public.mesocycles add column if not exists training_state jsonb not null default '{}'::jsonb;
