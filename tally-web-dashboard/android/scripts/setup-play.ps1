# Run from a trusted checkout on the computer used for the last Play release.
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$RepoRoot = (Join-Path $PSScriptRoot '../../..')
)
$ErrorActionPreference = 'Stop'
$repo = 'jlsfinance/TALLYONMOB'
$android = Join-Path $RepoRoot 'tally-web-dashboard/android'
$props = @{}
foreach ($line in [IO.File]::ReadAllLines((Join-Path $android 'key.properties'))) {
    if ($line -match '^\s*(storePassword|keyPassword|keyAlias)\s*=\s*(.*)$') {
        $value = $Matches[2]
        $name = $Matches[1]
        if ($value.Contains('\')) { throw "Escaped $name requires manual setup in GitHub Settings." }
        $props[$name] = $value
    }
}
foreach ($field in 'storePassword','keyPassword','keyAlias') {
    if ([string]::IsNullOrWhiteSpace($props[$field])) { throw "Missing $field in android/key.properties" }
}
$service = [IO.File]::ReadAllText((Join-Path $RepoRoot '.secrets/play-service-account.json'))
$account = $service | ConvertFrom-Json
if ($account.type -ne 'service_account' -or !$account.private_key -or !$account.client_email) {
    throw 'Expected a Google Play service account JSON file.'
}
$bytes = [IO.File]::ReadAllBytes((Join-Path $RepoRoot '.secrets/syncora-upload.jks'))
if (!$bytes.Length) { throw 'Empty upload keystore.' }
$values = [ordered]@{
    ANDROID_KEYSTORE_BASE64 = [Convert]::ToBase64String($bytes)
    ANDROID_KEY_ALIAS = $props.keyAlias
    ANDROID_STORE_PASSWORD = $props.storePassword
    ANDROID_KEY_PASSWORD = $props.keyPassword
    PLAY_SERVICE_ACCOUNT_JSON = $service
}
foreach ($key in $values.Keys) {
    if ([Text.Encoding]::UTF8.GetByteCount($values[$key]) -gt 49152) { throw "$key exceeds GitHub's 48 KB limit." }
}
if (!$PSCmdlet.ShouldProcess($repo, 'Create or replace five Actions secrets for Google Play')) { return }
$gh = (Get-Command gh -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
foreach ($key in $values.Keys) {
    # Keep values out of command-line arguments, shell history and console output.
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $gh
    $start.Arguments = "secret set $key --repo $repo"
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true
    $process = [Diagnostics.Process]::Start($start)
    try {
        $payload = [Text.Encoding]::UTF8.GetBytes($values[$key])
        $process.StandardInput.BaseStream.Write($payload, 0, $payload.Length)
        $process.StandardInput.Close()
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { throw "Could not set $key. Check gh auth status and repository access." }
        Write-Host "Configured $key"
    } finally {
        $process.Dispose()
    }
}
