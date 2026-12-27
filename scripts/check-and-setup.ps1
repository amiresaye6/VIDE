<#
.SYNOPSIS
  VIDE v1 - Windows Server Prerequisite Checker & Offline Setup Script

.DESCRIPTION
  Verifies OS, Node.js (>= 22.5.0 for built-in node:sqlite), npm dependencies,
  Python 3.12 + PaddleOCR virtual environment, cached offline OCR models,
  .env configuration, ArchiveRoot accessibility, and Windows Firewall port 3000.

.PARAMETER CheckOnly
  Report what is installed and what is missing without modifying anything.

.PARAMETER ConfigureFirewall
  Create the Windows Defender Firewall inbound TCP rule (requires Administrator).
#>
param(
  [switch]$CheckOnly,
  [switch]$ConfigureFirewall
)

$ErrorActionPreference = 'Continue'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $RepoRoot

function Write-Status {
  param([string]$Level, [string]$Label, [string]$Detail)
  switch ($Level) {
    'OK'      { Write-Host "  [OK]      $Label - $Detail" -ForegroundColor Green }
    'WARN'    { Write-Host "  [WARN]    $Label - $Detail" -ForegroundColor Yellow }
    'MISSING' { Write-Host "  [MISSING] $Label - $Detail" -ForegroundColor Red }
    default   { Write-Host "  [INFO]    $Label - $Detail" -ForegroundColor Cyan }
  }
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  VIDE v1 - Environment Check & LAN Production Setup" -ForegroundColor Cyan
Write-Host "  Project Root: $RepoRoot" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. OS & Architecture
$osInfo = Get-CimInstance Win32_OperatingSystem
$is64 = [Environment]::Is64BitOperatingSystem
if ($is64) {
  Write-Status 'OK' 'Operating System' "$($osInfo.Caption) ($($osInfo.Version), x64)"
} else {
  Write-Status 'MISSING' 'Operating System' "$($osInfo.Caption) - 64-bit Windows is required for PaddlePaddle & Sharp."
}

# 2. Node.js (>= 22.5.0 required for node:sqlite)
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeOk = $false
if ($nodeCmd) {
  $nodeVerRaw = (& node -v).Trim()
  $nodeVerStr = $nodeVerRaw.TrimStart('v')
  try {
    $nodeVer = [Version]$nodeVerStr
    if ($nodeVer -ge [Version]'22.5.0') {
      $nodeOk = $true
      Write-Status 'OK' 'Node.js' "$nodeVerRaw (supports built-in node:sqlite)"
    } else {
      Write-Status 'MISSING' 'Node.js' "$nodeVerRaw found, but >= v22.5.0 (recommended v24 LTS x64) is required."
    }
  } catch {
    Write-Status 'WARN' 'Node.js' "Detected $nodeVerRaw"
  }
} else {
  Write-Status 'MISSING' 'Node.js' 'Not found in PATH (requires >= v22.5.0, recommended v24 LTS x64).'
}

if (-not $nodeOk -and -not $CheckOnly) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    Write-Host "  -> Installing Node.js LTS via winget..." -ForegroundColor Yellow
    & winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  } else {
    Write-Host "  -> winget not found. Install Node.js v24 LTS x64 manually, then re-run this script." -ForegroundColor Red
  }
}

# 3. Node dependencies & React offline build
$rootModsOk = Test-Path (Join-Path $RepoRoot 'node_modules')
$clientModsOk = Test-Path (Join-Path $RepoRoot 'client\node_modules')
$clientDistOk = Test-Path (Join-Path $RepoRoot 'client\dist\index.html')

if ($rootModsOk) {
  Write-Status 'OK' 'Server node_modules' 'Installed'
} else {
  Write-Status 'MISSING' 'Server node_modules' 'Not installed'
  if (-not $CheckOnly -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "  -> Running npm install..." -ForegroundColor Yellow
    & npm install
  }
}

if ($clientModsOk) {
  Write-Status 'OK' 'Client node_modules' 'Installed'
} else {
  Write-Status 'MISSING' 'Client node_modules' 'Not installed'
  if (-not $CheckOnly -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "  -> Running npm --prefix client install..." -ForegroundColor Yellow
    & npm --prefix client install
  }
}

if ($clientDistOk) {
  Write-Status 'OK' 'Offline React Build' 'client\dist\index.html present'
} else {
  Write-Status 'MISSING' 'Offline React Build' 'client\dist\index.html not built'
  if (-not $CheckOnly -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "  -> Running npm run build..." -ForegroundColor Yellow
    & npm run build
  }
}

# 4. Python 3.12 (recommended for PaddlePaddle / PaddleOCR)
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
$pyOk = $false
if ($pyCmd) {
  $pyVerRaw = (& python --version 2>&1).ToString().Trim()
  if ($pyVerRaw -match 'Python\s+(\d+)\.(\d+)') {
    $maj = [int]$Matches[1]
    $min = [int]$Matches[2]
    if ($maj -eq 3 -and $min -ge 10 -and $min -le 12) {
      $pyOk = $true
      Write-Status 'OK' 'Python' "$pyVerRaw"
    } else {
      Write-Status 'WARN' 'Python' "$pyVerRaw found (Python 3.12 x64 is recommended for PaddlePaddle wheels)."
    }
  }
} else {
  Write-Status 'MISSING' 'Python' 'Not found in PATH (Python 3.12 x64 recommended).'
}

if (-not $pyOk -and -not $pyCmd -and -not $CheckOnly) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    Write-Host "  -> Installing Python 3.12 via winget..." -ForegroundColor Yellow
    & winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
  }
}

# 5. PaddleOCR Virtual Environment & Packages
$venvPython = Join-Path $RepoRoot 'ocr-service\.venv\Scripts\python.exe'
$venvOk = Test-Path $venvPython
if ($venvOk) {
  Write-Status 'OK' 'OCR Python venv' 'ocr-service\.venv exists'
} else {
  Write-Status 'MISSING' 'OCR Python venv' 'ocr-service\.venv not found'
  if (-not $CheckOnly -and $pyCmd) {
    Write-Host "  -> Creating ocr-service\.venv..." -ForegroundColor Yellow
    & python -m venv ocr-service\.venv
    $venvOk = Test-Path $venvPython
  }
}

$wheelsDir = Join-Path $RepoRoot 'ocr-service\wheels'
$hasWheels = Test-Path $wheelsDir

$ocrPackagesOk = $false
if ($venvOk) {
  & $venvPython -c "import importlib.util; (importlib.util.find_spec('torch') and __import__('torch')); import fastapi, uvicorn, PIL, httpx, paddle, paddleocr" 2>$null
  if ($LASTEXITCODE -eq 0) {
    $ocrPackagesOk = $true
    Write-Status 'OK' 'PaddleOCR Packages' 'fastapi, uvicorn, pillow, httpx, paddlepaddle, paddleocr importable'
  } else {
    Write-Status 'MISSING' 'PaddleOCR Packages' 'Missing Python OCR packages in ocr-service\.venv'
    if (-not $CheckOnly) {
      Write-Host "  -> Installing ocr-service\requirements.txt..." -ForegroundColor Yellow
      if ($hasWheels) {
        & $venvPython -m pip install --no-index --find-links $wheelsDir -r ocr-service\requirements.txt
      } else {
        & $venvPython -m pip install --upgrade pip
        & $venvPython -m pip install -r ocr-service\requirements.txt
      }
      if ($LASTEXITCODE -eq 0) { $ocrPackagesOk = $true }
    }
  }
}

# 6. Pre-cached Offline PaddleOCR Models (ar + en)
$modelsOfficialDir = Join-Path $RepoRoot 'ocr-service\models\official_models'
$arModelOk = Test-Path (Join-Path $modelsOfficialDir 'arabic_PP-OCRv5_mobile_rec')
$enModelOk = Test-Path (Join-Path $modelsOfficialDir 'PP-OCRv6_medium_rec')

if ($arModelOk -and $enModelOk) {
  Write-Status 'OK' 'Offline OCR Models' 'Arabic & English PaddleOCR models cached in ocr-service\models'
} else {
  Write-Status 'MISSING' 'Offline OCR Models' 'Arabic and/or English models not yet cached in ocr-service\models'
  if (-not $CheckOnly -and $ocrPackagesOk) {
    Write-Host "  -> Pre-caching Arabic + English PaddleOCR models (requires internet once)..." -ForegroundColor Yellow
    & $venvPython -c "import sys; sys.path.insert(0, 'ocr-service'); import main as m; m.get_engine('ar'); m.get_engine('en'); print('Models cached.')"
  }
}

# 6b. Nuqta-Arabic-OCR 0.8B (if Nuqta is selected in .env or ocr-service\.env)
$ocrEnvFile = Join-Path $RepoRoot 'ocr-service\.env'
$ocrEnvExample = Join-Path $RepoRoot 'ocr-service\.env.example'
if (-not (Test-Path $ocrEnvFile) -and -not $CheckOnly -and (Test-Path $ocrEnvExample)) {
  Copy-Item $ocrEnvExample $ocrEnvFile
  Write-Status 'INFO' 'ocr-service\.env' 'Created ocr-service\.env from .env.example'
}

$nuqtaEnabled = $false
$nuqtaBaseUrl = ''
foreach ($cfgPath in @((Join-Path $RepoRoot '.env'), $ocrEnvFile)) {
  if (Test-Path $cfgPath) {
    $rawCfg = Get-Content $cfgPath -Raw
    if ($rawCfg -match '(?m)^(OCR_PROVIDER|OCR_DEFAULT_PROVIDER|OCR_FALLBACK_PROVIDER)[ \t]*=[ \t]*nuqta\b') {
      $nuqtaEnabled = $true
    }
    if ($rawCfg -match '(?m)^OCR_NUQTA_BASE_URL[ \t]*=[ \t]*([^\r\n#]+)') {
      $nuqtaBaseUrl = $Matches[1].Trim()
    }
  }
}

if ($nuqtaEnabled) {
  if ($nuqtaBaseUrl) {
    Write-Status 'OK' 'Nuqta Mode' "HTTP endpoint ($nuqtaBaseUrl)"
  } else {
    $hasNvidiaGpu = $false
    try {
      $gpus = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue
      if ($gpus | Where-Object { $_.Name -match 'NVIDIA' }) { $hasNvidiaGpu = $true }
    } catch {}
    if (-not $hasNvidiaGpu -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) { $hasNvidiaGpu = $true }

    $nuqtaPackagesOk = $false
    if ($venvOk) {
      & $venvPython -c "import torch, torchvision, transformers, accelerate" 2>$null
      if ($LASTEXITCODE -eq 0) {
        $nuqtaPackagesOk = $true
        Write-Status 'OK' 'Nuqta Packages' 'torch, torchvision, transformers, accelerate importable'
      } else {
        Write-Status 'MISSING' 'Nuqta Packages' 'torch / torchvision / transformers / accelerate not installed in ocr-service\.venv'
        if (-not $CheckOnly) {
          Write-Host "  -> Installing Nuqta packages into ocr-service\.venv..." -ForegroundColor Yellow
          if ($hasWheels) {
            & $venvPython -m pip install --no-index --find-links $wheelsDir -r ocr-service\requirements-nuqta.txt
          } elseif ($hasNvidiaGpu) {
            & $venvPython -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126
            if ($LASTEXITCODE -eq 0) {
              & $venvPython -m pip install "transformers>=5.2.0" "accelerate>=1.0.0"
            }
          } else {
            & $venvPython -m pip install -r ocr-service\requirements-nuqta.txt
          }
          if ($LASTEXITCODE -eq 0) { $nuqtaPackagesOk = $true }
        }
      }
    }

    $nuqtaCacheDir = Join-Path $RepoRoot 'ocr-service\models\nuqta'
    $nuqtaCached = (Test-Path $nuqtaCacheDir) -and (
      (Get-ChildItem -Path $nuqtaCacheDir -Filter '*.safetensors' -Recurse -ErrorAction SilentlyContinue | Measure-Object).Count -gt 0
    )
    if ($nuqtaCached) {
      Write-Status 'OK' 'Nuqta Weights' 'Cached locally in ocr-service\models\nuqta'
    } else {
      Write-Status 'MISSING' 'Nuqta Weights' 'SalahALHaismawi/Nuqta-Arabic-OCR-0.8B not yet cached in ocr-service\models\nuqta'
      if (-not $CheckOnly -and $nuqtaPackagesOk) {
        Write-Host "  -> Pre-caching Nuqta-Arabic-OCR 0.8B into ocr-service\models\nuqta (requires internet once)..." -ForegroundColor Yellow
        $prevOffline = $env:OCR_OFFLINE_ONLY
        $prevHf = $env:HF_HUB_OFFLINE
        $prevTf = $env:TRANSFORMERS_OFFLINE
        $env:OCR_OFFLINE_ONLY = 'false'
        $env:HF_HUB_OFFLINE = '0'
        $env:TRANSFORMERS_OFFLINE = '0'
        try {
          & $venvPython -c "import sys; sys.path.insert(0, 'ocr-service'); from app.main import app; app.state.registry.get('nuqta').warmup('ar'); print('Nuqta cached.')"
        } finally {
          $env:OCR_OFFLINE_ONLY = $prevOffline
          $env:HF_HUB_OFFLINE = $prevHf
          $env:TRANSFORMERS_OFFLINE = $prevTf
        }
      }
    }
  }
}

# 7. .env Configuration & Archive Root
$envFile = Join-Path $RepoRoot '.env'
$envExample = Join-Path $RepoRoot '.env.example'
if (Test-Path $envFile) {
  Write-Status 'OK' '.env Config' '.env exists'
} else {
  Write-Status 'MISSING' '.env Config' '.env not found'
  if (-not $CheckOnly -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Status 'INFO' '.env Config' 'Created .env from .env.example (edit ARCHIVE_ROOT before production use)'
  }
}

$port = 3000
$archiveRoot = '.\sample_archive'
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    if ($_ -match '^\s*PORT\s*=\s*(\d+)') { $port = [int]$Matches[1] }
    if ($_ -match '^\s*ARCHIVE_ROOT\s*=\s*(.+)$') { $archiveRoot = $Matches[1].Trim() }
  }
}

$resolvedArchive = if ([System.IO.Path]::IsPathRooted($archiveRoot)) {
  $archiveRoot
} else {
  [System.IO.Path]::GetFullPath((Join-Path $RepoRoot $archiveRoot))
}

if (Test-Path -LiteralPath $resolvedArchive -PathType Container) {
  Write-Status 'OK' 'ARCHIVE_ROOT' "$resolvedArchive (accessible)"
} else {
  Write-Status 'WARN' 'ARCHIVE_ROOT' "$resolvedArchive not found or inaccessible. Update .env or use the UI folder selector."
}

# 8. Windows Firewall Inbound TCP Rule
$fwRuleName = "VIDE LAN Web App (TCP $port)"
$fwRule = Get-NetFirewallRule -DisplayName $fwRuleName -ErrorAction SilentlyContinue
if ($fwRule) {
  Write-Status 'OK' 'Windows Firewall' "Inbound rule '$fwRuleName' exists"
} else {
  Write-Status 'WARN' 'Windows Firewall' "Inbound TCP port $port rule not found (needed for other LAN PCs)"
  if ($ConfigureFirewall -and -not $CheckOnly) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isAdmin) {
      New-NetFirewallRule -DisplayName $fwRuleName -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private,Domain | Out-Null
      Write-Status 'OK' 'Windows Firewall' "Created inbound rule '$fwRuleName'"
    } else {
      Write-Status 'WARN' 'Windows Firewall' 'Run PowerShell as Administrator with -ConfigureFirewall to add the rule.'
    }
  }
}

# 9. Print LAN URLs
Write-Host ""
Write-Host "LAN Access URLs (for operator browsers):" -ForegroundColor Cyan
$lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' }
if ($lanIps) {
  foreach ($ip in $lanIps) {
    Write-Host "  http://$($ip.IPAddress):$port" -ForegroundColor White
  }
} else {
  Write-Host "  http://localhost:$port" -ForegroundColor White
}
Write-Host ""
