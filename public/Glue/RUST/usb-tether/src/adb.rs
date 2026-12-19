use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::logger::log;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct AdbResult {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct AndroidDevice {
    pub serial: String,
    pub state: String,
    pub model: String,
    pub device: String,
    pub transport_id: String,
}

/// Runs an ADB command with CREATE_NO_WINDOW and an explicit timeout.
pub fn run_adb(adb_path: &Path, args: &[&str], timeout_secs: u64) -> Result<AdbResult, String> {
    let mut cmd = Command::new(adb_path);
    cmd.args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn ADB: {}", e))?;
    let start = Instant::now();
    let timeout = Duration::from_secs(timeout_secs);

    // Drain both pipes while the child runs. dumpsys can exceed the Windows pipe buffer.
    fn drain(mut pipe: impl Read + Send + 'static) -> thread::JoinHandle<Vec<u8>> {
        thread::spawn(move || {
            let mut data = Vec::new();
            let _ = pipe.read_to_end(&mut data);
            data
        })
    }
    let out = drain(child.stdout.take().unwrap());
    let err = drain(child.stderr.take().unwrap());
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let stdout_bytes = out.join().unwrap_or_default();
                let stderr_bytes = err.join().unwrap_or_default();
                let stdout = String::from_utf8_lossy(&stdout_bytes).trim().to_string();
                let stderr = String::from_utf8_lossy(&stderr_bytes).trim().to_string();
                return Ok(AdbResult {
                    exit_code: status.code().unwrap_or(-1),
                    stdout,
                    stderr,
                });
            }
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("Command timed out after {}s: adb {:?}", timeout_secs, args));
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(e) => return Err(format!("Error waiting for ADB child: {}", e)),
        }
    }
}

/// Discovers adb.exe from candidate locations according to AGENTS.md / specifications.
pub fn find_adb(exe_dir: &Path) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    // 0. Unified RUST platform-tools (laptop / portable installation)
    candidates.push(exe_dir.join(r"..\platform-tools\adb.exe"));
    candidates.push(exe_dir.join(r"platform-tools\adb.exe"));

    // 1. Relative to exe directory: ../../Daemons/USBTethering/platform-tools/adb.exe
    candidates.push(exe_dir.join(r"..\..\Daemons\USBTethering\platform-tools\adb.exe"));
    // 2. Relative to current dir if running from workspace
    candidates.push(PathBuf::from(r"F:\Github\Website\public\Glue\Daemons\USBTethering\platform-tools\adb.exe"));
    // 3. Bundled in local platform-tools directory
    candidates.push(exe_dir.join(r"platform-tools\adb.exe"));
    // 4. Candidate in user's Android SDK (%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe)
    if let Ok(local_appdata) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local_appdata).join(r"Android\Sdk\platform-tools\adb.exe"));
    }
    // 5. Common root install C:\platform-tools\adb.exe
    candidates.push(PathBuf::from(r"C:\platform-tools\adb.exe"));

    // 6. System PATH candidates
    if let Ok(path_var) = std::env::var("PATH") {
        for entry in path_var.split(';') {
            let trimmed = entry.trim();
            if !trimmed.is_empty() {
                candidates.push(PathBuf::from(trimmed).join("adb.exe"));
            }
        }
    }

    // Evaluate each candidate
    for cand in candidates {
        if cand.is_file() {
            // Verify execution
            if let Ok(res) = run_adb(&cand, &["version"], 5) {
                if res.exit_code == 0 {
                    if let Ok(canonical) = cand.canonicalize() {
                        // Canonicalize might prepend \\?\ on Windows
                        let clean_str = canonical.to_string_lossy().replace(r"\\?\", "");
                        return Some(PathBuf::from(clean_str));
                    }
                    return Some(cand);
                }
            }
        }
    }

    // Final fallback: plain "adb"
    if let Ok(res) = run_adb(Path::new("adb"), &["version"], 5) {
        if res.exit_code == 0 {
            return Some(PathBuf::from("adb"));
        }
    }

    None
}

/// Parses the output of `adb devices -l` to identify all connected Android devices.
pub fn get_connected_devices(adb_path: &Path) -> Vec<AndroidDevice> {
    let mut devices = Vec::new();
    let res = match run_adb(adb_path, &["devices", "-l"], 6) {
        Ok(r) => r,
        Err(_) => return devices,
    };

    if res.exit_code != 0 {
        return devices;
    }

    for line in res.stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("List of devices") || trimmed.starts_with('*') {
            continue;
        }

        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 2 {
            continue;
        }

        let serial = parts[0].to_string();
        let state = parts[1].to_string();

        let mut product = String::new();
        let mut model = String::new();
        let mut device = String::new();
        let mut transport_id = String::new();

        for part in &parts[2..] {
            if let Some(val) = part.strip_prefix("product:") {
                product = val.to_string();
            } else if let Some(val) = part.strip_prefix("model:") {
                model = val.to_string();
            } else if let Some(val) = part.strip_prefix("device:") {
                device = val.to_string();
            } else if let Some(val) = part.strip_prefix("transport_id:") {
                transport_id = val.to_string();
            }
        }

        // If model or device wasn't in device line, fetch via getprop
        if state == "device" {
            if model.is_empty() {
                if let Ok(m) = run_adb(adb_path, &["-s", &serial, "shell", "getprop", "ro.product.model"], 4) {
                    model = m.stdout;
                }
            }
            if device.is_empty() {
                if let Ok(d) = run_adb(adb_path, &["-s", &serial, "shell", "getprop", "ro.product.device"], 4) {
                    device = d.stdout;
                }
            }
        }

        devices.push(AndroidDevice {
            serial,
            state,
            model: if model.is_empty() { product } else { model },
            device,
            transport_id,
        });
    }

    devices
}

fn active_usb(dump: &str) -> bool {
    dump.lines().any(|line| {
        let mut fields = line.split_whitespace();
        matches!(fields.next(), Some("ncm0" | "rndis0" | "usb0"))
            && fields.next() == Some("-")
            && fields.next() == Some("TetheredState")
    })
}

pub fn is_usb_tethering_active(adb_path: &Path) -> bool {
    run_adb(adb_path, &["shell", "dumpsys", "tethering"], 8)
        .is_ok_and(|r| r.exit_code == 0 && active_usb(&r.stdout))
}

#[test]
fn usb_status_ignores_history_and_hotspots() {
    assert!(active_usb("    ncm0 - TetheredState - lastError = 0"));
    assert!(!active_usb("wlan0 - TetheredState\nncm0 - AvailableState\nlog: ncm0 - TetheredState"));
}

/// Attempts kernel gadget switch (NCM/RNDIS).
fn toggle_gadget(adb_path: &Path) -> bool {
    log("Attempting kernel gadget function switch (NCM/RNDIS)...");
    // svc accepts a single function. Android manages the debugging function itself.
    let modes = ["ncm", "rndis"];
    for mode in &modes {
        if is_usb_tethering_active(adb_path) { return true; }
        let result = run_adb(adb_path, &["shell", "svc", "usb", "setFunctions", mode], 8);
        if result.is_err() {
            log("USB command interrupted. Waiting for ADB to reconnect.");
        }
        // Allow the device to enumerate and Android to start its network service.
        for _ in 0..5 {
            thread::sleep(Duration::from_secs(1));
            if is_usb_tethering_active(adb_path) {
                log(&format!("USB tethering verified after requesting {}", mode));
                return true;
            }
        }
        let Ok(current) = run_adb(adb_path, &["shell", "svc", "usb", "getFunctions"], 5) else { break };
        if current.exit_code != 0 || current.stdout.contains("ncm") || current.stdout.contains("rndis") {
            log("USB function active or ADB unavailable. Skipping further function changes.");
            break;
        }
    }
    false
}

/// Extracts XML bounding box `[x1,y1][x2,y2]` and returns center `(tap_x, tap_y)`.
fn parse_bounds_center(bounds_str: &str) -> Option<(i32, i32)> {
    // Format: "[x1,y1][x2,y2]"
    let parts: Vec<&str> = bounds_str.split(&['[', ']', ','][..]).filter(|s| !s.is_empty()).collect();
    if parts.len() == 4 {
        let x1: i32 = parts[0].parse().ok()?;
        let y1: i32 = parts[1].parse().ok()?;
        let x2: i32 = parts[2].parse().ok()?;
        let y2: i32 = parts[3].parse().ok()?;
        return Some(((x1 + x2) / 2, (y1 + y2) / 2));
    }
    None
}

/// UI Automation fallback: dumps hierarchy, finds toggle, taps coordinates.
fn toggle_ui(adb_path: &Path) -> bool {
    log("Attempting TetherSettings UI automation...");
    // Wake screen and unlock if keyguard is on
    let unlocked = run_adb(adb_path, &["shell", "dumpsys", "window", "policy"], 6)
        .is_ok_and(|r| r.exit_code == 0 && r.stdout.lines().any(|l| l.trim() == "showing=false"));
    if !unlocked {
        log("Keyguard locked or unknown. Skipping Settings automation.");
        return false;
    }

    // Launch Hotspot & tethering settings page
    let _ = run_adb(adb_path, &["shell", "am", "start", "-n", "com.android.settings/.TetherSettings"], 8);
    thread::sleep(Duration::from_millis(1200));

    // Dump UI hierarchy
    let _ = run_adb(adb_path, &["shell", "uiautomator", "dump", "/data/local/tmp/uidump.xml"], 10);
    let dump = run_adb(adb_path, &["shell", "cat", "/data/local/tmp/uidump.xml"], 10);
    let _ = run_adb(adb_path, &["shell", "rm", "-f", "/data/local/tmp/uidump.xml"], 5);

    if let Ok(res) = dump {
        if res.exit_code == 0 && res.stdout.contains("com.android.settings") {
            let xml = res.stdout;
            let mut target_tap: Option<(i32, i32)> = None;

            for line in xml.split("/>") {
                let line_l = line.to_lowercase();
                if line_l.contains("com.android.settings") && (line_l.contains("usb tethering") || line_l.contains("usb-tethering")) {
                    if line_l.contains(r#"checked="true""#) {
                        log("USB tethering toggle is already ON in UI.");
                        let _ = run_adb(adb_path, &["shell", "input", "keyevent", "3"], 5);
                        return true;
                    }
                    if let Some(pos) = line.find(r#"bounds=""#) {
                        let rest = &line[pos + 8..];
                        if let Some(end) = rest.find('"') {
                            if let Some(center) = parse_bounds_center(&rest[..end]) {
                                target_tap = Some(center);
                                break;
                            }
                        }
                    }
                }
            }

            if let Some((x, y)) = target_tap {
                log(&format!("Tapping USB tethering toggle switch at ({}, {})...", x, y));
                let _ = run_adb(adb_path, &["shell", "input", "tap", &x.to_string(), &y.to_string()], 5);
                thread::sleep(Duration::from_millis(1000));
                let _ = run_adb(adb_path, &["shell", "input", "keyevent", "3"], 5); // Return to home

                if is_usb_tethering_active(adb_path) {
                    log("USB tethering enabled successfully via UI toggle.");
                    return true;
                }
            }
        }
    }

    let _ = run_adb(adb_path, &["shell", "input", "keyevent", "3"], 5); // Home
    false
}

/// Connectivity service commands (Android 11+).
fn toggle_cmd(adb_path: &Path) -> bool {
    log("Checking Android tethering command support...");
    let supported = run_adb(adb_path, &["shell", "cmd", "connectivity", "help"], 5)
        .is_ok_and(|r| r.stdout.contains("start-tethering"));
    if !supported { return false; }
    let _ = run_adb(adb_path, &["shell", "cmd", "connectivity", "start-tethering", "1"], 6);
    thread::sleep(Duration::from_millis(1000));
    if is_usb_tethering_active(adb_path) {
        log("USB tethering enabled via cmd connectivity.");
        return true;
    }

    let _ = run_adb(adb_path, &["shell", "cmd", "tethering", "start-tethering", "1"], 6);
    thread::sleep(Duration::from_millis(1000));
    if is_usb_tethering_active(adb_path) {
        log("USB tethering enabled via cmd tethering.");
        return true;
    }

    false
}

/// Multi-tier tethering activation sequence.
pub fn activate_usb_tethering(adb_path: &Path) -> bool {
    if is_usb_tethering_active(adb_path) {
        log("USB tethering is already active.");
        return true;
    }

    log("Activating USB tethering on connected device...");

    // Never change USB functions on an ambiguous or unavailable status.
    let Ok(status) = run_adb(adb_path, &["shell", "dumpsys", "tethering"], 8) else { return false };
    if status.exit_code != 0 || !status.stdout.contains("Tether state") {
        log("Cannot verify tethering status. Leaving USB unchanged.");
        return false;
    }
    if active_usb(&status.stdout) || toggle_cmd(adb_path) || toggle_gadget(adb_path) || toggle_ui(adb_path) {
        return true;
    }

    // Final verification check
    if is_usb_tethering_active(adb_path) {
        log("USB tethering verified active.");
        return true;
    }

    log("Notice: USB tethering could not be toggled automatically.");
    log("Tip: On your phone, go to Developer Options -> 'Default USB configuration' -> select 'USB tethering'.");
    false
}
