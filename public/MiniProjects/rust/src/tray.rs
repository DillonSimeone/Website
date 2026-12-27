use crate::config::{AppConfig, WM_APP_TRAY};
use crate::power_occlusion::PauseReason;
use crate::presets::PRESETS;
use std::ffi::c_void;
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, POINT};
use windows::Win32::Graphics::Gdi::{CreateBitmap, DeleteObject};
use windows::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_ERROR, NIIF_INFO,
    NIM_ADD, NIM_DELETE, NIM_MODIFY, NOTIFYICONDATAW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreateIconIndirect, CreatePopupMenu, DestroyIcon, DestroyMenu, GetCursorPos,
    SetForegroundWindow, TrackPopupMenu, HICON, ICONINFO, MF_CHECKED, MF_GRAYED, MF_POPUP,
    MF_SEPARATOR, MF_STRING, MF_UNCHECKED, TPM_BOTTOMALIGN, TPM_LEFTALIGN, TPM_NONOTIFY,
    TPM_RETURNCMD,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayCommand {
    TogglePause,
    SelectPreset(usize),
    NextPreset,
    ToggleAutoCycle,
    SetScale(u32),
    SetFps(u32),
    ToggleCursor,
    ReloadShaders,
    OpenShadersFolder,
    OpenConfig,
    ToggleScreensaverInstall,
    ToggleStartup,
    Exit,
}

const ID_PAUSE: u32 = 1001;
const ID_NEXT_PRESET: u32 = 1002;
const ID_AUTO_CYCLE: u32 = 1003;
const ID_SCALE_100: u32 = 1010;
const ID_SCALE_75: u32 = 1011;
const ID_SCALE_50: u32 = 1012;
const ID_FPS_60: u32 = 1020;
const ID_FPS_30: u32 = 1021;
const ID_FPS_15: u32 = 1022;
const ID_CURSOR: u32 = 1030;
const ID_RELOAD: u32 = 1040;
const ID_OPEN_SHADERS: u32 = 1041;
const ID_OPEN_CONFIG: u32 = 1042;
const ID_INSTALL_SCR: u32 = 1050;
const ID_STARTUP: u32 = 1051;
const ID_EXIT: u32 = 1099;
const ID_PRESET_BASE: u32 = 2000;

pub struct TrayIcon {
    hwnd: HWND,
    hicon: HICON,
}

impl TrayIcon {
    pub fn new(hwnd: HWND) -> Result<Self, String> {
        let hicon = create_singularity_icon()?;
        let mut nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: hwnd,
            uID: 1,
            uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
            uCallbackMessage: WM_APP_TRAY,
            hIcon: hicon,
            ..Default::default()
        };
        copy_wide_slice(&mut nid.szTip, "Singularity Shader Wallpaper");
        unsafe {
            if !Shell_NotifyIconW(NIM_ADD, &nid).as_bool() {
                let _ = DestroyIcon(hicon);
                return Err("Shell_NotifyIconW NIM_ADD failed".to_string());
            }
        }
        Ok(Self { hwnd, hicon })
    }

    pub fn update_tooltip(&self, text: &str) {
        let mut nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: self.hwnd,
            uID: 1,
            uFlags: NIF_TIP,
            ..Default::default()
        };
        copy_wide_slice(&mut nid.szTip, text);
        unsafe {
            let _ = Shell_NotifyIconW(NIM_MODIFY, &nid);
        }
    }

    pub fn show_balloon(&self, title: &str, msg: &str, is_error: bool) {
        let mut nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: self.hwnd,
            uID: 1,
            uFlags: NIF_INFO,
            dwInfoFlags: if is_error { NIIF_ERROR } else { NIIF_INFO },
            ..Default::default()
        };
        copy_wide_slice(&mut nid.szInfoTitle, title);
        copy_wide_slice(&mut nid.szInfo, msg);
        unsafe {
            let _ = Shell_NotifyIconW(NIM_MODIFY, &nid);
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn show_context_menu(
        &self,
        cfg: &AppConfig,
        pause_reason: PauseReason,
        manual_paused: bool,
        active_monitors: usize,
        total_monitors: usize,
        current_preset_idx: usize,
        measured_fps: f32,
        scr_installed: bool,
        startup_enabled: bool,
    ) -> Option<TrayCommand> {
        unsafe {
            let Ok(menu) = CreatePopupMenu() else {
                return None;
            };
            let Ok(preset_sub) = CreatePopupMenu() else {
                let _ = DestroyMenu(menu);
                return None;
            };
            let Ok(scale_sub) = CreatePopupMenu() else {
                let _ = DestroyMenu(preset_sub);
                let _ = DestroyMenu(menu);
                return None;
            };
            let Ok(fps_sub) = CreatePopupMenu() else {
                let _ = DestroyMenu(scale_sub);
                let _ = DestroyMenu(preset_sub);
                let _ = DestroyMenu(menu);
                return None;
            };

            let status_line = if pause_reason == PauseReason::Active {
                format!(
                    "{} | {:.0} FPS | {}/{} displays",
                    pause_reason.label(),
                    measured_fps,
                    active_monitors,
                    total_monitors
                )
            } else {
                format!(
                    "{} ({}/{} displays)",
                    pause_reason.label(),
                    active_monitors,
                    total_monitors
                )
            };
            append_str(menu, MF_STRING | MF_GRAYED, 0, &status_line);
            let preset_line = format!("Active: {}", PRESETS[current_preset_idx].name);
            append_str(menu, MF_STRING | MF_GRAYED, 0, &preset_line);
            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());

            let pause_label = if manual_paused {
                "Resume Wallpaper"
            } else {
                "Pause Wallpaper"
            };
            append_str(menu, MF_STRING, ID_PAUSE as usize, pause_label);
            append_str(menu, MF_STRING, ID_NEXT_PRESET as usize, "Next Singularity");

            let auto_label = format!("Auto-Shift Every {}s", cfg.preset_cycle_seconds);
            append_str(
                preset_sub,
                MF_STRING | if cfg.auto_cycle_presets { MF_CHECKED } else { MF_UNCHECKED },
                ID_AUTO_CYCLE as usize,
                &auto_label,
            );
            let _ = AppendMenuW(preset_sub, MF_SEPARATOR, 0, PCWSTR::null());
            for (idx, preset) in PRESETS.iter().enumerate() {
                let flag = if idx == current_preset_idx {
                    MF_STRING | MF_CHECKED
                } else {
                    MF_STRING | MF_UNCHECKED
                };
                append_str(preset_sub, flag, (ID_PRESET_BASE + idx as u32) as usize, preset.name);
            }
            append_str(menu, MF_POPUP, preset_sub.0 as usize, "Singularity Presets");

            let scale_flag = |target: f32| {
                if (cfg.render_scale - target).abs() < 0.05 {
                    MF_STRING | MF_CHECKED
                } else {
                    MF_STRING | MF_UNCHECKED
                }
            };
            append_str(scale_sub, scale_flag(1.0), ID_SCALE_100 as usize, "1.0x Native");
            append_str(scale_sub, scale_flag(0.75), ID_SCALE_75 as usize, "0.75x Balanced");
            append_str(scale_sub, scale_flag(0.50), ID_SCALE_50 as usize, "0.50x Eco");
            append_str(menu, MF_POPUP, scale_sub.0 as usize, "Render Scale");

            let fps_flag = |target: u32| {
                if cfg.target_fps == target {
                    MF_STRING | MF_CHECKED
                } else {
                    MF_STRING | MF_UNCHECKED
                }
            };
            append_str(fps_sub, fps_flag(60), ID_FPS_60 as usize, "60 FPS");
            append_str(fps_sub, fps_flag(30), ID_FPS_30 as usize, "30 FPS");
            append_str(fps_sub, fps_flag(15), ID_FPS_15 as usize, "15 FPS");
            append_str(menu, MF_POPUP, fps_sub.0 as usize, "FPS Cap");

            append_str(
                menu,
                MF_STRING | if cfg.cursor_reactivity { MF_CHECKED } else { MF_UNCHECKED },
                ID_CURSOR as usize,
                "Cursor Gravity Reactivity",
            );

            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            append_str(menu, MF_STRING, ID_RELOAD as usize, "Reload Shaders Now");
            append_str(menu, MF_STRING, ID_OPEN_SHADERS as usize, "Open Shaders Folder");
            append_str(menu, MF_STRING, ID_OPEN_CONFIG as usize, "Edit config.toml");

            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            append_str(
                menu,
                MF_STRING | if scr_installed { MF_CHECKED } else { MF_UNCHECKED },
                ID_INSTALL_SCR as usize,
                "Set as Windows Screensaver (.scr)",
            );
            append_str(
                menu,
                MF_STRING | if startup_enabled { MF_CHECKED } else { MF_UNCHECKED },
                ID_STARTUP as usize,
                "Run at Windows Startup",
            );

            let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
            append_str(menu, MF_STRING, ID_EXIT as usize, "Exit");

            let mut pt = POINT::default();
            let _ = GetCursorPos(&mut pt);
            let _ = SetForegroundWindow(self.hwnd);
            let selected = TrackPopupMenu(
                menu,
                TPM_LEFTALIGN | TPM_BOTTOMALIGN | TPM_RETURNCMD | TPM_NONOTIFY,
                pt.x,
                pt.y,
                Some(0),
                self.hwnd,
                None,
            );

            let _ = DestroyMenu(menu);

            let id = selected.0 as u32;
            if id >= ID_PRESET_BASE && id < ID_PRESET_BASE + (PRESETS.len() as u32) {
                return Some(TrayCommand::SelectPreset((id - ID_PRESET_BASE) as usize));
            }

            match id {
                ID_PAUSE => Some(TrayCommand::TogglePause),
                ID_NEXT_PRESET => Some(TrayCommand::NextPreset),
                ID_AUTO_CYCLE => Some(TrayCommand::ToggleAutoCycle),
                ID_SCALE_100 => Some(TrayCommand::SetScale(100)),
                ID_SCALE_75 => Some(TrayCommand::SetScale(75)),
                ID_SCALE_50 => Some(TrayCommand::SetScale(50)),
                ID_FPS_60 => Some(TrayCommand::SetFps(60)),
                ID_FPS_30 => Some(TrayCommand::SetFps(30)),
                ID_FPS_15 => Some(TrayCommand::SetFps(15)),
                ID_CURSOR => Some(TrayCommand::ToggleCursor),
                ID_RELOAD => Some(TrayCommand::ReloadShaders),
                ID_OPEN_SHADERS => Some(TrayCommand::OpenShadersFolder),
                ID_OPEN_CONFIG => Some(TrayCommand::OpenConfig),
                ID_INSTALL_SCR => Some(TrayCommand::ToggleScreensaverInstall),
                ID_STARTUP => Some(TrayCommand::ToggleStartup),
                ID_EXIT => Some(TrayCommand::Exit),
                _ => None,
            }
        }
    }
}

impl Drop for TrayIcon {
    fn drop(&mut self) {
        let nid = NOTIFYICONDATAW {
            cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
            hWnd: self.hwnd,
            uID: 1,
            ..Default::default()
        };
        unsafe {
            let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
            let _ = DestroyIcon(self.hicon);
        }
    }
}

unsafe fn append_str(
    menu: windows::Win32::UI::WindowsAndMessaging::HMENU,
    flags: windows::Win32::UI::WindowsAndMessaging::MENU_ITEM_FLAGS,
    id: usize,
    text: &str,
) {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let _ = AppendMenuW(menu, flags, id, PCWSTR(wide.as_ptr()));
}

fn copy_wide_slice(dst: &mut [u16], text: &str) {
    dst.fill(0);
    for (i, ch) in text.encode_utf16().take(dst.len().saturating_sub(1)).enumerate() {
        dst[i] = ch;
    }
}

fn create_singularity_icon() -> Result<HICON, String> {
    const SIZE: i32 = 32;
    let mut bgra = vec![0u8; (SIZE * SIZE * 4) as usize];
    for y in 0..SIZE {
        for x in 0..SIZE {
            let dx = (x as f32 + 0.5) / (SIZE as f32) * 2.0 - 1.0;
            let dy = (y as f32 + 0.5) / (SIZE as f32) * 2.0 - 1.0;
            let r = (dx * dx + dy * dy).sqrt();
            let ring = (-((r - 0.56).abs() * 11.0)).exp();
            let disk = (-((dy * 3.0).abs())).exp() * (-((r - 0.62).abs() * 4.5)).exp();
            let horizon = if r < 0.38 { 1.0 } else { 0.0 };

            let glow = (ring * 0.95 + disk * 0.75).clamp(0.0, 1.0);
            let red = (glow * 255.0) as u8;
            let green = (glow * 175.0) as u8;
            let blue = (glow * 95.0) as u8;
            let alpha = if horizon > 0.5 {
                255u8
            } else {
                (glow * 255.0).clamp(0.0, 255.0) as u8
            };

            let idx = ((y * SIZE + x) * 4) as usize;
            if horizon > 0.5 {
                bgra[idx] = 10;
                bgra[idx + 1] = 10;
                bgra[idx + 2] = 14;
                bgra[idx + 3] = 255;
            } else {
                bgra[idx] = blue;
                bgra[idx + 1] = green;
                bgra[idx + 2] = red;
                bgra[idx + 3] = alpha;
            }
        }
    }

    let mask = vec![0u8; ((SIZE * SIZE) / 8) as usize];
    unsafe {
        let color_bmp = CreateBitmap(SIZE, SIZE, 1, 32, Some(bgra.as_ptr() as *const c_void));
        let mask_bmp = CreateBitmap(SIZE, SIZE, 1, 1, Some(mask.as_ptr() as *const c_void));
        if color_bmp.is_invalid() || mask_bmp.is_invalid() {
            if !color_bmp.is_invalid() {
                let _ = DeleteObject(color_bmp.into());
            }
            if !mask_bmp.is_invalid() {
                let _ = DeleteObject(mask_bmp.into());
            }
            return Err("CreateBitmap failed for tray icon".to_string());
        }

        let info = ICONINFO {
            fIcon: true.into(),
            xHotspot: 0,
            yHotspot: 0,
            hbmMask: mask_bmp,
            hbmColor: color_bmp,
        };
        let icon = CreateIconIndirect(&info).map_err(|e| format!("CreateIconIndirect: {e}"));
        let _ = DeleteObject(color_bmp.into());
        let _ = DeleteObject(mask_bmp.into());
        icon
    }
}
