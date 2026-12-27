<#
.SYNOPSIS
  Standalone Setup & Offline Bundle Script for ocr-service

.DESCRIPTION
  Sets up ocr-service independently of VIDE:
  - Verifies Python 3.10-3.12 and creates .venv
  - Installs base dependencies (requirements.txt) and optional Nuqta local Transformers
    dependencies (requirements-nuqta.txt, auto-selecting CUDA wheels if NVIDIA GPU is present)
  - Supports 100% air-gapped installation from a local .\wheels directory
  - Supports -ExportWheels to download all wheels into .\wheels for offline server deployment
  - Pre-caches selected OCR models into .\models so runtime requires zero internet access
#>
param(
  [switch]$CheckOnly,
  [switch]$WithNuqta,
  [switch]$WithPaddle,
  [switch]$ExportWheels,
  [string]$WheelsDir = ""
)

$ErrorActionPreference = 'Continue'
$ServiceRoot = $PSScriptRoot
Set-Location $ServiceRoot

function Write-Step {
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
Write-Host "  Standalone Modular OCR Service - Setup" -ForegroundColor Cyan
Write-Host "  Directory: $ServiceRoot" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. .env bootstrap
$envFile = Join-Path $ServiceRoot '.env'
$envExample = Join-Path $ServiceRoot '.env.example'
if (Test-Path $envFile) {
  Write-Step 'OK' '.env Config' '.env exists'
} else {
  Write-Step 'MISSING' '.env Config' '.env not found'
  if (-not $CheckOnly -and (Test-Path $envExample)) {
    Copy-Item $envExample $envFile
    Write-Step 'INFO' '.env Config' 'Created .env from .env.example'
  }
}

$activeProvider = 'paddle'
$fallbackProvider = ''
if (Test-Path $envFile) {
  $rawEnv = Get-Content $envFile -Raw
  if ($rawEnv -match '(?m)^OCR_DEFAULT_PROVIDER[ \t]*=[ \t]*([^\r\n#]+)') {
    $activeProvider = $Matches[1].Trim().ToLower()
  }
  if ($rawEnv -match '(?m)^OCR_FALLBACK_PROVIDER[ \t]*=[ \t]*([^\r\n#]+)') {
    $fallbackProvider = $Matches[1].Trim().ToLower()
  }
}

$needPaddle = $WithPaddle -or $activeProvider -eq 'paddle' -or $fallbackProvider -eq 'paddle' -or (-not $WithNuqta -and $activeProvider -ne 'nuqta')
$needNuqta = $WithNuqta -or $activeProvider -eq 'nuqta' -or $fallbackProvider -eq 'nuqta'

# 2. Detect NVIDIA GPU
$hasNvidiaGpu = $false
try {
  $gpus = Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue
  if ($gpus | Where-Object { $_.Name -match 'NVIDIA' }) { $hasNvidiaGpu = $true }
} catch {}
if (-not $hasNvidiaGpu -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
  $hasNvidiaGpu = $true
}
Write-Step 'INFO' 'Hardware' $(if ($hasNvidiaGpu) { 'NVIDIA GPU detected (CUDA enabled)' } else { 'CPU mode (no NVIDIA GPU detected)' })

# 3. Python 3.10-3.12 check
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $pyCmd -and -not $CheckOnly) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    Write-Host "  -> Installing Python 3.12 via winget..." -ForegroundColor Yellow
    & winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    $pyCmd = Get-Command python -ErrorAction SilentlyContinue
  }
}
if ($pyCmd) {
  $pyVer = (& python --version 2>&1).ToString().Trim()
  Write-Step 'OK' 'Python' $pyVer
} else {
  Write-Step 'MISSING' 'Python' 'Python 3.10-3.12 not found in PATH'
}

# 4. Virtual environment
$venvPython = Join-Path $ServiceRoot '.venv\Scripts\python.exe'
$venvOk = Test-Path $venvPython
if ($venvOk) {
  Write-Step 'OK' 'Virtualenv' '.venv exists'
} else {
  Write-Step 'MISSING' 'Virtualenv' '.venv not found'
  if (-not $CheckOnly -and $pyCmd) {
    Write-Host "  -> Creating .venv..." -ForegroundColor Yellow
    & python -m venv .venv
    $venvOk = Test-Path $venvPython
  }
}

# Detect local offline wheels directory if present
if (-not $WheelsDir) {
  $defaultWheels = Join-Path $ServiceRoot 'wheels'
  if (Test-Path $defaultWheels) { $WheelsDir = $defaultWheels }
}
$useOfflineWheels = [bool]($WheelsDir -and (Test-Path $WheelsDir))
if ($useOfflineWheels) {
  Write-Step 'INFO' 'Offline Wheels' "Using local wheelhouse: $WheelsDir"
}

# 5. Export wheels mode (run on an internet-connected machine to prepare air-gapped bundle)
if ($ExportWheels -and $venvOk) {
  $exportDir = if ($WheelsDir) { $WheelsDir } else { Join-Path $ServiceRoot 'wheels' }
  New-Item -ItemType Directory -Path $exportDir -Force | Out-Null
  Write-Host "  -> Downloading base wheels into $exportDir..." -ForegroundColor Yellow
  & $venvPython -m pip download -r requirements.txt -d $exportDir
  if ($needNuqta) {
    Write-Host "  -> Downloading Nuqta wheels into $exportDir..." -ForegroundColor Yellow
    if ($hasNvidiaGpu) {
      & $venvPython -m pip download torch torchvision --index-url https://download.pytorch.org/whl/cu126 -d $exportDir
      & $venvPython -m pip download "transformers>=5.2.0" "accelerate>=1.0.0" -d $exportDir
    } else {
      & $venvPython -m pip download -r requirements-nuqta.txt -d $exportDir
    }
  }
  Write-Step 'OK' 'Export Wheels' "Saved offline wheels to $exportDir"
}

# 6. Install base dependencies
$baseOk = $false
if ($venvOk) {
  & $venvPython -c "import importlib.util; (importlib.util.find_spec('torch') and __import__('torch')); import fastapi, uvicorn, PIL, httpx, paddle, paddleocr" 2>$null
  if ($LASTEXITCODE -eq 0) {
    $baseOk = $true
    Write-Step 'OK' 'Base Packages' 'fastapi, uvicorn, pillow, httpx, paddleocr importable'
  } else {
    Write-Step 'MISSING' 'Base Packages' 'Missing packages from requirements.txt'
    if (-not $CheckOnly) {
      if ($useOfflineWheels) {
        & $venvPython -m pip install --no-index --find-links $WheelsDir -r requirements.txt
      } else {
        & $venvPython -m pip install --upgrade pip
        & $venvPython -m pip install -r requirements.txt
      }
      if ($LASTEXITCODE -eq 0) { $baseOk = $true }
    }
  }
}

# 7. Install Nuqta local Transformers dependencies (if enabled/requested)
$nuqtaPkgOk = $false
if ($venvOk -and $needNuqta) {
  & $venvPython -c "import torch, torchvision, transformers, accelerate" 2>$null
  if ($LASTEXITCODE -eq 0) {
    $nuqtaPkgOk = $true
    Write-Step 'OK' 'Nuqta Packages' 'torch, torchvision, transformers, accelerate importable'
  } else {
    Write-Step 'MISSING' 'Nuqta Packages' 'Missing packages from requirements-nuqta.txt'
    if (-not $CheckOnly) {
      if ($useOfflineWheels) {
        & $venvPython -m pip install --no-index --find-links $WheelsDir -r requirements-nuqta.txt
      } else {
        if ($hasNvidiaGpu) {
          Write-Host "  -> Installing CUDA PyTorch (cu126) + transformers + accelerate..." -ForegroundColor Yellow
          & $venvPython -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu126
          if ($LASTEXITCODE -eq 0) {
            & $venvPython -m pip install "transformers>=5.2.0" "accelerate>=1.0.0"
          }
        } else {
          & $venvPython -m pip install -r requirements-nuqta.txt
        }
      }
      if ($LASTEXITCODE -eq 0) { $nuqtaPkgOk = $true }
    }
  }
}

# 8. Pre-cache offline models inside .\models
if ($venvOk -and $needPaddle) {
  $arDir = Join-Path $ServiceRoot 'models\official_models\arabic_PP-OCRv5_mobile_rec'
  $enDir = Join-Path $ServiceRoot 'models\official_models\PP-OCRv6_medium_rec'
  if ((Test-Path $arDir) -and (Test-Path $enDir)) {
    Write-Step 'OK' 'Paddle Models' 'Cached in .\models\official_models'
  } else {
    Write-Step 'MISSING' 'Paddle Models' 'Not cached in .\models\official_models'
    if (-not $CheckOnly -and $baseOk) {
      Write-Host "  -> Pre-caching PaddleOCR models into .\models..." -ForegroundColor Yellow
      & $venvPython -c "import main as m; m.get_engine('ar'); m.get_engine('en'); print('Paddle models cached.')"
    }
  }
}

if ($venvOk -and $needNuqta) {
  $nuqtaCache = Join-Path $ServiceRoot 'models\nuqta'
  $hasWeights = (Test-Path $nuqtaCache) -and ((Get-ChildItem -Path $nuqtaCache -Filter '*.safetensors' -Recurse -ErrorAction SilentlyContinue | Measure-Object).Count -gt 0)
  if ($hasWeights) {
    Write-Step 'OK' 'Nuqta Weights' 'Cached locally in .\models\nuqta'
  } else {
    Write-Step 'MISSING' 'Nuqta Weights' 'Not yet cached in .\models\nuqta'
    if (-not $CheckOnly -and $nuqtaPkgOk) {
      Write-Host "  -> Pre-caching Nuqta-Arabic-OCR 0.8B into .\models\nuqta (requires internet once)..." -ForegroundColor Yellow
      $prevOffline = $env:OCR_OFFLINE_ONLY
      $prevHf = $env:HF_HUB_OFFLINE
      $prevTf = $env:TRANSFORMERS_OFFLINE
      $env:OCR_OFFLINE_ONLY = 'false'
      $env:HF_HUB_OFFLINE = '0'
      $env:TRANSFORMERS_OFFLINE = '0'
      try {
        & $venvPython -c "from app.main import app; app.state.registry.get('nuqta').warmup('ar'); print('Nuqta weights cached.')"
      } finally {
        $env:OCR_OFFLINE_ONLY = $prevOffline
        $env:HF_HUB_OFFLINE = $prevHf
        $env:TRANSFORMERS_OFFLINE = $prevTf
      }
    }
  }
}

Write-Host ""
Write-Host "Setup check finished. Run start-ocr.bat to start the 100% offline OCR service." -ForegroundColor Cyan
Write-Host ""
