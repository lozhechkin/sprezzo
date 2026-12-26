#!/usr/bin/env python3
"""
Real headless Chromium Playwright E2E suite for Sprezzo (ADR 2026-12-25, Wave QA-2).

Covers the core product loop:
  show outfit -> critique analysis -> actionable recommendations -> re-evaluation (Before -> After)

Strictly verifies on BOTH desktop (1280x800) and mobile (390x844):
  - 0 pageerror
  - 0 console.error
  - 0 failed HTTP responses (status >= 400)
  - Zero horizontal overflow on mobile
  - Zero source-grep UI assertions (100% live browser DOM interactions)

Usage:
  /home/rualloz/.local/share/aiwa-playwright-venv/bin/python tests/e2e/playwright_step6_e2e.py
  /home/rualloz/.local/share/aiwa-playwright-venv/bin/python tests/e2e/playwright_step6_e2e.py --landing-url https://sprezzo.app
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import sys
import threading
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

VIEWPORTS = [
    ("desktop", {"width": 1280, "height": 800}),
    ("mobile", {"width": 390, "height": 844}),
]

LOCALES = [
    ("en", "/"),
    ("ru", "/ru/"),
    ("de", "/de/"),
]

REPO_ROOT = Path(__file__).resolve().parents[2]
LANDING_DIST = REPO_ROOT / "apps" / "landing" / "dist"
MINIAPP_DIST = REPO_ROOT / "apps" / "miniapp" / "dist"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


def start_static_server(directory: Path) -> tuple[http.server.ThreadingHTTPServer, str]:
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{port}"


def attach_error_collectors(page: Page) -> dict[str, list[str]]:
    errors: dict[str, list[str]] = {
        "pageerror": [],
        "console_error": [],
        "failed_http": [],
    }

    def on_pageerror(err: Any) -> None:
        errors["pageerror"].append(str(err))

    def on_console(msg: Any) -> None:
        if msg.type == "error":
            errors["console_error"].append(msg.text)

    def on_response(resp: Any) -> None:
        if resp.status >= 400:
            errors["failed_http"].append(f"{resp.status} {resp.url}")

    page.on("pageerror", on_pageerror)
    page.on("console", on_console)
    page.on("response", on_response)
    return errors


def assert_clean_run(label: str, errors: dict[str, list[str]]) -> None:
    problems: list[str] = []
    if errors["pageerror"]:
        problems.append(f"pageerror={errors['pageerror']}")
    if errors["console_error"]:
        problems.append(f"console.error={errors['console_error']}")
    if errors["failed_http"]:
        problems.append(f"failed_http={errors['failed_http']}")
    if problems:
        raise AssertionError(f"[{label}] Browser health check failed: " + " | ".join(problems))


def assert_no_horizontal_overflow(label: str, page: Page) -> None:
    metrics = page.evaluate(
        "() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })"
    )
    if metrics["scrollWidth"] > metrics["innerWidth"] + 1:
        raise AssertionError(
            f"[{label}] Horizontal overflow detected: scrollWidth={metrics['scrollWidth']} > innerWidth={metrics['innerWidth']}"
        )


def test_landing(browser: Any, base_url: str) -> int:
    checks = 0
    for vp_name, vp in VIEWPORTS:
        for locale, path in LOCALES:
            label = f"landing:{locale}:{vp_name}"
            context = browser.new_context(viewport=vp)
            page = context.new_page()
            errors = attach_error_collectors(page)

            page.goto(f"{base_url.rstrip('/')}{path}", wait_until="networkidle", timeout=30000)
            h1 = page.locator("h1").first
            h1.wait_for(state="visible", timeout=10000)
            assert h1.inner_text().strip(), f"[{label}] Empty H1"

            # Verify interactive Before -> Apply Fix -> After loop across all 3 scenarios
            for scenario in ["office", "weekend", "dinner"]:
                tab = page.locator(f'[data-example-tab="{scenario}"]')
                tab.wait_for(state="visible", timeout=5000)
                tab.click()

                panel = page.locator(f'[data-example-panel="{scenario}"]')
                panel.wait_for(state="visible", timeout=5000)

                # Wait for lazy images inside the active panel to finish loading
                page.wait_for_function(
                    """(sel) => {
                        const imgs = [...document.querySelectorAll(sel + ' img')];
                        return imgs.length >= 2 && imgs.every(i => i.complete && i.naturalWidth > 0);
                    }""",
                    arg=f'[data-example-panel="{scenario}"]',
                    timeout=15000,
                )

                # Initial state is compare -> click Apply fix -> state transitions to after
                apply_btn = panel.locator("[data-label-apply]").first
                if apply_btn.count() > 0:
                    before_state = panel.get_attribute("data-ba-state")
                    apply_btn.click()
                    after_state = panel.get_attribute("data-ba-state")
                    assert after_state != before_state, (
                        f"[{label}:{scenario}] Apply fix button did not update data-ba-state (stayed {after_state!r})"
                    )
                    # Reset back to compare (re-evaluation loop)
                    apply_btn.click()
                    reset_state = panel.get_attribute("data-ba-state")
                    assert reset_state == before_state, (
                        f"[{label}:{scenario}] Reset button did not restore data-ba-state ({reset_state!r} != {before_state!r})"
                    )

            if vp_name == "mobile":
                assert_no_horizontal_overflow(label, page)
                # Regression (UX Wave 2): all 3 example tabs stay on a single row at 390px
                tab_tops = page.evaluate(
                    "() => [...document.querySelectorAll('.example-tab')].map(el => Math.round(el.getBoundingClientRect().top))"
                )
                assert len(tab_tops) == 3 and (max(tab_tops) - min(tab_tops)) <= 2, (
                    f"[{label}] Example tabs wrapped onto multiple lines: tops={tab_tops}"
                )

            # Regression (UX Wave 2): minimum 40px touch targets on brand, lang switcher, and Apply tip button
            tap_violations = page.evaluate(
                """() => {
                    const issues = [];
                    const check = (el, name, minW, minH) => {
                        const r = el.getBoundingClientRect();
                        if (r.width === 0 && r.height === 0) return;
                        if (r.width < minW - 0.5 || r.height < minH - 0.5) {
                            issues.push(`${name}(${Math.round(r.width)}x${Math.round(r.height)})`);
                        }
                    };
                    const brand = document.querySelector('.brand');
                    if (brand) check(brand, 'brand', 40, 40);
                    for (const a of document.querySelectorAll('.lang-switcher a')) {
                        check(a, `lang:${a.textContent.trim()}`, 40, 40);
                    }
                    const activeBtn = document.querySelector('.ba-panel:not([hidden]) .ba-toggle-btn');
                    if (activeBtn) check(activeBtn, 'ba-toggle-btn', 40, 40);
                    return issues;
                }"""
            )
            assert not tap_violations, f"[{label}] Small touch targets (<40px): {tap_violations}"

            assert_clean_run(label, errors)
            context.close()
            checks += 1
            print(f"  PASS {label}")
    return checks


def make_miniapp_mock_handler(state: dict[str, Any]) -> Any:
    def handle_route(route: Any) -> None:
        req = route.request
        url = req.url
        method = req.method

        def respond(payload: Any, status: int = 200) -> None:
            route.fulfill(
                status=status,
                content_type="application/json",
                body=json.dumps(payload, ensure_ascii=False),
            )

        if "/api/me/profile" in url:
            respond(
                {
                    "locale": state["locale"],
                    "localeExplicit": True,
                    "plan": "tester",
                    "inviteQuota": 3,
                    "inviteCodeUsed": "SPZ-E2E",
                    "legalVersionRequired": "1.0",
                    "legalAccepted": state["legal_accepted"],
                    "legalAcceptedAt": "2026-12-25T08:00:00Z" if state["legal_accepted"] else None,
                }
            )
            return

        if "/api/me/locale" in url and method == "POST":
            body = json.loads(req.post_data or "{}")
            state["locale"] = body.get("locale", "ru")
            respond({"ok": True, "locale": state["locale"]})
            return

        if "/api/me/consent" in url and method == "POST":
            state["legal_accepted"] = True
            respond({"ok": True, "version": "1.0", "acceptedAt": "2026-12-25T08:05:00Z"})
            return

        if "/api/legal" in url:
            respond(
                {
                    "version": "1.0",
                    "locale": state["locale"],
                    "consentPrompt": "Please accept legal docs.",
                    "documents": {
                        "eula": {"kind": "eula", "version": "1.0", "title": "EULA", "summary": "EULA", "body": "MIT license"},
                        "terms": {"kind": "terms", "version": "1.0", "title": "Terms", "summary": "Terms", "body": "Fair use"},
                        "privacy": {"kind": "privacy", "version": "1.0", "title": "Privacy", "summary": "Privacy", "body": "Zero-EXIF"},
                        "disclaimer": {"kind": "disclaimer", "version": "1.0", "title": "AI Disclaimer", "summary": "AI", "body": "Subjective"},
                    },
                }
            )
            return

        if "/api/me/looks" in url:
            respond(
                {
                    "looks": [
                        {
                            "lookId": "look_after",
                            "createdAt": "2026-12-25T08:15:00Z",
                            "occasion": "office, +12°C",
                            "status": "complete",
                            "score": 9,
                            "anchorLookIds": ["look_before"],
                            "photoUrls": [],
                            "review": {
                                "confidence": "high",
                                "comparison": "After swapping the striped shirt for cream knit, the pattern clash is resolved.",
                                "whatWorks": "Balanced texture contrast under the camel blazer.",
                                "mainConstraint": {"kind": "taste", "text": "No critical constraints left."},
                                "actionableProbe": "No verified improvement needed.",
                            },
                        },
                        {
                            "lookId": "look_before",
                            "createdAt": "2026-12-25T08:05:00Z",
                            "occasion": "office, +12°C",
                            "status": "complete",
                            "score": 7,
                            "anchorLookIds": [],
                            "photoUrls": [],
                            "review": {
                                "confidence": "high",
                                "comparison": "Baseline look for today's office meeting.",
                                "whatWorks": "Structured camel blazer creates a clean vertical line.",
                                "mainConstraint": {"kind": "fact", "text": "Horizontal stripes compete with blazer lapels."},
                                "actionableProbe": "Swap in a solid cream knit (KNIT-001) from your closet.",
                            },
                        },
                    ]
                }
            )
            return

        if "/api/me/wardrobe" in url and method == "GET":
            respond({"items": state["items"]})
            return

        if "/confirm" in url and method == "POST":
            item_id = url.split("/api/me/wardrobe/")[1].split("/confirm")[0]
            for it in state["items"]:
                if it["itemId"] == item_id:
                    it["confirmedByUser"] = True
            respond({"ok": True})
            return

        if "/api/me/digest" in url:
            respond(
                {
                    "generatedAt": "2026-12-25T08:15:00Z",
                    "totalActiveItems": len(state["items"]),
                    "confirmedItems": sum(1 for i in state["items"] if i["confirmedByUser"]),
                    "looksLast7Days": 2,
                    "avgScoreLast7Days": 8,
                    "topCombos": [{"title": "Office", "score": 9, "source": "history", "detail": "Camel blazer + cream knit"}],
                    "workhorses": [state["items"][0]],
                    "underwornGems": [state["items"][1]],
                    "summaryText": "E2E digest summary.",
                }
            )
            return

        if "/api/me/capsule" in url:
            respond(
                {
                    "days": 3,
                    "occasion": "business trip",
                    "selectedItems": state["items"],
                    "dayPlans": [{"day": 1, "items": state["items"], "note": "Office"}],
                    "gaps": [],
                }
            )
            return

        if "/api/me/style" in url:
            if method == "POST":
                body = json.loads(req.post_data or "{}")
                instr = body.get("instruction", "")
                state["overlay"] = {
                    "version": 1,
                    "rawUserInstruction": instr,
                    "toneLevel": "custom",
                    "compiledRules": {
                        "tone": "custom",
                        "strictness": "medium",
                        "targetAesthetic": instr,
                        "customRules": [instr],
                    },
                }
                respond({"overlay": state["overlay"]})
            elif method == "DELETE":
                state["overlay"] = None
                respond({"ok": True})
            else:
                respond({"overlay": state["overlay"]})
            return

        if "/api/me/invites" in url:
            respond(
                {
                    "quota": 3,
                    "remainingQuota": 2,
                    "referredCount": 1,
                    "invites": [
                        {
                            "code": "SPZ-E2E-1",
                            "maxUses": 1,
                            "usedCount": 0,
                            "revokedAt": None,
                            "createdAt": "2026-12-25T08:00:00Z",
                        }
                    ],
                    "botUsername": "SprezzoBot",
                }
            )
            return

        if "/api/me/feedback" in url and method == "POST":
            respond({"ok": True, "feedbackId": "fb_e2e_1"})
            return

        route.continue_()

    return handle_route


def test_miniapp(browser: Any, base_url: str) -> int:
    checks = 0
    for vp_name, vp in VIEWPORTS:
        label = f"miniapp:step6:{vp_name}"
        state: dict[str, Any] = {
            "locale": "ru",
            "legal_accepted": False,
            "overlay": None,
            "items": [
                {
                    "itemId": "itm_1",
                    "code": "JCKT-001",
                    "category": "jacket",
                    "title": "Camel wool blazer",
                    "color": "camel",
                    "fabric": "wool",
                    "confirmedByUser": False,
                    "wearCount": 3,
                },
                {
                    "itemId": "itm_2",
                    "code": "KNIT-001",
                    "category": "knit",
                    "title": "Cream merino knit",
                    "color": "cream",
                    "fabric": "merino",
                    "confirmedByUser": True,
                    "wearCount": 1,
                },
            ],
        }

        context = browser.new_context(viewport=vp)
        tg_mock_js = """
            window.Telegram = {
              WebApp: {
                initData: 'query_id=e2e&user=%7B%22id%22%3A123%7D&auth_date=1700000000&hash=mock',
                ready() {},
                expand() {},
              }
            };
        """
        context.add_init_script(tg_mock_js)
        page = context.new_page()
        errors = attach_error_collectors(page)
        # Prevent external telegram-web-app.js from overwriting our mock or adding network flake
        page.route(
            "https://telegram.org/js/telegram-web-app.js",
            lambda r: r.fulfill(status=200, content_type="application/javascript", body=tg_mock_js),
        )
        page.route("**/api/**", make_miniapp_mock_handler(state))

        page.goto(base_url, wait_until="networkidle", timeout=30000)

        # 1. Legal consent gate
        consent_btn = page.get_by_role("button", name="Принять EULA и Политику")
        consent_btn.wait_for(state="visible", timeout=10000)
        consent_btn.click()
        consent_btn.wait_for(state="hidden", timeout=5000)

        # 2. Core loop visible: initial look (7/10) + critique + recommendation + Step 6 re-evaluation (9/10)
        body_text = page.locator("section.stack").inner_text()
        assert "7/10" in body_text, f"[{label}] Missing initial 7/10 look"
        assert "9/10" in body_text, f"[{label}] Missing re-evaluated 9/10 look"
        assert "KNIT-001" in body_text, f"[{label}] Missing actionable recommendation"
        assert "До → После · 7/10 → 9/10" in body_text, f"[{label}] Missing RU Step 6 Before -> After badge"

        # 3. Locale switch verifies localized Step 6 badges (RU -> EN -> DE)
        page.get_by_role("button", name="EN", exact=True).click()
        page.wait_for_function(
            "() => document.body.innerText.includes('Before → After · 7/10 → 9/10')",
            timeout=5000,
        )
        page.get_by_role("button", name="DE", exact=True).click()
        page.wait_for_function(
            "() => document.body.innerText.includes('Vorher → Nachher · 7/10 → 9/10')",
            timeout=5000,
        )
        page.get_by_role("button", name="RU", exact=True).click()
        page.wait_for_function(
            "() => document.body.innerText.includes('До → После · 7/10 → 9/10')",
            timeout=5000,
        )

        # 4. Wardrobe tab: 1-tap confirm + $0 capsule build
        page.get_by_role("button", name="Гардероб (2)").click()
        confirm_btn = page.get_by_role("button", name="✓ Подтвердить").first
        confirm_btn.wait_for(state="visible", timeout=5000)
        confirm_btn.click()
        page.wait_for_function("() => document.body.innerText.includes('подтверждено')", timeout=5000)

        page.get_by_role("button", name="Собрать капсулу ($0)").click()
        page.wait_for_function("() => document.body.innerText.includes('Капсула на 3 дн.')", timeout=5000)

        # 5. Style tab: customize style overlay
        page.get_by_role("button", name="Стиль", exact=True).click()
        page.locator("textarea, input[type='text']").first.fill("sprezzatura, мягче тон")
        page.get_by_role("button", name="Сохранить настройки стиля").click()
        page.wait_for_function("() => document.body.innerText.includes('Настройки стиля обновлены')", timeout=5000)

        # 6. Data tab: invites & anonymized feedback
        page.get_by_role("button", name="Данные", exact=True).click()
        page.wait_for_function("() => document.body.innerText.includes('SPZ-E2E-1')", timeout=5000)

        if vp_name == "mobile":
            assert_no_horizontal_overflow(label, page)

        assert_clean_run(label, errors)
        context.close()
        checks += 1
        print(f"  PASS {label}")
    return checks


def main() -> int:
    parser = argparse.ArgumentParser(description="Sprezzo Playwright E2E suite (desktop + mobile)")
    parser.add_argument("--landing-url", help="External landing base URL (default: serve apps/landing/dist)")
    parser.add_argument("--miniapp-url", help="External Mini App base URL (default: serve apps/miniapp/dist)")
    parser.add_argument("--skip-landing", action="store_true")
    parser.add_argument("--skip-miniapp", action="store_true")
    args = parser.parse_args()

    total_checks = 0
    servers: list[http.server.ThreadingHTTPServer] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            if not args.skip_landing:
                if args.landing_url:
                    landing_url = args.landing_url
                elif LANDING_DIST.is_dir():
                    srv, landing_url = start_static_server(LANDING_DIST)
                    servers.append(srv)
                else:
                    raise SystemExit(f"Landing dist not found at {LANDING_DIST}; build it or pass --landing-url")
                print(f"[landing] testing {landing_url}")
                total_checks += test_landing(browser, landing_url)

            if not args.skip_miniapp:
                if args.miniapp_url:
                    miniapp_url = args.miniapp_url
                elif MINIAPP_DIST.is_dir():
                    srv, miniapp_url = start_static_server(MINIAPP_DIST)
                    servers.append(srv)
                else:
                    print(f"[miniapp] skipping: dist not found at {MINIAPP_DIST} (pass --miniapp-url to test live)")
                    miniapp_url = None
                if miniapp_url:
                    print(f"[miniapp] testing {miniapp_url}")
                    total_checks += test_miniapp(browser, miniapp_url)

            browser.close()
    finally:
        for srv in servers:
            srv.server_close()

    print(f"OK: {total_checks} Playwright E2E scenarios passed (0 pageerror, 0 console.error, 0 failed HTTP).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
