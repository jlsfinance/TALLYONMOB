[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Installer,
    [Parameter(Mandatory)][string]$Version,
    [string]$SignerSha256 = $env:SYNCORA_PUBLISHER_SHA256
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows Authenticode validation required' }
$file = Get-Item -LiteralPath $Installer
if ($Version -notmatch '^\d+\.\d+\.\d+(\.\d+)?$' -or
    $file.Name -cne "SyncoraConnector-Setup-$Version.exe" -or
    $file.VersionInfo.ProductVersion.Trim() -cne $Version) {
    throw 'Unexpected installer name or product version'
}
$signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
if ($signature.Status -ne 'Valid' -or $signature.SignatureType -ne 'Authenticode') {
    throw "Installer signature rejected ($($signature.Status))"
}
$cert = $signature.SignerCertificate
if (!$cert -or $cert.Subject -eq $cert.Issuer -or !$signature.TimeStamperCertificate) {
    throw 'A trusted, timestamped publisher signature is required'
}
if ($SignerSha256 -notmatch '^[a-fA-F0-9]{64}$' -or
    $cert.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) -ne $SignerSha256) {
    throw 'Certificate does not match the approved publisher fingerprint'
}
Write-Output "Approved Windows installer signature for $Version"
