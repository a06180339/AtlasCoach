$ErrorActionPreference='Stop'
$separate=Join-Path $env:LOCALAPPDATA 'AtlasCoach\Codex'
New-Item -ItemType Directory -Force $separate|Out-Null
$previous=$env:CODEX_HOME
try {
 $env:CODEX_HOME=$separate
 codex login
 if($LASTEXITCODE){throw 'Login failed'}
 Set-Content -LiteralPath (Join-Path $separate 'atlas-ready') -Value '1'
}finally{$env:CODEX_HOME=$previous}
