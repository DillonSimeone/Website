# Speech Bridge on a second PC

## Install and update

Install Rust with Cargo and the Windows GNU toolchain used by this project. Close Speech Bridge and Speech Bench before replacing either executable.

1. Pull the repository changes.
2. Run `Rebuild.bat`. Cargo builds both release binaries using Cargo.lock and reuses unchanged dependencies. The script copies both EXEs next to the batch file and verifies the copies. If either copy fails, close both apps and repeat this step.
3. On a new PC or when models or runtimes are missing, run `Setup.bat`. Setup downloads large assets, including CUDA dependencies even on a CPU machine, and launches the normal app. It skips existing executables and many existing downloads. It does not validate all model contents.
4. For lightweight startup, close the normal app and run `Laptop.bat`. For subsequent source updates, repeat steps 1 and 2.

The EXEs and local runtimes are ignored by Git. Rebuilding leaves models, voices, and transcripts in place. Neither script updates a running instance.

## Laptop options

* `Laptop.bat` keeps automatic Parakeet CUDA/CPU selection, starts with plain neural Piper when available, and leaves LLM correction off. You can still select cloned voices manually.
* Run `.\Laptop.bat cpu` in PowerShell to bypass CUDA for Parakeet. This still loads the full recognition model. The separate Whisper CPU menu entry needs its own server and weights, which Setup does not install.
* For fast replies, keep VIBE off. Online mode enables GAP and waits for 500 ms of quiet. Click a queued reply to speak immediately. Plain Piper synthesizes the whole reply before playback, so long messages can take longer.
* For groups, use Balanced denoising, SPK on, and CLR between conversations. CLR also clears both panes. VoxLock isolates a single voice. Simultaneous speech or several voices in one uninterrupted turn can still share a label.

The speaker matching threshold defaults to 0.82. If one person receives several colors, try a lower value. If several people share a color, try a higher value. In PowerShell, set `$env:SPEECH_BRIDGE_SPEAKER_THRESHOLD = '0.75'` before launching. Close that shell to discard the override for future sessions.

## Local checks

From this folder with Cargo on PATH, run `cargo test --locked`. For a synthetic speech benchmark and the additional installed-model checks, run the following in PowerShell.

```powershell
$env:SPEECH_BRIDGE_CPU = '1'
.\speech-bench.exe --dir bench_data --engines parakeet --snrs clean
cargo test --locked --lib -- --ignored --nocapture --test-threads=1
```

The group check assumes the standard generated fixture with three distinct Piper voices. The TTS timing covers synthesis up to a completed WAV and excludes sound device startup. CPU decode timings exclude model loading.
