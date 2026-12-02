# The app and the AI connector share one session lifecycle

Starting and finishing a **Session** (the weekly set decision, target building, the session record) live in one pure module that both the app store and the MCP connector call. The MCP used to call the target builder directly and wrote finished sessions with its own rules, so the app and Claude or ChatGPT disagreed about the same lifter's plan. Any new coaching rule must land in the shared lifecycle, never in one surface only.
