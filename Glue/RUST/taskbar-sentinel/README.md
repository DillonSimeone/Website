# Taskbar Sentinel 🛡️⚡

A high-performance, native Windows 11 taskbar telemetry and energy monitoring widget engineered in **Rust**. It docks in the bottom-left corner of the primary display—overlaying the default Windows weather area to block unwanted MSN flyouts while rendering real-time system metrics, estimated power, and estimated electricity costs.

---

## Features

* **🛡️ Weather Shield**: Pinned directly over the bottom-left taskbar region (`X=4, Y=1036, W=418, H=40` on 1080p). Completely intercepts mouse clicks, preventing the Windows MSN news/weather flyout and taskbar context menus from interfering.
* **⚡ 5-in-1 Real-Time Telemetry**:
  * **🔲 CPU %**: Processor utilization with a cyan accent micro-bar (`#4fc3f7`).
  * **🧠 RAM %**: Physical memory load with a neon green micro-bar (`#69f0ae`).
  * **💾 DSK**: Real-time physical disk bandwidth (MB/s) via Windows PDH with an amber micro-bar (`#ffd740`).
  * **~PWR** estimates input watts using CPU load, Eco mode, platform assumptions and optional NVIDIA GPU 0 telemetry. Charging adds an assumed 36 W before conversion losses. Use a plug meter to check actual wall draw.
  * **BAT** shows Windows battery discharge watts when available. Battery power excludes future recharge losses.
  * **EST** projects the last 60 samples (about one minute) over 720 hours at your selected rate (default $0.18/kWh). This assumes continuous use and includes battery samples as energy equivalents.
* **Native Mouse Controls & Settings**:
  * Click the right chevron to collapse to a 24 px tab or restore the panel. Sampling continues while collapsed. Exclusive fullscreen games may cover the tab.
  * Click ECO to toggle Eco mode.
  * **Left-click metrics**: Instantly launches **Windows Task Manager** (`taskmgr.exe`).
  * **Right-Click**: Opens a native Rust popup menu (completely replacing default Windows taskbar popups):
    * `Open Task Manager`
    * `⚡ Electricity Rate ($/kWh)` Submenu:
      * Quick presets: `$0.12`, `$0.16`, `$0.20`, `$0.28`, `$0.36 / kWh`
      * `Custom Rate (Input Box)...`: Opens an input prompt to enter your exact local electric utility rate.
    * `Run on Startup` *(checked if registered in `HKCU\...\Run`)*
    * `Exit Sentinel`
* **🪶 Ultra-Lightweight Footprint**:
  * **Single Standalone Binary**: `taskbar-sentinel.exe` is only **~364 KB**!
  * **Zero CPU Overhead**: Refreshes on a clean 1,000 ms timer with double-buffered GDI rendering for 100% flicker-free draws.

---

## Project Structure

```text
F:\Github\Website\public\Glue\RustStudy\taskbar-sentinel\
├── Cargo.toml               # Release profile optimizations (LTO, opt-level=z, strip=true)
├── taskbar-sentinel.exe     # Standalone release executable (~364 KB)
├── README.md                # Documentation
└── src/
    ├── main.rs              # Windows subsystem entry point (zero console flicker)
    ├── menu.rs              # Native Win32 context menu, rate settings, & registry manager
    ├── power.rs             # NVIDIA NVML live board power sampler & Ryzen dynamic model
    ├── telemetry.rs         # Win32 GetSystemTimes, GlobalMemoryStatusEx, PDH, and cost engine
    └── window.rs            # Topmost rounded pill window & double-buffered GDI renderer
```

---

## Quick Usage

* **To Run Manually:** Double-click `taskbar-sentinel.exe`.
* **To Change Electricity Rate:** Right-click the widget $\rightarrow$ `⚡ Electricity Rate` $\rightarrow$ pick a preset or click `Custom Rate`.
* **To Enable Startup on Boot:** Right-click the widget $\rightarrow$ click `Run on Startup`.
* **To Exit:** Right-click the widget $\rightarrow$ click `Exit Sentinel`.

---

## Building from Source

Double-click rebuild.bat with Rust installed on Windows. It builds the locked release first, stops matching copies from this folder in your session, replaces the executable and starts it. Save any open rate edits first.

Only one instance runs per Windows session. The startup menu controls the Run registry entry only. A separate Startup shortcut can still start Sentinel when that option is off.
