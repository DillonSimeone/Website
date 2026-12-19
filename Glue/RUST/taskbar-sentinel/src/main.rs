#![windows_subsystem = "windows"]

mod eco;
mod menu;
mod power;
mod telemetry;
mod window;

fn main() {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS},
        System::Threading::CreateMutexW,
    };
    let name: Vec<u16> = "Local\\TaskbarSentinel\0".encode_utf16().collect();
    let instance = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    if instance.is_null() {
        return;
    }
    if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS {
        eco::init_eco_state();
        window::run_app();
    }
    unsafe {
        CloseHandle(instance);
    }
}
