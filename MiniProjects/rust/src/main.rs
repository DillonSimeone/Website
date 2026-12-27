#![windows_subsystem = "windows"]

mod cli;
mod config;
mod desktop_host;
mod engine;
mod power_occlusion;
mod presets;
mod tray;

use cli::{parse_args, LaunchMode};
use config::{
    config_file_path, load_config, resolve_base_dir, save_config, start_hot_reload_watcher,
    AppConfig, WM_APP_OCCLUSION_EVENT, WM_APP_RELOAD_CONFIG, WM_APP_RELOAD_SHADERS, WM_APP_TRAY,
};
use desktop_host::{
    attach_desktop_host, create_control_window, create_preview_viewport_window,
    create_unified_screensaver_window, create_unified_wallpaper_window, cursor_position,
    enable_per_monitor_dpi, enumerate_monitors, hide_cursor, install_screensaver,
    is_run_at_startup, restore_desktop_wallpaper, set_run_at_startup, show_cursor,
    uninstall_screensaver, virtual_desktop_bounds, MonitorInfo,
};
use engine::{PresetDirector, RenderEngine};
use power_occlusion::{
    handle_power_broadcast, handle_session_change, register_hooks, OcclusionScratch, PauseReason,
    PowerAndSessionState,
};
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tray::{TrayCommand, TrayIcon};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Media::{timeBeginPeriod, timeEndPeriod};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect, GetMessageW, GetWindowLongPtrW,
    IsWindow, MessageBoxW, MsgWaitForMultipleObjectsEx, PeekMessageW, PostQuitMessage,
    RegisterWindowMessageW, SetWindowLongPtrW, TranslateMessage, GWLP_USERDATA, MB_ICONERROR,
    MB_ICONINFORMATION, MB_OK, MSG, MWMO_INPUTAVAILABLE, PM_REMOVE, QS_ALLINPUT, SW_SHOWNORMAL,
    WM_CLOSE, WM_DESTROY, WM_DISPLAYCHANGE, WM_KEYDOWN, WM_LBUTTONDOWN, WM_MBUTTONDOWN,
    WM_MOUSEMOVE, WM_POWERBROADCAST, WM_QUIT, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN,
    WM_WTSSESSION_CHANGE,
};

static TASKBAR_CREATED_MSG: OnceLock<u32> = OnceLock::new();
static SCREENSAVER_START_POS: OnceLock<(i32, i32, Instant)> = OnceLock::new();

#[derive(Debug, Clone, Copy)]
enum ControlEvent {
    TrayRightClick,
    ReloadConfig,
    ReloadShaders,
    OcclusionChanged,
    DisplayChanged,
    ExplorerRestarted,
    SessionChange(WPARAM),
    PowerBroadcast(WPARAM, LPARAM),
    Quit,
}

struct ControlMailbox {
    events: Vec<ControlEvent>,
}

struct TimerPeriodGuard;
impl TimerPeriodGuard {
    fn acquire() -> Self {
        unsafe {
            let _ = timeBeginPeriod(1);
        }
        Self
    }
}
impl Drop for TimerPeriodGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = timeEndPeriod(1);
        }
    }
}

fn main() {
    enable_per_monitor_dpi();
    let mode = parse_args(std::env::args());
    let base_dir = resolve_base_dir();

    match mode {
        LaunchMode::Wallpaper => {
            if let Err(err) = run_wallpaper_mode(&base_dir) {
                show_message_box("Singularity Wallpaper Error", &err, true);
            }
        }
        LaunchMode::ScreensaverFullscreen => {
            if let Err(err) = run_screensaver_fullscreen(&base_dir) {
                show_message_box("Singularity Screensaver Error", &err, true);
            }
        }
        LaunchMode::ScreensaverPreview(parent_raw) => {
            let _ = run_screensaver_preview(&base_dir, parent_raw);
        }
        LaunchMode::Configure => {
            open_config_in_editor(&base_dir);
        }
        LaunchMode::InstallScreensaver => match install_screensaver(&base_dir) {
            Ok(path) => show_message_box(
                "Singularity Screensaver Installed",
                &format!(
                    "Installed to:\n{}\n\nYou can test or adjust timeout in Windows Screen Saver Settings.",
                    path.display()
                ),
                false,
            ),
            Err(err) => show_message_box("Screensaver Install Failed", &err, true),
        },
        LaunchMode::UninstallScreensaver => match uninstall_screensaver() {
            Ok(()) => show_message_box(
                "Singularity Screensaver Removed",
                "Removed per-user screensaver registration.",
                false,
            ),
            Err(err) => show_message_box("Screensaver Removal Failed", &err, true),
        },
    }
}

unsafe extern "system" fn control_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut ControlMailbox;
    if !ptr.is_null() {
        let mailbox = &mut *ptr;
        if let Some(&tb_msg) = TASKBAR_CREATED_MSG.get() {
            if tb_msg != 0 && msg == tb_msg {
                mailbox.events.push(ControlEvent::ExplorerRestarted);
                return LRESULT(0);
            }
        }
        match msg {
            WM_APP_TRAY => {
                if lparam.0 as u32 == WM_RBUTTONUP {
                    mailbox.events.push(ControlEvent::TrayRightClick);
                }
                return LRESULT(0);
            }
            WM_APP_RELOAD_CONFIG => {
                mailbox.events.push(ControlEvent::ReloadConfig);
                return LRESULT(0);
            }
            WM_APP_RELOAD_SHADERS => {
                mailbox.events.push(ControlEvent::ReloadShaders);
                return LRESULT(0);
            }
            WM_APP_OCCLUSION_EVENT => {
                mailbox.events.push(ControlEvent::OcclusionChanged);
                return LRESULT(0);
            }
            WM_DISPLAYCHANGE => {
                mailbox.events.push(ControlEvent::DisplayChanged);
                return LRESULT(0);
            }
            WM_WTSSESSION_CHANGE => {
                mailbox.events.push(ControlEvent::SessionChange(wparam));
                return LRESULT(0);
            }
            WM_POWERBROADCAST => {
                mailbox.events.push(ControlEvent::PowerBroadcast(wparam, lparam));
                return LRESULT(1);
            }
            WM_CLOSE | WM_DESTROY => {
                mailbox.events.push(ControlEvent::Quit);
                return LRESULT(0);
            }
            _ => {}
        }
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

unsafe extern "system" fn screensaver_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_MOUSEMOVE => {
            if let Some((sx, sy, started)) = SCREENSAVER_START_POS.get() {
                if started.elapsed() > Duration::from_millis(450) {
                    if let Some((cx, cy)) = cursor_position() {
                        let dx = (cx - sx).abs();
                        let dy = (cy - sy).abs();
                        if dx > 8 || dy > 8 {
                            PostQuitMessage(0);
                        }
                    }
                }
            }
            LRESULT(0)
        }
        WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_KEYDOWN | WM_SYSKEYDOWN => {
            if let Some((_, _, started)) = SCREENSAVER_START_POS.get() {
                if started.elapsed() > Duration::from_millis(250) {
                    PostQuitMessage(0);
                }
            }
            LRESULT(0)
        }
        WM_CLOSE => {
            let _ = DestroyWindow(hwnd);
            PostQuitMessage(0);
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn run_wallpaper_mode(base_dir: &Path) -> Result<(), String> {
    unsafe {
        let _mutex = CreateMutexW(None, false, w!("Local\\SingularityWallpaperMutex"))
            .map_err(|e| format!("CreateMutexW failed: {e}"))?;
        if GetLastError() == ERROR_ALREADY_EXISTS {
            return Ok(());
        }
    }

    let _timer_guard = TimerPeriodGuard::acquire();
    let tb_msg = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
    let _ = TASKBAR_CREATED_MSG.set(tb_msg);

    let cfg_path = config_file_path(base_dir);
    let mut cfg = load_config(&cfg_path);

    let mut mailbox = Box::new(ControlMailbox {
        events: Vec::with_capacity(16),
    });
    let control_hwnd = create_control_window(control_wnd_proc)?;
    unsafe {
        SetWindowLongPtrW(
            control_hwnd,
            GWLP_USERDATA,
            (&mut *mailbox as *mut ControlMailbox) as isize,
        );
    }

    let mut tray = TrayIcon::new(control_hwnd)?;
    let _hooks = register_hooks(control_hwnd);
    let _watcher = start_hot_reload_watcher(control_hwnd, base_dir, &cfg_path);

    let mut monitors = enumerate_monitors();
    let mut engine = build_wallpaper_engine(&monitors, base_dir, &cfg)?;
    let mut director = PresetDirector::new(cfg.active_preset);
    let mut power_state = PowerAndSessionState::default();
    let mut occlusion_scratch = OcclusionScratch::new();
    let mut occluded_flags = vec![false; monitors.len()];

    let mut last_occlusion_check = Instant::now() - Duration::from_secs(5);
    let mut next_frame_at = Instant::now();
    let mut last_frame_time = Instant::now();
    let mut last_tip_update = Instant::now() - Duration::from_secs(2);
    let mut measured_fps = cfg.target_fps as f32;
    let mut last_status = PauseReason::Active;
    let mut last_active_count = monitors.len();

    let mut running = true;
    while running {
        let mut msg = MSG::default();
        unsafe {
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    running = false;
                    break;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        if !running {
            break;
        }

        let mut need_occlusion_refresh =
            last_occlusion_check.elapsed() >= Duration::from_millis(500);
        let mut need_rebuild = false;

        for ev in mailbox.events.drain(..) {
            match ev {
                ControlEvent::Quit => {
                    running = false;
                }
                ControlEvent::OcclusionChanged => {
                    need_occlusion_refresh = true;
                }
                ControlEvent::DisplayChanged | ControlEvent::ExplorerRestarted => {
                    need_rebuild = true;
                }
                ControlEvent::SessionChange(wp) => {
                    handle_session_change(&mut power_state, WM_WTSSESSION_CHANGE, wp);
                }
                ControlEvent::PowerBroadcast(wp, lp) => {
                    handle_power_broadcast(&mut power_state, wp, lp);
                }
                ControlEvent::ReloadConfig => {
                    cfg = load_config(&cfg_path);
                    director.jump_to(cfg.active_preset);
                    engine.apply_config_changes(&cfg);
                    if let Err(err) = engine.reload_shaders(base_dir, &cfg) {
                        tray.show_balloon("Shader Reload Error", &err, true);
                    }
                    need_occlusion_refresh = true;
                }
                ControlEvent::ReloadShaders => {
                    if let Err(err) = engine.reload_shaders(base_dir, &cfg) {
                        tray.show_balloon("WGSL Error (Kept Previous)", &err, true);
                    }
                }
                ControlEvent::TrayRightClick => {
                    let scr_installed = is_screensaver_installed();
                    let startup = is_run_at_startup();
                    if let Some(cmd) = tray.show_context_menu(
                        &cfg,
                        last_status,
                        power_state.manual_paused,
                        last_active_count,
                        monitors.len(),
                        director.target_idx,
                        measured_fps,
                        scr_installed,
                        startup,
                    ) {
                        handle_tray_command(
                            cmd,
                            &mut cfg,
                            &cfg_path,
                            base_dir,
                            &mut director,
                            &mut power_state,
                            &mut engine,
                            &mut tray,
                            &mut running,
                        );
                    }
                }
            }
        }
        if !running {
            break;
        }

        if need_rebuild {
            unsafe {
                let _ = DestroyWindow(engine.canvas_hwnd);
            }
            monitors = enumerate_monitors();
            if let Ok(new_engine) = build_wallpaper_engine(&monitors, base_dir, &cfg) {
                engine = new_engine;
                occluded_flags = vec![false; monitors.len()];
                need_occlusion_refresh = true;
            }
        }

        if need_occlusion_refresh && cfg.pause_on_occlusion {
            if occluded_flags.len() != monitors.len() {
                occluded_flags.resize(monitors.len(), false);
            }
            occlusion_scratch.evaluate_monitors(
                &monitors,
                cfg.occlusion_coverage_threshold,
                &mut occluded_flags,
            );
            for (slot, &occ) in engine.slots.iter_mut().zip(occluded_flags.iter()) {
                slot.is_occluded = occ;
            }
            last_occlusion_check = Instant::now();
        } else if !cfg.pause_on_occlusion {
            for slot in &mut engine.slots {
                slot.is_occluded = false;
            }
        }

        let active_count = engine.active_slot_count();
        let status = if let Some(global) = power_state.global_pause_reason(&cfg) {
            global
        } else if active_count == 0 {
            PauseReason::AllMonitorsOccluded
        } else {
            PauseReason::Active
        };

        if status != last_status
            || active_count != last_active_count
            || (status == PauseReason::Active && last_tip_update.elapsed() >= Duration::from_secs(2))
        {
            last_status = status;
            last_active_count = active_count;
            last_tip_update = Instant::now();
            let tip = if status == PauseReason::Active {
                format!(
                    "Singularity: {} | {:.0} FPS ({}/{})",
                    director.active_name(),
                    measured_fps,
                    active_count,
                    monitors.len()
                )
            } else {
                format!(
                    "Singularity - {} ({}/{})",
                    status.label(),
                    active_count,
                    monitors.len()
                )
            };
            tray.update_tooltip(&tip);
        }

        if status != PauseReason::Active {
            let wait_ms = if status == PauseReason::AllMonitorsOccluded {
                500u32
            } else {
                0xFFFF_FFFFu32
            };
            unsafe {
                if wait_ms == 0xFFFF_FFFF {
                    let r = GetMessageW(&mut msg, None, 0, 0);
                    if r.0 <= 0 {
                        running = false;
                    } else {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                } else {
                    let _ = MsgWaitForMultipleObjectsEx(
                        None,
                        wait_ms,
                        QS_ALLINPUT,
                        MWMO_INPUTAVAILABLE,
                    );
                }
            }
            let now = Instant::now();
            last_frame_time = now;
            next_frame_at = now;
            continue;
        }

        let fps = power_state.effective_fps(&cfg).max(1);
        let frame_budget = Duration::from_secs_f64(1.0 / (fps as f64));
        let now = Instant::now();

        if now >= next_frame_at {
            let elapsed = now.duration_since(last_frame_time);
            let dt = elapsed.as_secs_f32().clamp(0.001, 0.05);
            let inst_fps = 1.0 / elapsed.as_secs_f32().max(0.001);
            measured_fps = measured_fps * 0.9 + inst_fps * 0.1;

            last_frame_time = now;
            // Advance target cadence cleanly without accumulating drift across long stalls.
            next_frame_at = (next_frame_at + frame_budget).max(now);

            let (params, changed) = director.update(dt, &cfg);
            if changed {
                cfg.active_preset = director.target_idx;
            }
            engine.render_active_slots(dt, &cfg, &params, true);
        } else {
            let remaining = next_frame_at - now;
            if remaining > Duration::from_millis(2) {
                let sleep_ms = (remaining - Duration::from_millis(1)).as_millis().max(1) as u32;
                unsafe {
                    let _ = MsgWaitForMultipleObjectsEx(
                        None,
                        sleep_ms,
                        QS_ALLINPUT,
                        MWMO_INPUTAVAILABLE,
                    );
                }
            } else {
                std::thread::yield_now();
            }
        }
    }

    drop(tray);
    unsafe {
        let _ = DestroyWindow(engine.canvas_hwnd);
    }
    drop(engine);
    unsafe {
        SetWindowLongPtrW(control_hwnd, GWLP_USERDATA, 0);
        let _ = DestroyWindow(control_hwnd);
    }
    restore_desktop_wallpaper();
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn handle_tray_command(
    cmd: TrayCommand,
    cfg: &mut AppConfig,
    cfg_path: &Path,
    base_dir: &Path,
    director: &mut PresetDirector,
    power_state: &mut PowerAndSessionState,
    engine: &mut RenderEngine,
    tray: &mut TrayIcon,
    running: &mut bool,
) {
    match cmd {
        TrayCommand::TogglePause => {
            power_state.manual_paused = !power_state.manual_paused;
        }
        TrayCommand::SelectPreset(idx) => {
            director.jump_to(idx);
            cfg.active_preset = director.target_idx;
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::NextPreset => {
            let idx = director.next_preset();
            cfg.active_preset = idx;
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::ToggleAutoCycle => {
            cfg.auto_cycle_presets = !cfg.auto_cycle_presets;
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::SetScale(pct) => {
            cfg.render_scale = (pct as f32) / 100.0;
            cfg.sanitize();
            engine.apply_config_changes(cfg);
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::SetFps(fps) => {
            cfg.target_fps = fps;
            cfg.sanitize();
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::ToggleCursor => {
            cfg.cursor_reactivity = !cfg.cursor_reactivity;
            let _ = save_config(cfg_path, cfg);
        }
        TrayCommand::ReloadShaders => {
            *cfg = load_config(cfg_path);
            engine.apply_config_changes(cfg);
            match engine.reload_shaders(base_dir, cfg) {
                Ok(()) => tray.show_balloon("Singularity", "Shaders reloaded.", false),
                Err(err) => tray.show_balloon("Shader Compile Error", &err, true),
            }
        }
        TrayCommand::OpenShadersFolder => {
            let shaders_dir = base_dir.join("shaders");
            let _ = std::fs::create_dir_all(&shaders_dir);
            open_shell_path(&shaders_dir);
        }
        TrayCommand::OpenConfig => {
            if !cfg_path.is_file() {
                let _ = save_config(cfg_path, cfg);
            }
            open_shell_path(cfg_path);
        }
        TrayCommand::ToggleScreensaverInstall => {
            if is_screensaver_installed() {
                match uninstall_screensaver() {
                    Ok(()) => tray.show_balloon(
                        "Screensaver Removed",
                        "Singularity.scr was removed from per-user settings.",
                        false,
                    ),
                    Err(err) => tray.show_balloon("Uninstall Failed", &err, true),
                }
            } else {
                match install_screensaver(base_dir) {
                    Ok(path) => tray.show_balloon(
                        "Screensaver Installed",
                        &format!("Registered {}", path.display()),
                        false,
                    ),
                    Err(err) => tray.show_balloon("Install Failed", &err, true),
                }
            }
        }
        TrayCommand::ToggleStartup => {
            let next = !is_run_at_startup();
            if let Err(err) = set_run_at_startup(next) {
                tray.show_balloon("Startup Setting Failed", &err, true);
            }
        }
        TrayCommand::Exit => {
            *running = false;
        }
    }
}

fn build_wallpaper_engine(
    monitors: &[MonitorInfo],
    base_dir: &Path,
    cfg: &AppConfig,
) -> Result<RenderEngine, String> {
    let host = attach_desktop_host()?;
    let virtual_rect = virtual_desktop_bounds(monitors);
    let canvas_hwnd = create_unified_wallpaper_window(&host, virtual_rect)?;
    RenderEngine::new(canvas_hwnd, virtual_rect, monitors, base_dir, cfg)
}

fn run_screensaver_fullscreen(base_dir: &Path) -> Result<(), String> {
    let _timer_guard = TimerPeriodGuard::acquire();
    let cfg_path = config_file_path(base_dir);
    let cfg = load_config(&cfg_path);
    let monitors = enumerate_monitors();
    if monitors.is_empty() {
        return Err("No displays found".to_string());
    }

    let start_pos = cursor_position().unwrap_or((0, 0));
    let _ = SCREENSAVER_START_POS.set((start_pos.0, start_pos.1, Instant::now()));
    hide_cursor();

    let virtual_rect = virtual_desktop_bounds(&monitors);
    let canvas_hwnd = create_unified_screensaver_window(virtual_rect, screensaver_wnd_proc)?;

    let mut engine = match RenderEngine::new(canvas_hwnd, virtual_rect, &monitors, base_dir, &cfg) {
        Ok(e) => e,
        Err(err) => {
            show_cursor();
            return Err(err);
        }
    };
    let mut director = PresetDirector::new(cfg.active_preset);

    let mut last_frame = Instant::now();
    let mut next_frame = Instant::now();
    let frame_budget = Duration::from_secs_f64(1.0 / (cfg.target_fps.max(1) as f64));
    let mut msg = MSG::default();
    let mut running = true;

    while running {
        unsafe {
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    running = false;
                    break;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        if !running {
            break;
        }

        let now = Instant::now();
        if now >= next_frame {
            let dt = now.duration_since(last_frame).as_secs_f32().clamp(0.001, 0.05);
            last_frame = now;
            next_frame = (next_frame + frame_budget).max(now);
            let (params, _) = director.update(dt, &cfg);
            engine.render_active_slots(dt, &cfg, &params, false);
        } else {
            let remaining = next_frame - now;
            if remaining > Duration::from_millis(2) {
                let sleep_ms = (remaining - Duration::from_millis(1)).as_millis().max(1) as u32;
                unsafe {
                    let _ = MsgWaitForMultipleObjectsEx(
                        None,
                        sleep_ms,
                        QS_ALLINPUT,
                        MWMO_INPUTAVAILABLE,
                    );
                }
            } else {
                std::thread::yield_now();
            }
        }
    }

    unsafe {
        let _ = DestroyWindow(engine.canvas_hwnd);
    }
    drop(engine);
    show_cursor();
    Ok(())
}

fn run_screensaver_preview(base_dir: &Path, parent_raw: isize) -> Result<(), String> {
    let cfg = load_config(&config_file_path(base_dir));
    let parent_hwnd = HWND(parent_raw as *mut c_void);
    let (hwnd, w, h) = create_preview_viewport_window(parent_raw)?;
    let rect = desktop_host::PixelRect {
        left: 0,
        top: 0,
        right: w,
        bottom: h,
    };
    let mon = MonitorInfo {
        monitor_rect: rect,
        work_rect: rect,
    };
    let mut engine = RenderEngine::new(hwnd, rect, &[mon], base_dir, &cfg)?;
    let mut director = PresetDirector::new(cfg.active_preset);

    let mut last_frame = Instant::now();
    let frame_budget = Duration::from_millis(33);
    let mut msg = MSG::default();

    loop {
        unsafe {
            if !IsWindow(Some(parent_hwnd)).as_bool() {
                break;
            }
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                if msg.message == WM_QUIT {
                    let _ = DestroyWindow(engine.canvas_hwnd);
                    return Ok(());
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            let mut rc = RECT::default();
            if GetClientRect(parent_hwnd, &mut rc).is_ok() {
                let cw = (rc.right - rc.left).max(1) as u32;
                let ch = (rc.bottom - rc.top).max(1) as u32;
                engine.resize_single_slot(cw, ch, 1.0);
            }
        }

        let now = Instant::now();
        let elapsed = now.duration_since(last_frame);
        if elapsed >= frame_budget {
            let dt = elapsed.as_secs_f32().clamp(0.001, 0.05);
            last_frame = now;
            let (params, _) = director.update(dt, &cfg);
            engine.render_active_slots(dt, &cfg, &params, false);
        } else {
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    unsafe {
        let _ = DestroyWindow(engine.canvas_hwnd);
    }
    Ok(())
}

fn open_config_in_editor(base_dir: &Path) {
    let cfg_path = config_file_path(base_dir);
    if !cfg_path.is_file() {
        let _ = save_config(&cfg_path, &AppConfig::default());
    }
    open_shell_path(&cfg_path);
}

fn open_shell_path(path: &Path) {
    let wide: Vec<u16> = path
        .to_string_lossy()
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(wide.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

fn is_screensaver_installed() -> bool {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let p = PathBuf::from(local_app_data)
            .join("SingularityWallpaper")
            .join("Singularity.scr");
        return p.is_file();
    }
    false
}

fn show_message_box(title: &str, body: &str, is_error: bool) {
    let t: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
    let b: Vec<u16> = body.encode_utf16().chain(std::iter::once(0)).collect();
    let flags = if is_error {
        MB_OK | MB_ICONERROR
    } else {
        MB_OK | MB_ICONINFORMATION
    };
    unsafe {
        let _ = MessageBoxW(None, PCWSTR(b.as_ptr()), PCWSTR(t.as_ptr()), flags);
    }
}
