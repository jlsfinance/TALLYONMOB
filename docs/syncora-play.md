# Syncora Android releases

The Capacitor app is in `tally-web-dashboard/android` and uses package `com.syncoraa.app`. Use **Syncora Google Play** in Actions. The old tag workflows build Flutter and Windows, so leave tags alone.

## One-time setup

Add the following [Actions repository secrets](https://github.com/jlsfinance/TALLYONMOB/settings/secrets/actions). Only trusted maintainers should have write access to workflows and the release branch.

| Secret | Value |
| --- | --- |
| ANDROID_KEYSTORE_BASE64 | Base64 of the registered upload keystore, normally `.secrets/syncora-upload.jks` |
| ANDROID_KEY_ALIAS | keyAlias from the existing key.properties |
| ANDROID_STORE_PASSWORD | storePassword |
| ANDROID_KEY_PASSWORD | keyPassword |
| PLAY_SERVICE_ACCOUNT_JSON | Raw JSON from the Play publisher account with release access for Syncora |
| VITE_SUPABASE_URL | Production URL (check step calls it APP_URL). Falls back to SUPABASE_URL |
| VITE_SUPABASE_ANON_KEY | Public anon or publishable key (APP_KEY). Falls back to SUPABASE_ANON_KEY. Never use a service role key |

On the trusted Windows release computer, open PowerShell in the original repository root with the existing upload keystore, service account JSON and `tally-web-dashboard/android/key.properties`. Review the script before use. It creates or replaces the five signing and Play secrets above. It skips Supabase. For escaped passwords use the GitHub settings page instead. Never send credentials in chat or commit them.

```powershell
gh auth status
.\tally-web-dashboard\android\scripts\setup-play.ps1 -WhatIf
.\tally-web-dashboard\android\scripts\setup-play.ps1
```

## Release

1. Check the highest version code in Play Console across all tracks. Set a higher code and update the version name in `android/app/build.gradle` under the dashboard directory. Update `android/release-notes.txt` with the English release notes.
2. Merge the reviewed app and workflow to the default branch. Manual dispatch becomes available after that merge. A push changing this workflow on android/syncora-ui only checks secret presence.
3. Open Actions → Syncora Google Play → Run workflow on the default branch. The default check only verifies that values exist. For a new upload, select internal for testers or production for a full release subject to Google review and publishing settings. Both options commit the Play edit.
4. If the version was already uploaded to internal, promote the existing release in Play Console. Never re-upload the same version code. Check Play Console for any pending reviews or publishing steps.
