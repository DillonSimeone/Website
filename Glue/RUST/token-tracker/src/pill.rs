use super::{to_wide, TokenTrackerApp, WM_TRAY_SHOW_POPUP};
use crate::{
    models::{compute_cache_misses, local_today_start},
    popup_ui::*,
};
use std::{
    ptr::{null, null_mut},
    time::Instant,
};
use windows_sys::Win32::{
    Foundation::*, Graphics::Gdi::*, System::LibraryLoader::GetModuleHandleW,
    UI::WindowsAndMessaging::*,
};

const W: i32 = 218;
const H: i32 = 130;
const KEY: u32 = 0x010101;
struct Pill {
    start: Instant,
    from: u64,
    to: u64,
    day: chrono::DateTime<chrono::Utc>,
    burn: u64,
    hover: bool,
    colors: [u32; 2],
    alert: Option<(Instant, u64)>,
}
impl Pill {
    fn value(&self) -> u64 {
        let t = self.start.elapsed().as_secs_f64().min(1.);
        (self.to as f64 + (self.from as f64 - self.to as f64) * (1. - t).powi(3)).round() as u64
    }
}

const LEFT: i32 = 60;
const TOP: i32 = 96;
const HEIGHT: i32 = 32;
const PALETTE: [u32; 6] = [
    rgb(118, 240, 212),
    rgb(147, 211, 255),
    rgb(232, 185, 255),
    rgb(255, 207, 132),
    rgb(255, 174, 195),
    rgb(186, 244, 152),
];

fn mix(a: u32, b: u32, t: f32) -> u32 {
    let channel = |shift: u32| {
        let x = ((a >> shift) & 255) as f32;
        let y = ((b >> shift) & 255) as f32;
        (x + (y - x) * t).round() as u32
    };
    channel(0) | (channel(8) << 8) | (channel(16) << 16)
}
impl Pill {
    fn color(&self) -> u32 {
        let t = self.start.elapsed().as_secs_f32().min(1.);
        mix(self.colors[0], self.colors[1], t * t * (3. - 2. * t))
    }
}

unsafe fn fullscreen(bar: HWND) -> bool {
    let fg = GetForegroundWindow();
    if fg.is_null() || fg == bar || fg == GetShellWindow() {
        return false;
    }
    let mut client: RECT = std::mem::zeroed();
    let mut pt: POINT = std::mem::zeroed();
    if GetClientRect(fg, &mut client) == 0 || ClientToScreen(fg, &mut pt) == 0 {
        return false;
    }
    pt.x <= 0
        && pt.y <= 0
        && pt.x + client.right >= GetSystemMetrics(SM_CXSCREEN)
        && pt.y + client.bottom >= GetSystemMetrics(SM_CYSCREEN)
}

unsafe fn place(hwnd: HWND) {
    let bar = FindWindowW(to_wide("Shell_TrayWnd").as_ptr(), null());
    let mut r: RECT = std::mem::zeroed();
    if bar.is_null()
        || GetWindowRect(bar, &mut r) == 0
        || IsWindowVisible(bar) == 0
        || fullscreen(bar)
        || r.top + HEIGHT > GetSystemMetrics(SM_CYSCREEN)
    {
        if IsWindowVisible(hwnd) != 0 {
            ShowWindow(hwnd, SW_HIDE);
        }
        return;
    }
    let tray = FindWindowExW(bar, null_mut(), to_wide("TrayNotifyWnd").as_ptr(), null());
    let mut tr: RECT = std::mem::zeroed();
    let edge = if !tray.is_null() && GetWindowRect(tray, &mut tr) != 0 && tr.left > r.left + W {
        tr.left
    } else {
        r.right - 180
    };
    let x = edge - (W - LEFT) - 6;
    let y = r.top + (r.bottom - r.top - HEIGHT) / 2 - TOP;
    let mut old: RECT = std::mem::zeroed();
    GetWindowRect(hwnd, &mut old);
    if IsWindowVisible(hwnd) == 0 || old.left != x || old.top != y {
        SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            x,
            y,
            W,
            H,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    } else {
        SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
    }
    let mut mouse: POINT = std::mem::zeroed();
    GetCursorPos(&mut mouse);
    let hover = FindWindowW(to_wide("LLMTokenTrackerPopupClass").as_ptr(), null()).is_null()
        && (x + LEFT..x + W - LEFT).contains(&mouse.x)
        && (y + TOP..y + TOP + HEIGHT).contains(&mouse.y);
    let state = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Pill;
    if !state.is_null() && (*state).hover != hover {
        (*state).hover = hover;
        InvalidateRect(hwnd, null(), 0);
    }
}

pub unsafe fn update(owner: HWND, app: &TokenTrackerApp) {
    let day = local_today_start();
    let st = app.state.lock().unwrap();
    let total = st
        .entries
        .iter()
        .rev()
        .take_while(|e| e.timestamp >= day)
        .map(|e| e.prompt_tokens + e.output_tokens)
        .sum();
    let burn = compute_cache_misses(&st.entries, Some(day), None, None).uncached_tokens_burned;
    drop(st);
    let class = to_wide("GlueDailyTokens");
    let mut hwnd = FindWindowW(class.as_ptr(), null());
    if hwnd.is_null() {
        let instance = GetModuleHandleW(null());
        let wc = WNDCLASSW {
            hInstance: instance,
            lpszClassName: class.as_ptr(),
            lpfnWndProc: Some(proc),
            hCursor: LoadCursorW(null_mut(), IDC_HAND),
            ..std::mem::zeroed()
        };
        RegisterClassW(&wc);
        hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST,
            class.as_ptr(),
            class.as_ptr(),
            WS_POPUP,
            0,
            0,
            W,
            H,
            owner,
            null_mut(),
            instance,
            null(),
        );
        if hwnd.is_null() {
            return;
        }
        let state = Box::new(Pill {
            start: Instant::now(),
            from: 0,
            to: total,
            day,
            burn,
            alert: None,
            hover: false,
            colors: [PALETTE[0], PALETTE[1]],
        });
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, Box::into_raw(state) as isize);
        SetLayeredWindowAttributes(hwnd, KEY, 255, LWA_COLORKEY);
        place(hwnd);
        SetTimer(hwnd, 2, 250, None);
    } else {
        if GetWindow(hwnd, GW_OWNER) != owner {
            return;
        }
        let Some(s) = (GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Pill).as_mut() else {
            return;
        };
        if s.to == total && day == s.day && burn == s.burn {
            return;
        }
        use std::hash::BuildHasher;
        let seed = std::collections::hash_map::RandomState::new().hash_one(total) as usize;
        let idx = PALETTE.iter().position(|&c| c == s.colors[1]).unwrap_or(0);
        s.colors = [
            s.color(),
            PALETTE[(idx + 1 + seed % (PALETTE.len() - 1)) % PALETTE.len()],
        ];
        s.from = s.value();
        s.to = total;
        s.start = Instant::now();
        if day == s.day && burn > s.burn {
            s.alert = Some((s.start, burn - s.burn))
        }
        s.day = day;
        s.burn = burn;
    }
    SetTimer(hwnd, 1, 16, None);
}

unsafe extern "system" fn proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Pill;
    if ptr.is_null() {
        return DefWindowProcW(hwnd, msg, w, l);
    }
    match msg {
        WM_NCDESTROY => {
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(Box::from_raw(ptr));
            return DefWindowProcW(hwnd, msg, w, l);
        }
        WM_LBUTTONUP => {
            PostMessageW(GetWindow(hwnd, GW_OWNER), WM_TRAY_SHOW_POPUP, 0, 0);
        }
        WM_TIMER if w == 2 => place(hwnd),
        WM_TIMER => {
            let s = &mut *ptr;
            if s.alert
                .is_some_and(|(at, _)| at.elapsed().as_secs_f32() > 3.2)
            {
                s.alert = None
            }
            if s.start.elapsed().as_secs() >= 1 && s.alert.is_none() {
                KillTimer(hwnd, 1);
            }
            InvalidateRect(hwnd, null(), 0);
        }
        WM_PAINT => {
            let mut ps = std::mem::zeroed();
            let dc = BeginPaint(hwnd, &mut ps);
            let mem = CreateCompatibleDC(dc);
            let bmp = CreateCompatibleBitmap(dc, W, H);
            let old = SelectObject(mem, bmp);
            paint(mem, &*ptr);
            BitBlt(dc, 0, 0, W, H, mem, 0, 0, SRCCOPY);
            SelectObject(mem, old);
            DeleteObject(bmp);
            DeleteDC(mem);
            EndPaint(hwnd, &ps);
        }
        _ => return DefWindowProcW(hwnd, msg, w, l),
    }
    0
}

unsafe fn paint(dc: HDC, s: &Pill) {
    let rect = |left, top, right, bottom| RECT {
        left,
        top,
        right,
        bottom,
    };
    fill_rect_color(dc, &rect(0, 0, W, H), KEY);
    SetBkMode(dc, TRANSPARENT as i32);
    let big = make_font(17, FW_SEMIBOLD);
    let small = make_font(13, FW_SEMIBOLD);
    let center = DT_CENTER | DT_SINGLELINE | DT_VCENTER;
    if let Some((at, n)) = s.alert {
        let t = at.elapsed().as_secs_f32();
        let y = (10. * (1. - t * 4.).max(0.)) as i32;
        draw_round_card(
            dc,
            &rect(5, y, W - 5, y + 45),
            rgb(56, 29, 26),
            Some(rgb(232, 115, 60)),
            18,
        );
        draw_text_line(
            dc,
            "POSSIBLE CACHE MISS",
            5,
            y + 3,
            W - 10,
            17,
            rgb(255, 170, 98),
            small,
            center,
        );
        draw_text_line(
            dc,
            &format!("{} uncached", format_with_commas(n)),
            5,
            y + 18,
            W - 10,
            24,
            rgb(255, 235, 213),
            big,
            center,
        );
        for (i, x) in [61, 90, 119].into_iter().enumerate() {
            let p = (t - i as f32 * 0.13) / 1.05;
            if (0.0..1.0).contains(&p) {
                let y = 103 - ((p * std::f32::consts::PI).sin() * 45.) as i32;
                draw_text_line(dc, "🔥", x, y, 38, 30, rgb(255, 137, 47), big, center);
            }
        }
    } else if s.hover {
        draw_round_card(
            dc,
            &rect(1, 35, W - 1, 89),
            rgb(21, 30, 45),
            Some(rgb(96, 125, 151)),
            16,
        );
        draw_text_line(
            dc,
            "Today's token usage so far",
            3,
            40,
            W - 6,
            19,
            rgb(211, 226, 241),
            small,
            center,
        );
        draw_text_line(
            dc,
            &format_with_commas(s.to),
            3,
            60,
            W - 6,
            22,
            rgb(255, 255, 255),
            big,
            center,
        );
    }
    draw_round_card(
        dc,
        &rect(LEFT, TOP, W - LEFT, TOP + HEIGHT),
        rgb(15, 23, 35),
        Some(rgb(79, 100, 125)),
        HEIGHT,
    );
    draw_text_line(
        dc,
        &format_tokens(s.value()),
        LEFT,
        TOP,
        W - 2 * LEFT,
        HEIGHT,
        s.color(),
        big,
        center,
    );
    DeleteObject(big);
    DeleteObject(small);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn labels() {
        assert_eq!(format_tokens(1_000_000), "1.000M");
        assert_eq!(format_tokens(1_000_000_000), "1.000B");
        assert_eq!(format_tokens(34_241_837), "34.242M");
    }

    #[test]
    fn palette_contrast() {
        fn luminance(c: u32) -> f64 {
            let linear = |k: u32| {
                let v = ((c >> k) & 255) as f64 / 255.;
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            };
            0.2126 * linear(0) + 0.7152 * linear(8) + 0.0722 * linear(16)
        }
        for a in PALETTE {
            for b in PALETTE {
                for tick in 0..=100 {
                    let c = mix(a, b, tick as f32 / 100.);
                    assert!((luminance(c) + 0.05) / (luminance(rgb(15, 23, 35)) + 0.05) >= 4.5);
                }
            }
        }
    }
}
