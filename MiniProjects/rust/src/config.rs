use notify::{EventKind, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::PostMessageW;

pub const WM_APP_TRAY: u32 = 0x8001;
pub const WM_APP_RELOAD_SHADERS: u32 = 0x8002;
pub const WM_APP_RELOAD_CONFIG: u32 = 0x8003;
pub const WM_APP_OCCLUSION_EVENT: u32 = 0x8004;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppConfig {
    pub active_shader: String,
    pub particles_shader: String,
    pub blit_shader: String,
    pub target_fps: u32,
    pub battery_saver_fps: u32,
    pub render_scale: f32,
    pub particle_count: u32,
    pub occlusion_coverage_threshold: f32,
    pub pause_on_occlusion: bool,
    pub pause_on_battery_saver: bool,
    pub pause_on_session_lock: bool,
    pub pause_on_display_off: bool,
    pub cursor_reactivity: bool,
    pub cursor_strength: f32,
    pub active_preset: usize,
    pub auto_cycle_presets: bool,
    pub preset_cycle_seconds: u32,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            active_shader: "shaders/singularity.wgsl".to_string(),
            particles_shader: "shaders/particles.wgsl".to_string(),
            blit_shader: "shaders/blit.wgsl".to_string(),
            target_fps: 60,
            battery_saver_fps: 15,
            render_scale: 0.75,
            particle_count: 16384,
            occlusion_coverage_threshold: 0.95,
            pause_on_occlusion: true,
            pause_on_battery_saver: true,
            pause_on_session_lock: true,
            pause_on_display_off: true,
            cursor_reactivity: true,
            cursor_strength: 0.35,
            active_preset: 0,
            auto_cycle_presets: true,
            preset_cycle_seconds: 180,
        }
    }
}

impl AppConfig {
    pub fn sanitize(&mut self) {
        self.target_fps = self.target_fps.clamp(1, 240);
        self.battery_saver_fps = self.battery_saver_fps.clamp(1, 60);
        self.render_scale = self.render_scale.clamp(0.25, 1.0);
        // Align particle count to compute workgroup size (64).
        let clamped_particles = self.particle_count.clamp(256, 131_072);
        self.particle_count = ((clamped_particles + 63) / 64) * 64;
        self.occlusion_coverage_threshold = self.occlusion_coverage_threshold.clamp(0.50, 1.0);
        self.cursor_strength = self.cursor_strength.clamp(0.0, 2.0);
        self.active_preset = self.active_preset % crate::presets::PRESETS.len();
        self.preset_cycle_seconds = self.preset_cycle_seconds.clamp(15, 3600);
    }
}

/// Resolves the project/runtime root containing `config.toml` and `shaders/`.
/// Checks exe directory first, then parent dirs (useful for `target/release`), then CWD.
pub fn resolve_base_dir() -> PathBuf {
    if let Ok(exe_path) = std::env::current_exe() {
        let mut dir = exe_path.parent().map(Path::to_path_buf);
        for _ in 0..3 {
            if let Some(candidate) = dir {
                if candidate.join("shaders").is_dir() || candidate.join("config.toml").is_file() {
                    return candidate;
                }
                dir = candidate.parent().map(Path::to_path_buf);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("shaders").is_dir() || cwd.join("config.toml").is_file() {
            return cwd;
        }
        return cwd;
    }
    PathBuf::from(".")
}

pub fn config_file_path(base_dir: &Path) -> PathBuf {
    let local = base_dir.join("config.toml");
    if local.is_file() {
        return local;
    }
    if let Ok(app_data) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(app_data).join("SingularityWallpaper");
        let app_cfg = dir.join("config.toml");
        if app_cfg.is_file() {
            return app_cfg;
        }
    }
    local
}

pub fn load_config(path: &Path) -> AppConfig {
    let mut cfg = match fs::read_to_string(path) {
        Ok(text) => toml::from_str::<AppConfig>(&text).unwrap_or_default(),
        Err(_) => AppConfig::default(),
    };
    cfg.sanitize();
    cfg
}

pub fn save_config(path: &Path, cfg: &AppConfig) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    let body = toml::to_string_pretty(cfg)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    fs::write(path, body)
}

pub fn resolve_shader_path(base_dir: &Path, configured: &str) -> PathBuf {
    let p = PathBuf::from(configured);
    if p.is_absolute() {
        p
    } else {
        base_dir.join(p)
    }
}

pub struct FileWatcherGuard {
    _watcher: notify::RecommendedWatcher,
}

pub fn start_hot_reload_watcher(
    control_hwnd: HWND,
    base_dir: &Path,
    config_path: &Path,
) -> Option<FileWatcherGuard> {
    let hwnd_raw = control_hwnd.0 as isize;
    let config_name = config_path
        .file_name()
        .map(|s| s.to_os_string())
        .unwrap_or_default();
    let shaders_dir = base_dir.join("shaders");

    let (tx, rx) = mpsc::channel::<bool>();

    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(event) = res {
            match event.kind {
                EventKind::Modify(_) | EventKind::Create(_) | EventKind::Remove(_) => {
                    let is_config = event
                        .paths
                        .iter()
                        .any(|p| p.file_name() == Some(config_name.as_os_str()));
                    let is_shader = event
                        .paths
                        .iter()
                        .any(|p| p.extension().and_then(|e| e.to_str()) == Some("wgsl"));
                    if is_config {
                        let _ = tx.send(true);
                    }
                    if is_shader {
                        let _ = tx.send(false);
                    }
                }
                _ => {}
            }
        }
    })
    .ok()?;

    if let Some(cfg_parent) = config_path.parent() {
        if cfg_parent.exists() {
            let _ = watcher.watch(cfg_parent, RecursiveMode::NonRecursive);
        }
    }
    if shaders_dir.is_dir() {
        let _ = watcher.watch(&shaders_dir, RecursiveMode::NonRecursive);
    }

    // Debounce file save bursts (editors often write twice on save).
    std::thread::Builder::new()
        .name("hot-reload-debounce".to_string())
        .spawn(move || {
            let mut pending_config = false;
            let mut pending_shader = false;
            let mut last_event: Option<Instant> = None;

            loop {
                let timeout = if last_event.is_some() {
                    Duration::from_millis(120)
                } else {
                    Duration::from_secs(60)
                };

                match rx.recv_timeout(timeout) {
                    Ok(is_cfg) => {
                        if is_cfg {
                            pending_config = true;
                        } else {
                            pending_shader = true;
                        }
                        last_event = Some(Instant::now());
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if let Some(t) = last_event {
                            if t.elapsed() >= Duration::from_millis(100) {
                                let target = HWND(hwnd_raw as *mut std::ffi::c_void);
                                unsafe {
                                    if pending_config {
                                        let _ = PostMessageW(
                                            Some(target),
                                            WM_APP_RELOAD_CONFIG,
                                            WPARAM(0),
                                            LPARAM(0),
                                        );
                                    }
                                    if pending_shader {
                                        let _ = PostMessageW(
                                            Some(target),
                                            WM_APP_RELOAD_SHADERS,
                                            WPARAM(0),
                                            LPARAM(0),
                                        );
                                    }
                                }
                                pending_config = false;
                                pending_shader = false;
                                last_event = None;
                            }
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        })
        .ok()?;

    Some(FileWatcherGuard { _watcher: watcher })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_clamps_out_of_bounds_values() {
        let mut cfg = AppConfig {
            target_fps: 0,
            battery_saver_fps: 999,
            render_scale: 5.0,
            particle_count: 100,
            occlusion_coverage_threshold: 0.1,
            cursor_strength: -2.0,
            ..Default::default()
        };
        cfg.sanitize();
        assert_eq!(cfg.target_fps, 1);
        assert_eq!(cfg.battery_saver_fps, 60);
        assert!((cfg.render_scale - 1.0).abs() < f32::EPSILON);
        assert_eq!(cfg.particle_count, 256);
        assert!((cfg.occlusion_coverage_threshold - 0.5).abs() < f32::EPSILON);
        assert!((cfg.cursor_strength - 0.0).abs() < f32::EPSILON);
    }

    #[test]
    fn sanitize_aligns_particles_to_workgroup_64() {
        let mut cfg = AppConfig {
            particle_count: 1000,
            ..Default::default()
        };
        cfg.sanitize();
        assert_eq!(cfg.particle_count % 64, 0);
        assert_eq!(cfg.particle_count, 1024);
    }

    #[test]
    fn config_toml_round_trip() {
        let cfg = AppConfig::default();
        let serialized = toml::to_string_pretty(&cfg).expect("serialize config");
        let mut parsed: AppConfig = toml::from_str(&serialized).expect("deserialize config");
        parsed.sanitize();
        assert_eq!(parsed.target_fps, cfg.target_fps);
        assert_eq!(parsed.particle_count, cfg.particle_count);
        assert_eq!(parsed.active_shader, cfg.active_shader);
    }
}
