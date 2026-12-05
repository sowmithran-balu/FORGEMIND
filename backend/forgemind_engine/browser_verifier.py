"""Real Playwright Chromium browser inspection and verification for FORGEMIND."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class BrowserInspectionResult:
    url: str
    passed: bool
    title: str
    root_html_len: int
    visible_text_len: int
    visible_text_preview: str
    blank_page: bool
    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    failed_requests: list[str] = field(default_factory=list)
    http_errors: list[str] = field(default_factory=list)
    screenshot_path: str | None = None
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "url": self.url,
            "passed": self.passed,
            "title": self.title,
            "root_html_len": self.root_html_len,
            "visible_text_len": self.visible_text_len,
            "visible_text_preview": self.visible_text_preview,
            "blank_page": self.blank_page,
            "console_errors": self.console_errors,
            "page_errors": self.page_errors,
            "failed_requests": self.failed_requests,
            "http_errors": self.http_errors,
            "screenshot_path": self.screenshot_path,
            "error": self.error,
        }


def inspect_browser_url(
    url: str,
    *,
    screenshot_path: str | Path | None = None,
    wait_ms: int = 1200,
    timeout_ms: int = 20000,
    click_selector: str | None = None,
) -> BrowserInspectionResult:
    """Open URL in real headless Chromium via Playwright, verify render, capture errors & PNG screenshot."""
    try:
        from playwright.sync_api import sync_playwright
    except Exception as exc:
        return BrowserInspectionResult(
            url=url,
            passed=False,
            title="",
            root_html_len=0,
            visible_text_len=0,
            visible_text_preview="",
            blank_page=True,
            error=f"Playwright unavailable: {exc}",
        )

    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []
    http_errors: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()

            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "requestfailed",
                lambda req: failed_requests.append(
                    f"{req.method} {req.url}: {req.failure}"
                ),
            )
            page.on(
                "response",
                lambda res: http_errors.append(f"{res.status} {res.url}")
                if res.status >= 400
                else None,
            )

            page.goto(url, wait_until="domcontentloaded", timeout=timeout_ms)
            page.wait_for_timeout(wait_ms)

            if click_selector:
                loc = page.locator(click_selector).first
                if loc.count() > 0:
                    loc.click(timeout=5000)
                    page.wait_for_timeout(400)

            metrics = page.evaluate(
                """() => {
                    const root = document.getElementById('root') || document.body;
                    const text = (document.body?.innerText || '').trim();
                    return {
                        title: document.title || '',
                        rootHtmlLen: root ? root.innerHTML.length : 0,
                        visibleTextLen: text.length,
                        visibleTextPreview: text.slice(0, 400),
                    };
                }"""
            )

            saved_path: str | None = None
            if screenshot_path:
                dest = Path(screenshot_path)
                dest.parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(dest), full_page=True)
                saved_path = str(dest)

            browser.close()

        root_len = int(metrics.get("rootHtmlLen", 0))
        vis_len = int(metrics.get("visibleTextLen", 0))
        blank = root_len == 0 or vis_len == 0
        passed = not blank and not page_errors and not console_errors and not http_errors
        return BrowserInspectionResult(
            url=url,
            passed=passed,
            title=str(metrics.get("title", "")),
            root_html_len=root_len,
            visible_text_len=vis_len,
            visible_text_preview=str(metrics.get("visibleTextPreview", "")),
            blank_page=blank,
            console_errors=console_errors,
            page_errors=page_errors,
            failed_requests=failed_requests,
            http_errors=http_errors,
            screenshot_path=saved_path,
        )
    except Exception as exc:
        return BrowserInspectionResult(
            url=url,
            passed=False,
            title="",
            root_html_len=0,
            visible_text_len=0,
            visible_text_preview="",
            blank_page=True,
            console_errors=console_errors,
            page_errors=page_errors,
            failed_requests=failed_requests,
            http_errors=http_errors,
            error=str(exc),
        )
