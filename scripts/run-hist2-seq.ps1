$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot\..
New-Item -ItemType Directory -Force -Path data | Out-Null
Write-Output ("SEQ START " + (Get-Date -Format o))
for ($i = 0; $i -le 11; $i++) {
  $log = "data/_hist2_b$i.log"
  Write-Output ("=== BATCH $i START " + (Get-Date -Format o) + " ===")
  & node scripts/collect-sharehub-history2.mjs --batch-size=55 --batch-index=$i --delay=250 > $log 2>&1
  Write-Output ("=== BATCH $i EXIT $LASTEXITCODE " + (Get-Date -Format o) + " ===")
  Get-Content $log -Tail 3
}
Write-Output ("SEQ DONE " + (Get-Date -Format o))
