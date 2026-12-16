# Speech Bridge — Research Paper Suite

This directory contains **four distinct, publication-ready LaTeX research papers** derived from the **Speech Bridge** (`public/Glue/RUST/speech-bridge`) and **RustyVoiceCloner** (`public/Glue/RUST/RustyVoiceCloner`) projects, structured so each manuscript can be uploaded directly to **Murfy** (or Overleaf) for collaborative editing with co-authors.

## Paper Overview

| Paper | Folder | Format / Target Venues | Core Focus |
|---|---|---|---|
| **Paper 1** | `paper1_hci_accessibility/` | **ACM `acmart` (`sigconf`)** — ASSETS, CHI, UIST, TOCHI | Deaf-led design of an offline, bidirectional STT/TTS communication bridge (acoustic transparency HUD, `LocalAgreement-2` low-flicker captions, speaker cards, pause-aware turn-taking TTS, echo gating, LLM-directed expressive vocal personas). |
| **Paper 2** | `paper2_speech_asr_benchmark/` | **IEEE `IEEEtran` (`conference`)** — ICASSP, Interspeech, TASLP | Empirical noisy-room streaming ASR evaluation (`clean` to `-5 dB` SNR): `O(1)` streaming vs `O(N²)` re-denoising, STFT phase comb-filtering, 14 s punctuation-aware split + `strip_overlap_prefix` deduplication, `OFF`/`GTCRN`/`DPDF8`/`VOXLOCK` tradeoffs, and `<=30%` edit-bounded local LLM phonetic polish. |
| **Paper 3** | `paper3_rust_edge_systems/` | **IEEE `IEEEtran` (`conference`)** — USENIX ATC, ACM MM, Edge ML / Systems | Zero-allocation pure-Rust orchestration of a 5-model GPU speech stack in a 714 KB binary with zero Python runtime, dynamic `LoadLibraryW` CUDA FFI, stack-allocated `[i16; 512]` WASAPI multi-mic switching, CPU fallback analysis, and Rust-vs.-Python benchmarking on an RTX 3050 6 GB laptop. |
| **Paper 4** | `paper4_deaf_voice_cloning/` | **ACM `acmart` (`sigconf`)** — ASSETS, CHI, DIS | Non-speaking Deaf voice cloning via nine somatic, tactile articulatory sound cards, real-time visual DSP biofeedback (YIN F0, 24-band FFT, RMS), automated best-take stitching, and offline OpenVoice v2 tone-color transfer over fluent Piper TTS ("authentic timbre, borrowed accent"). |

## How the Four Papers Differ (For Co-Authors)

Each manuscript asks a distinct research question, uses a different evaluation methodology, and targets a separate venue:

1. **Paper 1 (HCI & Accessibility — ASSETS / CHI)** studies *human interaction and social communication*: Deaf-led design requirements, acoustic transparency, pause-aware turn-taking, low-flicker reading ergonomics, and expressive TTS personas, evaluated through autobiographical design and human-subjects studies. *(Note: Paper 1 retains a compact WER summary table so it stands on its own when shared on Murfy; once human-subjects study results are added, you can trim Table 1 to a brief summary sentence pointing to Paper 2.)*
2. **Paper 2 (Speech & Signal Processing — ICASSP / Interspeech)** studies *noisy-room speech algorithms*: STFT phase comb-filtering, overlap boundary deduplication, babble vs. restaurant-clatter denoiser asymmetry, and edit-distance-bounded LLM error correction, evaluated via calibrated SNR/WER/flicker sweeps.
3. **Paper 3 (Systems & Edge AI — Systems / ACM MM)** studies *operating-system and runtime engineering*: 714 KB pure-Rust multi-model orchestration, dynamic CUDA DLL loading, lock-free zero-allocation WASAPI audio callbacks, and CPU fallback trade-offs, evaluated via cold-start, VRAM, power, and p99 audio-callback jitter against Python.
4. **Paper 4 (Deaf Voice Identity & Speech Synthesis — ASSETS / CHI / DIS)** studies *non-speaking voice ownership*: how a profoundly Deaf user who never learned spoken speech can reclaim their own vocal timbre using nine somatic bodily sound cards, visual biofeedback, and offline OpenVoice v2 tone-color conversion over fluent Piper TTS, evaluated via familiar-listener speaker-recognition studies and DHH co-design workshops.

## Uploading to Murfy for Collaboration

Each paper folder is **100% self-contained** — all figures are embedded vector **TikZ / PGFPlots** graphics (zero broken external image paths):

1. Zip or upload `main.tex` and `references.bib` from any of the three paper folders into a new Murfy project.
2. Replace `[Co-Author Placeholder 1/2]` in the author block with your collaborators' details.
3. Collaborator action items are highlighted in amber `[Collaborator TODO]` callout boxes. To hide them for final camera-ready export, change `\showtodostrue` to `\showtodosfalse` near the top of `main.tex`.
4. For Paper 1 (`acmart`), remove `nonacm` (or add `manuscript,review,anonymous`) in `\documentclass[sigconf,nonacm]{acmart}` when preparing for double-blind ACM submission.

## Re-Compiling Locally with Tectonic

Tectonic is installed at `%LOCALAPPDATA%\tectonic\tectonic.exe`. From any paper folder, run:

```powershell
& "$env:LOCALAPPDATA\tectonic\tectonic.exe" -X compile main.tex
```

## Empirical Benchmark Logs

Raw `speech-bench.exe` outputs captured on the local i5-13420H + RTX 3050 6 GB laptop are archived in `data/` for full reproducibility.
