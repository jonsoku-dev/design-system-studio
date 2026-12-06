//! Multi-threaded token violation auditor for .tsx/.jsx/.ts/.css/.html files.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;

use crate::json::push_json_string;
use crate::scan_leaks::decode_utf8_text;
use crate::walk::{collect_files, worker_count};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenAuditFinding {
    pub file_path: String,
    pub line: usize,
    pub rule: &'static str,
    pub severity: &'static str,
    pub found: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuditTokensResult {
    pub findings: Vec<TokenAuditFinding>,
    pub files_scanned: usize,
}

impl AuditTokensResult {
    pub fn to_json(&self) -> String {
        let mut out = String::with_capacity(self.findings.len() * 130 + 48);
        out.push_str("{\"findings\":[");
        for (idx, f) in self.findings.iter().enumerate() {
            if idx > 0 {
                out.push(',');
            }
            out.push_str("{\"filePath\":");
            push_json_string(&mut out, &f.file_path);
            out.push_str(",\"line\":");
            out.push_str(&f.line.to_string());
            out.push_str(",\"rule\":");
            push_json_string(&mut out, f.rule);
            out.push_str(",\"severity\":");
            push_json_string(&mut out, f.severity);
            out.push_str(",\"found\":");
            push_json_string(&mut out, &f.found);
            out.push('}');
        }
        out.push_str("],\"filesScanned\":");
        out.push_str(&self.files_scanned.to_string());
        out.push('}');
        out
    }
}

pub fn parse_allowed_hex(arg: Option<&str>) -> HashSet<String> {
    let mut set = HashSet::new();
    let Some(raw) = arg else {
        return set;
    };
    for part in raw.split(',') {
        let trimmed = trim_js_whitespace(part);
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_lowercase();
        if lower.starts_with('#') {
            set.insert(lower);
        } else {
            set.insert(format!("#{lower}"));
        }
    }
    set
}

fn has_audit_extension(rel_path: &str) -> bool {
    let Some(dot) = rel_path.rfind('.') else {
        return false;
    };
    let ext = &rel_path[dot..];
    ext.eq_ignore_ascii_case(".tsx")
        || ext.eq_ignore_ascii_case(".jsx")
        || ext.eq_ignore_ascii_case(".ts")
        || ext.eq_ignore_ascii_case(".css")
        || ext.eq_ignore_ascii_case(".html")
}

fn is_word_byte(b: Option<&u8>) -> bool {
    match b {
        Some(&c) => c.is_ascii_alphanumeric() || c == b'_',
        None => false,
    }
}

fn is_inline_ws(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | 0x0b | 0x0c)
}

/// Matches ECMAScript `String.prototype.trim()` (`WhiteSpace` | `LineTerminator`).
/// Crucially, unlike Rust's `char::is_whitespace()`, JS does NOT treat U+0085 (NEL) as whitespace.
fn is_js_whitespace(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

pub(crate) fn trim_js_whitespace(s: &str) -> &str {
    s.trim_matches(is_js_whitespace)
}

fn find_hardcoded_radius(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    if bytes.len() < 15 {
        return None;
    }

    let mut pos = 0;
    while pos + 12 <= bytes.len() {
        if bytes[pos..].starts_with(b"border") {
            let mut j = pos + 6;
            if bytes.get(j) == Some(&b'-') {
                j += 1;
            }
            if matches!(bytes.get(j), Some(b'r' | b'R'))
                && bytes.get(j + 1..j + 6) == Some(b"adius")
            {
                j += 6;
                while j < bytes.len() && is_inline_ws(bytes[j]) {
                    j += 1;
                }
                if matches!(bytes.get(j), Some(b':' | b'=')) {
                    j += 1;
                    while j < bytes.len() && is_inline_ws(bytes[j]) {
                        j += 1;
                    }
                    if matches!(bytes.get(j), Some(b'\'' | b'"')) {
                        j += 1;
                    }
                    let digit_start = j;
                    while j < bytes.len() && bytes[j].is_ascii_digit() {
                        j += 1;
                    }
                    if j > digit_start && bytes.get(j..j + 2) == Some(b"px") {
                        return Some(&line[pos..j + 2]);
                    }
                }
            }
        }
        pos += 1;
    }
    None
}

fn matches_style_prop_at(bytes: &[u8], i: usize) -> Option<usize> {
    const PROPS: &[&[u8]] = &[b"padding", b"margin", b"background", b"color"];
    for prop in PROPS {
        if i + prop.len() <= bytes.len() && bytes[i..i + prop.len()].eq_ignore_ascii_case(prop) {
            return Some(i + prop.len());
        }
    }
    None
}

fn region_has_untokenized_prop(region: &[u8], require_quote_before_value: bool, quote: u8) -> bool {
    let mut i = 0;
    while i < region.len() {
        if let Some(after_prop) = matches_style_prop_at(region, i) {
            let mut j = after_prop;
            while j < region.len() && is_inline_ws(region[j]) {
                j += 1;
            }
            if region.get(j) == Some(&b':') {
                j += 1;
                while j < region.len() && is_inline_ws(region[j]) {
                    j += 1;
                }
                if require_quote_before_value {
                    if matches!(region.get(j), Some(b'\'' | b'"')) {
                        j += 1;
                        let is_dss = region.len() >= j + 10
                            && region[j..j + 10].eq_ignore_ascii_case(b"var(--dss-");
                        if !is_dss {
                            return true;
                        }
                    }
                } else if let Some(&val_first) = region.get(j) {
                    if !is_inline_ws(val_first) && val_first != b';' && val_first != quote {
                        let is_dss = region.len() >= j + 10
                            && region[j..j + 10].eq_ignore_ascii_case(b"var(--dss-");
                        if !is_dss {
                            return true;
                        }
                    }
                }
            }
        }
        i += 1;
    }
    false
}

fn has_inline_untokenized_style(line: &str) -> bool {
    let bytes = line.as_bytes();
    if bytes.len() < 10 {
        return false;
    }

    let mut pos = 0;
    while pos + 7 <= bytes.len() {
        if bytes[pos..pos + 6].eq_ignore_ascii_case(b"style=") {
            // JSX: style={{ ... }}
            if bytes.get(pos + 6..pos + 8) == Some(b"{{") {
                let start = pos + 8;
                let end = bytes[start..]
                    .iter()
                    .position(|&b| b == b'}')
                    .map_or(bytes.len(), |rel| start + rel);
                if region_has_untokenized_prop(&bytes[start..end], true, 0) {
                    return true;
                }
            } else if matches!(bytes.get(pos + 6), Some(b'"' | b'\'')) {
                // HTML: style="..." or style='...'
                let quote = bytes[pos + 6];
                let start = pos + 7;
                if let Some(rel_end) = bytes[start..].iter().position(|&b| b == quote) {
                    if region_has_untokenized_prop(&bytes[start..start + rel_end], false, quote) {
                        return true;
                    }
                }
            }
        }
        pos += 1;
    }
    false
}

pub fn audit_text_tokens(
    rel_path: &str,
    text: &str,
    allowed_hex: &HashSet<String>,
    out: &mut Vec<TokenAuditFinding>,
) {
    if rel_path.ends_with("tokens.css") || rel_path.ends_with("tokens.dtcg.json") {
        return;
    }

    for (idx, line) in text.lines().enumerate() {
        let line_num = idx + 1;

        // 1. Raw hardcoded hex colors outside --dss- declarations/usages and allowlist
        if !line.contains("--dss-") {
            let bytes = line.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                if bytes[i] == b'#' {
                    let matched_len = if i + 7 <= bytes.len()
                        && bytes[i + 1..i + 7].iter().all(u8::is_ascii_hexdigit)
                        && !is_word_byte(bytes.get(i + 7))
                    {
                        Some(6)
                    } else if i + 4 <= bytes.len()
                        && bytes[i + 1..i + 4].iter().all(u8::is_ascii_hexdigit)
                        && !is_word_byte(bytes.get(i + 4))
                    {
                        Some(3)
                    } else {
                        None
                    };

                    if let Some(hex_len) = matched_len {
                        let raw = &line[i..i + 1 + hex_len];
                        let lower = raw.to_ascii_lowercase();
                        if !allowed_hex.contains(&lower) {
                            out.push(TokenAuditFinding {
                                file_path: rel_path.to_string(),
                                line: line_num,
                                rule: "raw-color-literal",
                                severity: "error",
                                found: raw.to_string(),
                            });
                        }
                        i += 1 + hex_len;
                        continue;
                    }
                }
                i += 1;
            }
        }

        // 2. Hardcoded border-radius px values
        if !line.contains("var(--dss-radius") {
            if let Some(m) = find_hardcoded_radius(line) {
                out.push(TokenAuditFinding {
                    file_path: rel_path.to_string(),
                    line: line_num,
                    rule: "hardcoded-radius",
                    severity: "warning",
                    found: m.to_string(),
                });
            }
        }

        // 3. Inline untokenized style literals (JSX or HTML)
        if has_inline_untokenized_style(line) {
            let trimmed_snippet: String = trim_js_whitespace(line).chars().take(80).collect();
            out.push(TokenAuditFinding {
                file_path: rel_path.to_string(),
                line: line_num,
                rule: "inline-untokenized-style",
                severity: "warning",
                found: trimmed_snippet,
            });
        }
    }
}

pub fn run_audit_tokens(
    root: &Path,
    allowed_hex: &HashSet<String>,
    excludes: &HashSet<String>,
) -> io::Result<AuditTokensResult> {
    let all_files = collect_files(root, excludes)?;
    let target_files: Vec<_> = all_files
        .into_iter()
        .filter(|f| has_audit_extension(&f.rel_path))
        .collect();

    if target_files.is_empty() {
        return Ok(AuditTokensResult {
            findings: Vec::new(),
            files_scanned: 0,
        });
    }

    let threads = worker_count().min(target_files.len());
    let next_idx = AtomicUsize::new(0);
    let files_scanned = AtomicUsize::new(0);
    let findings: Mutex<Vec<TokenAuditFinding>> = Mutex::new(Vec::new());
    let first_error: Mutex<Option<String>> = Mutex::new(None);

    thread::scope(|scope| {
        for _ in 0..threads {
            let files_ref = &target_files;
            let next_idx_ref = &next_idx;
            let files_scanned_ref = &files_scanned;
            let findings_ref = &findings;
            let first_error_ref = &first_error;

            scope.spawn(move || {
                let mut local_findings: Vec<TokenAuditFinding> = Vec::new();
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
                                audit_text_tokens(
                                    &entry.rel_path,
                                    text,
                                    allowed_hex,
                                    &mut local_findings,
                                );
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
            .then_with(|| a.rule.cmp(b.rule))
            .then_with(|| a.severity.cmp(b.severity))
            .then_with(|| a.found.cmp(&b.found))
    });

    Ok(AuditTokensResult {
        findings: all_findings,
        files_scanned: files_scanned.load(Ordering::Relaxed),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audits_css_tsx_and_html_respecting_allowlist_and_tokens() {
        let allowed = parse_allowed_hex(Some("#fff, 000000"));
        let mut findings = Vec::new();
        let tsx = [
            "export const Card = () => (",
            "  <div style={{ padding: '16px', color: '#ff0055' }}>",
            "    <span style={{ color: 'var(--dss-color-ink)' }}>#fff #000000 #1234</span>",
            "    <button className=\"rounded\" style={{ borderRadius: '12px' }}>버튼</button>",
            "  </div>",
            ");",
        ]
        .join("\n");

        audit_text_tokens("src/버튼.tsx", &tsx, &allowed, &mut findings);

        assert_eq!(findings.len(), 3);
        assert_eq!(findings[0].rule, "raw-color-literal");
        assert_eq!(findings[0].found, "#ff0055");
        assert_eq!(findings[1].rule, "inline-untokenized-style");
        assert_eq!(findings[1].line, 2);
        assert_eq!(findings[2].rule, "hardcoded-radius");
        assert_eq!(findings[2].found, "borderRadius: '12px");
    }

    #[test]
    fn skips_tokens_css_and_audits_html_inline_style() {
        let allowed = HashSet::new();
        let mut skipped = Vec::new();
        audit_text_tokens(
            "styles/tokens.css",
            ":root { --primary: #112233; border-radius: 8px; }",
            &allowed,
            &mut skipped,
        );
        assert!(skipped.is_empty());

        let mut html_findings = Vec::new();
        audit_text_tokens(
            "index.html",
            "<div style=\"margin: 12px; color: var(--dss-ink);\">hello</div>",
            &allowed,
            &mut html_findings,
        );
        assert_eq!(html_findings.len(), 1);
        assert_eq!(html_findings[0].rule, "inline-untokenized-style");
    }

    #[test]
    fn preserves_nel_u0085_like_js_string_trim() {
        let allowed = HashSet::new();
        let mut findings = Vec::new();
        let line = "  \u{0085}<div style=\"margin: 8px;\">NEL</div>\u{0085}\t";
        audit_text_tokens("nel.html", line, &allowed, &mut findings);
        assert_eq!(findings.len(), 1);
        assert_eq!(findings[0].rule, "inline-untokenized-style");
        assert_eq!(
            findings[0].found,
            "\u{0085}<div style=\"margin: 8px;\">NEL</div>\u{0085}"
        );
    }

    #[test]
    fn parse_allowed_hex_preserves_nel_u0085_like_js_trim() {
        let parsed = parse_allowed_hex(Some(" \u{0085}#ff0055\u{0085} , \t#ffffff\t "));
        assert!(parsed.contains("#ffffff"));
        assert!(!parsed.contains("#ff0055"));
        assert!(parsed.contains("#\u{0085}#ff0055\u{0085}"));
    }
}
