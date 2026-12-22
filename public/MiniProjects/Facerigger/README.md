# Facerigger

Serve this folder on localhost or HTTPS. The default live mode uses MediaPipe.
Choose GNM before starting the camera to run the 300 MB Q4 model. The first
prediction includes GPU compilation. WebGPU can use WASM for unsupported nodes.
If GPU initialization or the first inference fails the worker retries on WASM.
If the worker fails the page keeps MediaPipe running and reports the error.

MediaPipe supplies crop bounds and preview head orientation. GLR and GMR
process the same square RGB crop at 448 and 252 pixels respectively. GLR
returns 729 points and variances. GMR predicts expression, four joint rotations,
translation and identity. The GNM mapper converts the 383 expression values
to 68 OpenXR weights. Imported GLBs use matching morph names. Mochi uses a
subset. No frames are sent to a service. Scripts and models can require internet.

## Fit one frame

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

Deploy gmr-q4.onnx alongside the page. The original 1.87 GB TFLite file
and gnm_head.npz are only needed for conversion and local fitting. Exclude
them from publication. Vite may copy ignored files under public.
GLR and the OpenXR mapper load from local files if present and otherwise from
Google on Hugging Face. Check the upstream terms before redistributing weights.

[Google GNM](https://github.com/google/GNM) · [GLR](https://huggingface.co/google/glr-v4) · [GMR](https://huggingface.co/google/gmr-v4) · [Mapper](https://huggingface.co/google/gnm-expression-mapper-v4)
