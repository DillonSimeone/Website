use crate::config::{AppConfig, WM_APP_OCCLUSION_EVENT};
use crate::desktop_host::{window_class_name, MonitorInfo, PixelRect};
use std::ffi::c_void;
use std::sync::OnceLock;
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::System::Power::{
    RegisterPowerSettingNotification, UnregisterPowerSettingNotification, HPOWERNOTIFY,
    POWERBROADCAST_SETTING,
};
use windows::Win32::System::RemoteDesktop::{
    WTSRegisterSessionNotification, WTSUnRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
};
use windows::Win32::System::SystemServices::{
    GUID_ACDC_POWER_SOURCE, GUID_CONSOLE_DISPLAY_STATE, GUID_POWER_SAVING_STATUS,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetLayeredWindowAttributes, GetWindowLongW, GetWindowRect, IsIconic,
    IsWindowVisible, PostMessageW, EVENT_OBJECT_LOCATIONCHANGE, EVENT_SYSTEM_FOREGROUND,
    EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MOVESIZEEND, GWL_EXSTYLE, LWA_ALPHA, PBT_POWERSETTINGCHANGE,
    REGISTER_NOTIFICATION_FLAGS, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    WM_WTSSESSION_CHANGE, WTS_CONSOLE_CONNECT, WTS_CONSOLE_DISCONNECT, WTS_REMOTE_CONNECT,
    WTS_REMOTE_DISCONNECT, WTS_SESSION_LOCK, WTS_SESSION_UNLOCK,
};

static EVENT_TARGET_HWND: OnceLock<isize> = OnceLock::new();

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PauseReason {
    Active,
    ManualPause,
    SessionLocked,
    DisplayOff,
    BatterySaver,
    AllMonitorsOccluded,
}

impl PauseReason {
    pub fn label(self) -> &'static str {
        match self {
            PauseReason::Active => "Status: Active",
            PauseReason::ManualPause => "Status: Paused (Manual)",
            PauseReason::SessionLocked => "Status: Paused (Session Locked)",
            PauseReason::DisplayOff => "Status: Paused (Display Off)",
            PauseReason::BatterySaver => "Status: Paused (Battery Saver)",
            PauseReason::AllMonitorsOccluded => "Status: Paused (Desktop Covered)",
        }
    }
}

#[derive(Debug, Clone)]
pub struct PowerAndSessionState {
    pub session_locked: bool,
    pub display_on: bool,
    pub battery_saver: bool,
    pub on_battery: bool,
    pub manual_paused: bool,
}

impl Default for PowerAndSessionState {
    fn default() -> Self {
        Self {
            session_locked: false,
            display_on: true,
            battery_saver: false,
            on_battery: false,
            manual_paused: false,
        }
    }
}

impl PowerAndSessionState {
    pub fn global_pause_reason(&self, cfg: &AppConfig) -> Option<PauseReason> {
        if self.manual_paused {
            return Some(PauseReason::ManualPause);
        }
        if cfg.pause_on_session_lock && self.session_locked {
            return Some(PauseReason::SessionLocked);
        }
        if cfg.pause_on_display_off && !self.display_on {
            return Some(PauseReason::DisplayOff);
        }
        if cfg.pause_on_battery_saver && self.battery_saver {
            return Some(PauseReason::BatterySaver);
        }
        None
    }

    pub fn effective_fps(&self, cfg: &AppConfig) -> u32 {
        if self.battery_saver && !cfg.pause_on_battery_saver {
            cfg.battery_saver_fps.min(cfg.target_fps)
        } else {
            cfg.target_fps
        }
    }
}

pub struct HookGuards {
    control_hwnd: HWND,
    power_handles: Vec<HPOWERNOTIFY>,
    event_hooks: Vec<HWINEVENTHOOK>,
    wts_registered: bool,
}

impl Drop for HookGuards {
    fn drop(&mut self) {
        unsafe {
            for handle in self.power_handles.drain(..) {
                let _ = UnregisterPowerSettingNotification(handle);
            }
            for hook in self.event_hooks.drain(..) {
                let _ = UnhookWinEvent(hook);
            }
            if self.wts_registered {
                let _ = WTSUnRegisterSessionNotification(self.control_hwnd);
            }
        }
    }
}

unsafe extern "system" fn win_event_proc(
    _hook: HWINEVENTHOOK,
    _event: u32,
    _hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _id_event_thread: u32,
    _dwms_event_time: u32,
) {
    if let Some(&raw) = EVENT_TARGET_HWND.get() {
        let target = HWND(raw as *mut c_void);
        let _ = PostMessageW(Some(target), WM_APP_OCCLUSION_EVENT, WPARAM(0), LPARAM(0));
    }
}

pub fn register_hooks(control_hwnd: HWND) -> HookGuards {
    let _ = EVENT_TARGET_HWND.set(control_hwnd.0 as isize);

    let mut guards = HookGuards {
        control_hwnd,
        power_handles: Vec::with_capacity(3),
        event_hooks: Vec::with_capacity(2),
        wts_registered: false,
    };

    unsafe {
        if WTSRegisterSessionNotification(control_hwnd, NOTIFY_FOR_THIS_SESSION).is_ok() {
            guards.wts_registered = true;
        }

        let guids = [
            GUID_CONSOLE_DISPLAY_STATE,
            GUID_POWER_SAVING_STATUS,
            GUID_ACDC_POWER_SOURCE,
        ];
        for guid in guids {
            if let Ok(h) = RegisterPowerSettingNotification(
                control_hwnd.into(),
                &guid,
                REGISTER_NOTIFICATION_FLAGS(0),
            ) {
                guards.power_handles.push(h);
            }
        }

        let h1 = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_MINIMIZEEND,
            None,
            Some(win_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        if !h1.is_invalid() {
            guards.event_hooks.push(h1);
        }

        let h2 = SetWinEventHook(
            EVENT_SYSTEM_MOVESIZEEND,
            EVENT_OBJECT_LOCATIONCHANGE,
            None,
            Some(win_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        if !h2.is_invalid() {
            guards.event_hooks.push(h2);
        }
    }

    guards
}

pub fn handle_session_change(state: &mut PowerAndSessionState, msg: u32, wparam: WPARAM) {
    if msg != WM_WTSSESSION_CHANGE {
        return;
    }
    match wparam.0 as u32 {
        WTS_SESSION_LOCK | WTS_CONSOLE_DISCONNECT | WTS_REMOTE_DISCONNECT => {
            state.session_locked = true;
        }
        WTS_SESSION_UNLOCK | WTS_CONSOLE_CONNECT | WTS_REMOTE_CONNECT => {
            state.session_locked = false;
        }
        _ => {}
    }
}

pub fn handle_power_broadcast(state: &mut PowerAndSessionState, wparam: WPARAM, lparam: LPARAM) {
    if wparam.0 as u32 != PBT_POWERSETTINGCHANGE || lparam.0 == 0 {
        return;
    }
    unsafe {
        let setting = &*(lparam.0 as *const POWERBROADCAST_SETTING);
        if setting.DataLength < 4 {
            return;
        }
        let val = std::ptr::read_unaligned(setting.Data.as_ptr() as *const u32);
        if setting.PowerSetting == GUID_CONSOLE_DISPLAY_STATE {
            // 0 = off, 1 = on, 2 = dimmed
            state.display_on = val != 0;
        } else if setting.PowerSetting == GUID_POWER_SAVING_STATUS {
            state.battery_saver = val != 0;
        } else if setting.PowerSetting == GUID_ACDC_POWER_SOURCE {
            // 0 = AC, 1 = DC battery, 2 = short-term UPS
            state.on_battery = val != 0;
        }
    }
}

pub struct OcclusionScratch {
    visible_rects: Vec<PixelRect>,
}

impl OcclusionScratch {
    pub fn new() -> Self {
        Self {
            visible_rects: Vec::with_capacity(64),
        }
    }

    /// Evaluates per-monitor occlusion in-place using reusable buffer (zero steady-state allocs).
    pub fn evaluate_monitors(
        &mut self,
        monitors: &[MonitorInfo],
        threshold: f32,
        out_occluded: &mut [bool],
    ) {
        self.visible_rects.clear();
        collect_opaque_window_rects(&mut self.visible_rects);
        for (idx, monitor) in monitors.iter().enumerate() {
            if idx < out_occluded.len() {
                out_occluded[idx] =
                    is_monitor_occluded(monitor.work_rect, &self.visible_rects, threshold);
            }
        }
    }
}

fn is_ignored_shell_or_overlay(class: &str) -> bool {
    matches!(
        class,
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "SingularityViewportWnd"
            | "SingularityControlWnd"
            | "ForegroundStaging"
            | "Windows.UI.Core.CoreWindow"
            | "DummyDWMListenerWindow"
    )
}

fn collect_opaque_window_rects(out: &mut Vec<PixelRect>) {
    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
            return BOOL(1);
        }

        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & 0x0000_0080) != 0 || (ex_style & 0x0000_0020) != 0 {
            // Skip WS_EX_TOOLWINDOW and WS_EX_TRANSPARENT overlays.
            return BOOL(1);
        }

        if (ex_style & 0x0008_0000) != 0 {
            // WS_EX_LAYERED: skip highly transparent overlays.
            let mut alpha = 255u8;
            let mut flags = windows::Win32::UI::WindowsAndMessaging::LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
            if GetLayeredWindowAttributes(hwnd, None, Some(&mut alpha), Some(&mut flags)).is_ok() {
                if (flags.0 & LWA_ALPHA.0) != 0 && alpha < 220 {
                    return BOOL(1);
                }
            }
        }

        let mut cloaked: u32 = 0;
        let cloaked_res = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        );
        if cloaked_res.is_ok() && cloaked != 0 {
            return BOOL(1);
        }

        let class = window_class_name(hwnd);
        if is_ignored_shell_or_overlay(&class) {
            return BOOL(1);
        }

        let mut rect = RECT::default();
        let dwm_res = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rect as *mut RECT as *mut c_void,
            std::mem::size_of::<RECT>() as u32,
        );
        if dwm_res.is_err() && GetWindowRect(hwnd, &mut rect).is_err() {
            return BOOL(1);
        }

        let px = PixelRect {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
        };
        if px.width() > 32 && px.height() > 32 {
            let list = &mut *(lparam.0 as *mut Vec<PixelRect>);
            list.push(px);
        }
        BOOL(1)
    }

    unsafe {
        let ptr = out as *mut Vec<PixelRect> as isize;
        let _ = EnumWindows(Some(enum_proc), LPARAM(ptr));
    }
}

pub fn is_monitor_occluded(
    monitor_work: PixelRect,
    window_rects: &[PixelRect],
    threshold: f32,
) -> bool {
    let mon_area = monitor_work.area();
    if mon_area <= 0 {
        return false;
    }
    let required = (mon_area as f64) * (threshold as f64);
    for &win in window_rects {
        let inter = monitor_work.intersect(win);
        if (inter.area() as f64) >= required {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_maximized_window_occlusion() {
        let mon = PixelRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        };
        let max_win = PixelRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        };
        assert!(is_monitor_occluded(mon, &[max_win], 0.95));
    }

    #[test]
    fn ignores_partial_or_other_monitor_windows() {
        let primary = PixelRect {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1040,
        };
        let left_monitor_win = PixelRect {
            left: -1920,
            top: 0,
            right: 0,
            bottom: 1080,
        };
        let half_win = PixelRect {
            left: 0,
            top: 0,
            right: 960,
            bottom: 1040,
        };
        assert!(!is_monitor_occluded(
            primary,
            &[left_monitor_win, half_win],
            0.95
        ));
    }

    #[test]
    fn handles_negative_coordinate_secondary_monitor() {
        let secondary = PixelRect {
            left: -2560,
            top: 0,
            right: 0,
            bottom: 1400,
        };
        let fullscreen_secondary = PixelRect {
            left: -2560,
            top: 0,
            right: 0,
            bottom: 1440,
        };
        assert!(is_monitor_occluded(secondary, &[fullscreen_secondary], 0.95));
    }

    #[test]
    fn global_pause_reason_respects_priority_and_toggles() {
        let mut cfg = AppConfig::default();
        let mut st = PowerAndSessionState::default();
        assert_eq!(st.global_pause_reason(&cfg), None);

        st.battery_saver = true;
        assert_eq!(st.global_pause_reason(&cfg), Some(PauseReason::BatterySaver));

        cfg.pause_on_battery_saver = false;
        assert_eq!(st.global_pause_reason(&cfg), None);
        assert_eq!(st.effective_fps(&cfg), 15);

        st.session_locked = true;
        assert_eq!(st.global_pause_reason(&cfg), Some(PauseReason::SessionLocked));

        st.manual_paused = true;
        assert_eq!(st.global_pause_reason(&cfg), Some(PauseReason::ManualPause));
    }
}
