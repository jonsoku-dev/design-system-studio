//! Multi-threaded deterministic recursive directory walker.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::thread;

pub const DEFAULT_EXCLUDES: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "target",
    ".benchmark-workspace",
];

pub fn parse_excludes(exclude_arg: Option<&str>) -> HashSet<String> {
    match exclude_arg {
        None => DEFAULT_EXCLUDES.iter().map(|s| (*s).to_string()).collect(),
        Some(raw) => raw
            .split(',')
            .map(crate::audit_tokens::trim_js_whitespace)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .collect(),
    }
}

pub fn parse_excludes_with_items(
    exclude_arg: Option<&str>,
    exclude_items: &[String],
) -> HashSet<String> {
    if exclude_arg.is_none() && exclude_items.is_empty() {
        return DEFAULT_EXCLUDES.iter().map(|s| (*s).to_string()).collect();
    }
    let mut set = match exclude_arg {
        Some(raw) => parse_excludes(Some(raw)),
        None => HashSet::new(),
    };
    for item in exclude_items {
        let trimmed = crate::audit_tokens::trim_js_whitespace(item);
        if !trimmed.is_empty() {
            set.insert(trimmed.to_owned());
        }
    }
    set
}

pub fn worker_count() -> usize {
    thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .max(1)
}

#[derive(Debug, Clone)]
pub struct WalkedFile {
    pub rel_path: String,
    pub full_path: PathBuf,
}

struct WalkQueue {
    pending_dirs: Vec<(String, PathBuf)>,
    active_workers: usize,
    first_error: Option<String>,
}

/// Walks `root` recursively across worker threads, skipping excluded entry names and symlinks,
/// and returns regular files sorted deterministically by POSIX relative path (UTF-8 byte order).
pub fn collect_files(root: &Path, excludes: &HashSet<String>) -> io::Result<Vec<WalkedFile>> {
    let meta = fs::metadata(root)?;
    if !meta.is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("Root path is not a directory: {}", root.display()),
        ));
    }

    let threads = worker_count();
    let queue = Mutex::new(WalkQueue {
        pending_dirs: vec![(String::new(), root.to_path_buf())],
        active_workers: 0,
        first_error: None,
    });
    let condvar = Condvar::new();
    let all_files: Mutex<Vec<WalkedFile>> = Mutex::new(Vec::new());

    thread::scope(|scope| {
        for _ in 0..threads {
            let queue_ref = &queue;
            let condvar_ref = &condvar;
            let all_files_ref = &all_files;
            scope.spawn(move || {
                let mut local_files: Vec<WalkedFile> = Vec::new();
                let mut local_dirs: Vec<(String, PathBuf)> = Vec::new();

                loop {
                    let next_dir = {
                        let mut guard = queue_ref
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        loop {
                            if guard.first_error.is_some() {
                                break None;
                            }
                            if let Some(dir) = guard.pending_dirs.pop() {
                                guard.active_workers += 1;
                                break Some(dir);
                            }
                            if guard.active_workers == 0 {
                                break None;
                            }
                            guard = condvar_ref
                                .wait(guard)
                                .unwrap_or_else(|poisoned| poisoned.into_inner());
                        }
                    };

                    let Some((rel_prefix, dir_path)) = next_dir else {
                        break;
                    };

                    local_dirs.clear();
                    let read_result = fs::read_dir(&dir_path);
                    let mut error_msg: Option<String> = None;

                    match read_result {
                        Ok(entries) => {
                            for entry_res in entries {
                                match entry_res {
                                    Ok(entry) => {
                                        let name_os = entry.file_name();
                                        let name = name_os.to_string_lossy();
                                        if excludes.contains(name.as_ref()) {
                                            continue;
                                        }
                                        let ft = match entry.file_type() {
                                            Ok(ft) => ft,
                                            Err(err) => {
                                                error_msg = Some(format!(
                                                    "Failed to read file type for {}: {err}",
                                                    entry.path().display()
                                                ));
                                                break;
                                            }
                                        };
                                        let rel = if rel_prefix.is_empty() {
                                            name.into_owned()
                                        } else {
                                            let mut s = String::with_capacity(
                                                rel_prefix.len() + 1 + name.len(),
                                            );
                                            s.push_str(&rel_prefix);
                                            s.push('/');
                                            s.push_str(&name);
                                            s
                                        };
                                        if ft.is_dir() {
                                            local_dirs.push((rel, entry.path()));
                                        } else if ft.is_file() {
                                            local_files.push(WalkedFile {
                                                rel_path: rel,
                                                full_path: entry.path(),
                                            });
                                        }
                                    }
                                    Err(err) => {
                                        error_msg = Some(format!(
                                            "Failed to read entry in {}: {err}",
                                            dir_path.display()
                                        ));
                                        break;
                                    }
                                }
                            }
                        }
                        Err(err) => {
                            error_msg = Some(format!(
                                "Failed to read directory {}: {err}",
                                dir_path.display()
                            ));
                        }
                    }

                    let mut guard = queue_ref
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    if let Some(err) = error_msg {
                        if guard.first_error.is_none() {
                            guard.first_error = Some(err);
                        }
                    } else if !local_dirs.is_empty() {
                        guard.pending_dirs.append(&mut local_dirs);
                    }
                    guard.active_workers -= 1;
                    condvar_ref.notify_all();
                }

                if !local_files.is_empty() {
                    let mut out = all_files_ref
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    out.append(&mut local_files);
                }
            });
        }
    });

    if let Some(err) = queue
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .first_error
    {
        return Err(io::Error::other(err));
    }

    let mut files = all_files
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    files.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    Ok(files)
}

/// Returns `None` for binary files (a NUL in the first 8 KiB) and invalid UTF-8, and drops a BOM.
pub(crate) fn decode_utf8_text(bytes: &[u8]) -> Option<&str> {
    let probe_len = bytes.len().min(8192);
    if bytes[..probe_len].contains(&0) {
        return None;
    }
    std::str::from_utf8(bytes)
        .ok()
        .map(|text| text.strip_prefix('\u{FEFF}').unwrap_or(text))
}

/// Reads every file across worker threads and calls `scan` on each text file. Returns the
/// findings in nondeterministic order, so callers must sort, and the number of text files scanned.
pub(crate) fn scan_text_files<T: Send>(
    files: &[WalkedFile],
    scan: impl Fn(&WalkedFile, &str, &mut Vec<T>) + Sync,
) -> io::Result<(Vec<T>, usize)> {
    let threads = worker_count().min(files.len());
    let next_idx = AtomicUsize::new(0);
    let files_scanned = AtomicUsize::new(0);
    let findings: Mutex<Vec<T>> = Mutex::new(Vec::new());
    let first_error: Mutex<Option<String>> = Mutex::new(None);

    thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                let mut local_findings: Vec<T> = Vec::new();
                let mut local_scanned: usize = 0;

                loop {
                    let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                    let Some(entry) = files.get(idx) else {
                        break;
                    };
                    match fs::read(&entry.full_path) {
                        Ok(bytes) => {
                            if let Some(text) = decode_utf8_text(&bytes) {
                                local_scanned += 1;
                                scan(entry, text, &mut local_findings);
                            }
                        }
                        Err(err) => {
                            let mut err_guard = first_error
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

                files_scanned.fetch_add(local_scanned, Ordering::Relaxed);
                if !local_findings.is_empty() {
                    let mut out = findings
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

    let findings = findings
        .into_inner()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    Ok((findings, files_scanned.load(Ordering::Relaxed)))
}
