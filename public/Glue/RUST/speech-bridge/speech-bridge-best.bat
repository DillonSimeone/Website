@echo off
setlocal
title Speech Bridge (Best Benchmarked Settings)
set "SPEECH_BRIDGE_SPEAKER_THRESHOLD=0.82"
echo Launching speech-bridge.exe with benchmarked settings:
echo   Winning engine   : Parakeet TDT 0.6B (FP16/CUDA) (CUDA)
echo   Recommended DNS  : OFF (select in app UI if needed)
echo   CPU forced       : NO (CUDA enabled)
echo   Speaker threshold: 0.82
start "" "%~dp0speech-bridge.exe"
