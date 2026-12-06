#![forbid(unsafe_code)]

mod audit_tokens;
mod hash_tree;
mod json;
mod scan_leaks;
mod sha256;
mod walk;

use std::env;
use std::io::{self, Write};
use std::path::PathBuf;
use std::process::ExitCode;

use crate::audit_tokens::{parse_allowed_hex, run_audit_tokens};
use crate::hash_tree::run_hash_tree;
use crate::scan_leaks::run_scan_leaks;
use crate::walk::parse_excludes;

struct ParsedArgs {
    root: PathBuf,
    exclude: Option<String>,
    allowed_hex: Option<String>,
}

fn parse_flags(args: &[String]) -> Result<ParsedArgs, String> {
    let mut root: Option<PathBuf> = None;
    let mut exclude: Option<String> = None;
    let mut allowed_hex: Option<String> = None;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--root" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --root".to_string())?;
                root = Some(PathBuf::from(val));
            }
            "--exclude" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --exclude".to_string())?;
                exclude = Some(val.clone());
            }
            "--allowed-hex" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --allowed-hex".to_string())?;
                allowed_hex = Some(val.clone());
            }
            other => {
                return Err(format!("Unknown argument: {other}"));
            }
        }
        i += 1;
    }

    let root = root.ok_or_else(|| "Required argument --root <dir> was not provided".to_string())?;
    Ok(ParsedArgs {
        root,
        exclude,
        allowed_hex,
    })
}

fn run_cli(args: &[String]) -> Result<String, String> {
    if args.is_empty() {
        return Err(
            "Usage: dss-fast <hash-tree|scan-leaks|audit-tokens> --root <dir> [--exclude <csv>] [--allowed-hex <csv>]"
                .to_string(),
        );
    }

    let subcommand = args[0].as_str();
    let parsed = parse_flags(&args[1..])?;
    let excludes = parse_excludes(parsed.exclude.as_deref());

    match subcommand {
        "hash-tree" => {
            let result = run_hash_tree(&parsed.root, &excludes).map_err(|e| e.to_string())?;
            Ok(result.to_json())
        }
        "scan-leaks" => {
            let result = run_scan_leaks(&parsed.root, &excludes).map_err(|e| e.to_string())?;
            Ok(result.to_json())
        }
        "audit-tokens" => {
            let allowed = parse_allowed_hex(parsed.allowed_hex.as_deref());
            let result =
                run_audit_tokens(&parsed.root, &allowed, &excludes).map_err(|e| e.to_string())?;
            Ok(result.to_json())
        }
        other => Err(format!("Unknown subcommand: {other}")),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    match run_cli(&args) {
        Ok(json) => {
            let stdout = io::stdout();
            let mut handle = stdout.lock();
            if let Err(err) = handle
                .write_all(json.as_bytes())
                .and_then(|()| handle.write_all(b"\n"))
            {
                let _ = writeln!(io::stderr(), "Failed to write stdout: {err}");
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        Err(err) => {
            let _ = writeln!(io::stderr(), "dss-fast error: {err}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "dss-fast-cli-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cli_end_to_end_all_subcommands_with_unicode_and_excludes() {
        let dir = make_temp_dir("e2e");
        fs::create_dir_all(dir.join("ui/컴포넌트")).unwrap();
        fs::create_dir_all(dir.join("dist")).unwrap();
        fs::write(
            dir.join("ui/컴포넌트/버튼.tsx"),
            "export const Btn = () => <div style={{ padding: '8px', color: '#ff0055' }}>버튼</div>;\n// leak: /Users/dev/work\n",
        )
        .unwrap();
        fs::write(
            dir.join("設定.css"),
            ".panel { border-radius: 10px; color: #ffffff; }\n/* win: C:\\\\Users\\\\dev */\n",
        )
        .unwrap();
        fs::write(dir.join("dist/bundle.js"), "const k = '/Users/ignored';").unwrap();

        let root_str = dir.to_string_lossy().into_owned();

        let hash_json = run_cli(&[
            "hash-tree".to_string(),
            "--root".to_string(),
            root_str.clone(),
        ])
        .unwrap();
        assert!(hash_json.contains("\"fileCount\":2"));
        assert!(hash_json.contains("ui/컴포넌트/버튼.tsx"));
        assert!(hash_json.contains("設定.css"));
        assert!(!hash_json.contains("dist/bundle.js"));

        let leak_json = run_cli(&[
            "scan-leaks".to_string(),
            "--root".to_string(),
            root_str.clone(),
        ])
        .unwrap();
        assert!(leak_json.contains("\"filesScanned\":2"));
        assert!(leak_json.contains("unix-users-path"));
        assert!(leak_json.contains("windows-escaped-users-path"));

        let audit_json = run_cli(&[
            "audit-tokens".to_string(),
            "--root".to_string(),
            root_str,
            "--allowed-hex".to_string(),
            "#ffffff".to_string(),
        ])
        .unwrap();
        assert!(audit_json.contains("\"filesScanned\":2"));
        assert!(audit_json.contains("#ff0055"));
        assert!(!audit_json.contains("#ffffff"));
        assert!(audit_json.contains("hardcoded-radius"));
        assert!(audit_json.contains("inline-untokenized-style"));

        fs::remove_dir_all(&dir).unwrap();
    }
}
