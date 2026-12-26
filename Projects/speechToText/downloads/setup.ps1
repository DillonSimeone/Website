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

$SherpaVersion = "v2.0.1"
$SherpaAssetName = "sherpa-onnx-v2.0.1-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda.tar.bz2"
$SherpaExpectedDllSize = 4294656
$SherpaUrl = "https://github.com/k2-fsa/sherpa-onnx/releases/download/$SherpaVersion/$SherpaAssetName"
$SherpaStamp = Join-Path $SherpaLib ".sherpa_version"
$SherpaDll = Join-Path $SherpaLib "sherpa-onnx-c-api.dll"

$NeedSherpa = $true
if (Test-Path $SherpaDll) {
    $curSize = (Get-Item $SherpaDll).Length
    $curStamp = if (Test-Path $SherpaStamp) { (Get-Content $SherpaStamp -Raw).Trim() } else { "" }
    if ($curStamp -eq $SherpaVersion -or $curSize -eq $SherpaExpectedDllSize) {
        $NeedSherpa = $false
        if ($curStamp -ne $SherpaVersion) {
            Set-Content -Path $SherpaStamp -Value $SherpaVersion -NoNewline
        }
        Write-Host "  [SKIP] sherpa-onnx-c-api.dll $SherpaVersion (verified)" -ForegroundColor DarkGray
    } else {
        Write-Host "  [WARN] Found wrong/mismatched sherpa-onnx-c-api.dll ($curSize bytes, stamp='$curStamp'). Replacing with pinned $SherpaVersion..." -ForegroundColor Yellow
    }
}

if ($NeedSherpa) {
    if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) {
        throw "Windows tar.exe was not found on PATH (required to extract $SherpaAssetName)."
    }
    Write-Host "  [INFO] Pinned sherpa-onnx release $SherpaVersion ($SherpaAssetName)" -ForegroundColor DarkGray
    $sherpaTar = Join-Path $Tmp "sherpa-onnx-cuda.tar.bz2"
    Get-ResumableFile $SherpaUrl $sherpaTar "sherpa-onnx $SherpaVersion CUDA 12 / cuDNN 9 runtime" 1000000
    $extractDir = Join-Path $Tmp "sherpa_extract"
    if (Test-Path $extractDir) { Remove-Item -Recurse -Force $extractDir }
    New-Item -ItemType Directory -Force -Path $extractDir | Out-Null
    & tar -xf $sherpaTar -C $extractDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to extract $sherpaTar"
    }
    Get-ChildItem -Path $extractDir -Recurse -Filter "*.dll" | Copy-Item -Destination $SherpaLib -Force
    if (-not (Test-Path $SherpaDll)) {
        throw "sherpa-onnx-c-api.dll not found after extracting $SherpaAssetName"
    }
    Set-Content -Path $SherpaStamp -Value $SherpaVersion -NoNewline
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

Write-Host "`n[2/7] Downloading NVIDIA Parakeet TDT 0.6B v2 (Primary GPU Speech Model)..." -ForegroundColor Green
$GpuNames = @()
try {
    $GpuNames += @(Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
} catch {}
if (-not $GpuNames -or ($GpuNames -join " ") -notmatch "NVIDIA") {
    $nvsmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($nvsmi) {
        try {
            $GpuNames += @(& nvidia-smi --query-gpu=name --format=csv,noheader 2>$null)
        } catch {}
    }
}
$HasNvidia = [bool]($GpuNames | Where-Object { $_ -match "NVIDIA" })
$IsRtx40 = [bool]($GpuNames | Where-Object { $_ -match "RTX\s*40\d{2}" })
if (-not $HasNvidia) {
    Write-Host "  [WARN] No NVIDIA GPU detected. Speech Bridge will run in CPU fallback mode." -ForegroundColor Yellow
    Write-Host "         Run speech-bench.exe after setup to confirm speed and best settings for your CPU." -ForegroundColor DarkYellow
}
$ParakeetDir = Join-Path $Root "models\parakeet"
if ($IsRtx40) {
    $MatchedGpu = ($GpuNames | Where-Object { $_ -match "RTX\s*40\d{2}" } | Select-Object -First 1).Trim()
    Write-Host "  [INFO] Detected RTX 40-series GPU ($MatchedGpu) - selecting INT8 model to avoid CUDA FP16 blank-output bug." -ForegroundColor Yellow
    foreach ($fp in @("encoder.fp16.onnx", "decoder.fp16.onnx", "joiner.fp16.onnx")) {
        $fpPath = Join-Path $ParakeetDir $fp
        if (Test-Path $fpPath) {
            $bakPath = "$fpPath.bak"
            if (Test-Path $bakPath) { Remove-Item -Force $bakPath }
            Rename-Item -Path $fpPath -NewName "$fp.bak" -Force
            Write-Host "  [FIX ] Disabled $fp -> $fp.bak so INT8 is used automatically." -ForegroundColor Yellow
        }
    }
    $ParakeetBase = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/main"
    Get-ResumableFile "$ParakeetBase/encoder.int8.onnx" (Join-Path $ParakeetDir "encoder.int8.onnx") "Parakeet Encoder INT8 (~652 MB)" 400000000
    Get-ResumableFile "$ParakeetBase/decoder.int8.onnx" (Join-Path $ParakeetDir "decoder.int8.onnx") "Parakeet Decoder INT8 (~7.3 MB)" 1000000
    Get-ResumableFile "$ParakeetBase/joiner.int8.onnx"  (Join-Path $ParakeetDir "joiner.int8.onnx")  "Parakeet Joiner INT8 (~1.7 MB)" 500000
    Get-ResumableFile "$ParakeetBase/tokens.txt"        (Join-Path $ParakeetDir "tokens.txt")        "Parakeet tokens.txt" 1000
} else {
    Write-Host "  [INFO] Selecting FP16 model (recommended for non-40-series GPUs / CPU fallback)." -ForegroundColor DarkGray
    $ParakeetBase = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-fp16/resolve/main"
    Get-ResumableFile "$ParakeetBase/encoder.fp16.onnx" (Join-Path $ParakeetDir "encoder.fp16.onnx") "Parakeet Encoder FP16 (~1.18 GB)" 900000000
    Get-ResumableFile "$ParakeetBase/decoder.fp16.onnx" (Join-Path $ParakeetDir "decoder.fp16.onnx") "Parakeet Decoder FP16 (~14 MB)" 5000000
    Get-ResumableFile "$ParakeetBase/joiner.fp16.onnx"  (Join-Path $ParakeetDir "joiner.fp16.onnx")  "Parakeet Joiner FP16 (~3.5 MB)" 1000000
    Get-ResumableFile "$ParakeetBase/tokens.txt"        (Join-Path $ParakeetDir "tokens.txt")        "Parakeet tokens.txt" 1000
}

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
    (Join-Path $Root "models\llm\qwen2.5-1.5b-instruct-q4_k_m.gguf") "Qwen2.5-1.5B-Instruct Q4_K_M (~1.06 GB)" 900000000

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
$BenchExePath = Join-Path $Root "speech-bench.exe"
if (-not (Test-Path $ExePath) -or -not (Test-Path $BenchExePath)) {
    if (Test-Path (Join-Path $Root "Cargo.toml")) {
        $CargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
        if ((Test-Path (Join-Path $CargoBin "cargo.exe")) -and ($env:PATH -notlike "*$CargoBin*")) {
            $env:PATH = "$CargoBin;$env:PATH"
        }
        if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
            Write-Host ""
            Write-Host "========================================================================" -ForegroundColor Yellow
            Write-Host "  RUST TOOLCHAIN REQUIRED TO BUILD FROM SOURCE" -ForegroundColor Yellow
            Write-Host "========================================================================" -ForegroundColor Yellow
            Write-Host "  Prebuilt speech-bridge.exe / speech-bench.exe are missing, so Setup" -ForegroundColor Yellow
            Write-Host "  needs Rust (cargo/rustc) to compile them from Cargo.toml." -ForegroundColor Yellow
            Write-Host "  (If you downloaded SpeechBridge.zip, extract all files first instead.)" -ForegroundColor DarkYellow
            Write-Host "========================================================================" -ForegroundColor Yellow
            $ans = Read-Host "Install Rust automatically via PowerShell (rustup)? [Y/n]"
            if ($ans -eq "" -or $ans -match "^[Yy]") {
                $rustupUrl = "https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe"
                $rustupExe = Join-Path $Tmp "rustup-init.exe"
                Get-ResumableFile $rustupUrl $rustupExe "Rustup installer (official)" 1000000
                & $rustupExe -y --default-toolchain stable
                if ($LASTEXITCODE -ne 0) {
                    throw "rustup-init.exe failed with exit code $LASTEXITCODE"
                }
                if (Test-Path (Join-Path $CargoBin "cargo.exe")) {
                    $env:PATH = "$CargoBin;$env:PATH"
                }
            } else {
                throw "Rust is required to build missing executables from source. Install Rust from https://rustup.rs or extract SpeechBridge.zip."
            }
        }
        Write-Host "  [BLD ] Building release binaries with cargo..." -ForegroundColor Cyan
        & cargo build --release
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build --release failed with exit code $LASTEXITCODE. If a linker is missing, install Visual Studio Build Tools (C++ workload) or the x86_64-pc-windows-gnu toolchain."
        }
        $BuiltGui = Join-Path $Root "target\release\speech-bridge.exe"
        if (-not (Test-Path $BuiltGui)) {
            throw "cargo build succeeded but target\release\speech-bridge.exe was not found."
        }
        Copy-Item -Path $BuiltGui -Destination $ExePath -Force
        $BuiltBench = Join-Path $Root "target\release\speech-bench.exe"
        if (Test-Path $BuiltBench) {
            Copy-Item -Path $BuiltBench -Destination $BenchExePath -Force
        }
        Write-Host "  [OK  ] Built speech-bridge.exe and speech-bench.exe" -ForegroundColor Green
    } else {
        throw "speech-bridge.exe is missing and Cargo.toml is not present. Extract SpeechBridge.zip cleanly and re-run Setup.bat."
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
Write-Host "TIP: Run speech-bench.exe anytime to test CUDA vs CPU, denoisers, mic distances, and speaker" -ForegroundColor Cyan
Write-Host "     thresholds for your system. It generates benchmark_report.html and speech-bridge-best.bat." -ForegroundColor Cyan
