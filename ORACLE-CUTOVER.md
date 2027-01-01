# Oracle cutover gates

Keep hosted Supabase authoritative until the write freeze and final reconciliation. Keep the test deployment and its accounts separate from live customers.

## Rehearsal

Run `bash supabase/tests/oracle_cutover_rehearsal.sh SNAPSHOT_RUN_ID` on the staging VM. The input is the encrypted database archive already in the corresponding oracle-isolated directory. The script reads the existing Oracle schema, restores a temporary database without networking, checks table counts against the archive and exercises role permissions with synthetic users. It discards the database on exit. Owner mapping, login credentials, production grants, triggers that call external services, scheduled tasks and Storage bytes require separate validation. The test uses placeholder database roles and does not validate the actual API sessions.

## Deploy before routing

- Deploy into a separate production stack. Preserve the stage schema changes for phone invitations and platform roles. Preserve the source migration history separately. Review changes to privileged functions, grants and policies. Recheck that anonymous requests only have intended access.
- Include api/_lib/oracleSite.js alongside the Oracle services. Leave SYNCORA_ORACLE_STAGE unset on test. On production only set it to production for OTP, staff and recovery. Preserve ORACLE_RECOVERY=1. Keep SYNCORA_STAFF_DELIVERY unset until a controlled acceptance test is approved. Test uses STAFF_TEST_PHONE. Production delivery requires explicit enabled.
- Match Auth site URL, email recovery, Google redirect allowlist, gateway origin rules and web configuration to the production domain. Exercise login and recovery with dedicated QA accounts. Verify staff invitations do not change platform roles.
- Qualify a customer connector independently of the pilot certificate. Confirm upgrade, sign-in, preserved settings and license, serial ownership, checkpoint continuity, queued writes and reverse sync. Prevent legacy clients writing to the old project after final export. Do not distribute the private pilot.
- Verify a full scheduled encrypted backup, restore and off-host recovery. Confirm monitoring delivery. Coordinate reminder workers and pending jobs to avoid duplicate sends. Decide payment and renewal handling before freeze.

## Final switch

1. Agree a maintenance window. Drain workers, stop new writes from browser, mobile, connectors and jobs, and preserve pending writes. Check for late writes on source. Keep reads available where possible.
2. Take a fresh consistent snapshot including auth and migration history. Copy private objects via authorized Storage access. Verify each object path, size and content. Keep source and rollback artifacts intact.
3. Restore into the dedicated production stack. Check counts, key sets, invoice amounts, stock, ledger balances, pending transactions, subscriptions, serials, staff and RLS. Test auth and download links before admitting traffic.
4. Switch routing with writes still paused. Verify web and connector reads. If any gate fails revert routing while source remains authoritative. Enable only one writer and one set of jobs after verification.
5. After writes begin on Oracle, freeze both sides before any rollback, reconcile the Oracle delta and confirm pending jobs before returning traffic to Supabase. A DNS-only rollback risks lost or duplicate transactions.

## Windows update route

For an approved stable release run `node tally-web-dashboard/oracle-connector-location.mjs VERSION TRUSTED_SHA256` with the version without a v prefix and the independent final installer digest. The generator only prints the exact Nginx location. It rejects a private, missing, draft, mismatched or prerelease installer. Check the published checksum file separately and verify the approved Windows publisher before switching the route. Do not put the private pilot URL here.

Install the reviewed fragment inside the production server only. Keep the previous fragment for rollback. Validate the Nginx configuration before reload and test GET /api/connector-download?format=json and the installer redirect. Regenerate this pinned fragment for each approved release. Publishing a public GitHub release can reach older clients through their GitHub fallback even before this endpoint changes. Coordinate publication with the write freeze and the new backend.
