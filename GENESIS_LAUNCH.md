# Genesis launch and recovery

The current build is a rehearsal. Use the preview branch `preview/genesis-dynasty-sync` of `cfb-draft`. Sign in as the existing season owner, open **Commissioner → Launch prep**, and run checks. Keep Film Room separate.

## Before the window

1. Compare the original room and Dynasty. Refresh the source if the last sync is older than an hour. If the weeks differ, review the previous week’s outstanding games, extensions, ungraded tickets and reminders first. Confirm which week the league actually reached. Never advance the game or the room just to clear a warning. RTA and in-game readiness count once per coach for the same week only.
2. Check the role, account and access columns separately. A role only routes mentions. A Discord sign-in can identify a coach on the site. The existing RTA commands also need a direct bot link. For each missing bot link, the coach runs `/link` in the original league server and follows the private link while signed into the account that claimed the team. Resolve conflicting accounts individually. Never guess from a role or a past pick.
3. Review the selected coach names and schools before confirming any preview grants. Only the owner can do this. Existing assignments and unresolved accounts stay untouched. Preview approvals are never imported into production.
4. Verify the preview origin plus `/login/callback` in Supabase. Test Discord sign-in in a private window, check the expected coach and team, refresh, then sign out. Repeat as owner and as an unassigned account. The latter should see no private team controls. A callback receipt is local UI feedback only. The existing production login stays separate.
5. Run the silent weekly rehearsal. Check the real bot identity, roles, channels and interaction URL without sending. Keep the six test commands on Genesis Testing. The original bot keeps `https://cfb-draft.vercel.app/api/discord/interactions`. Do not point it to the preview handler, re-register global commands, or replay pending cards.
6. Between weekly advances, pause league edits by agreement. Recheck the current production deployment, run **Save & verify original data**, and record the digest prefix and time. Rerun after any roster, line or week change. Confirm no changes since verification. Preserve the original room URL, its source draft and membership. No database migration is required for the member pilot.

## Member pilot after separate approval

Build from reviewed `main` using production settings. Never promote this branch’s preview artifact directly. With the switch unset, the original directory remains the default. Only the exact value `GENESIS_RELEASE_MODE=members` enables the pilot. The production build aborts on failed configuration, bot, draft, roster or weekly checks.

- Bind `GENESIS_ROOM_ID` to `30f1ea6f-4f86-4a46-8826-508c6456e0b6`. Confirm `GENESIS_LEAGUE_ID` against the API and provision `DYNASTY_API_KEY` privately. No secrets belong in git, browser variables, or chat.
- Keep the production Supabase URL and anonymous key, service role, cron secret, and original Discord application, public key, channel and bot token. Leave all `GENESIS_TEST_DISCORD_*` values out of production. Keep the production webhook and existing reminder runner unchanged.
- The first release opens the member dashboard, original draft, check-in and picks. It adds a commissioner Dynasty comparison with saving disabled. Original league controls and the existing bot remain responsible for changes. The integrated preview console, simulated picks, test grants, recruiting sends and preview archives remain isolated. A full live rollout still requires separate production storage and an approved plan for each new write or announcement. Never mount the preview operations blob as live data.
- Before assigning the production domain, check member and nonmember sign-in, the original deep link, week, manual and game-ready sources, pending extensions, draft selections, line statuses, ledger totals and reminder schedule. Confirm the test endpoint is closed. Observe one normal reminder cycle for duplicates. Do not trigger an extra post as a check.

## Recovery

The production reference at preparation was `dpl_G3R4RAgzvKNR2BCrVLDqMw7rsY2T` on `5555ec59068802aaf34d116996cccb215dea41b2`. Recheck and record the active deployment just before release. For a wrong login destination, missing roster, changed balance, week mismatch or duplicate send, stop the rollout. Restore traffic to that last known good deployment in Vercel, unset the pilot switch for subsequent builds and verify the original URL and bot route. Keep legitimate new check-ins and tickets. A code rollback does not rewind data.

The private Blob path is `launch/genesis-preview/v1/<sha256(league + "/" + roomId)>/<sha256(body)>.json`. The snapshot includes raw season and linked draft JSON, scoped participant records and direct Discord mappings. It excludes authentication credentials, unrelated accounts and the preview register. Identical content reuses a single copy. A successful check reads the stored bytes back, validates scope and digest, reconstructs draft and bankroll in memory and compares the source again. It is not a complete database backup.

For a confirmed data incident, first preserve current values. Have the authorized administrator retrieve the private object, check the full digest against its filename and run `inspectCopy` with the expected room, owner and league. Compare on an isolated copy first. Reconcile post-snapshot edits, then authorize only the affected fields with an owner and version check. Never restore all accounts, overwrite unrelated records or replay Discord messages. Recheck totals and roles before resuming.
