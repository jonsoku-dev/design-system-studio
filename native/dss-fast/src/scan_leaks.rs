//! Multi-threaded text scanner for absolute path leaks and secret patterns.

use std::collections::HashSet;
use std::io;
use std::path::Path;

use crate::json::push_json_string;
use crate::walk::{collect_files, scan_text_files};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeakFinding {
    pub file_path: String,
    pub line: usize,
    pub code: &'static str,
    pub rule: &'static str,
    pub severity: &'static str,
    pub matched: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScanLeaksResult {
    pub findings: Vec<LeakFinding>,
    pub files_scanned: usize,
}

impl ScanLeaksResult {
    pub fn to_json(&self) -> String {
        let mut out = String::with_capacity(self.findings.len() * 140 + 48);
        out.push_str("{\"findings\":[");
        for (idx, f) in self.findings.iter().enumerate() {
            if idx > 0 {
                out.push(',');
            }
            out.push_str("{\"filePath\":");
            push_json_string(&mut out, &f.file_path);
            out.push_str(",\"line\":");
            out.push_str(&f.line.to_string());
            out.push_str(",\"code\":");
            push_json_string(&mut out, f.code);
            out.push_str(",\"rule\":");
            push_json_string(&mut out, f.rule);
            out.push_str(",\"severity\":");
            push_json_string(&mut out, f.severity);
            out.push_str(",\"matched\":");
            push_json_string(&mut out, &f.matched);
            out.push('}');
        }
        out.push_str("],\"filesScanned\":");
        out.push_str(&self.files_scanned.to_string());
        out.push('}');
        out
    }
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// Finds `X:<sep>users` (case-insensitive) where `sep` is the separator after the drive colon.
fn find_windows_users<'a>(line: &'a str, sep: &[u8]) -> Option<&'a str> {
    let bytes = line.as_bytes();
    let len = 2 + sep.len() + 5;
    if bytes.len() < len {
        return None;
    }
    for i in 0..=bytes.len() - len {
        if bytes[i].is_ascii_alphabetic()
            && bytes[i + 1] == b':'
            && &bytes[i + 2..i + 2 + sep.len()] == sep
            && bytes[i + 2 + sep.len()..i + len].eq_ignore_ascii_case(b"users")
        {
            return Some(&line[i..i + len]);
        }
    }
    None
}

fn find_sk_token(line: &str) -> Option<String> {
    let bytes = line.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    let mut i = 0;
    while i + 19 <= bytes.len() {
        if &bytes[i..i + 3] == b"sk-" {
            let boundary_ok = i == 0 || !is_word_byte(bytes[i - 1]);
            if boundary_ok {
                let mut end = i + 3;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric()
                        || bytes[end] == b'_'
                        || bytes[end] == b'-')
                {
                    end += 1;
                }
                if end - (i + 3) >= 16 {
                    return Some(truncate_chars(&line[i..end], 64));
                }
                i = end;
                continue;
            }
        }
        i += 1;
    }
    None
}

fn find_ghp_token(line: &str) -> Option<String> {
    let bytes = line.as_bytes();
    if bytes.len() < 20 {
        return None;
    }
    let mut i = 0;
    while i + 20 <= bytes.len() {
        if &bytes[i..i + 4] == b"ghp_" {
            let boundary_ok = i == 0 || !is_word_byte(bytes[i - 1]);
            if boundary_ok {
                let mut end = i + 4;
                while end < bytes.len() && bytes[end].is_ascii_alphanumeric() {
                    end += 1;
                }
                if end - (i + 4) >= 16 {
                    return Some(truncate_chars(&line[i..end], 64));
                }
                i = end;
                continue;
            }
        }
        i += 1;
    }
    None
}

fn find_private_key_header(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    let mut search_from = 0;
    while let Some(rel) = line[search_from..].find("BEGIN ") {
        let start = search_from + rel;
        let after_begin = start + 6;
        if let Some(pk_rel) = line[after_begin..].find("PRIVATE KEY") {
            if pk_rel <= 24 {
                let middle = &bytes[after_begin..after_begin + pk_rel];
                if middle
                    .iter()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || *b == b' ')
                {
                    let end = after_begin + pk_rel + "PRIVATE KEY".len();
                    return Some(&line[start..end]);
                }
            }
        }
        search_from = after_begin;
    }
    None
}

fn is_sensitive_env_key(key: &str) -> bool {
    const EXACT_KEYS: &[&str] = &[
        "API_KEY",
        "SECRET_KEY",
        "AUTH_TOKEN",
        "ACCESS_TOKEN",
        "PRIVATE_KEY",
        "DATABASE_URL",
        "AWS_SECRET_ACCESS_KEY",
    ];
    const SUFFIXES: &[&str] = &[
        "_API_KEY",
        "_API_SECRET",
        "_SECRET_KEY",
        "_ACCESS_TOKEN",
        "_AUTH_TOKEN",
        "_PRIVATE_KEY",
        "_SECRET",
        "_TOKEN",
    ];
    EXACT_KEYS.contains(&key) || SUFFIXES.iter().any(|suffix| key.ends_with(suffix))
}

fn find_env_secret_assignment(line: &str) -> Option<String> {
    let mut rest = line.trim_start_matches([' ', '\t', '\u{FEFF}']);
    if rest.is_empty() || rest.starts_with('#') || rest.starts_with("//") {
        return None;
    }
    if let Some(after_export) = rest.strip_prefix("export") {
        if after_export.starts_with([' ', '\t']) {
            rest = after_export.trim_start_matches([' ', '\t']);
        }
    }

    let bytes = rest.as_bytes();
    let mut key_end = 0;
    while key_end < bytes.len()
        && (bytes[key_end].is_ascii_uppercase()
            || bytes[key_end].is_ascii_digit()
            || bytes[key_end] == b'_')
    {
        key_end += 1;
    }
    if key_end == 0 {
        return None;
    }
    let key = &rest[..key_end];
    if !is_sensitive_env_key(key) {
        return None;
    }

    let after_key = rest[key_end..].trim_start_matches([' ', '\t']);
    let after_eq = after_key.strip_prefix('=')?;
    let mut val = after_eq.trim_matches([' ', '\t']);
    if val.len() >= 2
        && ((val.starts_with('"') && val.ends_with('"'))
            || (val.starts_with('\'') && val.ends_with('\'')))
    {
        val = &val[1..val.len() - 1];
    }

    if val.chars().count() < 8 {
        return None;
    }
    if val.bytes().any(|b| b == b' ' || b == b'\t') {
        return None;
    }
    if val.starts_with('$')
        || val.starts_with('<')
        || val.starts_with('{')
        || val.starts_with("process.env")
        || val.starts_with("import.meta")
    {
        return None;
    }

    let lower_val = val.to_ascii_lowercase();
    const PLACEHOLDER_PREFIXES: &[&str] = &[
        "your_",
        "your-",
        "example",
        "placeholder",
        "changeme",
        "replace_",
        "dummy",
        "test_",
        "fake_",
        "xxx",
        "***",
    ];
    if PLACEHOLDER_PREFIXES
        .iter()
        .any(|prefix| lower_val.starts_with(prefix))
    {
        return None;
    }

    Some(truncate_chars(&format!("{key}={val}"), 64))
}

pub fn scan_text_leaks(rel_path: &str, text: &str, out: &mut Vec<LeakFinding>) {
    let text = text.trim_start_matches('\u{FEFF}');
    const UNIX_PATH_RULES: &[(&str, &str)] = &[
        ("unix-users-path", "/Users/"),
        ("unix-home-path", "/home/"),
        ("unix-private-var-path", "/private/var/"),
        ("unix-private-tmp-path", "/private/tmp/"),
        ("unix-volumes-path", "/Volumes/"),
        ("unix-root-path", "/root/"),
    ];

    for (idx, line) in text.lines().enumerate() {
        let mut push = |code: &'static str, rule: &'static str, matched: String| {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: idx + 1,
                code,
                rule,
                severity: "error",
                matched,
            });
        };

        for &(rule, needle) in UNIX_PATH_RULES {
            if line.contains(needle) {
                push("ABSOLUTE_LOCAL_PATH", rule, needle.to_string());
            }
        }

        for (rule, sep) in [
            ("windows-escaped-users-path", &b"\\\\"[..]),
            ("windows-raw-users-path", b"\\"),
            ("windows-slash-users-path", b"/"),
        ] {
            if let Some(m) = find_windows_users(line, sep) {
                push("ABSOLUTE_LOCAL_PATH", rule, m.to_string());
            }
        }

        if let Some(m) = find_sk_token(line) {
            push("SECRET_LEAK", "secret-sk-token", m);
        }
        if let Some(m) = find_ghp_token(line) {
            push("SECRET_LEAK", "secret-ghp-token", m);
        }
        if let Some(m) = find_private_key_header(line) {
            push("SECRET_LEAK", "secret-private-key", m.to_string());
        }
        if let Some(m) = find_env_secret_assignment(line) {
            push("SECRET_LEAK", "secret-env-token", m);
        }
    }
}

pub fn run_scan_leaks(root: &Path, excludes: &HashSet<String>) -> io::Result<ScanLeaksResult> {
    let files = collect_files(root, excludes)?;
    let (mut findings, files_scanned) = scan_text_files(&files, |entry, text, out| {
        scan_text_leaks(&entry.rel_path, text, out);
    })?;
    findings.sort_by(|a, b| {
        a.file_path
            .cmp(&b.file_path)
            .then_with(|| a.line.cmp(&b.line))
            .then_with(|| a.code.cmp(b.code))
            .then_with(|| a.rule.cmp(b.rule))
            .then_with(|| a.matched.cmp(&b.matched))
    });

    Ok(ScanLeaksResult {
        findings,
        files_scanned,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::decode_utf8_text;

    #[test]
    fn detects_unix_and_windows_path_leaks() {
        let mut findings = Vec::new();
        let text = [
            "ok line without leaks",
            "mac: /Users/alice/project",
            "linux: /home/bob/repo and /root/secret",
            "tmp: /private/var/folders/x and /private/tmp/y and /Volumes/Disk/z",
            "win raw: C:\\Users\\alice\\docs",
            "win json: \"C:\\\\Users\\\\alice\\\\docs\"",
            "win slash: c:/users/alice/docs",
        ]
        .join("\n");

        scan_text_leaks("report.json", &text, &mut findings);
        let rules: Vec<&str> = findings.iter().map(|f| f.rule).collect();
        assert_eq!(
            rules,
            vec![
                "unix-users-path",
                "unix-home-path",
                "unix-root-path",
                "unix-private-var-path",
                "unix-private-tmp-path",
                "unix-volumes-path",
                "windows-raw-users-path",
                "windows-escaped-users-path",
                "windows-slash-users-path",
            ]
        );
        assert_eq!(findings[6].matched, "C:\\Users");
        assert_eq!(findings[7].matched, "C:\\\\Users");
        assert_eq!(findings[8].matched, "c:/users");
    }

    #[test]
    fn detects_secrets_and_avoids_word_false_positives() {
        let mut findings = Vec::new();
        let text = [
            "task-1234567890abcdef123456 is not an sk token",
            "OPENAI_API_KEY=your_placeholder_value_here",
            "const k = 'sk-proj-1234567890abcdef123456';",
            "const g = 'ghp_1234567890abcdef1234567890abcd';",
            "-----BEGIN RSA PRIVATE KEY-----",
            "export GITHUB_TOKEN=live_9876543210abcdef",
        ]
        .join("\n");

        scan_text_leaks(".env.leak", &text, &mut findings);
        let rules: Vec<&str> = findings.iter().map(|f| f.rule).collect();
        assert_eq!(
            rules,
            vec![
                "secret-sk-token",
                "secret-ghp-token",
                "secret-private-key",
                "secret-env-token",
            ]
        );
        assert_eq!(findings[0].line, 3);
        assert_eq!(findings[1].line, 4);
        assert_eq!(findings[2].line, 5);
        assert_eq!(findings[3].line, 6);
    }

    #[test]
    fn skips_binary_files_with_nul_bytes() {
        assert!(decode_utf8_text(b"hello\0world").is_none());
        assert!(decode_utf8_text("한국어 텍스트".as_bytes()).is_some());
    }

    #[test]
    fn handles_utf8_bom_and_unicode_scalar_length_for_env_secrets() {
        let mut bom_findings = Vec::new();
        let bom_text = "\u{FEFF}API_KEY=live_9876543210abcdef\n";
        scan_text_leaks("bom.env", bom_text, &mut bom_findings);
        assert_eq!(bom_findings.len(), 1);
        assert_eq!(bom_findings[0].rule, "secret-env-token");
        assert_eq!(bom_findings[0].line, 1);

        let decoded = decode_utf8_text(bom_text.as_bytes()).expect("valid utf8");
        assert!(!decoded.starts_with('\u{FEFF}'));

        let mut unicode_findings = Vec::new();
        let unicode_text = [
            "API_KEY=가나다라",
            "API_KEY=🔑🔑🔑🔑",
            "API_KEY=가나다라마바사아",
            "API_KEY=🔑🔑🔑🔑🔑🔑🔑🔑",
        ]
        .join("\n");
        scan_text_leaks("unicode.env", &unicode_text, &mut unicode_findings);
        assert_eq!(unicode_findings.len(), 2);
        assert_eq!(unicode_findings[0].line, 3);
        assert_eq!(unicode_findings[1].line, 4);
    }
}
