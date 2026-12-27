use std::ffi::c_void;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, InvalidateRect, RedrawWindow, HDC, HMONITOR,
    MONITORINFOEXW, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, RDW_UPDATENOW,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
    RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE,
    REG_SZ,
};
use windows::Win32::UI::HiDpi::{
    SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, EnumChildWindows, EnumWindows, FindWindowExW,
    FindWindowW, GetClassNameW, GetClientRect, GetWindowRect, RegisterClassExW,
    SendMessageTimeoutW, SetWindowPos, ShowCursor, SystemParametersInfoW, CS_OWNDC,
    HWND_BOTTOM, HWND_TOP, HWND_TOPMOST, SMTO_NORMAL, SPIF_SENDCHANGE, SPI_SETDESKWALLPAPER,
    SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, WM_CLOSE, WM_DESTROY,
    WM_ERASEBKGND, WM_NCHITTEST, WNDCLASSEXW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP, WS_VISIBLE,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl PixelRect {
    pub fn width(self) -> i32 {
        (self.right - self.left).max(0)
    }

    pub fn height(self) -> i32 {
        (self.bottom - self.top).max(0)
    }

    pub fn area(self) -> i64 {
        (self.width() as i64) * (self.height() as i64)
    }

    pub fn intersect(self, other: PixelRect) -> PixelRect {
        let left = self.left.max(other.left);
        let top = self.top.max(other.top);
        let right = self.right.min(other.right);
        let bottom = self.bottom.min(other.bottom);
        if right <= left || bottom <= top {
            PixelRect {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            }
        } else {
            PixelRect {
                left,
                top,
                right,
                bottom,
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct MonitorInfo {
    pub monitor_rect: PixelRect,
    pub work_rect: PixelRect,
}

pub struct DesktopHostBinding {
    pub parent_hwnd: HWND,
    pub insert_after_hwnd: Option<HWND>,
    pub origin_x: i32,
    pub origin_y: i32,
}

static VIEWPORT_CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();
static CONTROL_CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();

pub const VIEWPORT_CLASS_NAME: PCWSTR = w!("SingularityViewportWnd");
pub const CONTROL_CLASS_NAME: PCWSTR = w!("SingularityControlWnd");

pub fn enable_per_monitor_dpi() {
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

pub fn virtual_desktop_bounds(monitors: &[MonitorInfo]) -> PixelRect {
    if monitors.is_empty() {
        return PixelRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
    }
    let mut left = i32::MAX;
    let mut top = i32::MAX;
    let mut right = i32::MIN;
    let mut bottom = i32::MIN;
    for m in monitors {
        left = left.min(m.monitor_rect.left);
        top = top.min(m.monitor_rect.top);
        right = right.max(m.monitor_rect.right);
        bottom = bottom.max(m.monitor_rect.bottom);
    }
    PixelRect {
        left,
        top,
        right,
        bottom,
    }
}

pub fn ensure_viewport_class_registered(
    wnd_proc: Option<unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT>,
) -> Result<(), String> {
    VIEWPORT_CLASS_REGISTERED
        .get_or_init(|| unsafe {
            let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
            let wc = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                style: CS_OWNDC,
                lpfnWndProc: Some(wnd_proc.unwrap_or(default_wnd_proc)),
                hInstance: hmodule.into(),
                lpszClassName: VIEWPORT_CLASS_NAME,
                ..Default::default()
            };
            if RegisterClassExW(&wc) == 0 {
                return Err("RegisterClassExW failed for viewport".to_string());
            }
            Ok(())
        })
        .clone()
}

pub fn create_control_window(
    wnd_proc: unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT,
) -> Result<HWND, String> {
    CONTROL_CLASS_REGISTERED
        .get_or_init(|| unsafe {
            let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
            let wc = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(wnd_proc),
                hInstance: hmodule.into(),
                lpszClassName: CONTROL_CLASS_NAME,
                ..Default::default()
            };
            if RegisterClassExW(&wc) == 0 {
                return Err("RegisterClassExW failed for control window".to_string());
            }
            Ok(())
        })
        .clone()?;

    unsafe {
        let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
        let hwnd = CreateWindowExW(
            WS_EX_TOOLWINDOW,
            CONTROL_CLASS_NAME,
            w!("Singularity Wallpaper Control"),
            WS_POPUP,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(hmodule.into()),
            None,
        )
        .map_err(|e| format!("CreateWindowExW control failed: {e}"))?;
        Ok(hwnd)
    }
}

unsafe extern "system" fn default_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_NCHITTEST => LRESULT(-1), // HTTRANSPARENT
        WM_CLOSE => {
            let _ = DestroyWindow(hwnd);
            LRESULT(0)
        }
        WM_DESTROY => LRESULT(0),
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

pub fn enumerate_monitors() -> Vec<MonitorInfo> {
    let mut monitors: Vec<MonitorInfo> = Vec::new();
    unsafe extern "system" fn enum_proc(
        hmonitor: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<MonitorInfo>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmonitor, &mut info.monitorInfo as *mut _).as_bool() {
            let mr = info.monitorInfo.rcMonitor;
            let wr = info.monitorInfo.rcWork;
            list.push(MonitorInfo {
                monitor_rect: PixelRect {
                    left: mr.left,
                    top: mr.top,
                    right: mr.right,
                    bottom: mr.bottom,
                },
                work_rect: PixelRect {
                    left: wr.left,
                    top: wr.top,
                    right: wr.right,
                    bottom: wr.bottom,
                },
            });
        }
        BOOL(1)
    }

    unsafe {
        let ptr = &mut monitors as *mut Vec<MonitorInfo> as isize;
        let _ = EnumDisplayMonitors(None, None, Some(enum_proc), LPARAM(ptr));
    }
    monitors
}

pub fn window_class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

/// Discovers the desktop wallpaper host window across both Windows 11 24H2+ and classic Win10/11.
pub fn attach_desktop_host() -> Result<DesktopHostBinding, String> {
    unsafe {
        let progman = FindWindowW(w!("Progman"), w!("Program Manager"))
            .map_err(|e| format!("Could not find Progman window: {e}"))?;

        let mut result = 0usize;
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0x0D),
            LPARAM(0x01),
            SMTO_NORMAL,
            1000,
            Some(&mut result),
        );

        let shell_in_progman = FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), None).ok();
        if let Some(shell_hwnd) = shell_in_progman {
            // Windows 11 24H2+: 0x052C creates a child WorkerW inside Progman behind SHELLDLL_DefView.
            // Parenting inside that child WorkerW avoids Progman's WS_EX_NOREDIRECTIONBITMAP quirk
            // on multi-monitor setups while keeping desktop icons strictly on top.
            if let Ok(child_worker) = FindWindowExW(Some(progman), None, w!("WorkerW"), None) {
                if !child_worker.0.is_null() {
                    let mut worker_rect = RECT::default();
                    let _ = GetWindowRect(child_worker, &mut worker_rect);
                    return Ok(DesktopHostBinding {
                        parent_hwnd: child_worker,
                        insert_after_hwnd: Some(HWND_TOP),
                        origin_x: worker_rect.left,
                        origin_y: worker_rect.top,
                    });
                }
            }

            let mut progman_rect = RECT::default();
            let _ = GetWindowRect(progman, &mut progman_rect);
            return Ok(DesktopHostBinding {
                parent_hwnd: progman,
                insert_after_hwnd: Some(shell_hwnd),
                origin_x: progman_rect.left,
                origin_y: progman_rect.top,
            });
        }

        // Classic Win10/11 fallback: find top-level WorkerW hosting SHELLDLL_DefView, then select sibling WorkerW.
        let _ = SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0),
            LPARAM(0),
            SMTO_NORMAL,
            1000,
            Some(&mut result),
        );

        let mut target_worker: Option<HWND> = None;
        unsafe extern "system" fn find_worker_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            if let Ok(shell) = FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), None) {
                if !shell.0.is_null() {
                    if let Ok(next_worker) = FindWindowExW(None, Some(hwnd), w!("WorkerW"), None) {
                        let out = &mut *(lparam.0 as *mut Option<HWND>);
                        *out = Some(next_worker);
                        return BOOL(0);
                    }
                }
            }
            BOOL(1)
        }

        let _ = EnumWindows(
            Some(find_worker_proc),
            LPARAM(&mut target_worker as *mut Option<HWND> as isize),
        );

        if let Some(worker) = target_worker {
            let mut worker_rect = RECT::default();
            let _ = GetWindowRect(worker, &mut worker_rect);
            return Ok(DesktopHostBinding {
                parent_hwnd: worker,
                insert_after_hwnd: None,
                origin_x: worker_rect.left,
                origin_y: worker_rect.top,
            });
        }

        let mut progman_rect = RECT::default();
        let _ = GetWindowRect(progman, &mut progman_rect);
        Ok(DesktopHostBinding {
            parent_hwnd: progman,
            insert_after_hwnd: Some(HWND_BOTTOM),
            origin_x: progman_rect.left,
            origin_y: progman_rect.top,
        })
    }
}

pub fn create_unified_wallpaper_window(
    host: &DesktopHostBinding,
    virtual_rect: PixelRect,
) -> Result<HWND, String> {
    ensure_viewport_class_registered(None)?;
    let local_x = virtual_rect.left - host.origin_x;
    let local_y = virtual_rect.top - host.origin_y;
    let width = virtual_rect.width().max(1);
    let height = virtual_rect.height().max(1);

    unsafe {
        let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
        let hwnd = CreateWindowExW(
            WS_EX_NOACTIVATE,
            VIEWPORT_CLASS_NAME,
            w!("SingularityDesktopCanvas"),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
            local_x,
            local_y,
            width,
            height,
            Some(host.parent_hwnd),
            None,
            Some(hmodule.into()),
            None,
        )
        .map_err(|e| format!("CreateWindowExW wallpaper canvas failed: {e}"))?;

        if let Some(after) = host.insert_after_hwnd {
            let _ = SetWindowPos(
                hwnd,
                Some(after),
                local_x,
                local_y,
                width,
                height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
        Ok(hwnd)
    }
}

pub fn create_unified_screensaver_window(
    virtual_rect: PixelRect,
    wnd_proc: unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT,
) -> Result<HWND, String> {
    ensure_viewport_class_registered(Some(wnd_proc))?;
    let width = virtual_rect.width().max(1);
    let height = virtual_rect.height().max(1);
    unsafe {
        let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
            VIEWPORT_CLASS_NAME,
            w!("SingularityScreensaver"),
            WS_POPUP | WS_VISIBLE,
            virtual_rect.left,
            virtual_rect.top,
            width,
            height,
            None,
            None,
            Some(hmodule.into()),
            None,
        )
        .map_err(|e| format!("CreateWindowExW screensaver failed: {e}"))?;

        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            virtual_rect.left,
            virtual_rect.top,
            width,
            height,
            SWP_SHOWWINDOW,
        );
        Ok(hwnd)
    }
}

pub fn create_preview_viewport_window(parent_raw: isize) -> Result<(HWND, i32, i32), String> {
    ensure_viewport_class_registered(None)?;
    let parent = HWND(parent_raw as *mut c_void);
    let mut rc = RECT::default();
    unsafe {
        let _ = GetClientRect(parent, &mut rc);
        let width = (rc.right - rc.left).max(16);
        let height = (rc.bottom - rc.top).max(16);
        let hmodule = GetModuleHandleW(None).map_err(|e| format!("GetModuleHandleW: {e}"))?;
        let hwnd = CreateWindowExW(
            Default::default(),
            VIEWPORT_CLASS_NAME,
            w!("SingularityPreview"),
            WS_CHILD | WS_VISIBLE,
            0,
            0,
            width,
            height,
            Some(parent),
            None,
            Some(hmodule.into()),
            None,
        )
        .map_err(|e| format!("CreateWindowExW preview failed: {e}"))?;
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOP),
            0,
            0,
            width,
            height,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        Ok((hwnd, width, height))
    }
}

pub fn hide_cursor() {
    unsafe {
        while ShowCursor(false) >= 0 {}
    }
}

pub fn show_cursor() {
    unsafe {
        while ShowCursor(true) < 0 {}
    }
}

pub fn restore_desktop_wallpaper() {
    unsafe {
        if let Ok(progman) = FindWindowW(w!("Progman"), w!("Program Manager")) {
            let _ = InvalidateRect(Some(progman), None, true);
            let _ = RedrawWindow(
                Some(progman),
                None,
                None,
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
            );
            unsafe extern "system" fn repaint_worker_proc(hwnd: HWND, _lp: LPARAM) -> BOOL {
                if window_class_name(hwnd) == "WorkerW" {
                    let _ = InvalidateRect(Some(hwnd), None, true);
                }
                BOOL(1)
            }
            let _ = EnumChildWindows(Some(progman), Some(repaint_worker_proc), LPARAM(0));
        }
        let _ = SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, None, SPIF_SENDCHANGE);
    }
}

pub fn cursor_position() -> Option<(i32, i32)> {
    let mut pt = POINT::default();
    unsafe {
        if windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut pt).is_ok() {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn install_screensaver(base_dir: &Path) -> Result<PathBuf, String> {
    let current_exe =
        std::env::current_exe().map_err(|e| format!("Failed to locate current exe: {e}"))?;
    let local_app_data = std::env::var("LOCALAPPDATA")
        .map_err(|_| "LOCALAPPDATA environment variable not set".to_string())?;
    let install_dir = PathBuf::from(local_app_data).join("SingularityWallpaper");
    fs::create_dir_all(&install_dir)
        .map_err(|e| format!("Failed to create {}: {e}", install_dir.display()))?;

    let scr_path = install_dir.join("Singularity.scr");
    fs::copy(&current_exe, &scr_path)
        .map_err(|e| format!("Failed to copy binary to {}: {e}", scr_path.display()))?;

    let cfg_src = base_dir.join("config.toml");
    if cfg_src.is_file() {
        let _ = fs::copy(&cfg_src, install_dir.join("config.toml"));
    }

    let shaders_src = base_dir.join("shaders");
    if shaders_src.is_dir() {
        let shaders_dst = install_dir.join("shaders");
        let _ = fs::create_dir_all(&shaders_dst);
        if let Ok(entries) = fs::read_dir(&shaders_src) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    if let Some(name) = p.file_name() {
                        let _ = fs::copy(&p, shaders_dst.join(name));
                    }
                }
            }
        }
    }

    set_hkcu_string(
        r"Control Panel\Desktop",
        "SCRNSAVE.EXE",
        &scr_path.to_string_lossy(),
    )?;
    set_hkcu_string(r"Control Panel\Desktop", "ScreenSaveActive", "1")?;

    Ok(scr_path)
}

pub fn uninstall_screensaver() -> Result<(), String> {
    delete_hkcu_value(r"Control Panel\Desktop", "SCRNSAVE.EXE")?;
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let scr_path = PathBuf::from(local_app_data)
            .join("SingularityWallpaper")
            .join("Singularity.scr");
        if scr_path.is_file() {
            let _ = fs::remove_file(scr_path);
        }
    }
    Ok(())
}

pub fn is_run_at_startup() -> bool {
    read_hkcu_string(
        r"Software\Microsoft\Windows\CurrentVersion\Run",
        "SingularityWallpaper",
    )
    .is_some()
}

pub fn set_run_at_startup(enable: bool) -> Result<(), String> {
    let subkey = r"Software\Microsoft\Windows\CurrentVersion\Run";
    if enable {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed to resolve executable path: {e}"))?;
        let val = format!("\"{}\" --wallpaper", exe.display());
        set_hkcu_string(subkey, "SingularityWallpaper", &val)
    } else {
        delete_hkcu_value(subkey, "SingularityWallpaper")
    }
}

fn set_hkcu_string(subkey: &str, name: &str, value: &str) -> Result<(), String> {
    let subkey_w = to_wide_null(subkey);
    let name_w = to_wide_null(name);
    let value_w = to_wide_null(value);
    let bytes = unsafe {
        std::slice::from_raw_parts(value_w.as_ptr() as *const u8, value_w.len() * 2)
    };
    let mut hkey = HKEY::default();
    unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey_w.as_ptr()),
            Some(0),
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut hkey,
            None,
        )
        .ok()
        .map_err(|e| format!("RegCreateKeyExW failed: {e}"))?;
        let res = RegSetValueExW(hkey, PCWSTR(name_w.as_ptr()), Some(0), REG_SZ, Some(bytes));
        let _ = RegCloseKey(hkey);
        res.ok()
            .map_err(|e| format!("RegSetValueExW failed: {e}"))
    }
}

fn delete_hkcu_value(subkey: &str, name: &str) -> Result<(), String> {
    let subkey_w = to_wide_null(subkey);
    let name_w = to_wide_null(name);
    let mut hkey = HKEY::default();
    unsafe {
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey_w.as_ptr()),
            Some(0),
            KEY_WRITE,
            &mut hkey,
        )
        .is_err()
        {
            return Ok(());
        }
        let _ = RegDeleteValueW(hkey, PCWSTR(name_w.as_ptr()));
        let _ = RegCloseKey(hkey);
    }
    Ok(())
}

fn read_hkcu_string(subkey: &str, name: &str) -> Option<String> {
    let subkey_w = to_wide_null(subkey);
    let name_w = to_wide_null(name);
    let mut hkey = HKEY::default();
    unsafe {
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey_w.as_ptr()),
            Some(0),
            KEY_READ,
            &mut hkey,
        )
        .is_err()
        {
            return None;
        }
        let mut size = 0u32;
        let ok = RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            None,
            None,
            Some(&mut size),
        )
        .is_ok();
        if !ok || size == 0 {
            let _ = RegCloseKey(hkey);
            return None;
        }
        let mut buf = vec![0u16; (size as usize + 1) / 2];
        let ok2 = RegQueryValueExW(
            hkey,
            PCWSTR(name_w.as_ptr()),
            None,
            None,
            Some(buf.as_mut_ptr() as *mut u8),
            Some(&mut size),
        )
        .is_ok();
        let _ = RegCloseKey(hkey);
        if !ok2 {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_virtual_desktop_bounds_with_asymmetric_monitors() {
        let monitors = vec![
            MonitorInfo {
                monitor_rect: PixelRect {
                    left: 0,
                    top: 0,
                    right: 1920,
                    bottom: 1080,
                },
                work_rect: PixelRect {
                    left: 0,
                    top: 0,
                    right: 1920,
                    bottom: 1032,
                },
            },
            MonitorInfo {
                monitor_rect: PixelRect {
                    left: 1920,
                    top: 0,
                    right: 2688,
                    bottom: 1366,
                },
                work_rect: PixelRect {
                    left: 1920,
                    top: 0,
                    right: 2688,
                    bottom: 1318,
                },
            },
        ];
        let bounds = virtual_desktop_bounds(&monitors);
        assert_eq!(bounds.left, 0);
        assert_eq!(bounds.top, 0);
        assert_eq!(bounds.right, 2688);
        assert_eq!(bounds.bottom, 1366);
        assert_eq!(bounds.width(), 2688);
        assert_eq!(bounds.height(), 1366);
    }
}
