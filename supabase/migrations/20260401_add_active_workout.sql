-- Add active_workout column to user_preferences for persisting in-progress workouts
ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS active_workout jsonb DEFAULT NULL;
