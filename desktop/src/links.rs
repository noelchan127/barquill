// Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE.
// On its own so it can be tested quickly: rustc --edition 2021 --test src/links.rs

/// Only web links, addresses and numbers: a scanned code could otherwise start a program or open a file.
pub fn may_open(url: &str) -> bool {
    let scheme = url.split(':').next().unwrap_or("").to_ascii_lowercase();
    let web = url.get(..scheme.len() + 3).is_some_and(|s| s.ends_with("://"));
    match scheme.as_str() {
        "http" | "https" => web,
        "mailto" | "tel" | "sms" => true,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_safe_links() {
        for ok in ["https://example.com", "HTTP://example.com/a", "mailto:a@example.com", "tel:+61491570156", "sms:0491570156?body=hi"] {
            assert!(super::may_open(ok), "{ok}");
        }
        for bad in ["file:///C:/Windows/System32/calc.exe", "C:\\Windows\\calc.exe", "ms-settings:", "javascript:alert(1)", "http:\\\\x", "https", "", "é://x"] {
            assert!(!super::may_open(bad), "{bad}");
        }
    }
}
