//! Deterministic RFC 8259 JSON serialization helpers (pure stdlib).

use std::fmt::Write as _;

pub fn push_json_string(out: &mut String, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_control_quotes_backslashes_and_preserves_utf8() {
        let mut out = String::new();
        push_json_string(&mut out, "C:\\Users\\\"버튼\"\n\t設定\u{0007}");
        assert_eq!(out, "\"C:\\\\Users\\\\\\\"버튼\\\"\\n\\t設定\\u0007\"");
    }
}
