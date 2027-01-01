//! Small std-only utilities: UTC timestamps (no chrono dependency), ids.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Current UTC time as an ISO-8601 `YYYY-MM-DDTHH:MM:SS.sssZ` string,
/// computed from whole seconds + millis (civil-date algorithm after
/// Howard Hinnant). Keeps the crate free of a date/time dependency.
pub fn now_iso() -> String {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = dur.as_secs() as i64;
    let millis = dur.subsec_millis();
    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400);
    let (hh, mm, ss) = (tod / 3600, (tod % 3600) / 60, tod % 60);

    // days since 1970-01-01 -> civil date
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!(
        "{year:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}.{millis:03}Z"
    )
}

/// Mirrors the frontend `uid(prefix)` shape: `prefix-<base36 time>-<counter>-<rand-ish>`.
pub fn uid(prefix: &str) -> String {
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let t = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let mix = t ^ ((n + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    format!(
        "{}-{}-{}-{}",
        prefix,
        to_base36((t / 1_000_000) as u64),
        to_base36(n),
        to_base36(mix % 1_000_000)
    )
}

fn to_base36(mut v: u64) -> String {
    if v == 0 {
        return "0".into();
    }
    let digits = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = Vec::new();
    while v > 0 {
        out.push(digits[(v % 36) as usize]);
        v /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_else(|_| "0".into())
}

/// Clamp + round to the 0–100 integer scale (mirrors TS `clamp`).
pub fn clamp100(n: f64) -> i64 {
    if n.is_nan() {
        return 0;
    }
    (n.round() as i64).clamp(0, 100)
}

pub fn capitalize(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}


/// Lock a mutex, recovering the guard if a previous holder panicked
/// (poisoned mutex). Engine state must survive a panicked handler
/// thread: a poisoned lock must never cascade into every later request.
pub fn lock_recover<'a, T>(m: &'a std::sync::Mutex<T>) -> std::sync::MutexGuard<'a, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamp_shape() {
        let t = now_iso();
        // 2026-12-25T13:04:32.405Z  -> 24 chars, 'T' at 10, 'Z' at end
        assert_eq!(t.len(), 24, "got {t}");
        assert_eq!(&t[4..5], "-");
        assert_eq!(&t[10..11], "T");
        assert!(t.ends_with('Z'));
        let year: i64 = t[..4].parse().unwrap();
        assert!((2024..=2100).contains(&year), "year {year}");
    }

    #[test]
    fn uid_unique_and_prefixed() {
        let a = uid("run");
        let b = uid("run");
        assert!(a.starts_with("run-") && b.starts_with("run-"));
        assert_ne!(a, b);
    }

    #[test]
    fn lock_recover_survives_poisoned_mutex() {
        use std::sync::{Arc, Mutex};
        let m = Arc::new(Mutex::new(1i32));
        let m2 = Arc::clone(&m);
        let h = std::thread::spawn(move || {
            let _g = m2.lock().unwrap();
            panic!("simulated handler panic while holding the lock");
        });
        assert!(h.join().is_err());
        let mut g = lock_recover(&m);
        *g = 42;
        assert_eq!(*g, 42);
    }

    #[test]
    fn clamp_bounds() {
        assert_eq!(clamp100(-5.0), 0);
        assert_eq!(clamp100(105.2), 100);
        assert_eq!(clamp100(49.5), 50);
    }
}
