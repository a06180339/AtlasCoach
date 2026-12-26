#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(attributes: usize, owner: i32, name: *const u16) -> usize;
    fn GetLastError() -> u32;
}
#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: usize, text: *const u16, title: *const u16, flags: u32) -> i32;
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}
pub fn notice(text: &str) {
    unsafe {
        MessageBoxW(0, wide(text).as_ptr(), wide("Atlas Coach").as_ptr(), 0x40);
    }
}
pub fn single() -> bool {
    // Windows releases this process-lifetime handle on exit. Shared with the older WinForms app.
    let name = wide(r"Local\AtlasCoachDesktop");
    unsafe {
        let handle = CreateMutexW(0, 0, name.as_ptr());
        let err = GetLastError();
        handle != 0 && err != 183
    }
}
