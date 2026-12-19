// Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE.
// On its own so it can be tested quickly: rustc --edition 2021 --test src/links.rs

/// Only web links, addresses and numbers: a scanned code could otherwise start a program or open a file.
pub fn may_open(url: &str) -> bool {
    let Some((scheme, rest)) = url.split_once(':') else { return false };
    if rest.is_empty() || url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    match scheme.to_ascii_lowercase().as_str() {
        "http" | "https" => rest.strip_prefix("//").is_some_and(|r| !r.is_empty() && !r.starts_with(['/', '\\'])),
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
        for bad in ["file:///C:/Windows/System32/calc.exe", "C:\\Windows\\calc.exe", "ms-settings:", "javascript:alert(1)", "http:\\\\x", "https", "https://", "tel", "mailto", "sms:", "https://example.com\nfoo", "https://a b", "", "é://x"] {
            assert!(!super::may_open(bad), "{bad}");
        }
    }
}
