# Facerigger

Serve this folder on localhost or HTTPS. The page opens on GNM Sculpt with GNM
tracking selected. Starting a camera or loop in this mode loads the 300 MB
Q4 model. Select a morph rig and MediaPipe for a lightweight session. The first
prediction includes GPU compilation. WebGPU can use WASM for unsupported nodes.
If GPU initialization or the first inference fails the worker retries on WASM.
If the worker fails the page keeps MediaPipe running and reports the error.

MediaPipe supplies crop bounds and preview head orientation. GLR and GMR
process the same square RGB crop at 448 and (by default) 252 pixels respectively. GLR
returns 729 points and variances. GMR predicts expression, four joint rotations,
translation and identity. The GNM mapper converts the 383 expression values
to 68 OpenXR weights. Imported GLBs use matching morph names. Mochi, Miso, Clover and Pip share a stylized rig.
Use Expression test with the camera off or watch the sliders during tracking.

**Expression sensitivity** scales live expression signals from 0% to 300%.
100% keeps the original response. Try 125–150% for subtle expressions.
The smile control still applies independently. Morph weights are clamped
to 0–1 before smoothing. GNM Sculpt scales the expression contribution
directly. Head rotation, identity, the raw fit, and manual test poses stay
unchanged. Higher gain can amplify jitter and saturate strong expressions.

For tongue-out, use GNM and a rig such as Maya, Aarav, Eli or a robot.
The local human rigs have tongue-out and brow targets. The other three
local speech rigs lack tongue-out. A gain change cannot create a missing
target or a signal that the tracker does not produce.
MediaPipe supplies a subset of channels. Shared GLB targets average their inputs. No frames are sent to a service. Scripts and models can require internet.

## Live fit

Choose GNM, start the camera and wait for “WebGPU fit” with before/after
weighted RMS in 448-pixel crop coordinates. No Python or JSON step is needed.
A classic worker loads LiteRT with an explicit WASM locator. GLR defaults to ONNX Runtime Web with WebGPU and falls back to LiteRT WASM.
The mapper runs in WASM. GMR supports native WebGPU or ORT Web. The fitter uses a separate WebGPU device.
When fitting is unavailable, the status reports the reason and GMR predictions
continue unrefined.

The browser port uses one (Fast) or up to three (Precise) damped Gauss-Newton steps with a robust
variance-weighted reprojection objective, fixed predicted identity, 383
expression coefficients, four local rotation increments, translation and
focal length. The CPU prepares the skinned landmark Jacobian and solves a
small Cholesky system. WebGPU forms the normal equations. This differs from
the offline L-BFGS-B optimizer and does not run the Python JAX runtime.

The motion assist option adds smoothed GNM corrections to fast MediaPipe
channels based on the prediction difference at capture time. Disable it for
GNM-only expressions. MediaPipe always tracks head orientation. Smoothing
controls the response time of rotations, crops and expressions.

## Avatars

- Maya is the unmodified CC0 [MPFB example](https://github.com/met4citizen/TalkingHead/blob/main/avatars/mpfb.glb) from Mika Suominen's TalkingHead.
- Ivy loads the unmodified [Ready Player Me brunette](https://github.com/met4citizen/TalkingHead/blob/main/avatars/brunette.glb) from TalkingHead on selection. [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), noncommercial use only.
- GNM Sculpt uses the 17,821-vertex Google head with compressed identity and expression bases. It displays the bind-pose surface with smoothed identity and tracked global rotation. It does not apply joint skinning or pose correctives to the displayed mesh. Fitting itself uses both. Choose GNM tracking for this preview.

## Optional offline refinement

Live tracking needs no files. Open Advanced to fit one saved frame with Python.

1. Select GNM and wait for a prediction. Save GNM frame downloads coefficients,
   pose and landmark data for that crop. Treat the JSON as sensitive face data.
2. Drop it on FitFrame.bat on Windows, or use the following command with uv.

       uv run --no-project --script fit.py "path/to/frame.json"

3. Stop the camera and use Load JAX fit with frame.fit.json. Load the original
   JSON the same way to compare expressions.

The first run installs Python 3.12 and Google GNM dependencies via uv.
The offline fitter uses the official GNM JAX mesh, GLR vertex correspondences
and a robust variance-weighted reprojection objective. It refines expression,
rotation, translation and focal length with fixed identity. It assumes a centered
camera in the crop. It does not yet implement joint video fitting, temporal
constraints, eye gaze correction or the full Google optimization schedule.

## Model files

Weights are ignored by Git. For a fresh checkout run these PowerShell commands
in this folder. The converter is specific to the pinned GMR v4.0 model.
It packs the transformer matrices into signed 4-bit blocks of 32, using a
float32 scale per block. The patch embedding and output heads remain float32.

    curl.exe -fL https://huggingface.co/google/gmr-v4/resolve/main/v4_0/tflite/gmr_head/model.tflite -o gmr-model.tflite
    uv run --no-project --script convert.py
    curl.exe -fL https://huggingface.co/google/gnm-v4/resolve/main/v4_0/gnm_head.npz -o gnm_head.npz

    curl.exe -fL https://huggingface.co/google/glr-v4/resolve/main/v4_0/tflite/glr_head_small/model.tflite -o glr-model.tflite
    uv run --no-project --script convert.py --model glr --fp32
    python pack.py

The packer requires NumPy. Run python fuse.py after GLR conversion. Deploy glr-fp32-fused.onnx, glr-fp32.onnx, gmr-q4.onnx, fit.bin and surface.bin alongside the page. The original 1.87 GB TFLite file
and gnm_head.npz are only needed for conversion, packing and local fitting. Exclude
them from publication. Vite may copy ignored files under public.
GLR and the OpenXR mapper load from local files if present and otherwise from
Google on Hugging Face. Check the upstream terms before redistributing weights.

[Google GNM](https://github.com/google/GNM) · [GLR](https://huggingface.co/google/glr-v4) · [GMR](https://huggingface.co/google/gmr-v4) · [Mapper](https://huggingface.co/google/gnm-expression-mapper-v4)
## Performance

Open Live performance while tracking. Reset measurements after the first
prediction to exclude compilation. Display and camera rates are independent
of the GNM prediction rate. Round trip starts at crop creation and ends at
receipt of the prediction. CPU render submission excludes GPU execution.
GLR and GMR run in parallel workers when available. The Timing menu controls
the handoff to the fitter and OpenXR mapper. Stop the camera or video to change it.

- **Overlap · Low latency** (default) requests a fresh crop as soon as the
  current predictions are handed to the fitting worker. A MessageChannel
  delivers completed fits directly to the page.
- **Overlap · Preload crop** also keeps the latest pending bitmap while
  inference runs. New crops replace old ones. This reduces idle time and
  can increase frame age and GPU contention.
- **Inline · Baseline** waits for fitting and mapping before requesting the
  next crop. The tracker also uses this path if its fit worker cannot start.

Each lane runs at most one inference and one fit at a time. If fitting falls behind, the
tracker waits for the fit slot before advancing. Each result carries the
original timestamp, face tracking epoch and corresponding MediaPipe scores.
The profiler reports Wait for the occupied fit slot and Pending for crop
transfer and buffering. Round trip measures latency for a single frame.
GNM FPS counts accepted predictions, which can overlap in time. The
reciprocal of round trip is no longer the throughput.

Before converting GLR, a local Node/Dawn benchmark used the center square of Google GNM sample
set_01/image_01.jpg, pre-resized RGB and the same LiteRT and ORT Web models.
It excludes camera, MediaPipe, RGB conversion and display. Median warm
prediction time was 701 ms for five baseline runs and 394 ms for nine
parallel runs. Parallel stage medians were 326 ms for GLR, 276 ms for GMR,
67 ms for fitting and 0.6 ms for mapping. GLR and GMR overlap. Each of
the first three stages exceeds a 33.3 ms budget on its own.

## Additional character credits

- Aarav comes from [react-ai-voice-avatar](https://github.com/927tanmay/react-ai-voice-avatar/tree/main/assets/avatars), Microsoft Rocketbox Male Adult 04.
- Eli is the [Talking Avatar](https://github.com/InterviewFlowAI/talking-avatar/tree/master/avatars) conversion of Microsoft Rocketbox Business Male 01.
- Kenji, Omar and Tiger are from [Talking Avatar](https://github.com/InterviewFlowAI/talking-avatar#generated-avatars), downloaded from avatars.talking-avatar.dev. The stylized models use approximate speech-shape bindings. Tiger has mouth animation only.
- Keep rocketbox-license.txt and talking-avatar-license.txt with the assets.

## GLR WebGPU comparison

Select GLR or GNM before starting the camera. The GLR selector switches
between WebGPU FP32 and the original LiteRT model. Stop the camera to change
settings. The status line shows the actual backend. Fast fitting is the
default for GNM. Choose Precise to match the original three-pass schedule.

Using Node/Dawn and the same sample, the warmed WebGPU GLR model alone
took a median 49 ms. Four center crops of one image differed from LiteRT
by less than 0.0005 px per coordinate. The experimental converter command
`uv run --no-project --script convert.py --model glr` creates glr-q4.onnx.
Its median was 55 ms and peak coordinate difference was 31.2 px, so the
page uses the 33 MB FP32 file. The Q4 file is optional and for testing only.

Median worker timings in ms over seven warm runs for each setting
with GMR Q4 WebGPU and the original center crop follow.

| Backend | Passes | GLR | GMR | Fit | Worker | Weighted RMS (px) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| LiteRT WASM | 3 | 333 | 278 | 90 | 427 | 3.88 |
| WebGPU | 3 | 68 | 280 | 71 | 351 | 3.88 |
| LiteRT WASM | 1 | 343 | 279 | 26 | 373 | 4.77 |
| WebGPU | 1 | 71 | 279 | 24 | 305 | 4.77 |

These tests use preprocessed RGB inputs. They exclude browser rendering,
webcam capture and MediaPipe. Browser timings can differ substantially.

## Replay and GMR timing

Select GNM, WebGPU FP32, Fast and Tiled Q4. Choose Loop local video and
select a local clip. Playback is muted, repeats until stopped and uses a
temporary object URL. After the first fitted result, reset Live performance
and let one complete loop run. Stop playback and repeat with Original Q4
for an A/B comparison. Keep the tab foregrounded and the same avatar active.
Videos need not live under public. Exclude personal footage from deployment
even if Git ignores it.

The local ort-gmr.js bundle is derived from ONNX Runtime Web 1.24.3
(MIT, see ort-license.txt). Its specialized MatMulNBits kernel assumes
GMR v4's symmetric Q4, block size 32, FP32 activations and K and N divisible
by 32. Each 64-thread workgroup computes a 32 by 32 output tile. It reuses
activations and dequantized weights across 32 rows in shared memory.
The batched FP32 GLR graph shares this bundle but uses no Q4 operators.
Use stock ORT for other models. To regenerate
the bundle from the Facerigger directory with the pinned npm package:

    npm install --prefix .work onnxruntime-web@1.24.3
    python tile.py .work/node_modules/onnxruntime-web/dist/ort.all.min.js

A headless Chrome A/B replay of the same 1080p60 input with locally served
dependencies measured 285.6 ms vs 81.4 ms median GMR and 341.4 vs 141.7 ms
round trip for original vs tiled. Fitted throughput rose from 2.3 to 4.8 Hz.
The Node/Dawn GPU trace showed the largest time reduction in MatMulNBits.
In six sampled crops the maximum absolute difference in expression
coefficients between the two kernels was below 0.000018. Browser timings
vary with driver, GPU scheduling and concurrent work.
Submitting a fresh crop immediately on completion when available raised throughput to 5.4 Hz with 79.0 ms median GMR, 140.6 ms round trip and 32.2 display FPS in a separate replay.

## Fitting overlap replay

Headless Chrome, 1080p60 local clip, Tiled Q4, WebGPU GLR and Fast fitting.
Rates count completed results over 17.2 seconds after warmup. Latency uses the
final 60 observations in the profiler. Numbers vary with system load.

| Timing | GNM FPS | Display FPS | Median round trip | p95 |
| --- | ---: | ---: | ---: | ---: |
| Inline | 5.97 | 34.43 | 137.9 ms | 154.9 ms |
| Overlap, low latency | 8.19 | 32.69 | 147.9 ms | 178.2 ms |
| Overlap, preload crop | 9.29 | 29.50 | 239.8 ms | 274.0 ms |

In both overlap modes p95 wait for the fit slot was zero. Inference still
took about 82 ms, exceeding the 33.3 ms frame budget before fitting.


## Staggered GMR

Choose GNM and set GMR lanes before starting playback. One lane remains
the default for responsiveness and memory use. Each additional lane loads
another GMR, GLR, fitter and mapper on the same GPU. A second lane with
67 ms spacing and Overlap · Low latency is the throughput preset to try.
Spacing is the minimum interval between starts across all lanes. New camera
frames go to idle workers in rotation. When every lane is occupied the
page skips frames. It never replays an old result after a newer one.

With two lanes, each lane can start inference while its fitter is running.
The three-lane test waits for a completed fit before reusing that lane to
bound GPU work. Preloading is available only with one lane. Stop playback
to change settings. The profiler counts stale results separately from
accepted predictions. Reset the measurements after warmup.

Headless Chrome replay on an RTX 5060 Ti with Tiled Q4, WebGPU GLR and Fast
fitting, 17.2 seconds per run after warmup. FPS is accepted fits per elapsed
second, and round trip is measured over the entire run. Timings vary with load.

| Lanes | Min spacing | GNM FPS | Display FPS | Median ms | p95 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | — | 7.85 | 31.74 | 155.5 | 184.0 |
| 2 | 50 | 9.81 | 26.47 | 193.0 | 250.0 |
| 2 | 67 | 10.45 | 27.93 | 180.3 | 239.3 |
| 2 | 83 | 8.31 | 29.39 | 165.6 | 214.3 |
| 3 | 33 | 9.29 | 25.21 | 230.3 | 306.1 |
| 2 (repeat) | 67 | 9.85 | 26.26 | 195.0 | 264.3 |

## Smaller GMR experiments

Choose GNM and use **GMR model** before starting a camera or replay. The
default stays at 252 px with 24 encoder blocks. The 23-block choices skip
block 20. The decoder, GLR, fit and mapper stay intact. Experimental models
are generated locally and ignored by Git. Each variant needs roughly 300 MB
of disk space. Resolution alone barely changes the weight download.

With Python, NumPy, ONNX and the original gmr-q4.onnx present, run these
commands from Facerigger to generate the menu options and benchmark them.
The harness uses installed Chrome, Node and the local MKV. Keep the MKV
private and exclude .work and the recording from any deployment.

    python shrink.py 252-20 224 224-20
    npm install --prefix .work playwright-core
    node bench.cjs quality 252-20 224 224-20
    node bench.cjs live q4 224 224-20 q4:2:67 224-20:2:67

Model names encode input size followed by one-based encoder blocks to skip.
For example, 196-8-12-16-20 uses 14 × 14 spatial tokens and removes four
complete residual blocks. shrink.py bilinearly resamples the spatial
embedding at patch centers, updates the input and token reshapes, preserves
the nonspatial tokens and removes unused weights. Use only with the pinned
convert.py graph. No fine-tuning or training on the clip is involved.

The benchmark binds to localhost. It instruments the served scripts in
memory, so keep its source replacements in sync with app.js and tracker.js.
Live arguments accept model:lanes:spacing-ms:mode. The harness defaults to the original GPU path for historical comparisons. After ten warmup intervals
each run measures 16.8 seconds of accepted predictions and reports p50/p95
milliseconds. Quality mode captures one baseline loop, reruns the full
model, then reuses those exact crops and GLR outputs for all candidates.
The second q4 pass controls for cached GLR. Each triple is mean, p95 and maximum after
discarding three warmup samples. Raw and fit are expression coefficient
MAE, mae covers the 68 mapped channels, and each facial group takes its
largest absolute channel difference per frame. RMS is weighted landmark
reprojection error in pixels. The reference is the original Q4 model.
These comparisons measure consistency, not absolute accuracy or perceptual
quality. Crop times vary between invocations. No crops are saved to disk.

### Resolution and encoder screening on the local replay

Headless Chrome on RTX 5060 Ti, tiled Q4, GLR FP32, one WebGPU fit pass.
First sweep used 130 matched crops after warmup. Differences below are
absolute 0–1 weight changes against 252 px full depth.

| Size | Skipped block | Mean across channels | Jaw p95 | Blink p95 | Brow p95 | Smile p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 224 | none | .0149 | .060 | .086 | .191 | .071 |
| 196 | none | .0177 | .071 | .090 | .220 | .073 |
| 168 | none | .0242 | .133 | .115 | .254 | .100 |
| 252 | 4 | .0242 | .077 | .116 | .257 | .075 |
| 252 | 8 | .0239 | .073 | .107 | .306 | .134 |
| 252 | 12 | .0140 | .055 | .069 | .191 | .067 |
| 252 | 16 | .0130 | .060 | .069 | .181 | .054 |
| 252 | 20 | .0089 | .018 | .048 | .107 | .042 |
| 252 | 22 | .0087 | .032 | .040 | .132 | .043 |
| 252 | 23 | .0107 | .050 | .054 | .152 | .057 |

Blocks 20 and 22 were the closest of those tested. Block 20 preserved jaw
and brow motion slightly better at p95. Skipping block 8 reduced mean
reprojection RMS from 5.93 to 5.81 px despite much worse brow and smile
agreement. Use the channel metrics when evaluating future changes.

A second pass used 131 matched crops and cached GLR for **all** timed
GMR comparisons. The reference took 78.6 ms with GLR running concurrently
and 70.2 ms with GLR cached. Repeating it yielded identical weights.

| Size | Skipped blocks | Mean GMR ms | Mean channel change | Jaw p95 | Blink p95 | Brow p95 | Smile p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 252 | none | 70.2 | 0 | 0 | 0 | 0 | 0 |
| 224 | none | 63.0 | .0146 | .050 | .072 | .218 | .091 |
| 224 | 20 | 62.0 | .0144 | .050 | .078 | .213 | .088 |
| 224 | 16, 20 | 61.2 | .0157 | .070 | .100 | .206 | .066 |
| 196 | 8, 12, 16, 20 | 57.3 | .0257 | .072 | .168 | .308 | .150 |

The second block saved less than a millisecond on average and increased
blink and jaw drift. The aggressive model saved another four milliseconds
but doubled blink drift relative to 224 with block 20 removed. The menu
omits both of these more aggressive options.

### Live replay with the full pipeline

One 16.8 s window per row after warmup, no crop capture. Q4 uses all
24 blocks at 252 px. Times are in ms. Round trip starts at crop dispatch
and ends at acceptance, before smoothing and rendering.

| Model | Lanes / spacing | Accepted | Fitted FPS | Display FPS | Median GMR / GLR / fit | Round trip median / p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| q4 | 2 / 67 | 171 | 10.15 | 28.55 | 110 / 70 / 50 | 190 / 259 |
| 224-20 | 2 / 67 | 161 | 9.57 | 26.56 | 107 / 72 / 52 | 199 / 264 |
| 224 | 2 / 67 | 158 | 9.39 | 26.16 | 114 / 74 / 52 | 204 / 266 |
| 224-20 | 1 | 137 | 8.15 | 32.11 | 78 / 63 / 40 | 135 / 179 |
| 196-8-12-16-20 | 2 / 50 | 166 | 9.85 | 26.47 | 92 / 65 / 53 | 186 / 249 |
| 224-20 | 2 / 50 | 155 | 9.22 | 26.47 | 105 / 71 / 51 | 200 / 259 |
| 224-20 repeat | 1 | 135 | 8.02 | 31.54 | 81 / 64 / 41 | 140 / 186 |
| q4 | 1 | 135 | 8.02 | 32.49 | 83 / 67 / 40 | 148 / 181 |
| 252-20 | 1 | 138 | 8.19 | 32.77 | 81 / 65 / 41 | 139 / 178 |

Small differences may reflect scheduling noise. Keep the original model
for quality. The most conservative experiment is 252-20 with one lane.
The fastest full-pipeline result in this sweep was the original at two
lanes. GLR alone still took 63–74 ms in these runs. Investigate GLR and
GPU submission overhead before pruning more blocks.

## Batched WebGPU pipeline

The GLR selector controls both inference workers in GNM mode. **WebGPU ·
Batched FP32** keeps GLR at 448 px, uses all 729 points and variances, and
leaves the selected GMR weights, depth and resolution alone. **WebGPU ·
Original FP32** restores both original submission paths. MediaPipe still supplies crop bounds and head pose. The measurements below use the original 252 px
GMR, tiled Q4, Fast fit, low-latency overlap and Maya.

- Run `python fuse.py` with NumPy and ONNX after generating glr-fp32.onnx.
  It keeps convolution residuals in NCHW and replaces 15 unshared sequences
  with LayerNormalization. The graph shrinks from 800 to 521 nodes. Shared
  statistics remain intact. If the optimized file is absent, the batched
  worker tries the original graph. Both ONNX files are ignored by Git.
  An optional `--gmr` produces the research-only q4-fused graph. It gave
  no clear speed gain and is unnecessary for live tracking.
- tile.py uses batch.py and uniforms.js.in to patch the pinned runtime.
  Each model runs on its own worker and device. Batched GLR submits up to
  128 dispatches together, tiled GMR up to 32. The cache keys immutable
  uniform buffers by their complete byte contents and caps storage at 512
  entries of at most 4096 bytes per worker. Other uniforms follow the stock
  path. The custom Q4 shader is unchanged.
- tracker.js requests GPU-resident FP32 outputs, copies each model's heads
  into a single reusable staging buffer and maps once per prediction per
  model. Each worker processes only one inference at a time. GPU tensors
  are disposed after copying. The independent fitter and mapper are unchanged.

### Reproduce the measurements

Install playwright-core under .work as above. Use Chrome with WebGPU and
the same local clip. Run from Facerigger.

    node bench.cjs compare q4:fast
    node bench.cjs live q4:1:67:gpu q4:1:67:fast q4:2:67:gpu q4:2:67:fast q4:2:50:fast
    node bench.cjs profile q4 q4:1:67:fused:32-128:packcache

Compare mode recomputes GLR for the exact same in-memory crops on both
paths. It reports mean, p95 and maximum after three warmup crops. Profile
mode counts WebGPU calls in the two inference workers only. The last two
fields choose GMR-GLR batch limits and optional pack (combined readback),
cache (uniform reuse), or packcache (both). Profile mode adds instrumentation
overhead. Use live mode for final throughput. Submit time covers JS calls
to queue.submit and excludes subsequent GPU execution.

### Results on the local head-turn replay

With counters enabled, the original GLR and GMR workers issued 515 and
1,983 dispatches per prediction respectively. Combined queue submissions
fell from 171 to 78 with the batched configuration. Median JS submit-call
time fell from 2.3 to 1.1 ms summed across workers. Uniform writes dropped
from 2,498 to zero after warmup. These counts exclude the fitting worker.
GLR fusion and GMR fusion alone reduced dispatches but measured 7.67 fitted
FPS versus 8.08 originally. The live preset keeps the original GMR graph.

On 132 matched crops after warmup, the final batched path had maximum GLR
coordinate change 0.000534 px, mean absolute mapped-weight change 0.00000069
and maximum mapped-weight change 0.0000391. Raw GMR expression outputs
matched to eight decimal places. The largest jaw, blink, brow and smile
changes were 0.00000314, 0.00001493, 0.00001475 and 0.00001818. Mean
weighted fit RMS was 6.3654 px on both paths. Both reached a maximum of
123.4 px, so some frames still fit poorly. This test measures consistency
with the original pipeline on one recording, without independent labels.

Live windows in run order, without GPU counters, on RTX 5060 Ti in
headless Chrome. Each window lasted 16.8 seconds after warmup. All times
are milliseconds. The last three rows are a separate repeat session.

| Mode | Lanes / spacing | Accepted | Fitted FPS | Display FPS | Median GLR / GMR / fit | Round trip median / p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Batched | 1 | 150 | 8.91 | 35.18 | 24.3 / 73 / 40.8 | 141 / 157.2 |
| Original | 2 / 67 | 153 | 9.08 | 25.89 | 76.2 / 118.1 / 50 | 208.2 / 273 |
| Batched | 2 / 67 | 168 | 9.99 | 30.91 | 27 / 78 / 45.7 | 154.9 / 188.8 |
| Batched | 2 / 50 | 199 | 11.83 | 30.08 | 30.4 / 82.7 / 45.9 | 164.5 / 209.3 |
| Batched | 2 / 33 | 189 | 11.22 | 28.26 | 39.2 / 96.3 / 46.1 | 184.2 / 222.1 |
| Original | 1 | 131 | 7.79 | 31.12 | 67.6 / 83.3 / 41.9 | 144 / 185.8 |
| Original | 2 / 50 | 156 | 9.27 | 26.33 | 73.5 / 108.8 / 50.3 | 200.4 / 281.3 |
| Batched | 2 / 50 | 197 | 11.72 | 29.75 | 28.4 / 83.6 / 45.9 | 168.2 / 222.3 |
| Batched | 2 / 33 | 189 | 11.25 | 28.03 | 39.2 / 97.2 / 45.9 | 184 / 238.9 |

One lane remains the responsive default. For higher throughput, choose
Batched FP32, two lanes and 50 ms spacing. This reached 11.72–11.83 fitted
FPS, with 165–168 ms median latency. Original FP32 with the same spacing
reached 9.27 FPS at 200 ms. At 33 ms contention increased GMR time and
frame age. The next priority is GMR at roughly 83 ms, followed by the
46 ms fit and main-thread scheduling. These stages overlap.

## GMR and fitter follow-up

The live profiler now splits GMR into ORT (session.run) and Heads (output
transfer and synchronization). With GPU-resident tensors, the synchronization
cost can include queued compute. These measurements are wall times, not
GPU timestamps. On the local two-lane run roughly 77 ms was inside ORT and
5 ms in readback. The fitter reports Gram, Solve and Other. Use these
commands to repeat the full live tests and inspect expression ranges.

    node bench.cjs live q4:1:67:fast q4:2:50:fast
    node bench.cjs compare q4:fast

The fitter now computes four Cholesky dot products together while preserving
the scalar subtraction order. It skips a zero-valued expression blend at
initialization and avoids calculating unused losses and projection derivatives
during finite differences. It still solves all 399 unknowns with the same
objective, damping and line search. Six synthetic systems gave identical
solutions. A temporary A/B harness held the original fitter and runtime in
memory or local test files and replayed identical crops with both workers.
Across 128 measured crops the old and new runs agreed on every mapped
weight to eight decimals, including an experiment that moved RGB preparation
to the GLR worker. That scheduling change was dropped after it increased
contention. The regular compare command compares current GLR modes, not
historical versions of the solver.

GMR shader screening used one lane with the faster fitter. Median GMR times
were 74.4 ms for 32×32, 79.3 for 64×32, 76.6 for 32×64 and 80.3 for 64×64.
Skipping unused arithmetic for short matrices reached 73.5 ms in one lane
but regressed two-lane performance. At two lanes spaced 50 ms apart,
16, 32 and 64 dispatches per GMR batch delivered 11.04, 12.48 and 11.60
fitted FPS respectively. The shipped kernel and batch sizes remain unchanged.

The quality report also includes raw mapped tongue-out and the stronger side
of inner and outer brow lift. On this clip their 95th percentiles were
0.024, 0.261 and 0.439. This is a head-turn recording without labeled tongue
events. It cannot establish tongue detection accuracy. The gain slider
operates downstream of these measurements.

Same-session RTX 5060 Ti Chrome replay windows of 16.8 seconds each,
after warmup. Batched FP32 GLR, full-depth 252 px tiled Q4 GMR, Fast fit,
low-latency overlap. Times are milliseconds. Two lanes used 50 ms spacing.

| Fitter | Lanes | Fitted FPS | Display FPS | Median GMR / fit / solve | Median / p95 round trip |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before | 1 | 8.67 | 35.05 | 74.3 / 39.4 / 15.3 | 139.7 / 158.8 |
| After | 1 | 8.90 | 35.79 | 73.2 / 32.1 / 10.5 | 122.9 / 149.3 |
| Before | 2 | 11.16 | 29.26 | 85.0 / 48.7 / 18.4 | 174 / 214.7 |
| After | 2 | 12.48 | 31.73 | 82.1 / 36.1 / 10.6 | 140 / 168.8 |
| After repeat | 2 | 12.50 | 32.67 | 82.3 / 36.6 / 10.0 | 142.5 / 178.5 |

Use two lanes for throughput or one for lower median latency. The shipped
sensitivity defaults to 100%. The live browser check used fixed test
weights after the timed window, with smoothing off. At 150% a brow weight
of 0.4 became 0.6 and tongue-out of 0.25 became 0.375. At 300% the brow
weight saturated at 1. The raw fit was unchanged.

## Dedicated WebGPU GMR

GNM Sculpt is the starting avatar. [Bracken](bracken-preview.jpg) is an
original ogre built on the same fitted mesh. ogre.js applies a neutral
shape displacement and vertex colors, then anchors horns, tusks and rings
to the animated surface. Both use the fitted GNM identity and expression
basis in bind pose. They do not implement manual blendshape sliders or
independent jaw and eye joint skinning. Use a morph rig for those controls.

For the full 252 px Q4 model, the default **Native WebGPU · Q4** runs GMR without an
ONNX Runtime session. It reads only the weight bytes from gmr-q4.onnx.
The dedicated path checks the model digest and falls back to tiled ORT if
initialization or prediction fails. Smaller GMR graphs still use ORT. The
status line identifies the active backend. GLR still uses its own runtime,
and the mapper still uses LiteRT. No additional model download is needed.

Deploy native-gmr.mjs, gmr-plan.json, gmr-tile.wgsl.in and ogre.js with
the existing page assets. The checked-in plan matches the pinned local Q4
file. To reproduce it, run `python native_plan.py` with NumPy and ONNX
installed in Facerigger. It verifies the model, indexes its serialized
tensors, runs the normalization pass from fuse.py in memory, then emits
378 schedule entries. Expanding the 43 attention entries to tiled scores,
softmax and weighted values gives 464 dispatches. The exact byte offsets
are specific to the pinned file. Do not bypass the checksum for other
graphs. Recompile and validate a new plan if the checkpoint changes.

The worker transposes packed weights on upload, prebuilds pipelines and
bindings, and recycles temporary buffers after their last use. One command
buffer covers inference and combined readback. Bias, residuals and GELU
are fused into Q4 stores. The small rotation and translation conversions
run in JS. Encode measures host submission. GPU wait includes queued work,
GPU execution and the readback fence. The first native kernel computed
attention one query at a time and took 93 ms total. Timestamp queries put
attention at roughly 37 ms. Sharing 16×16 tiles reduced GMR to 68 ms before
the packed-weight layout change.

### Reproducing the native comparison

    node bench.cjs compare q4:fast:native
    node bench.cjs live q4:1:67:fast:16::tile:surface q4:1:67:fast:16::native:surface
    node bench.cjs live q4:2:50:fast:16::tile:surface q4:2:50:fast:16::native:surface
    node bench.cjs live q4:2:33:fast:16::native:ogre

The last two live fields choose the GMR kernel and avatar. The two fields
between GLR mode and kernel are placeholders for profile-only overrides.
Native comparisons use batched GLR and tiled ORT as the reference and
recompute GLR on the exact same crops. The harness rejects CPU or ORT
fallback in a requested native run. On 135 measured crops the landmark
arrays matched exactly. Mean absolute expression-weight change was
0.00000105 and the maximum across all 68 channels was 0.00006568.
The largest absolute differences for rotation entries, translation and
identity were 0.00001289, 0.00000083 and 0.00141144. Weighted fit RMS
averaged 6.5811 px with both paths. Both still had a 130.6 px outlier.
This measures agreement on one replay, not absolute facial accuracy.

### Mesh reconstruction and latency

surface.js loads surface.wasm when WebAssembly SIMD is available and uses
the original JavaScript implementation otherwise. The source is surface.wat.
To regenerate, install wabt in .work and run its wat2wasm command.

    npm install --prefix .work wabt
    .work/node_modules/.bin/wat2wasm surface.wat -o surface.wasm

The kernel processes the same 53,463 coordinates per basis, using f64 for
the multiply and add and rounding to f32 after each coefficient. Four
synthetic poses gave byte-identical geometry on both paths. Only one active
request and one latest pending update are retained. This prevents a queue
of old facial expressions accumulating when reconstruction falls behind.

Round trip measures crop dispatch through receipt of a complete fit. Mesh
counts new surface updates and To mesh includes delivery of the reconstructed
vertices to the page. Neither metric includes subsequent animation smoothing,
screen presentation or camera exposure. A measurement window may include
one more or one fewer mesh than fits because of work in flight.

### Live native results

Headless Chrome, RTX 5060 Ti, private 1080p60 replay, 16.8 s windows
after warmup. Full 252 px GMR, batched FP32 GLR, Fast fit, low-latency
overlap, default gain and SIMD surface reconstruction. Times in ms.
The last two rows were a separate repeat session.

| GMR / rig | Lanes / spacing | Fits/s | Mesh/s | Display FPS | GMR p50 | Fit received p50 | To mesh p50 / p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native Sculpt | 1 | 8.91 | 8.97 | 32.75 | 65.4 | 126.4 | 157.5 / 170.1 |
| Native Sculpt | 2 / 50 | 12.31 | 12.31 | 31.05 | 66.7 | 129.0 | 164.1 / 181.0 |
| ORT Sculpt | 2 / 50 | 10.56 | 10.62 | 26.94 | 80.8 | 153.1 | 191.5 / 249.8 |
| Native Bracken | 2 / 33 | 13.19 | 13.25 | 30.83 | 95.1 | 152.2 | 188.7 / 217.4 |
| Native Sculpt | 2 / 33 | 13.60 | 13.66 | 35.94 | 92.5 | 142.1 | 171.1 / 200.3 |
| Native Sculpt | 2 / 50 | 13.56 | 13.62 | 37.11 | 90.7 | 140.2 | 168.7 / 194.2 |

The 50 ms setting gave similar throughput to 33 ms in the repeated sweep
with slightly lower latency. One lane remains the lower-memory default.
Native GMR still occupies the GPU for substantially longer than a 33 ms
frame budget. The preview rate counts interpolated renders between fits.
