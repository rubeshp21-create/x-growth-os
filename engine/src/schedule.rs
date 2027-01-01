//! Phase 11A: scheduled research runs.
//!
//! Scheduling is delegated to the OS scheduler (Windows Task Scheduler via
//! `schtasks`, or a printed crontab line elsewhere) — the engine itself
//! never runs a background daemon and never starts anything on a timer.
//! A scheduled trigger simply executes a one-shot pipeline run
//! (`run --fast --output <file>`), exactly like a manual MODE B run: it
//! can only ever produce drafts plus a JSON snapshot, never publish
//! anything externally. Importing that snapshot into a live engine is
//! supported by `POST /backup/import` (it accepts pipeline output with a
//! singular `run` object as well as engine backup snapshots).

use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::Command;

pub const TASK_NAME: &str = "XGrowthOS Research";

#[derive(Debug, Clone, PartialEq)]
pub enum ScheduleSpec {
    Daily { hour: u8, minute: u8 },
    Weekly { weekday: String, hour: u8, minute: u8 },
}

/// Parse a strict 24h `HH:MM` time.
pub fn parse_time(raw: &str) -> Result<(u8, u8), String> {
    let parts: Vec<&str> = raw.trim().split(':').collect();
    if parts.len() != 2 {
        return Err(format!("Invalid time '{raw}' — expected HH:MM (24h)."));
    }
    let h: u32 = parts[0].parse().map_err(|_| format!("Invalid hour in '{raw}'.") )?;
    let m: u32 = parts[1].parse().map_err(|_| format!("Invalid minute in '{raw}'.") )?;
    if h > 23 || m > 59 {
        return Err(format!("Time '{raw}' out of range (00:00-23:59)."));
    }
    Ok((h as u8, m as u8))
}

/// Parse a weekday token (MON..SUN, case-insensitive) to canonical form.
pub fn parse_weekday(raw: &str) -> Result<String, String> {
    let w = raw.trim().to_ascii_uppercase();
    match w.as_str() {
        "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN" => Ok(w),
        _ => Err(format!("Invalid weekday '{raw}' — use MON TUE WED THU FRI SAT SUN.")),
    }
}

/// Default snapshot location: `%USERPROFILE%\.xgrowth-os\latest-research.json`
/// (falls back to `$HOME`, then the current directory).
pub fn default_output_path() -> PathBuf {
    let base = std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join(".xgrowth-os").join("latest-research.json")
}

/// The one-shot command the OS scheduler runs (quoted for schtasks /TR).
pub fn build_run_command(exe: &Path, output: &Path) -> String {
    format!("\"{}\" run --fast --output \"{}\"", exe.display(), output.display())
}

/// `schtasks /Create` arguments (pure builder — unit-tested; executed on Windows).
pub fn schtasks_create_args(spec: &ScheduleSpec, exe: &Path, output: &Path) -> Vec<String> {
    let mut args = vec![
        "/Create".to_string(),
        "/TN".to_string(),
        TASK_NAME.to_string(),
        "/TR".to_string(),
        build_run_command(exe, output),
    ];
    match spec {
        ScheduleSpec::Daily { hour, minute } => {
            args.push("/SC".into());
            args.push("DAILY".into());
            args.push("/ST".into());
            args.push(format!("{hour:02}:{minute:02}"));
        }
        ScheduleSpec::Weekly { weekday, hour, minute } => {
            args.push("/SC".into());
            args.push("WEEKLY".into());
            args.push("/D".into());
            args.push(weekday.clone());
            args.push("/ST".into());
            args.push(format!("{hour:02}:{minute:02}"));
        }
    }
    args.push("/F".into());
    args
}

pub fn schtasks_delete_args() -> Vec<String> {
    vec!["/Delete".into(), "/TN".into(), TASK_NAME.into(), "/F".into()]
}

pub fn schtasks_query_args() -> Vec<String> {
    vec!["/Query".into(), "/TN".into(), TASK_NAME.into(), "/FO".into(), "LIST".into()]
}

/// Equivalent crontab line for non-Windows platforms.
pub fn cron_line(spec: &ScheduleSpec, exe: &Path, output: &Path) -> String {
    let cmd = build_run_command(exe, output);
    match spec {
        ScheduleSpec::Daily { hour, minute } => format!("{minute} {hour} * * * {cmd}"),
        ScheduleSpec::Weekly { weekday, hour, minute } => {
            let dow = match weekday.as_str() {
                "SUN" => "0", "MON" => "1", "TUE" => "2", "WED" => "3",
                "THU" => "4", "FRI" => "5", "SAT" => "6", _ => "1",
            };
            format!("{minute} {hour} * * {dow} {cmd}")
        }
    }
}

#[derive(Debug, Clone)]
pub struct ScheduleStatus {
    pub supported: bool,
    pub registered: bool,
    pub task_name: String,
    pub next_run: Option<String>,
    pub detail: String,
}

#[cfg(windows)]
fn run_schtasks(args: &[String]) -> Result<String, String> {
    let out = Command::new("schtasks")
        .args(args)
        .output()
        .map_err(|e| format!("Failed to run schtasks: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
    if out.status.success() {
        Ok(stdout)
    } else {
        Err(format!("schtasks failed: {}", String::from_utf8_lossy(&out.stderr).trim()))
    }
}

#[cfg(windows)]
fn query_task() -> Result<String, String> {
    run_schtasks(&schtasks_query_args())
}

#[cfg(not(windows))]
#[allow(dead_code)]
fn query_task() -> Result<String, String> {
    Err("unsupported".into())
}

/// Register the scheduled one-shot run (Windows Task Scheduler; elsewhere
/// returns Err carrying the equivalent crontab line for manual setup).
pub fn register(spec: &ScheduleSpec, exe: &Path, output: &Path) -> Result<String, String> {
    if let Some(parent) = output.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    #[cfg(windows)]
    {
        run_schtasks(&schtasks_create_args(spec, exe, output))?;
        Ok(format!(
            "Registered '{TASK_NAME}' — snapshot will be written to {}",
            output.display()
        ))
    }
    #[cfg(not(windows))]
    {
        let _ = (spec, exe, output);
        Err(format!(
            "Automatic registration is Windows-only. Add this line with `crontab -e`:\n{}",
            cron_line(spec, exe, output)
        ))
    }
}

/// Remove the scheduled task (Windows). Elsewhere: instructions only.
pub fn remove() -> Result<String, String> {
    #[cfg(windows)]
    {
        run_schtasks(&schtasks_delete_args())?;
        Ok(format!("Removed scheduled task '{TASK_NAME}'."))
    }
    #[cfg(not(windows))]
    {
        Err(format!(
            "No automatic registration exists on this platform. Remove the crontab line for '{TASK_NAME}' with `crontab -e`."
        ))
    }
}

/// Current registration status (used by the CLI and `GET /schedule`).
pub fn schedule_status() -> ScheduleStatus {
    #[cfg(windows)]
    {
        match query_task() {
            Ok(text) => {
                let next_run = text
                    .lines()
                    .find_map(|l| l.trim().strip_prefix("Next Run Time:"))
                    .map(|v| v.trim().to_string())
                    .filter(|v| !v.is_empty() && v != "N/A");
                ScheduleStatus {
                    supported: true,
                    registered: true,
                    task_name: TASK_NAME.into(),
                    next_run,
                    detail: format!("Scheduled task '{TASK_NAME}' is registered."),
                }
            }
            Err(_) => ScheduleStatus {
                supported: true,
                registered: false,
                task_name: TASK_NAME.into(),
                next_run: None,
                detail: format!("No scheduled task '{TASK_NAME}' found. Register with: x-growth-os-engine schedule --daily 09:00"),
            },
        }
    }
    #[cfg(not(windows))]
    {
        ScheduleStatus {
            supported: false,
            registered: false,
            task_name: TASK_NAME.into(),
            next_run: None,
            detail: "OS scheduling via Task Scheduler is Windows-only; on this platform use crontab (see `engine schedule --help`).".into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn parse_time_valid_and_invalid() {
        assert_eq!(parse_time("09:00"), Ok((9, 0)));
        assert_eq!(parse_time("23:59"), Ok((23, 59)));
        assert_eq!(parse_time("00:00"), Ok((0, 0)));
        assert!(parse_time("24:00").is_err());
        assert!(parse_time("09:60").is_err());
        assert!(parse_time("9am").is_err());
        assert!(parse_time("").is_err());
        assert!(parse_time("09:00:00").is_err());
    }

    #[test]
    fn parse_weekday_normalizes_and_rejects() {
        assert_eq!(parse_weekday("mon"), Ok("MON".into()));
        assert_eq!(parse_weekday(" Fri "), Ok("FRI".into()));
        assert!(parse_weekday("monday").is_err());
        assert!(parse_weekday("XX").is_err());
    }

    #[test]
    fn schtasks_args_daily_shape() {
        let spec = ScheduleSpec::Daily { hour: 9, minute: 30 };
        let args = schtasks_create_args(&spec, Path::new("C:/tools/engine.exe"), Path::new("C:/snap/latest.json"));
        let joined = args.join(" ");
        assert!(joined.contains("/TN XGrowthOS Research"), "{joined}");
        assert!(joined.contains("/SC DAILY"), "{joined}");
        assert!(joined.contains("/ST 09:30"), "{joined}");
        assert!(joined.contains("\"C:/tools/engine.exe\" run --fast --output \"C:/snap/latest.json\""), "{joined}");
        assert!(args.last().map(|a| a == "/F").unwrap_or(false), "must force/overwrite");
    }

    #[test]
    fn schtasks_args_weekly_and_cron_line() {
        let spec = ScheduleSpec::Weekly { weekday: "MON".into(), hour: 8, minute: 0 };
        let args = schtasks_create_args(&spec, Path::new("/opt/engine"), Path::new("/tmp/out.json"));
        let joined = args.join(" ");
        assert!(joined.contains("/SC WEEKLY") && joined.contains("/D MON") && joined.contains("/ST 08:00"), "{joined}");
        assert_eq!(cron_line(&spec, Path::new("/opt/engine"), Path::new("/tmp/out.json")), "0 8 * * 1 \"/opt/engine\" run --fast --output \"/tmp/out.json\"");
        assert_eq!(cron_line(&ScheduleSpec::Daily { hour: 3, minute: 15 }, Path::new("/opt/engine"), Path::new("/tmp/out.json")), "15 3 * * * \"/opt/engine\" run --fast --output \"/tmp/out.json\"");
    }
}
