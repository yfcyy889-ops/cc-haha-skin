# Downloads the pinned Bun that try-cc-haha.cmd runs scripts/try-cc-haha.mjs with.
# ASCII only: Windows PowerShell 5.1 reads script files without a BOM as the
# system code page.
param([Parameter(Mandatory = $true)][string]$Dest)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}

$version = '1.4.3'
$name = 'bun-windows-x64-baseline'
# From https://github.com/oven-sh/bun/releases/download/bun-v1.4.3/SHASUMS256.txt
$expected = 'd7a7d3eb216614544aab0cde2d8d9f2e4e87839bf5a30a1cd11d077f02d84e0c'
$sources = @(
  "https://github.com/oven-sh/bun/releases/download/bun-v$version/$name.zip",
  "https://registry.npmmirror.com/-/binary/bun/bun-v$version/$name.zip"
)

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('cc-haha-try-bun-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp "$name.zip"
  $ok = $false
  foreach ($url in $sources) {
    try {
      Write-Host "  $url"
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
      if ($actual -eq $expected) { $ok = $true; break }
      Write-Host "  The download does not match the published checksum; trying the next source."
    } catch {
      Write-Host "  Failed: $($_.Exception.Message)"
    }
  }
  if (-not $ok) {
    Write-Host ''
    Write-Host 'Could not download Bun. Check the network or proxy, then double-click try-cc-haha.cmd again.'
    exit 1
  }
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Force -Path $Dest | Out-Null
  Move-Item -LiteralPath (Join-Path (Join-Path $tmp $name) 'bun.exe') -Destination (Join-Path $Dest 'bun.exe') -Force
  $got = (& (Join-Path $Dest 'bun.exe') --version).Trim()
  if ($got -ne $version) {
    Write-Host "Unexpected Bun version: $got"
    exit 1
  }
  Write-Host "  Bun $got is ready."
  exit 0
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
