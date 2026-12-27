#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LaunchMode {
    Wallpaper,
    ScreensaverFullscreen,
    ScreensaverPreview(isize),
    Configure,
    InstallScreensaver,
    UninstallScreensaver,
}

pub fn parse_args<I, S>(args: I) -> LaunchMode
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut iter = args.into_iter().skip(1);
    while let Some(arg) = iter.next() {
        let raw = arg.as_ref().trim();
        let lower = raw.to_ascii_lowercase();

        if lower == "/s" || lower == "-s" || lower == "--screensaver" {
            return LaunchMode::ScreensaverFullscreen;
        }
        if lower == "--wallpaper" || lower == "-w" {
            return LaunchMode::Wallpaper;
        }
        if lower == "--install-screensaver" {
            return LaunchMode::InstallScreensaver;
        }
        if lower == "--uninstall-screensaver" {
            return LaunchMode::UninstallScreensaver;
        }
        if lower == "/c" || lower == "-c" || lower == "--config" || lower.starts_with("/c:") || lower.starts_with("-c:") {
            return LaunchMode::Configure;
        }
        if lower == "/p" || lower == "-p" || lower == "--preview" {
            if let Some(next_arg) = iter.next() {
                if let Ok(hwnd) = next_arg.as_ref().trim().parse::<isize>() {
                    return LaunchMode::ScreensaverPreview(hwnd);
                }
            }
            return LaunchMode::Configure;
        }
        if let Some(rest) = lower.strip_prefix("/p:").or_else(|| lower.strip_prefix("-p:")) {
            if let Ok(hwnd) = rest.trim().parse::<isize>() {
                return LaunchMode::ScreensaverPreview(hwnd);
            }
            return LaunchMode::Configure;
        }
    }
    LaunchMode::Wallpaper
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_default_as_wallpaper() {
        assert_eq!(parse_args(["app.exe"]), LaunchMode::Wallpaper);
        assert_eq!(parse_args(["app.exe", "--wallpaper"]), LaunchMode::Wallpaper);
    }

    #[test]
    fn parses_screensaver_flags_case_insensitively() {
        assert_eq!(
            parse_args(["Singularity.scr", "/S"]),
            LaunchMode::ScreensaverFullscreen
        );
        assert_eq!(
            parse_args(["Singularity.scr", "/p", "987654"]),
            LaunchMode::ScreensaverPreview(987654)
        );
        assert_eq!(
            parse_args(["Singularity.scr", "/P:12345"]),
            LaunchMode::ScreensaverPreview(12345)
        );
        assert_eq!(
            parse_args(["Singularity.scr", "/c:555"]),
            LaunchMode::Configure
        );
        assert_eq!(
            parse_args(["Singularity.scr", "/c"]),
            LaunchMode::Configure
        );
    }

    #[test]
    fn parses_install_uninstall_flags() {
        assert_eq!(
            parse_args(["app.exe", "--install-screensaver"]),
            LaunchMode::InstallScreensaver
        );
        assert_eq!(
            parse_args(["app.exe", "--uninstall-screensaver"]),
            LaunchMode::UninstallScreensaver
        );
    }
}
