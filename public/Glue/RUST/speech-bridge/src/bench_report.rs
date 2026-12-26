//! Standalone offline HTML benchmark report generator, WeSpeaker cosine-threshold sweep,
//! system diagnostics collector, and `speech-bridge-best.bat` launcher writer.

use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::bench::{simulate_mic_distance, BenchResult, MicDistance, SpeechFixture};
use crate::sherpa_ffi::WeSpeakerTracker;
use crate::stream_decoder::{VadModel, CHUNK_SAMPLES};
use crate::win_util::{resolve_asset_path, AUDIO_SAMPLE_RATE};

#[derive(Clone, Debug)]
pub struct SpeakerSweepRow {
    pub threshold: f32,
    pub single_detected: usize,
    pub single_expected: usize,
    pub single_turns: usize,
    pub group_detected: usize,
    pub group_expected: usize,
    pub group_turns: usize,
    pub score: f32,
}

#[derive(Clone, Debug)]
pub struct ComboSummary {
    pub engine: String,
    pub provider: String,
    pub denoise: String,
    pub trials: usize,
    pub blank_count: usize,
    pub avg_wer: f32,
    pub clean_wer: Option<f32>,
    pub noisy_wer: Option<f32>,
    pub far_wer: Option<f32>,
    pub avg_first_ms: f32,
    pub avg_lock_ms: f32,
    pub avg_flicker: f32,
    pub avg_infer_ms: f32,
    pub avg_rtf: f32,
    pub composite_score: f32,
}

#[derive(Clone, Debug, Default)]
pub struct SystemInfo {
    pub timestamp: String,
    pub suite: String,
    pub os_info: String,
    pub cpu_info: String,
    pub ram_info: String,
    pub gpus: Vec<String>,
    pub dll_info: Vec<(String, String)>,
    pub parakeet_files: Vec<(String, String)>,
    pub components: Vec<(String, String)>,
    pub piper_voices: Vec<String>,
    pub input_devices: Vec<String>,
    pub output_devices: Vec<String>,
    pub warnings: Vec<String>,
}

/// Runs a fast WeSpeaker cosine-threshold sweep across single-speaker (near+mid+far)
/// and multi-speaker group fixtures by extracting embeddings once per VAD-segmented turn.
pub fn run_speaker_sweep(
    tracker: &mut WeSpeakerTracker,
    vad: &mut dyn VadModel,
    fixtures: &[SpeechFixture],
) -> Vec<SpeakerSweepRow> {
    let thresholds: [f32; 5] = [0.40, 0.50, 0.60, 0.70, 0.82];

    let mut single_embs: Vec<Vec<f32>> = Vec::new();
    let mut group_embs: Vec<Vec<f32>> = Vec::new();
    let mut group_expected = 0usize;

    for fx in fixtures {
        if fx.expected_speakers <= 1 {
            // Evaluate the single speaker across near, mid, and far distances to test false splits.
            for dist in [MicDistance::Near, MicDistance::Mid, MicDistance::Far] {
                let pcm = simulate_mic_distance(&fx.samples_16k, dist);
                for seg in segment_by_vad(vad, &pcm) {
                    if let Some(emb) = tracker.extract_embedding(&seg) {
                        single_embs.push(emb);
                    }
                }
            }
        } else {
            group_expected = group_expected.max(fx.expected_speakers);
            for seg in segment_by_vad(vad, &fx.samples_16k) {
                if let Some(emb) = tracker.extract_embedding(&seg) {
                    group_embs.push(emb);
                }
            }
        }
    }

    let single_expected = if single_embs.is_empty() { 0 } else { 1 };
    let mut rows = Vec::with_capacity(thresholds.len());

    for &t in &thresholds {
        let single_det = if single_embs.is_empty() {
            0
        } else {
            cluster_count(&single_embs, t, 12)
        };
        let group_det = if group_embs.is_empty() {
            0
        } else {
            cluster_count(&group_embs, t, 12)
        };
        let single_err = single_det.abs_diff(single_expected) as f32;
        let group_err = if group_expected > 0 {
            group_det.abs_diff(group_expected) as f32
        } else {
            0.0
        };
        // Weight false splits on a single voice higher since that is the most disruptive UX bug.
        let score = single_err * 2.0 + group_err;
        rows.push(SpeakerSweepRow {
            threshold: t,
            single_detected: single_det,
            single_expected,
            single_turns: single_embs.len(),
            group_detected: group_det,
            group_expected,
            group_turns: group_embs.len(),
            score,
        });
    }
    rows
}

fn segment_by_vad(vad: &mut dyn VadModel, samples_16k: &[f32]) -> Vec<Vec<f32>> {
    vad.reset();
    let mut segs: Vec<Vec<f32>> = Vec::new();
    let mut cur: Vec<f32> = Vec::new();
    let mut in_speech = false;
    let mut silence_chunks = 0usize;
    let min_samples = (AUDIO_SAMPLE_RATE as usize * 45) / 100; // 450 ms

    for chunk in samples_16k.chunks_exact(CHUNK_SAMPLES) {
        let voice = vad.is_speech(chunk);
        if voice {
            in_speech = true;
            silence_chunks = 0;
            cur.extend_from_slice(chunk);
        } else if in_speech {
            silence_chunks += 1;
            cur.extend_from_slice(chunk);
            if silence_chunks >= 12 {
                if cur.len() >= min_samples {
                    segs.push(std::mem::take(&mut cur));
                } else {
                    cur.clear();
                }
                in_speech = false;
                silence_chunks = 0;
            }
        }
    }
    if cur.len() >= min_samples {
        segs.push(cur);
    }
    // If VAD produced only 0-1 chunks on a short clip, fall back to the full clip.
    if segs.is_empty() && samples_16k.len() >= min_samples {
        segs.push(samples_16k.to_vec());
    }
    segs
}

fn cluster_count(embs: &[Vec<f32>], threshold: f32, max_speakers: usize) -> usize {
    let mut centroids: Vec<(Vec<f32>, u32)> = Vec::new();
    for emb in embs {
        let mut best_idx: Option<usize> = None;
        let mut best_sim = -1.0f32;
        for (i, (c, _)) in centroids.iter().enumerate() {
            let sim: f32 = c.iter().zip(emb.iter()).map(|(&a, &b)| a * b).sum();
            if sim > best_sim {
                best_sim = sim;
                best_idx = Some(i);
            }
        }
        if let Some(idx) = best_idx {
            if best_sim >= threshold {
                let (c, count) = &mut centroids[idx];
                let alpha = (1.0 / (*count as f32 + 1.0)).max(0.15);
                for (dst, &src) in c.iter_mut().zip(emb.iter()) {
                    *dst = *dst * (1.0 - alpha) + src * alpha;
                }
                let norm = c.iter().map(|&x| x * x).sum::<f32>().sqrt();
                if norm > 1e-8 {
                    let inv = 1.0 / norm;
                    for x in c.iter_mut() {
                        *x *= inv;
                    }
                }
                *count = count.saturating_add(1);
                continue;
            }
            if centroids.len() >= max_speakers {
                continue;
            }
        }
        centroids.push((emb.clone(), 1));
    }
    centroids.len()
}

pub fn pick_best_threshold(rows: &[SpeakerSweepRow]) -> Option<&SpeakerSweepRow> {
    rows.iter().min_by(|a, b| {
        a.score
            .total_cmp(&b.score)
            .then_with(|| a.threshold.total_cmp(&b.threshold))
    })
}

pub fn summarize_combos(results: &[BenchResult]) -> Vec<ComboSummary> {
    let mut keys: Vec<(String, String, String)> = Vec::new();
    for r in results {
        let k = (r.engine.clone(), r.provider.clone(), r.denoise_label.clone());
        if !keys.contains(&k) {
            keys.push(k);
        }
    }

    let mut out = Vec::with_capacity(keys.len());
    for (eng, prov, dns) in keys {
        let group: Vec<&BenchResult> = results
            .iter()
            .filter(|r| r.engine == eng && r.provider == prov && r.denoise_label == dns)
            .collect();
        let n = group.len().max(1) as f32;
        let blank_count = group.iter().filter(|r| r.hypothesis.trim().is_empty()).count();
        let avg_wer = group.iter().map(|r| r.wer_pct).sum::<f32>() / n;
        let avg_first_ms = group.iter().map(|r| r.first_text_ms).sum::<f32>() / n;
        let avg_lock_ms = group.iter().map(|r| r.word_lock_ms).sum::<f32>() / n;
        let avg_flicker = group.iter().map(|r| r.flicker_pct).sum::<f32>() / n;
        let avg_infer_ms = group.iter().map(|r| r.avg_infer_ms).sum::<f32>() / n;
        let avg_rtf = group.iter().map(|r| r.rtf).sum::<f32>() / n;

        let mean_where = |pred: &dyn Fn(&BenchResult) -> bool| -> Option<f32> {
            let mut sum = 0.0f32;
            let mut cnt = 0usize;
            for r in &group {
                if pred(r) {
                    sum += r.wer_pct;
                    cnt += 1;
                }
            }
            if cnt == 0 {
                None
            } else {
                Some(sum / cnt as f32)
            }
        };

        let clean_wer = mean_where(&|r| r.snr_label == "clean");
        let noisy_wer = mean_where(&|r| r.snr_label != "clean");
        let far_wer = mean_where(&|r| r.distance_label == "far");

        // Ranking score: lower is better (accuracy weighted heaviest, plus latency & blank penalty).
        let blank_penalty = (blank_count as f32 / n) * 200.0;
        let composite_score = avg_wer + (avg_infer_ms / 120.0) + (avg_flicker * 0.15) + blank_penalty;

        out.push(ComboSummary {
            engine: eng,
            provider: prov,
            denoise: dns,
            trials: group.len(),
            blank_count,
            avg_wer,
            clean_wer,
            noisy_wer,
            far_wer,
            avg_first_ms,
            avg_lock_ms,
            avg_flicker,
            avg_infer_ms,
            avg_rtf,
            composite_score,
        });
    }

    let max_trials = out.iter().map(|c| c.trials).max().unwrap_or(0);
    // Keep full-matrix combos ahead of short diagnostic CPU probes when ranking the winner,
    // unless the full-matrix combo produced blank output.
    out.sort_by(|a, b| {
        let a_full = a.trials == max_trials && a.blank_count == 0;
        let b_full = b.trials == max_trials && b.blank_count == 0;
        b_full
            .cmp(&a_full)
            .then_with(|| a.composite_score.total_cmp(&b.composite_score))
    });
    out
}

pub fn collect_system_info(
    suite: &str,
    components: Vec<(String, String)>,
    mut warnings: Vec<String>,
) -> SystemInfo {
    let mut info = SystemInfo {
        timestamp: run_ps(
            "Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz'",
        )
        .unwrap_or_else(|| "unknown".to_string()),
        suite: suite.to_string(),
        os_info: run_ps(
            "$os = Get-CimInstance Win32_OperatingSystem; \"$($os.Caption) ($($os.Version), Build $($os.BuildNumber))\"",
        )
        .unwrap_or_else(|| std::env::consts::OS.to_string()),
        cpu_info: run_ps(
            "$c = Get-CimInstance Win32_Processor | Select-Object -First 1; \"$($c.Name.Trim()) ($($c.NumberOfCores)C/$($c.NumberOfLogicalProcessors)T)\"",
        )
        .unwrap_or_else(|| {
            format!(
                "{} logical threads",
                std::thread::available_parallelism()
                    .map(|n| n.get())
                    .unwrap_or(1)
            )
        }),
        ram_info: run_ps(
            "$cs = Get-CimInstance Win32_ComputerSystem; '{0:N1} GB' -f ($cs.TotalPhysicalMemory / 1GB)",
        )
        .unwrap_or_else(|| "unknown".to_string()),
        gpus: Vec::new(),
        dll_info: Vec::new(),
        parakeet_files: Vec::new(),
        components,
        piper_voices: Vec::new(),
        input_devices: crate::meter::list_input_devices(),
        output_devices: crate::tts::list_output_devices(),
        warnings: Vec::new(),
    };

    if let Some(gpu_text) = run_ps(
        "Get-CimInstance Win32_VideoController | ForEach-Object { $name = $_.Name; $drv = $_.DriverVersion; $vram = $null; try { $reg = Get-ItemProperty 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Where-Object { $_.DriverDesc -eq $name -and $_.'HardwareInformation.qwMemorySize' } | Select-Object -First 1; if ($reg) { $vram = '{0:N1} GB' -f ([double]$reg.'HardwareInformation.qwMemorySize' / 1GB) } } catch {}; if (-not $vram -and $_.AdapterRAM -and $_.AdapterRAM -lt 4293918720) { $vram = '{0:N1} GB' -f ($_.AdapterRAM / 1GB) }; if (-not $vram) { $vram = 'unknown' }; \"$name | Driver $drv | VRAM $vram\" }",
    ) {
        for line in gpu_text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            info.gpus.push(line.to_string());
        }
    }
    if let Some(nvsmi) = run_cmd(
        "nvidia-smi",
        &[
            "--query-gpu=name,driver_version,memory.total",
            "--format=csv,noheader",
        ],
    ) {
        for line in nvsmi.lines().map(str::trim).filter(|l| !l.is_empty()) {
            info.gpus.push(format!("nvidia-smi: {line}"));
        }
    }

    // DLL details (sherpa-onnx-c-api.dll, onnxruntime.dll, onnxruntime_providers_cuda.dll, cudart64_12.dll)
    if let Some(sherpa_dll) = crate::sherpa_ffi::find_sherpa_c_api_dll() {
        if let Some(lib_dir) = sherpa_dll.parent() {
            for dll_name in [
                "sherpa-onnx-c-api.dll",
                "onnxruntime.dll",
                "onnxruntime_providers_cuda.dll",
                "cudart64_12.dll",
                "cudnn64_9.dll",
            ] {
                let p = lib_dir.join(dll_name);
                if p.is_file() {
                    let meta = describe_file_with_ver(&p);
                    info.dll_info.push((dll_name.to_string(), meta));
                } else {
                    info.dll_info
                        .push((dll_name.to_string(), "missing".to_string()));
                }
            }
        }
    } else {
        warnings.push("sherpa-onnx-c-api.dll not found in runtime/sherpa-cuda/".to_string());
    }

    // Parakeet model files
    if let Some(pdir) = resolve_asset_path(&["models/parakeet"], true) {
        if let Ok(rd) = fs::read_dir(&pdir) {
            let mut entries: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
            entries.sort();
            for p in entries {
                if p.is_file() {
                    let name = p
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("?")
                        .to_string();
                    info.parakeet_files.push((name, describe_file_size(&p)));
                }
            }
        }
    } else {
        warnings.push("models/parakeet directory not found".to_string());
    }

    // Piper voices
    if let Some(vdir) = crate::tts::find_piper_voices_dir() {
        if let Ok(rd) = fs::read_dir(&vdir) {
            let mut names: Vec<String> = rd
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("onnx"))
                .filter_map(|p| p.file_stem().and_then(|s| s.to_str()).map(str::to_string))
                .collect();
            names.sort();
            info.piper_voices = names;
        }
    }

    info.warnings = warnings;
    info
}

fn describe_file_size(p: &Path) -> String {
    match fs::metadata(p) {
        Ok(m) => {
            let mb = m.len() as f64 / (1024.0 * 1024.0);
            if mb >= 1.0 {
                format!("{mb:.2} MB ({} bytes)", m.len())
            } else {
                format!("{} KB ({} bytes)", m.len() / 1024, m.len())
            }
        }
        Err(_) => "unreadable".to_string(),
    }
}

fn describe_file_with_ver(p: &Path) -> String {
    let size = describe_file_size(p);
    let ps_cmd = format!(
        "$f = Get-Item -LiteralPath '{}'; $v = $f.VersionInfo.FileVersion; $d = $f.LastWriteTime.ToString('yyyy-MM-dd'); if ($v) {{ \"v$v | modified $d\" }} else {{ \"modified $d\" }}",
        p.to_string_lossy().replace('\'', "''")
    );
    match run_ps(&ps_cmd) {
        Some(extra) if !extra.is_empty() => format!("{size} | {extra}"),
        _ => size,
    }
}

fn run_ps(script: &str) -> Option<String> {
    let out = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn run_cmd(bin: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(bin).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

pub fn write_best_launcher(
    path: &Path,
    best_combo: Option<&ComboSummary>,
    best_spk: Option<&SpeakerSweepRow>,
) -> Result<(), String> {
    let use_cpu = best_combo
        .map(|c| c.provider.eq_ignore_ascii_case("CPU"))
        .unwrap_or(false);
    let dns_tip = best_combo
        .map(|c| c.denoise.as_str())
        .unwrap_or("GTCRN");
    let eng_tip = best_combo
        .map(|c| format!("{} ({})", c.engine, c.provider))
        .unwrap_or_else(|| "Parakeet".to_string());
    let spk_thresh = best_spk.map(|s| s.threshold).unwrap_or(0.40);

    let mut bat = String::new();
    let _ = writeln!(bat, "@echo off");
    let _ = writeln!(bat, "setlocal");
    let _ = writeln!(bat, "title Speech Bridge (Best Benchmarked Settings)");
    if use_cpu {
        let _ = writeln!(bat, "set \"SPEECH_BRIDGE_CPU=1\"");
    }
    let _ = writeln!(bat, "set \"SPEECH_BRIDGE_SPEAKER_THRESHOLD={spk_thresh:.2}\"");
    let _ = writeln!(bat, "echo Launching speech-bridge.exe with benchmarked settings:");
    let _ = writeln!(bat, "echo   Winning engine   : {eng_tip}");
    let _ = writeln!(bat, "echo   Recommended DNS  : {dns_tip} (select in app UI if needed)");
    let _ = writeln!(bat, "echo   CPU forced       : {}", if use_cpu { "YES (SPEECH_BRIDGE_CPU=1)" } else { "NO (CUDA enabled)" });
    let _ = writeln!(bat, "echo   Speaker threshold: {spk_thresh:.2}");
    let _ = writeln!(bat, "start \"\" \"%~dp0speech-bridge.exe\"");

    fs::write(path, bat.replace('\n', "\r\n"))
        .map_err(|e| format!("Failed writing {}: {e}", path.display()))
}

fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

fn fmt_opt_pct(v: Option<f32>) -> String {
    match v {
        Some(x) => format!("{x:.1}%"),
        None => "-".to_string(),
    }
}

pub fn render_html_report(
    results: &[BenchResult],
    combos: &[ComboSummary],
    speaker_rows: &[SpeakerSweepRow],
    sys: &SystemInfo,
    best_launcher_name: &str,
) -> String {
    let winner = combos.first();
    let best_spk = pick_best_threshold(speaker_rows);
    let blank_gpu_trials: Vec<&BenchResult> = results
        .iter()
        .filter(|r| {
            r.provider.eq_ignore_ascii_case("CUDA") && r.hypothesis.trim().is_empty()
        })
        .collect();
    let mut cuda_only_blanks = 0usize;
    let mut shared_blanks = 0usize;
    for b in &blank_gpu_trials {
        let cpu_also_blank = results.iter().any(|r| {
            r.provider.eq_ignore_ascii_case("CPU")
                && r.denoise_label == b.denoise_label
                && r.fixture == b.fixture
                && r.noise == b.noise
                && r.snr_label == b.snr_label
                && r.distance_label == b.distance_label
                && r.hypothesis.trim().is_empty()
        });
        if cpu_also_blank {
            shared_blanks += 1;
        } else {
            cuda_only_blanks += 1;
        }
    }

    let mut all_warnings = sys.warnings.clone();
    if cuda_only_blanks > 0 {
        all_warnings.insert(
            0,
            format!(
                "{cuda_only_blanks} CUDA GPU trial(s) returned BLANK text while CPU did not! Check FP16/CUDA compatibility (e.g. RTX 40-series GPUs with Parakeet FP16 on CUDA). Try the INT8 model or set SPEECH_BRIDGE_CPU=1."
            ),
        );
    }
    if shared_blanks > 0 {
        all_warnings.push(format!(
            "{shared_blanks} extreme noise/distance trial(s) returned BLANK text on BOTH CUDA and CPU (aggressive denoiser suppression, not a GPU bug)."
        ));
    }

    let mut h = String::with_capacity(32_768);
    let _ = write!(
        h,
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Speech Bridge Benchmark Report</title>
<style>
  :root {{
    --bg: #080c12;
    --panel: #0f1621;
    --panel2: #141d2b;
    --border: #243247;
    --text: #e6edf6;
    --muted: #8fa3bd;
    --cyan: #38e8ff;
    --green: #38f29c;
    --amber: #ffb84d;
    --red: #ff5c72;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --sans: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  }}
  * {{ box-sizing: border-box; }}
  body {{ margin: 0; padding: 24px; background: var(--bg); color: var(--text); font-family: var(--sans); line-height: 1.45; }}
  .wrap {{ max-width: 1280px; margin: 0 auto; }}
  header {{ display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; border-bottom: 1px solid var(--border); padding-bottom: 14px; margin-bottom: 20px; gap: 10px; }}
  h1 {{ margin: 0; font-size: 1.55rem; letter-spacing: 0.02em; }}
  h1 span {{ color: var(--cyan); }}
  h2 {{ margin: 28px 0 10px; font-size: 1.1rem; font-family: var(--mono); color: var(--cyan); text-transform: uppercase; letter-spacing: 0.05em; }}
  .meta {{ color: var(--muted); font-family: var(--mono); font-size: 0.85rem; }}
  .card {{ background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; margin-bottom: 16px; }}
  .winner {{ border-color: var(--green); background: linear-gradient(135deg, #0d1f1b, #0f1621 60%); }}
  .warn {{ border-color: var(--red); background: #221117; color: #ffd4da; }}
  .warn ul {{ margin: 8px 0 0 18px; padding: 0; }}
  .kpi-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-top: 12px; }}
  .kpi {{ background: var(--panel2); border: 1px solid var(--border); border-radius: 8px; padding: 12px; }}
  .kpi .lbl {{ font-size: 0.72rem; color: var(--muted); font-family: var(--mono); text-transform: uppercase; }}
  .kpi .val {{ font-size: 1.25rem; font-weight: 700; margin-top: 4px; color: var(--green); font-family: var(--mono); }}
  .kpi .val.cyan {{ color: var(--cyan); }}
  .kpi .val.amber {{ color: var(--amber); }}
  pre.cmd {{ background: #06090e; border: 1px solid var(--border); border-radius: 6px; padding: 10px 12px; font-family: var(--mono); font-size: 0.82rem; overflow-x: auto; color: var(--cyan); margin: 12px 0 0; }}
  .table-wrap {{ overflow-x: auto; border: 1px solid var(--border); border-radius: 8px; background: var(--panel); }}
  .table-scroll {{ max-height: 75vh; overflow: auto; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 0.84rem; }}
  th, td {{ padding: 8px 10px; border-bottom: 1px solid #1a2535; text-align: left; vertical-align: middle; }}
  th {{ background: var(--panel2); color: var(--muted); font-family: var(--mono); font-size: 0.75rem; text-transform: uppercase; position: sticky; top: 0; z-index: 2; box-shadow: inset 0 -1px 0 var(--border); white-space: nowrap; }}
  td.num, th.num {{ text-align: right; font-family: var(--mono); white-space: nowrap; }}
  #trialsTbl td {{ white-space: nowrap; }}
  tr.best-row td {{ background: rgba(56, 242, 156, 0.08); }}
  tr.blank-row td {{ background: rgba(255, 92, 114, 0.12); }}
  .pill {{ display: inline-block; padding: 2px 7px; border-radius: 99px; font-family: var(--mono); font-size: 0.72rem; border: 1px solid var(--border); }}
  .pill.ok {{ color: var(--green); border-color: rgba(56,242,156,0.4); }}
  .pill.bad {{ color: var(--red); border-color: rgba(255,92,114,0.45); }}
  .pill.warn {{ color: var(--amber); border-color: rgba(255,184,77,0.45); }}
  .filters {{ display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; align-items: center; }}
  select, input[type="text"], label.chk {{ background: var(--panel2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 9px; font-family: var(--mono); font-size: 0.8rem; }}
  label.chk {{ display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }}
  .hyp {{ font-size: 0.78rem; color: var(--muted); max-width: 360px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: help; }}
  .sys-wrap {{ display: flex; justify-content: center; }}
  .sys-card {{ width: fit-content; min-width: min(100%, 560px); max-width: 100%; overflow-x: auto; text-align: left; }}
  .sys-card .sys-sec {{ margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }}
  .sys-card .sys-sec:first-child {{ margin-top: 0; padding-top: 0; border-top: none; }}
  .sys-card .sys-sec > strong {{ display: block; margin-bottom: 6px; color: var(--cyan); font-family: var(--mono); font-size: 0.84rem; text-transform: uppercase; letter-spacing: 0.04em; text-align: left; }}
  .kv {{ margin: 4px 0; font-size: 0.82rem; font-family: var(--mono); white-space: nowrap; text-align: left; font-weight: 400; color: var(--muted); }}
  .kv b {{ color: var(--text); font-weight: 700; }}
  .small-list {{ list-style: none; margin: 4px 0 0; padding: 0; font-family: var(--mono); font-size: 0.8rem; color: var(--muted); text-align: left; }}
  .small-list li {{ margin: 4px 0; white-space: nowrap; font-weight: 400; }}
  .small-list li b {{ color: var(--text); font-weight: 700; }}
  footer {{ margin-top: 28px; color: var(--muted); font-size: 0.78rem; font-family: var(--mono); text-align: center; }}
</style>
</head>
<body>
<div class="wrap">
<header>
  <h1>SPEECH_BRIDGE <span>::</span> BENCHMARK REPORT</h1>
  <div class="meta">Suite: {suite} &nbsp;|&nbsp; Trials: {trials} &nbsp;|&nbsp; Generated: {ts}</div>
</header>
"#,
        suite = esc(&sys.suite),
        trials = results.len(),
        ts = esc(&sys.timestamp),
    );

    if !all_warnings.is_empty() {
        h.push_str("<div class=\"card warn\"><strong>Diagnostic Warnings</strong><ul>");
        for w in &all_warnings {
            let _ = write!(h, "<li>{}</li>", esc(w));
        }
        h.push_str("</ul></div>");
    }

    // Winner card
    h.push_str("<div class=\"card winner\"><strong>Recommended Best Settings for This PC</strong>");
    if let Some(w) = winner {
        let spk_t = best_spk.map(|s| s.threshold).unwrap_or(0.40);
        let cpu_flag = w.provider.eq_ignore_ascii_case("CPU");
        let _ = write!(
            h,
            r#"<div class="kpi-grid">
  <div class="kpi"><div class="lbl">Winning Engine</div><div class="val cyan">{eng}</div></div>
  <div class="kpi"><div class="lbl">Provider</div><div class="val">{prov}</div></div>
  <div class="kpi"><div class="lbl">Best Denoiser</div><div class="val">{dns}</div></div>
  <div class="kpi"><div class="lbl">Avg WER</div><div class="val">{wer:.1}%</div></div>
  <div class="kpi"><div class="lbl">Avg 1st Text</div><div class="val cyan">{first:.0} ms</div></div>
  <div class="kpi"><div class="lbl">Speaker Threshold</div><div class="val amber">{spk_t:.2}</div></div>
</div>
<pre class="cmd">{env_block}</pre>
<p class="meta" style="margin:8px 0 0;">Saved helper launcher: <strong>{launcher}</strong> (double-click to run Speech Bridge with these settings). Send this HTML file to help debug other laptops/GPUs.</p>"#,
            eng = esc(&w.engine),
            prov = esc(&w.provider),
            dns = esc(&w.denoise),
            wer = w.avg_wer,
            first = w.avg_first_ms,
            spk_t = spk_t,
            env_block = esc(&format!(
                "set SPEECH_BRIDGE_CPU={}\nset SPEECH_BRIDGE_SPEAKER_THRESHOLD={:.2}\nspeech-bridge.exe   (select DNS: {} in the app)",
                if cpu_flag { "1" } else { "0" },
                spk_t,
                w.denoise
            )),
            launcher = esc(best_launcher_name),
        );
    } else {
        h.push_str("<p class=\"meta\">No completed trials to recommend.</p>");
    }
    h.push_str("</div>");

    // 1. Ranked Combo Leaderboard
    h.push_str("<h2>01 // Ranked Engine + Provider + Denoiser Leaderboard</h2>");
    h.push_str("<div class=\"table-wrap\"><table><thead><tr>");
    h.push_str("<th>Rank</th><th>Engine</th><th>Provider</th><th>Denoiser</th><th class=\"num\">Trials</th><th class=\"num\">Blank</th><th class=\"num\">Avg WER</th><th class=\"num\">Clean</th><th class=\"num\">Noisy</th><th class=\"num\">Far Mic</th><th class=\"num\">1st Text</th><th class=\"num\">Lock</th><th class=\"num\">Flicker</th><th class=\"num\">Infer</th><th class=\"num\">RTF</th>");
    h.push_str("</tr></thead><tbody>");
    for (idx, c) in combos.iter().enumerate() {
        let cls = if c.blank_count > 0 {
            " class=\"blank-row\""
        } else if idx == 0 {
            " class=\"best-row\""
        } else {
            ""
        };
        let blank_pill = if c.blank_count == 0 {
            "<span class=\"pill ok\">0</span>".to_string()
        } else {
            format!("<span class=\"pill bad\">{}</span>", c.blank_count)
        };
        let _ = write!(
            h,
            "<tr{cls}><td class=\"num\">#{}</td><td>{}</td><td>{}</td><td>{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td><td class=\"num\">{:.1}%</td><td class=\"num\">{}</td><td class=\"num\">{}</td><td class=\"num\">{}</td><td class=\"num\">{:.0} ms</td><td class=\"num\">{:.0} ms</td><td class=\"num\">{:.1}%</td><td class=\"num\">{:.0} ms</td><td class=\"num\">{:.2}x</td></tr>",
            idx + 1,
            esc(&c.engine),
            esc(&c.provider),
            esc(&c.denoise),
            c.trials,
            blank_pill,
            c.avg_wer,
            fmt_opt_pct(c.clean_wer),
            fmt_opt_pct(c.noisy_wer),
            fmt_opt_pct(c.far_wer),
            c.avg_first_ms,
            c.avg_lock_ms,
            c.avg_flicker,
            c.avg_infer_ms,
            c.avg_rtf
        );
    }
    h.push_str("</tbody></table></div>");

    // 2. Mic distance summary
    h.push_str("<h2>02 // Simulated Microphone Distance Breakdown</h2>");
    h.push_str("<div class=\"table-wrap\"><table><thead><tr>");
    h.push_str("<th>Distance</th><th class=\"num\">Trials</th><th class=\"num\">Avg WER</th><th class=\"num\">Avg 1st Text</th><th class=\"num\">Avg Infer</th><th class=\"num\">Blanks</th>");
    h.push_str("</tr></thead><tbody>");
    for dist in ["near", "mid", "far"] {
        let g: Vec<&BenchResult> = results
            .iter()
            .filter(|r| r.distance_label == dist)
            .collect();
        if g.is_empty() {
            continue;
        }
        let n = g.len() as f32;
        let wer = g.iter().map(|r| r.wer_pct).sum::<f32>() / n;
        let first = g.iter().map(|r| r.first_text_ms).sum::<f32>() / n;
        let inf = g.iter().map(|r| r.avg_infer_ms).sum::<f32>() / n;
        let blanks = g.iter().filter(|r| r.hypothesis.trim().is_empty()).count();
        let _ = write!(
            h,
            "<tr><td><strong>{}</strong></td><td class=\"num\">{}</td><td class=\"num\">{:.1}%</td><td class=\"num\">{:.0} ms</td><td class=\"num\">{:.0} ms</td><td class=\"num\">{}</td></tr>",
            esc(dist),
            g.len(),
            wer,
            first,
            inf,
            blanks
        );
    }
    h.push_str("</tbody></table></div>");

    // 3. Speaker separation sweep
    h.push_str("<h2>03 // Speaker Separation Threshold Sweep (WeSpeaker CAM++)</h2>");
    if speaker_rows.is_empty() {
        h.push_str("<div class=\"card\"><span class=\"meta\">WeSpeaker CAM++ or Silero VAD not available; sweep skipped.</span></div>");
    } else {
        let best_t = best_spk.map(|s| s.threshold).unwrap_or(-1.0);
        h.push_str("<div class=\"table-wrap\"><table><thead><tr>");
        h.push_str("<th>Threshold</th><th>Single Speaker (near+mid+far)</th><th>Group Conversation</th><th class=\"num\">Error Score</th><th>Status</th>");
        h.push_str("</tr></thead><tbody>");
        for row in speaker_rows {
            let is_best = (row.threshold - best_t).abs() < 1e-4;
            let cls = if is_best { " class=\"best-row\"" } else { "" };
            let s_status = if row.single_detected == row.single_expected {
                "ok"
            } else {
                "bad"
            };
            let g_status = if row.group_expected == 0 || row.group_detected == row.group_expected {
                "ok"
            } else {
                "warn"
            };
            let _ = write!(
                h,
                "<tr{cls}><td class=\"num\" style=\"text-align:left;\"><strong>{:.2}</strong></td><td><span class=\"pill {s_status}\">{} / {} expected</span> <span class=\"meta\">({} turns)</span></td><td><span class=\"pill {g_status}\">{} / {} expected</span> <span class=\"meta\">({} turns)</span></td><td class=\"num\">{:.1}</td><td>{}</td></tr>",
                row.threshold,
                row.single_detected,
                row.single_expected,
                row.single_turns,
                row.group_detected,
                row.group_expected,
                row.group_turns,
                row.score,
                if is_best {
                    "<span class=\"pill ok\">RECOMMENDED</span>"
                } else {
                    ""
                }
            );
        }
        h.push_str("</tbody></table></div>");
    }

    // 4. Filterable full trial table
    h.push_str("<h2>04 // All Individual Trials</h2>");
    h.push_str(r#"<div class="filters">
  <select id="fProv"><option value="">All Providers</option></select>
  <select id="fDns"><option value="">All Denoisers</option></select>
  <select id="fDist"><option value="">All Distances</option></select>
  <select id="fSnr"><option value="">All SNRs</option></select>
  <input id="fSearch" type="text" placeholder="Filter text / fixture / noise...">
  <label class="chk"><input id="fBlank" type="checkbox"> Blank output only</label>
  <span id="fCount" class="meta"></span>
</div>"#);
    h.push_str("<div class=\"table-wrap table-scroll\"><table id=\"trialsTbl\"><thead><tr>");
    h.push_str("<th>Engine</th><th>Prov</th><th>DNS</th><th>Fixture</th><th>Noise</th><th>SNR</th><th>Dist</th><th class=\"num\">WER</th><th class=\"num\">1st</th><th class=\"num\">Inf</th><th class=\"num\">SPK</th><th>Hypothesis</th>");
    h.push_str("</tr></thead><tbody>");
    for r in results {
        let blank = r.hypothesis.trim().is_empty();
        let cls = if blank { " class=\"blank-row\"" } else { "" };
        let hyp_title = if blank {
            "BLANK OUTPUT".to_string()
        } else {
            esc(&r.hypothesis)
        };
        let hyp_html = if blank {
            "<span class=\"pill bad\">BLANK OUTPUT</span>".to_string()
        } else {
            esc(&r.hypothesis)
        };
        let _ = write!(
            h,
            "<tr{cls} data-prov=\"{}\" data-dns=\"{}\" data-dist=\"{}\" data-snr=\"{}\" data-blank=\"{}\"><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td class=\"num\">{:.1}%</td><td class=\"num\">{:.0}ms</td><td class=\"num\">{:.0}ms</td><td class=\"num\">{}</td><td class=\"hyp\" title=\"{hyp_title}\">{hyp_html}</td></tr>",
            esc(&r.provider),
            esc(&r.denoise_label),
            esc(&r.distance_label),
            esc(&r.snr_label),
            if blank { "1" } else { "0" },
            esc(&r.engine),
            esc(&r.provider),
            esc(&r.denoise_label),
            esc(&r.fixture),
            esc(&r.noise),
            esc(&r.snr_label),
            esc(&r.distance_label),
            r.wer_pct,
            r.first_text_ms,
            r.avg_infer_ms,
            r.speakers_detected
        );
    }
    h.push_str("</tbody></table></div>");

    // 5. System & Environment Info (single unified card so all left edges align)
    h.push_str("<h2>05 // System &amp; Environment Info (For Bug-Hunting)</h2>");
    h.push_str("<div class=\"sys-wrap\"><div class=\"card sys-card\">");
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Hardware &amp; OS</strong>
<div class=\"kv\"><b>OS:</b> {}</div>
<div class=\"kv\"><b>CPU:</b> {}</div>
<div class=\"kv\"><b>RAM:</b> {}</div>
<ul class=\"small-list\">{}</ul></div>",
        esc(&sys.os_info),
        esc(&sys.cpu_info),
        esc(&sys.ram_info),
        sys.gpus
            .iter()
            .enumerate()
            .map(|(i, g)| {
                if let Some(rest) = g.strip_prefix("nvidia-smi:") {
                    format!("<li><b>nvidia-smi:</b>{}</li>", esc(rest))
                } else {
                    format!("<li><b>GPU {}:</b> {}</li>", i + 1, esc(g))
                }
            })
            .collect::<String>()
    );
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Runtime DLLs</strong><ul class=\"small-list\">{}</ul></div>",
        sys.dll_info
            .iter()
            .map(|(k, v)| format!("<li><b>{}:</b> {}</li>", esc(k), esc(v)))
            .collect::<String>()
    );
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Parakeet Model Files</strong><ul class=\"small-list\">{}</ul></div>",
        sys.parakeet_files
            .iter()
            .map(|(k, v)| format!("<li><b>{}:</b> {}</li>", esc(k), esc(v)))
            .collect::<String>()
    );
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Detected Components &amp; Voices</strong><ul class=\"small-list\">{}<li><b>Piper Voices ({}):</b> {}</li></ul></div>",
        sys.components
            .iter()
            .map(|(k, v)| format!("<li><b>{}:</b> {}</li>", esc(k), esc(v)))
            .collect::<String>(),
        sys.piper_voices.len(),
        esc(&sys.piper_voices.join(", "))
    );
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Audio Input Devices ({})</strong><ul class=\"small-list\">{}</ul></div>",
        sys.input_devices.len(),
        sys.input_devices
            .iter()
            .enumerate()
            .map(|(i, d)| format!("<li><b>Input {}:</b> {}</li>", i + 1, esc(d)))
            .collect::<String>()
    );
    let _ = write!(
        h,
        "<div class=\"sys-sec\"><strong>Audio Output Devices ({})</strong><ul class=\"small-list\">{}</ul></div>",
        sys.output_devices.len(),
        sys.output_devices
            .iter()
            .enumerate()
            .map(|(i, d)| format!("<li><b>Output {}:</b> {}</li>", i + 1, esc(d)))
            .collect::<String>()
    );
    h.push_str("</div></div>");

    h.push_str(r#"
<footer>Self-contained offline report generated by speech-bench.exe &middot; Safe to share for debugging.</footer>
</div>
<script>
(function(){
  const tbl = document.getElementById('trialsTbl');
  if (!tbl) return;
  const rows = Array.from(tbl.querySelectorAll('tbody tr'));
  const fProv = document.getElementById('fProv');
  const fDns = document.getElementById('fDns');
  const fDist = document.getElementById('fDist');
  const fSnr = document.getElementById('fSnr');
  const fSearch = document.getElementById('fSearch');
  const fBlank = document.getElementById('fBlank');
  const fCount = document.getElementById('fCount');
  const fill = (sel, attr) => {
    const vals = [...new Set(rows.map(r => r.dataset[attr]).filter(Boolean))].sort();
    vals.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
  };
  fill(fProv, 'prov'); fill(fDns, 'dns'); fill(fDist, 'dist'); fill(fSnr, 'snr');
  const apply = () => {
    const p = fProv.value, d = fDns.value, di = fDist.value, s = fSnr.value;
    const q = fSearch.value.trim().toLowerCase();
    const bl = fBlank.checked;
    let shown = 0;
    rows.forEach(r => {
      const ok = (!p || r.dataset.prov === p)
        && (!d || r.dataset.dns === d)
        && (!di || r.dataset.dist === di)
        && (!s || r.dataset.snr === s)
        && (!bl || r.dataset.blank === '1')
        && (!q || r.textContent.toLowerCase().includes(q));
      r.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });
    fCount.textContent = shown + ' / ' + rows.length + ' shown';
  };
  [fProv, fDns, fDist, fSnr, fBlank].forEach(el => el.addEventListener('change', apply));
  fSearch.addEventListener('input', apply);
  apply();
})();
</script>
</body>
</html>
"#);
    h
}
