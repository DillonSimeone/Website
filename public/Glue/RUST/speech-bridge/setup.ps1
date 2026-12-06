<#
.SYNOPSIS
    Automated 1-click offline installer for Speech Bridge (portable CUDA runtimes + neural models).
.DESCRIPTION
    Downloads and extracts all portable GPU runtimes and neural speech models into local
    runtime/, models/, and piper/ folders. Resumable via curl.exe -C - and skips files already present.
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$Tmp = Join-Path $env:TEMP "speech_bridge_setup"
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null

function Get-ResumableFile {
    param([string]$Url, [string]$Dest, [string]$Label, [int]$MinBytes = 4096)
    if ((Test-Path $Dest) -and ((Get-Item $Dest).Length -gt $MinBytes)) {
        Write-Host "  [SKIP] $Label (already present)" -ForegroundColor DarkGray
        return
    }
    $dir = Split-Path -Parent $Dest
    if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Write-Host "  [GET ] $Label" -ForegroundColor Cyan
    & curl.exe -L -C - --retry 8 --retry-all-errors --fail -o "$Dest" "$Url"
    if ($LASTEXITCODE -ne 0) {
        throw "Download failed for $Label ($Url)"
    }
}

Write-Host "`n[1/7] Downloading Portable CUDA Speech Runtime (sherpa-onnx + NVIDIA CUDA 12 / cuDNN 9 DLLs)..." -ForegroundColor Green
$SherpaLib = Join-Path $Root "runtime\sherpa-cuda\lib"
New-Item -ItemType Directory -Force -Path $SherpaLib | Out-Null

if (-not (Test-Path (Join-Path $SherpaLib "sherpa-onnx-c-api.dll"))) {
    Write-Host "  [GET ] Latest sherpa-onnx CUDA 12 / cuDNN 9 Windows runtime..." -ForegroundColor Cyan
    $sRels = Invoke-RestMethod "https://api.github.com/repos/k2-fsa/sherpa-onnx/releases?per_page=15"
    $sAsset = $null
    foreach ($r in $sRels) {
        $hit = $r.assets | Where-Object { $_.name -like "*cuda-12*cudnn-9*win-x64*cuda*.tar.bz2" } | Select-Object -First 1
        if ($hit) {
            $sAsset = $hit
            Write-Host "  [INFO] Selected sherpa-onnx release $($r.tag_name) ($($hit.name))" -ForegroundColor DarkGray
            break
        }
    }
    if (-not $sAsset) {
        throw "Could not find a sherpa-onnx CUDA 12 / cuDNN 9 win-x64 release asset on GitHub."
    }
    $sherpaTar = Join-Path $Tmp "sherpa-onnx-cuda.tar.bz2"
    Get-ResumableFile $sAsset.browser_download_url $sherpaTar "sherpa-onnx CUDA 12 / cuDNN 9 runtime"
    $extractDir = Join-Path $Tmp "sherpa_extract"
    if (Test-Path $extractDir) { Remove-Item -Recurse -Force $extractDir }
    New-Item -ItemType Directory -Force -Path $extractDir | Out-Null
    & tar -xf $sherpaTar -C $extractDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to extract $sherpaTar"
    }
    Get-ChildItem -Path $extractDir -Recurse -Filter "*.dll" | Copy-Item -Destination $SherpaLib -Force
    if (-not (Test-Path (Join-Path $SherpaLib "sherpa-onnx-c-api.dll"))) {
        throw "sherpa-onnx-c-api.dll not found after extracting $($sAsset.name)"
    }
} else {
    Write-Host "  [SKIP] sherpa-onnx-c-api.dll (already present)" -ForegroundColor DarkGray
}

# Portable NVIDIA CUDA 12 / cuDNN 9 DLLs (extracted from official PyPI win_amd64 wheels, no CUDA Toolkit install needed)
$CudaWheels = @(
    @{ Name = "cudart"; Pkg = "nvidia-cuda-runtime-cu12"; Check = "cudart64_12.dll" },
    @{ Name = "cublas"; Pkg = "nvidia-cublas-cu12";       Check = "cublas64_12.dll" },
    @{ Name = "cufft";  Pkg = "nvidia-cufft-cu12";        Check = "cufft64_11.dll" },
    @{ Name = "cudnn";  Pkg = "nvidia-cudnn-cu12";        Check = "cudnn64_9.dll" },
    @{ Name = "nvrtc";  Pkg = "nvidia-cuda-nvrtc-cu12";   Check = "nvrtc64_120_0.dll" }
)
foreach ($w in $CudaWheels) {
    if (Test-Path (Join-Path $SherpaLib $w.Check)) {
        Write-Host "  [SKIP] NVIDIA $($w.Name) DLLs (already present)" -ForegroundColor DarkGray
        continue
    }
    Write-Host "  [GET ] NVIDIA $($w.Name) portable DLLs from PyPI..." -ForegroundColor Cyan
    $meta = Invoke-RestMethod "https://pypi.org/pypi/$($w.Pkg)/json"
    $whl = $meta.urls | Where-Object { $_.filename -like "*win_amd64.whl" } | Select-Object -First 1
    if (-not $whl -and $meta.releases) {
        $sortedReleases = $meta.releases.PSObject.Properties | Sort-Object -Descending -Property {
            $parts = @($_.Name -split '[^0-9]+' | Where-Object { $_ -ne '' } | ForEach-Object { [int]$_ })
            while ($parts.Count -lt 4) { $parts += 0 }
            "{0:D6}.{1:D6}.{2:D6}.{3:D6}" -f $parts[0], $parts[1], $parts[2], $parts[3]
        }
        foreach ($relProp in $sortedReleases) {
            $hit = $relProp.Value | Where-Object { $_.filename -like "*win_amd64.whl" -and -not $_.yanked } | Select-Object -First 1
            if ($hit) {
                $whl = $hit
                Write-Host "  [INFO] Using PyPI $($w.Pkg) $($relProp.Name) (latest Windows wheel)" -ForegroundColor DarkGray
                break
            }
        }
    }
    if (-not $whl) {
        throw "Could not find a win_amd64 wheel on PyPI for $($w.Pkg)."
    }
    $whlPath = Join-Path $Tmp "$($w.Name).zip"
    Get-ResumableFile $whl.url $whlPath "PyPI $($w.Pkg)"
    $whlDir = Join-Path $Tmp "whl_$($w.Name)"
    if (Test-Path $whlDir) { Remove-Item -Recurse -Force $whlDir }
    Expand-Archive -Path $whlPath -DestinationPath $whlDir -Force
    Get-ChildItem -Path $whlDir -Recurse -Filter "*.dll" | Copy-Item -Destination $SherpaLib -Force
    if (-not (Test-Path (Join-Path $SherpaLib $w.Check))) {
        throw "Expected DLL $($w.Check) not found after extracting $($whl.filename)"
    }
}

Write-Host "`n[2/7] Downloading NVIDIA Parakeet TDT 0.6B v2 FP16 (Primary GPU Speech Model)..." -ForegroundColor Green
$ParakeetBase = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-fp16/resolve/main"
Get-ResumableFile "$ParakeetBase/encoder.fp16.onnx" (Join-Path $Root "models\parakeet\encoder.fp16.onnx") "Parakeet Encoder FP16 (~1.18 GB)"
Get-ResumableFile "$ParakeetBase/decoder.fp16.onnx" (Join-Path $Root "models\parakeet\decoder.fp16.onnx") "Parakeet Decoder FP16 (~14 MB)"
Get-ResumableFile "$ParakeetBase/joiner.fp16.onnx"  (Join-Path $Root "models\parakeet\joiner.fp16.onnx")  "Parakeet Joiner FP16 (~3.5 MB)"
Get-ResumableFile "$ParakeetBase/tokens.txt"        (Join-Path $Root "models\parakeet\tokens.txt")        "Parakeet tokens.txt"

Write-Host "`n[3/7] Downloading Neural VAD, Denoisers (GTCRN, DPDFNet8, VoxLock) & Speaker ID (WeSpeaker)..." -ForegroundColor Green
Get-ResumableFile `
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad_v5.onnx" `
    (Join-Path $Root "models\vad\silero_vad_v5.onnx") "Silero VAD v5 (2.2 MB)"
Get-ResumableFile `
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/gtcrn_simple.onnx" `
    (Join-Path $Root "models\denoise\gtcrn_simple.onnx") "GTCRN Denoiser (0.5 MB)"
Get-ResumableFile `
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet8.onnx" `
    (Join-Path $Root "models\denoise\dpdfnet8.onnx") "DPDFNet8 Denoiser (14 MB)"
Get-ResumableFile `
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_CAM++.onnx" `
    (Join-Path $Root "models\speaker\wespeaker_en_voxceleb_CAM++.onnx") "WeSpeaker CAM++ Speaker ID (28 MB)"

Write-Host "`n[4/7] Downloading Local LLM Phonetic Polisher (Qwen2.5-1.5B Q4_K_M + llama.cpp CUDA)..." -ForegroundColor Green
Get-ResumableFile `
    "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf" `
    (Join-Path $Root "models\llm\qwen2.5-1.5b-instruct-q4_k_m.gguf") "Qwen2.5-1.5B-Instruct Q4_K_M (~1.06 GB)"

$LlamaDir = Join-Path $Root "runtime\llama-cuda"
if (-not (Test-Path (Join-Path $LlamaDir "llama-server.exe"))) {
    Write-Host "  [GET ] Latest llama.cpp CUDA 12.4 Windows binary..." -ForegroundColor Cyan
    $lRels = Invoke-RestMethod "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15"
    $asset = $null
    foreach ($r in $lRels) {
        $hit = $r.assets | Where-Object { $_.name -like "llama-*-bin-win-cuda-12.4-x64.zip" } | Select-Object -First 1
        if ($hit) {
            $asset = $hit
            Write-Host "  [INFO] Selected llama.cpp release $($r.tag_name) ($($hit.name))" -ForegroundColor DarkGray
            break
        }
    }
    if (-not $asset) {
        throw "Could not find a llama.cpp CUDA 12.4 win-x64 release asset on GitHub."
    }
    $lzip = Join-Path $Tmp "llama-cuda.zip"
    Get-ResumableFile $asset.browser_download_url $lzip "llama.cpp CUDA 12.4"
    New-Item -ItemType Directory -Force -Path $LlamaDir | Out-Null
    Expand-Archive -Path $lzip -DestinationPath $LlamaDir -Force
    if (-not (Test-Path (Join-Path $LlamaDir "llama-server.exe"))) {
        throw "llama-server.exe not found after extracting $($asset.name)"
    }
} else {
    Write-Host "  [SKIP] llama-server.exe (already present)" -ForegroundColor DarkGray
}

Write-Host "`n[5/7] Downloading Piper Neural TTS Engine & Offline Voices..." -ForegroundColor Green
$PiperDir = Join-Path $Root "piper"
$PiperExeA = Join-Path $PiperDir "piper\piper.exe"
$PiperExeB = Join-Path $PiperDir "piper.exe"
if (-not ((Test-Path $PiperExeA) -or (Test-Path $PiperExeB))) {
    Write-Host "  [GET ] Piper Windows x64 TTS runtime..." -ForegroundColor Cyan
    $pRel = Invoke-RestMethod "https://api.github.com/repos/rhasspy/piper/releases/latest"
    $pAsset = $pRel.assets | Where-Object { $_.name -like "*windows_amd64.zip" } | Select-Object -First 1
    if (-not $pAsset) {
        throw "Could not find piper_windows_amd64.zip in rhasspy/piper releases."
    }
    $pzip = Join-Path $Tmp "piper_windows_amd64.zip"
    Get-ResumableFile $pAsset.browser_download_url $pzip "Piper TTS ($($pRel.tag_name))"
    New-Item -ItemType Directory -Force -Path $PiperDir | Out-Null
    Expand-Archive -Path $pzip -DestinationPath $PiperDir -Force
    if (-not ((Test-Path $PiperExeA) -or (Test-Path $PiperExeB))) {
        throw "piper.exe not found after extracting $($pAsset.name)"
    }
} else {
    Write-Host "  [SKIP] piper.exe (already present)" -ForegroundColor DarkGray
}

$PiperVoicesDir = Join-Path $PiperDir "voices"
$PiperVoiceBase = "https://huggingface.co/rhasspy/piper-voices/resolve/main"
$PiperVoices = @(
    @{ Path = "en/en_US/lessac/medium/en_US-lessac-medium";   Label = "Piper Voice: Lessac (en-US)" },
    @{ Path = "en/en_US/ryan/medium/en_US-ryan-medium";       Label = "Piper Voice: Ryan (en-US)" },
    @{ Path = "en/en_US/amy/medium/en_US-amy-medium";         Label = "Piper Voice: Amy (en-US)" },
    @{ Path = "en/en_US/joe/medium/en_US-joe-medium";         Label = "Piper Voice: Joe (en-US)" },
    @{ Path = "en/en_US/bryce/medium/en_US-bryce-medium";     Label = "Piper Voice: Bryce (en-US)" },
    @{ Path = "en/en_US/kristin/medium/en_US-kristin-medium"; Label = "Piper Voice: Kristin (en-US)" },
    @{ Path = "en/en_GB/alan/medium/en_GB-alan-medium";       Label = "Piper Voice: Alan (en-GB)" },
    @{ Path = "en/en_GB/cori/medium/en_GB-cori-medium";       Label = "Piper Voice: Cori (en-GB)" }
)
foreach ($pv in $PiperVoices) {
    $stem = Split-Path -Leaf $pv.Path
    $jsonDest = Join-Path $PiperVoicesDir "$stem.onnx.json"
    Get-ResumableFile "$PiperVoiceBase/$($pv.Path).onnx" (Join-Path $PiperVoicesDir "$stem.onnx") "$($pv.Label) (.onnx)"
    Get-ResumableFile "$PiperVoiceBase/$($pv.Path).onnx.json" $jsonDest "$($pv.Label) (.json)" 256

    # piper.exe 2023.11.14-2 aborts if phoneme_id_map contains multi-codepoint keys (added in piper 1.5.0 configs).
    # Strip multi-codepoint keys (e.g. "aɪ", "aʊ", "ɔɪ", "eɪ", "oʊ") while preserving exact case-sensitive JSON keys.
    $rawJson = [System.IO.File]::ReadAllText($jsonDest, [System.Text.Encoding]::UTF8)
    $patched = [regex]::Replace(
        $rawJson,
        '(?s)("phoneme_id_map"\s*:\s*\{)(.*?)(\})',
        {
            param($m)
            $body = $m.Groups[2].Value
            # Remove entries whose JSON key string has 2+ non-escaped chars (or 2+ codepoints like diphthongs)
            $clean = [regex]::Replace($body, ',\s*"(?:[^"\\]|\\u[0-9a-fA-F]{4}|\\.){2,}"\s*:\s*\[\s*\d+\s*\]', '')
            $clean = [regex]::Replace($clean, '^\s*"(?:[^"\\]|\\u[0-9a-fA-F]{4}|\\.){2,}"\s*:\s*\[\s*\d+\s*\]\s*,?', '')
            return $m.Groups[1].Value + $clean + $m.Groups[3].Value
        }
    )
    if ($patched -ne $rawJson) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($jsonDest, $patched, $utf8NoBom)
        Write-Host "  [FIX ] Sanitized multi-codepoint phoneme keys in $stem.onnx.json for piper.exe" -ForegroundColor DarkGray
    }
}

Write-Host "`n[6/7] Setting up OpenVoice v2 Timbre Worker (for Cloned Voices)..." -ForegroundColor Green
$OpenVoiceCandidates = @(
    (Join-Path $Root "openvoice_worker"),
    (Join-Path (Split-Path -Parent $Root) "RustyVoiceCloner\openvoice_worker")
)
$OpenVoiceDir = $OpenVoiceCandidates | Where-Object { Test-Path (Join-Path $_ "worker.py") } | Select-Object -First 1
if ($OpenVoiceDir) {
    $OvPy = Join-Path $OpenVoiceDir ".venv\Scripts\python.exe"
    $OvCkpt = Join-Path $OpenVoiceDir "checkpoints_v2\converter\checkpoint.pth"
    if ((Test-Path $OvPy) -and (Test-Path $OvCkpt)) {
        Write-Host "  [SKIP] OpenVoice v2 timbre worker (already present in $OpenVoiceDir)" -ForegroundColor DarkGray
    } else {
        $OvSetup = Join-Path $OpenVoiceDir "Setup.ps1"
        if (-not (Test-Path $OvSetup)) {
            throw "Found openvoice_worker at $OpenVoiceDir but Setup.ps1 is missing."
        }
        Write-Host "  [RUN ] Running OpenVoice v2 worker setup ($OvSetup)..." -ForegroundColor Cyan
        & powershell -NoProfile -ExecutionPolicy Bypass -File $OvSetup
        if ($LASTEXITCODE -ne 0) {
            throw "OpenVoice v2 worker setup failed with exit code $LASTEXITCODE"
        }
        Set-Location $Root
        if (-not ((Test-Path $OvPy) -and (Test-Path $OvCkpt))) {
            throw "OpenVoice v2 setup finished, but .venv python or converter checkpoint is still missing."
        }
    }
} else {
    Write-Host "  [INFO] openvoice_worker not found next to speech-bridge; skipping timbre worker (optional)." -ForegroundColor DarkGray
}

Write-Host "`n[7/7] Verifying speech-bridge.exe & Creating Desktop Shortcut..." -ForegroundColor Green
$ExePath = Join-Path $Root "speech-bridge.exe"
if (-not (Test-Path $ExePath)) {
    if ((Test-Path (Join-Path $Root "Cargo.toml")) -and (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Host "  [BLD ] speech-bridge.exe not found; building release binary with cargo..." -ForegroundColor Cyan
        & cargo build --release
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build --release failed with exit code $LASTEXITCODE"
        }
        $BuiltGui = Join-Path $Root "target\release\speech-bridge.exe"
        if (-not (Test-Path $BuiltGui)) {
            throw "cargo build succeeded but target\release\speech-bridge.exe was not found."
        }
        Copy-Item -Path $BuiltGui -Destination $ExePath -Force
        $BuiltBench = Join-Path $Root "target\release\speech-bench.exe"
        if (Test-Path $BuiltBench) {
            Copy-Item -Path $BuiltBench -Destination (Join-Path $Root "speech-bench.exe") -Force
        }
        Write-Host "  [OK  ] Built speech-bridge.exe" -ForegroundColor Green
    } else {
        throw "speech-bridge.exe is missing and Cargo is not available to build from source. Extract SpeechBridge.zip or install Rust and run 'cargo build --release'."
    }
}

$Desktop = [Environment]::GetFolderPath("Desktop")
$ShortcutPath = Join-Path $Desktop "Speech Bridge.lnk"
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $ExePath
$Shortcut.WorkingDirectory = $Root
$Shortcut.Description = "Speech Bridge - Offline GPU Neural Speech-to-Text & Text-to-Speech"
$Shortcut.Save()
Write-Host "  [OK  ] Shortcut saved to Desktop\Speech Bridge.lnk" -ForegroundColor Green

Write-Host "`nAll offline components verified!" -ForegroundColor Green
