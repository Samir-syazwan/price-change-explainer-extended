# Builds the Windows installer on this computer (DEVELOPING.md, "Build the installer").
#   powershell -ExecutionPolicy Bypass -File installer\build.ps1 -Version 1.0.0
# Needs: Node.js 24 (its node.exe is copied into the installer) and Inno Setup 6.
# GitHub Actions runs this same script in .github/workflows/release.yml on a v* tag.
param([string]$Version = "1.0.0", [switch]$SkipInstall)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not $SkipInstall) {
  npm ci
  if ($LASTEXITCODE) { throw "npm ci failed" }
}
npm run build
if ($LASTEXITCODE) { throw "nuxt build failed" }

# Stage the install folder exactly as it will be on the user's computer.
$stage = "build\installer"
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force "$stage\node", "$stage\app" | Out-Null
Copy-Item (Get-Command node).Source "$stage\node\node.exe"
Copy-Item -Recurse ".output\*" "$stage\app"
Copy-Item "installer\launcher.mjs" "$stage\launcher.mjs"
Copy-Item -Recurse "prompts" "$stage\prompts"
Copy-Item -Recurse "sample_data" "$stage\sample_data"

# Nothing secret may be in it.
$leak = Get-ChildItem -Recurse -File $stage | Where-Object { $_.Name -eq ".env" -or $_.Extension -in ".sqlite", ".db" }
if ($leak) { throw "found files that must not ship: $($leak.FullName -join ', ')" }
$keys = Get-ChildItem -Recurse -File $stage -Include *.mjs, *.js, *.json, *.md, *.txt | Select-String -Pattern "sk-[A-Za-z0-9_-]{20,}" -List
if ($keys) { throw "found something that looks like an API key in: $($keys.Path -join ', ')" }

# Smoke test: the staged program must answer on /api/health, with an empty data folder and no key.
$saved = $env:APPDATA
$env:APPDATA = (New-Item -ItemType Directory -Force "build\smoke-appdata").FullName
$p = Start-Process "$stage\node\node.exe" -ArgumentList "$stage\launcher.mjs", "--no-browser" -PassThru -NoNewWindow
$ok = $false
foreach ($i in 1..30) {
  Start-Sleep -Seconds 2
  try { $r = Invoke-WebRequest http://127.0.0.1:3210/api/health -UseBasicParsing; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}
}
Stop-Process -Id $p.Id -Force
$env:APPDATA = $saved
if (-not $ok) { throw "the staged program did not answer on 127.0.0.1:3210" }

$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (-not (Test-Path $iscc)) { $iscc = "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" }
& $iscc "/DAppVersion=$Version" installer\PriceChangeExplainerExtended.iss
if ($LASTEXITCODE) { throw "Inno Setup failed" }
Write-Host "Done: dist\PriceChangeExplainerExtended-Setup-$Version.exe"
