# The outbox is the only cloud write path

Lifters train offline and on flaky gym connections, so every cloud write (mesocycles, sessions, profile, preferences, the in-progress session) goes through the durable IndexedDB outbox, which retries and replays idempotently. Direct Supabase writes from components or sync helpers are not allowed, even where they look simpler, because an unqueued write is silently lost the moment the network drops.
