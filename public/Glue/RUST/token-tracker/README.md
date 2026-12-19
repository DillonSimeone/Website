# Token tracker

Command Center runs one token-tracker.exe with --tray. Hover for the exact daily count. Click the pill for stats. Right-click the tray icon to import data. Toggle the tracker in Command Center to keep it stopped. The supervisor may relaunch it after Exit.

The pill shows today's local total across enabled providers. Codex reads complete token_count records from CODEX_HOME (default ~/.codex) under sessions and archived_sessions every three seconds. Cursor and AntiGravity use the existing full scan schedule. The first load animates without replaying historical alerts.

Codex counts cumulative input and output deltas per rollout. Cached input and reasoning are subsets. Only recorded usage is visible. A missing interval may be attributed to the next snapshot. A copied session with a different filename can be counted twice. Use cargo test -- --ignored --nocapture for a local metadata check.

## Interpretation

A possible cache miss requires a prior prompt of at least 20,000 tokens, a cached prefix falling to zero from positive or below one tenth of a prior cache of at least 20,000, and at least 20,000 newly uncached input tokens. The bubble sums uncached inputs on flagged requests. This includes new text. It cannot establish avoidable losses or actual charges.

The water scenario uses a fixed 0.3 mL per thousand tokens. Actual cooling and electricity use are unknown. The model cost scenarios use illustrative rates. Neither represents metered consumption.

## Local data

The supervisor PID stays beside the executable. Default runtime data is under %LOCALAPPDATA%\GlueTokenTracker. Codex rows stay in memory and are reconstructed at startup.
