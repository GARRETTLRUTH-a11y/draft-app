# Genesis room preview

Open `/` on the preview deployment. Use `/#draft`, `/#weekly` and `/#picks` for individual sections. The earlier `/dynasty-preview` address opens Weekly. It uses invented local examples, works without sign-in and never calls Supabase, Dynasty or Discord. The demo is disabled on Vercel production. No schema change is required.

## Integration settings

Configure these three variables on the server. Keep the API key out of Git and client bundles.

- `GENESIS_ROOM_ID` is the UUID after /season/room/ for the one authorized room.
- `GENESIS_LEAGUE_ID` is the numeric Dynasty league ID.
- `DYNASTY_API_KEY` is the league's private read key.

The production homepage keeps the league directory when no room is configured. For a configured room it checks member access before loading its dashboard. Each season has a dashboard at `/season/room/[seasonId]/hub`. The draft links to existing rooms, Weekly opens the original season page, and Genesis Picks reads the same play-money ledger as the Discord bot. Real league picks remain in Discord. The bound preview room redirects to the sample. The new save endpoint rejects preview writes. Test live reads in a staging environment with separate credentials and a test room before enabling writes.

## Commissioner workflow

1. Review Dynasty sync checks the room owner, week, year, latest member snapshot and league. A refresh uses the latest saved Dynasty data. It cannot trigger EA sync. The first version supports regular season Weeks 0–15. Correct ambiguous assignments using existing roster controls.
2. Choose eligible EA check-ins, team ratings or the weekly Discord schedule. Saving rechecks the snapshot and uses the room update timestamp to catch concurrent edits. It never clears manual readiness, reassigns draft claims, or changes Discord roles. Vacation, no-response, autopilot and pending or granted extension cases stay manual.
3. Fill matchup form prepares matched unplayed PvP games without existing pick entries for that week. Check neutral sites and existing Discord threads before using the usual creation controls. Finals are display only.
4. The saved schedule appears in full status posts, full reminders and private ready acknowledgments. It has a sync timestamp and clears on week changes. No new Discord commands or scheduled tasks are installed. Refresh manually to show newer results.

## Checks

Run `npm ci`, `npx --yes tsx --test tests/*.test.ts`, `npx tsc --noEmit` and `npm run build` using test Supabase configuration. The tests use fixtures only.
