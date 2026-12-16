#![allow(dead_code)]
//! Terminal palette, kept out of the simulation so the headless sim stays clean.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Palette {
    Default,
    Black,
    Red,
    LightRed,
    Green,
    LightGreen,
    Yellow,
    Blue,
    LightBlue,
    Magenta,
    Purple,
    Cyan,
    White,
    Grey,
    DarkGrey,
    Orange,
    Brown,
}

impl Palette {
    /// SGR prefix that selects this colour.
    ///
    /// Plain 16-colour codes only, so the game renders on a terminal that has never heard
    /// of truecolour. Greys get the bright-black through bright-white ramp because that is
    /// the only three-step ladder the escape codes offer.
    pub fn ansi(self) -> &'static str {
        use Palette::*;
        match self {
            Default => "\x1b[0m",
            Black | DarkGrey => "\x1b[90m",
            Grey => "\x1b[37m",
            White => "\x1b[97m",
            Red => "\x1b[31m",
            LightRed => "\x1b[91m",
            Green => "\x1b[32m",
            LightGreen => "\x1b[92m",
            Yellow | Orange | Brown => "\x1b[33m",
            Blue => "\x1b[34m",
            LightBlue => "\x1b[94m",
            Magenta | Purple => "\x1b[35m",
            Cyan => "\x1b[36m",
        }
    }
}
