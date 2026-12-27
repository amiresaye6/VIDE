$ErrorActionPreference = 'SilentlyContinue'

$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='python.exe'" |
  Where-Object {
    $_.CommandLine -and (
      $_.CommandLine -match 'VIDE.*ocr-service' -or
      $_.CommandLine -match 'server[/\\]index\.js' -or
      $_.CommandLine -match 'uvicorn\s+app\.main:app'
    )
  }

if (-not $procs) {
  Write-Host '  No running VIDE / OCR processes found.' -ForegroundColor Yellow
} else {
  foreach ($p in $procs) {
    Write-Host ("  Stopping PID {0} ({1})" -f $p.ProcessId, $p.Name) -ForegroundColor Cyan
    Stop-Process -Id $p.ProcessId -Force
  }
  Write-Host '  VIDE and OCR processes stopped.' -ForegroundColor Green
}
