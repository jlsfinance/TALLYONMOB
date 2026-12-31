$ErrorActionPreference = 'Stop'
$cli = Join-Path $PSScriptRoot 'cloudflared.exe'
if ((Get-FileHash $cli).Hash -ne '6957105ACAF646BD45A85F651057BDE93738A7124DC41D6324F8ABFE530A7264') { throw 'Cloudflare client signature mismatch.' }
Start-Process -FilePath (Join-Path $PSScriptRoot 'SyncoraOracleConnector.exe') -WorkingDirectory $PSScriptRoot -ArgumentList '/installation@1'
