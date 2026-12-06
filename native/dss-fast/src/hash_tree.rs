//! Multi-threaded SHA-256 + byte-size directory tree hashing.

use std::collections::HashSet;
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::thread;

use crate::json::push_json_string;
use crate::sha256::Sha256;
use crate::walk::{collect_files, worker_count};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HashedFile {
    pub rel_path: String,
    pub sha256: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HashTreeResult {
    pub files: Vec<HashedFile>,
}

impl HashTreeResult {
    pub fn to_json(&self) -> String {
        let mut out = String::with_capacity(self.files.len() * 110 + 32);
        out.push_str("{\"files\":{");
        for (idx, item) in self.files.iter().enumerate() {
            if idx > 0 {
                out.push(',');
            }
            push_json_string(&mut out, &item.rel_path);
            out.push_str(":{\"sha256\":\"");
            out.push_str(&item.sha256);
            out.push_str("\",\"bytes\":");
            out.push_str(&item.bytes.to_string());
            out.push('}');
        }
        out.push_str("},\"fileCount\":");
        out.push_str(&self.files.len().to_string());
        out.push('}');
        out
    }
}

fn hash_single_file(path: &Path, buf: &mut [u8]) -> io::Result<(String, u64)> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut total_bytes: u64 = 0;

    loop {
        let n = file.read(buf)?;
        if n == 0 {
            break;
        }
        total_bytes += n as u64;
        hasher.update(&buf[..n]);
    }

    Ok((hasher.finalize_hex(), total_bytes))
}

pub fn run_hash_tree(root: &Path, excludes: &HashSet<String>) -> io::Result<HashTreeResult> {
    let files = collect_files(root, excludes)?;
    if files.is_empty() {
        return Ok(HashTreeResult { files: Vec::new() });
    }

    let threads = worker_count().min(files.len());
    let next_idx = AtomicUsize::new(0);
    let results: Mutex<Vec<HashedFile>> = Mutex::new(Vec::with_capacity(files.len()));
    let first_error: Mutex<Option<String>> = Mutex::new(None);

    thread::scope(|scope| {
        for _ in 0..threads {
            let files_ref = &files;
            let next_idx_ref = &next_idx;
            let results_ref = &results;
            let first_error_ref = &first_error;

            scope.spawn(move || {
                let mut buf = vec![0u8; 64 * 1024];
                let mut local: Vec<HashedFile> = Vec::new();

                loop {
                    let idx = next_idx_ref.fetch_add(1, Ordering::Relaxed);
                    if idx >= files_ref.len() {
                        break;
                    }
                    let entry = &files_ref[idx];
                    match hash_single_file(&entry.full_path, &mut buf) {
                        Ok((sha256, bytes)) => {
                            local.push(HashedFile {
                                rel_path: entry.rel_path.clone(),
                                sha256,
                                bytes,
                            });
                        }
                        Err(err) => {
                            let mut err_guard = first_error_ref
                                .lock()
                                .unwrap_or_else(|poisoned| poisoned.into_inner());
                            if err_guard.is_none() {
                                *err_guard = Some(format!(
                                    "Failed to hash {}: {err}",
                                    entry.full_path.display()
                                ));
                            }
                            break;
                        }
                    }
                }

                if !local.is_empty() {
                    let mut out = results_ref
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    out.append(&mut local);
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

    let mut hashed = results
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    hashed.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(HashTreeResult { files: hashed })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::parse_excludes;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "dss-fast-hash-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hashes_empty_dir() {
        let dir = make_temp_dir("empty");
        let res = run_hash_tree(&dir, &parse_excludes(None)).unwrap();
        assert!(res.files.is_empty());
        assert_eq!(res.to_json(), "{\"files\":{},\"fileCount\":0}");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn hashes_nested_and_non_ascii_files_and_skips_excludes() {
        let dir = make_temp_dir("nested");
        fs::create_dir_all(dir.join("src/컴포넌트")).unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::write(
            dir.join("src/컴포넌트/버튼.tsx"),
            "export const 버튼 = '확인';",
        )
        .unwrap();
        fs::write(
            dir.join("設定.css"),
            "/* 日本語 */\n.root { color: var(--dss-ink); }",
        )
        .unwrap();
        fs::write(dir.join("empty.txt"), b"").unwrap();
        fs::write(dir.join("node_modules/pkg/ignored.js"), "ignored").unwrap();

        let res = run_hash_tree(&dir, &parse_excludes(None)).unwrap();
        assert_eq!(res.files.len(), 3);
        let paths: Vec<&str> = res.files.iter().map(|f| f.rel_path.as_str()).collect();
        assert_eq!(
            paths,
            vec!["empty.txt", "src/컴포넌트/버튼.tsx", "設定.css"]
        );
        assert_eq!(
            res.files[0].sha256,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(res.files[0].bytes, 0);
        assert!(res.files[1].bytes > 0);
        assert!(res.files[2].bytes > 0);

        fs::remove_dir_all(&dir).unwrap();
    }
}
