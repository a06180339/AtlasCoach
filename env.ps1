$atlasToolchain = Join-Path $PSScriptRoot 'toolchain'
$env:CARGO_HOME = Join-Path $atlasToolchain 'cargo'
$env:RUSTUP_HOME = Join-Path $atlasToolchain 'rustup'

$atlasRustBin = Join-Path $env:RUSTUP_HOME 'toolchains/stable-x86_64-pc-windows-gnu/bin'
$atlasCargoBin = Join-Path $env:CARGO_HOME 'bin'
$atlasMingwBin = 'C:\msys64\ucrt64\bin'
$atlasToolPaths = @($atlasMingwBin, $atlasRustBin, $atlasCargoBin)
$atlasPath = $env:PATH -split ';' | Where-Object { $_ -notin $atlasToolPaths }
$env:PATH = ($atlasToolPaths + $atlasPath) -join ';'

