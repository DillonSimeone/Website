use crate::models::TokenEntry;
use serde_json::Value;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{BufRead, BufReader, Seek, SeekFrom},
    path::{Path, PathBuf},
};

#[derive(Default)]
struct Tail {
    offset: u64,
    totals: [u64; 4],
    model: String,
}

impl Tail {
    fn parse(&mut self, line: &str, id: &str) -> Option<TokenEntry> {
        if !line.contains("\"token_count\"") && !line.contains("\"turn_context\"") {
            return None;
        }
        let v: Value = serde_json::from_str(line).ok()?;
        let p = &v["payload"];
        if v["type"] == "turn_context" {
            if let Some(m) = p["model"].as_str() {
                self.model = m.into()
            }
            return None;
        }
        if v["type"] != "event_msg" || p["type"] != "token_count" {
            return None;
        }
        let t = &p["info"]["total_token_usage"];
        let next = [
            t["input_tokens"].as_u64()?,
            t["output_tokens"].as_u64()?,
            t["cached_input_tokens"].as_u64().unwrap_or(0),
            t["reasoning_output_tokens"].as_u64().unwrap_or(0),
        ];
        let sum = next[0].checked_add(next[1])?;
        if sum != t["total_tokens"].as_u64()? || sum <= self.totals[0] + self.totals[1] {
            return None;
        }
        let timestamp = v["timestamp"].as_str()?.parse().ok()?;
        let [i, o, c, r] = self.totals;
        let prompt_tokens = next[0].checked_sub(i)?;
        let output_tokens = next[1].checked_sub(o)?;
        self.totals = next;
        Some(TokenEntry {
            timestamp,
            model: if self.model.is_empty() {
                "Codex".into()
            } else {
                self.model.to_owned()
            },
            prompt_tokens,
            output_tokens,
            cached_tokens: next[2].saturating_sub(c).min(prompt_tokens),
            thinking_tokens: next[3].saturating_sub(r).min(output_tokens),
            conversation_id: id.into(),
            provider: "codex".into(),
            source_id: "codex".into(),
            account_key: String::new(),
            entry_id: format!("codex:{id}:{sum}"),
        })
    }
}

#[derive(Default)]
pub struct Scanner {
    files: HashMap<PathBuf, Tail>,
}

impl Scanner {
    fn visit(&mut self, dir: &Path, rows: &mut Vec<TokenEntry>, depth: u8) {
        let Ok(files) = fs::read_dir(dir) else { return };
        for f in files.flatten() {
            let path = f.path();
            let Ok(kind) = f.file_type() else { continue };
            if kind.is_dir() && depth < 3 {
                self.visit(&path, rows, depth + 1);
                continue;
            }
            if !kind.is_file() || path.extension().is_none_or(|x| x != "jsonl") {
                continue;
            }
            let tail = self.files.entry(path.to_owned()).or_default();
            let Ok(meta) = f.metadata() else { continue };
            if meta.len() == tail.offset {
                continue;
            }
            if meta.len() < tail.offset {
                *tail = Tail::default()
            }
            let Ok(mut file) = File::open(&path) else {
                continue;
            };
            if file.seek(SeekFrom::Start(tail.offset)).is_err() {
                continue;
            }
            let mut reader = BufReader::new(file);
            let mut line = String::new();
            let id = path.file_stem().unwrap().to_string_lossy();
            loop {
                line.clear();
                let Ok(n) = reader.read_line(&mut line) else {
                    break;
                };
                if n == 0 || !line.ends_with('\n') {
                    break;
                }
                tail.offset += n as u64;
                if let Some(e) = tail.parse(&line, &id) {
                    rows.push(e)
                }
            }
        }
    }
    pub fn scan(&mut self, providers: &[String], rows: &mut Vec<TokenEntry>) -> bool {
        let before = rows.len();
        if providers.iter().any(|p| p == "codex") {
            if let Some(root) = std::env::var_os("CODEX_HOME")
                .map(PathBuf::from)
                .or_else(|| dirs::home_dir().map(|p| p.join(".codex")))
            {
                for sub in ["sessions", "archived_sessions"] {
                    self.visit(&root.join(sub), rows, 0)
                }
            }
        }
        before != rows.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cumulative() {
        let mut t = Tail::default();
        let line = r#"{"type":"event_msg","timestamp":"2026-01-01T00:00:00Z","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":30000,"output_tokens":100,"cached_input_tokens":25000,"reasoning_output_tokens":60,"total_tokens":30100}}}}"#;
        let first = t.parse(line, "x").unwrap();
        assert!(t.parse(line, "x").is_none());
        let second = t
            .parse(
                &line.replace("30000", "60000").replace("30100", "60100"),
                "x",
            )
            .unwrap();
        let rows = [first, second];
        assert_eq!(
            crate::models::compute_stats(&rows, None, None, None, false).total_tokens,
            60100
        );
        assert_eq!(
            crate::models::compute_cache_misses(&rows, None, None, None).uncached_tokens_burned,
            30000
        );
    }
    #[test]
    #[ignore]
    fn live() {
        let mut rows = Vec::new();
        let mut scanner = Scanner::default();
        let providers = ["codex".into()];
        assert!(scanner.scan(&providers, &mut rows));
        assert!(!scanner.scan(&providers, &mut rows));
        let rows = crate::models::merge_entries(rows);
        println!(
            "{} rows, {} tokens",
            rows.len(),
            crate::models::compute_stats(&rows, None, None, None, false).total_tokens
        );
    }
}
