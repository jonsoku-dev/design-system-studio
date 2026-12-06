//! Multi-threaded text scanner for absolute path leaks and secret patterns.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;

use crate::json::push_json_string;
use crate::walk::{collect_files, worker_count};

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

pub fn decode_utf8_text(bytes: &[u8]) -> Option<&str> {
    let probe_len = bytes.len().min(8192);
    if bytes[..probe_len].contains(&0) {
        return None;
    }
    std::str::from_utf8(bytes)
        .ok()
        .map(|text| text.strip_prefix('\u{FEFF}').unwrap_or(text))
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn find_windows_escaped_users(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    if bytes.len() < 9 {
        return None;
    }
    for i in 0..=bytes.len() - 9 {
        if bytes[i].is_ascii_alphabetic()
            && bytes[i + 1] == b':'
            && bytes[i + 2] == b'\\'
            && bytes[i + 3] == b'\\'
            && bytes[i + 4..i + 9].eq_ignore_ascii_case(b"users")
        {
            return Some(&line[i..i + 9]);
        }
    }
    None
}

fn find_windows_raw_users(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    if bytes.len() < 8 {
        return None;
    }
    for i in 0..=bytes.len() - 8 {
        if bytes[i].is_ascii_alphabetic()
            && bytes[i + 1] == b':'
            && bytes[i + 2] == b'\\'
            && bytes[i + 3..i + 8].eq_ignore_ascii_case(b"users")
        {
            return Some(&line[i..i + 8]);
        }
    }
    None
}

fn find_windows_slash_users(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    if bytes.len() < 8 {
        return None;
    }
    for i in 0..=bytes.len() - 8 {
        if bytes[i].is_ascii_alphabetic()
            && bytes[i + 1] == b':'
            && bytes[i + 2] == b'/'
            && bytes[i + 3..i + 8].eq_ignore_ascii_case(b"users")
        {
            return Some(&line[i..i + 8]);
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
        let line_num = idx + 1;

        for &(rule, needle) in UNIX_PATH_RULES {
            if line.contains(needle) {
                out.push(LeakFinding {
                    file_path: rel_path.to_string(),
                    line: line_num,
                    code: "ABSOLUTE_LOCAL_PATH",
                    rule,
                    severity: "error",
                    matched: needle.to_string(),
                });
            }
        }

        if let Some(m) = find_windows_escaped_users(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "ABSOLUTE_LOCAL_PATH",
                rule: "windows-escaped-users-path",
                severity: "error",
                matched: m.to_string(),
            });
        }

        if let Some(m) = find_windows_raw_users(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "ABSOLUTE_LOCAL_PATH",
                rule: "windows-raw-users-path",
                severity: "error",
                matched: m.to_string(),
            });
        }

        if let Some(m) = find_windows_slash_users(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "ABSOLUTE_LOCAL_PATH",
                rule: "windows-slash-users-path",
                severity: "error",
                matched: m.to_string(),
            });
        }

        if let Some(m) = find_sk_token(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "SECRET_LEAK",
                rule: "secret-sk-token",
                severity: "error",
                matched: m,
            });
        }

        if let Some(m) = find_ghp_token(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "SECRET_LEAK",
                rule: "secret-ghp-token",
                severity: "error",
                matched: m,
            });
        }

        if let Some(m) = find_private_key_header(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "SECRET_LEAK",
                rule: "secret-private-key",
                severity: "error",
                matched: m.to_string(),
            });
        }

        if let Some(m) = find_env_secret_assignment(line) {
            out.push(LeakFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                code: "SECRET_LEAK",
                rule: "secret-env-token",
                severity: "error",
                matched: m,
            });
        }
    }
}

pub fn run_scan_leaks(root: &Path, excludes: &HashSet<String>) -> io::Result<ScanLeaksResult> {
    let files = collect_files(root, excludes)?;
    if files.is_empty() {
        return Ok(ScanLeaksResult {
            findings: Vec::new(),
            files_scanned: 0,
        });
    }

    let threads = worker_count().min(files.len());
    let next_idx = AtomicUsize::new(0);
    let files_scanned = AtomicUsize::new(0);
    let findings: Mutex<Vec<LeakFinding>> = Mutex::new(Vec::new());
    let first_error: Mutex<Option<String>> = Mutex::new(None);

    thread::scope(|scope| {
        for _ in 0..threads {
            let files_ref = &files;
            let next_idx_ref = &next_idx;
            let files_scanned_ref = &files_scanned;
            let findings_ref = &findings;
            let first_error_ref = &first_error;

            scope.spawn(move || {
                let mut local_findings: Vec<LeakFinding> = Vec::new();
                let mut local_scanned: usize = 0;

                loop {
                    let idx = next_idx_ref.fetch_add(1, Ordering::Relaxed);
                    if idx >= files_ref.len() {
                        break;
                    }
                    let entry = &files_ref[idx];
                    match fs::read(&entry.full_path) {
                        Ok(bytes) => {
                            if let Some(text) = decode_utf8_text(&bytes) {
                                local_scanned += 1;
                                scan_text_leaks(&entry.rel_path, text, &mut local_findings);
                            }
                        }
                        Err(err) => {
                            let mut err_guard = first_error_ref
                                .lock()
                                .unwrap_or_else(|poisoned| poisoned.into_inner());
                            if err_guard.is_none() {
                                *err_guard = Some(format!(
                                    "Failed to read {}: {err}",
                                    entry.full_path.display()
                                ));
                            }
                            break;
                        }
                    }
                }

                files_scanned_ref.fetch_add(local_scanned, Ordering::Relaxed);
                if !local_findings.is_empty() {
                    let mut out = findings_ref
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    out.append(&mut local_findings);
                }
            });
        }
    });

    if let Some(err) = first_error
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
    {
        return Err(io::Error::other(err));
    }

    let mut all_findings = findings
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    all_findings.sort_by(|a, b| {
        a.file_path
            .cmp(&b.file_path)
            .then_with(|| a.line.cmp(&b.line))
            .then_with(|| a.code.cmp(b.code))
            .then_with(|| a.rule.cmp(b.rule))
            .then_with(|| a.matched.cmp(&b.matched))
    });

    Ok(ScanLeaksResult {
        findings: all_findings,
        files_scanned: files_scanned.load(Ordering::Relaxed),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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
