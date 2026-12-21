# Syncora account release checklist

## Approval and rollout

Scheduled SEO work is plan-only. Manual generation writes to a dedicated preview branch. To approve a release, the repository owner must dispatch **Approve reviewed Syncora preview** from the default branch, identifying the exact preview deployment and 40-character Git revision. The job checks the project, repository, revision, preview target and ready state, then requests a production build with production configuration. A successful request only confirms a deployment ID. Check Vercel for READY, the apex alias and the post-release checks below. Confirm Git integration does not independently deploy unreviewed branch pushes.

Keep the Vercel token in the GitHub Production environment and restrict it to the deployment job. Set a required reviewer in that environment and require the Account access checks job in branch protection. Verify both settings in GitHub. Never log access tokens, message bodies, customer numbers or OTPs.

## Registration and continuity

1. In a disposable project, run the identity migration and budget migration in order. On a project with the existing identity contract, verify it matches first. The budget migration only creates the private counters and service-role RPC.
2. Run npm test in tally-web-dashboard and the isolated SQL job. Verify a linked test account reaches its original company and subscription through WhatsApp. An unlinked email customer must sign in by email first, then verify the number. A new number creates its own account. Verify a second WhatsApp sign-in retains the same identity. Check the team invitation, role-change, tenant and subscription cases in supabase/tests on a fully migrated disposable Supabase instance before release.
3. A missing budget RPC retains per-instance limits and prints a deployment warning. After migration verify the warning clears and monitor aggregate 429/503 counts separately for starts and polling. Counters expire logically after 15 minutes and stale rows older than an hour are pruned on the next start. Review the report-only CSP in browser diagnostics before enforcement.
4. Check /login, /auth/login, /pricing, a guide, sitemap, robots and two unknown URLs after promotion. If verification fails, restore the previous approved deployment. Keep identity rows intact. Never roll back by erasing links.

## Lost phone, duplicate accounts or interrupted setup

Use support@tallyonmob.com. Do not request passwords, WhatsApp verification messages, access tokens or OTPs. Require independently verified ownership of the original business account before any account recovery. A matching profile phone, invoice or screenshot alone is insufficient. If control is disputed, keep both accounts separate and escalate. Record the decision, revoke old sessions after approved recovery and recheck the original company and plan.

Use the following aggregate check in a private administrative session after rollout. It excludes signups still in progress. Investigate any nonzero count manually. Do not merge or delete based on this result.

```sql
select count(*) as pending_review
from auth.users u
left join syncora_private.whatsapp_links l on l.user_id = u.id
where u.raw_app_meta_data->>'syncora_login' = 'whatsapp'
  and u.created_at < now() - interval '1 hour'
  and (l.user_id is null or l.phone is null);
```

## Maintenance

Review weekly dependency PRs, pin action updates to verified commits and regenerate lockfiles with the supported release tools. Release the active connector only, excluding the historical backup directory. Track the supported Windows .NET runtime with the release owner. Confirm backup exclusions on signed Android builds and review the scope and rotation dates of service credentials quarterly.
