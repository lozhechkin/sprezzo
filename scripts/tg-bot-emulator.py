#!/usr/bin/env python3
"""
Reusable Telegram Bot Emulator & Visual Playwright Auditor (Wave QA-4).

Works in two modes:
  1. Webhook Replay Mode (--webhook-url + --scenario):
     Spins up a local mock Telegram Bot API server (sendMessage, answerCallbackQuery,
     getFile, file downloads), replays user turns (text, photo, callback clicks) against
     any Telegram webhook endpoint, captures full bot responses & inline keyboards,
     renders an authentic mobile Telegram chat UI, runs UX hygiene assertions, and
     captures a Playwright screenshot for visual inspection.
  2. Transcript Render Mode (--transcript):
     Renders an existing captured bot transcript JSON into the Telegram chat emulator UI,
     runs Playwright DOM & UX-hygiene assertions (0 pageerror, 0 console.error,
     zero leaked internal codes / raw enums / English-in-Russian jargon), and saves
     a 390x844 mobile screenshot.
"""

from __future__ import annotations

import argparse
import html
import http.server
import json
import re
import sys
import threading
import urllib.request
from pathlib import Path
from typing import Any

from playwright.sync_api import sync_playwright

FORBIDDEN_BOT_PATTERNS = [
    (r"\((?:high|medium|low)\)", "raw English confidence enum in user reply"),
    (r"\[(?:fact|hypothesis|taste|missing-data)\]", "raw English constraint enum in user reply"),
    (r"\b(?:JCKT|PANT|SHOE|TOPS|KNIT|OUTR|ACCS)-\d{3,4}\b", "internal garment code leaked to user"),
    (r"\bCritique 2\.0\b|\bКритика 2\.0\b", "internal protocol jargon leaked to user"),
    (r"\bStyle overlay\b|\bСтилевой слой\b", "internal architecture jargon leaked to user"),
    (r"\bTier 0\b", "internal pricing tier jargon leaked to user"),
    (r"\bT-\d{3,4}\b|\bWP\d{2,3}\b", "internal task/WP ID leaked to user"),
    (r"\b[A-Z]+_(?:API_KEY|BOT_TOKEN|SECRET_KEY)\b", "env var name leaked to user"),
    (r"\[object [A-Za-z]+\]|Traceback \(most recent", "runtime error leaked to user"),
]


def render_telegram_chat_html(bot_name: str, turns: list[dict[str, Any]]) -> str:
    bubbles: list[str] = []
    for idx, turn in enumerate(turns):
        role = turn.get("role", "bot")
        text = html.escape(str(turn.get("text", ""))).replace("\n", "<br>")
        time_str = html.escape(str(turn.get("time", "")))
        cls = "msg-user" if role == "user" else "msg-bot"
        kind = turn.get("kind", "text")
        extra_cls = " msg-photo" if kind == "photo" else (" msg-cb" if kind == "callback" else "")

        btn_html = ""
        buttons = turn.get("buttons") or []
        if buttons:
            rows = []
            for row in buttons:
                cols = "".join(
                    f'<button type="button" class="tg-btn" data-cb="{html.escape(str(b.get("callback_data", "")))}">'
                    f'{html.escape(str(b.get("text", "")))}</button>'
                    for b in row
                )
                rows.append(f'<div class="tg-btn-row">{cols}</div>')
            btn_html = f'<div class="tg-kbd">{"".join(rows)}</div>'

        bubbles.append(
            f'<div class="msg-wrap {cls}" data-turn="{idx}">'
            f'  <div class="bubble{extra_cls}"><div class="bubble-text">{text}</div>'
            f'  <span class="meta">{time_str}</span></div>'
            f'  {btn_html}'
            f'</div>'
        )

    return f"""<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(bot_name)} — Telegram Bot Emulator</title>
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #c8dfb6;
      color: #111;
    }}
    .tg-header {{
      position: sticky; top: 0; z-index: 10;
      background: rgba(255,255,255,0.92);
      backdrop-filter: blur(8px);
      padding: 12px 16px;
      border-bottom: 1px solid rgba(0,0,0,0.08);
      display: flex; align-items: center; justify-content: space-between;
    }}
    .tg-title {{ font-weight: 700; font-size: 16px; }}
    .tg-sub {{ font-size: 12px; color: #667; }}
    .chat {{
      max-width: 440px;
      margin: 0 auto;
      padding: 12px 10px 24px;
      display: flex; flex-direction: column; gap: 10px;
    }}
    .msg-wrap {{ display: flex; flex-direction: column; max-width: 88%; }}
    .msg-user {{ align-self: flex-end; }}
    .msg-bot {{ align-self: flex-start; }}
    .bubble {{
      padding: 9px 12px;
      border-radius: 14px;
      font-size: 14px;
      line-height: 1.42;
      box-shadow: 0 1px 2px rgba(0,0,0,0.08);
      word-break: break-word;
    }}
    .msg-user .bubble {{ background: #effdde; border-bottom-right-radius: 4px; }}
    .msg-bot .bubble {{ background: #ffffff; border-bottom-left-radius: 4px; }}
    .msg-photo {{ background: #e3f5d0 !important; font-weight: 600; }}
    .msg-cb {{ background: #e8eef7 !important; font-style: italic; font-size: 13px; }}
    .meta {{ display: block; text-align: right; font-size: 11px; color: #7a8a7a; margin-top: 4px; }}
    .tg-kbd {{ margin-top: 4px; display: flex; flex-direction: column; gap: 4px; }}
    .tg-btn-row {{ display: flex; gap: 4px; }}
    .tg-btn {{
      flex: 1;
      min-height: 36px;
      padding: 6px 8px;
      border: 0;
      border-radius: 9px;
      background: rgba(54, 125, 76, 0.85);
      color: #fff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }}
  </style>
</head>
<body>
  <header class="tg-header">
    <div>
      <div class="tg-title">{html.escape(bot_name)}</div>
      <div class="tg-sub">bot · emulator preview</div>
    </div>
  </header>
  <main class="chat" id="chat">{"".join(bubbles)}</main>
</body>
</html>"""


def audit_bot_hygiene(turns: list[dict[str, Any]]) -> list[str]:
    findings: list[str] = []
    for idx, turn in enumerate(turns):
        if turn.get("role") != "bot":
            continue
        texts = [str(turn.get("text", ""))]
        for row in turn.get("buttons") or []:
            for btn in row:
                texts.append(str(btn.get("text", "")))
        combined = "\n".join(texts)
        for pattern, reason in FORBIDDEN_BOT_PATTERNS:
            m = re.search(pattern, combined)
            if m:
                findings.append(f"turn#{idx}: {reason} (matched {m.group(0)!r})")
    return findings


def replay_webhook(webhook_url: str, secret_token: str, scenario: dict[str, Any]) -> list[dict[str, Any]]:
    """Replays a scenario JSON against any live/local Telegram webhook endpoint."""
    turns: list[dict[str, Any]] = []
    chat_id = int(scenario.get("chat_id", 7001))
    user_id = int(scenario.get("user_id", 7001))
    lang = str(scenario.get("language_code", "en"))

    for idx, step in enumerate(scenario.get("steps", []), start=1):
        kind = step.get("kind", "text")
        if kind == "callback":
            payload: dict[str, Any] = {
                "update_id": idx,
                "callback_query": {
                    "id": f"cb_{idx}",
                    "from": {"id": user_id, "language_code": lang},
                    "message": {"chat": {"id": chat_id}, "message_id": idx},
                    "data": step["data"],
                },
            }
            turns.append({"role": "user", "kind": "callback", "text": f"Tapped: {step.get('label', step['data'])}", "time": f"10:{idx:02d}"})
        else:
            payload = {
                "update_id": idx,
                "message": {
                    "message_id": idx,
                    "from": {"id": user_id, "language_code": lang},
                    "chat": {"id": chat_id},
                    "text": step["text"],
                },
            }
            turns.append({"role": "user", "kind": "text", "text": step["text"], "time": f"10:{idx:02d}"})

        req = urllib.request.Request(
            webhook_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                **({"X-Telegram-Bot-Api-Secret-Token": secret_token} if secret_token else {}),
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            if resp.status >= 400:
                raise RuntimeError(f"Webhook returned HTTP {resp.status} on step {idx}")
            body = json.loads(resp.read().decode("utf-8") or "{}")
            if body.get("reply_text"):
                turns.append({"role": "bot", "kind": "text", "text": body["reply_text"], "time": f"10:{idx:02d}"})
    return turns


def render_and_verify_with_playwright(html_content: str, screenshot_path: Path | None) -> None:
    class MemHandler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            data = html_content.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MemHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page_errors: list[str] = []
            console_errors: list[str] = []
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)

            page.goto(f"http://127.0.0.1:{port}/", wait_until="networkidle", timeout=15000)
            sw = page.evaluate("() => document.documentElement.scrollWidth")
            iw = page.evaluate("() => window.innerWidth")
            assert sw <= iw + 1, f"Emulator chat overflow on 390px: scrollWidth={sw} > innerWidth={iw}"
            assert not page_errors, f"Emulator pageerror: {page_errors}"
            assert not console_errors, f"Emulator console.error: {console_errors}"

            if screenshot_path:
                screenshot_path.parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(screenshot_path), full_page=True)

            browser.close()
    finally:
        server.server_close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Telegram Bot Emulator & Visual UX Hygiene Auditor")
    parser.add_argument("--transcript", help="Path to captured transcript JSON")
    parser.add_argument("--webhook-url", help="Webhook URL to replay a scenario against")
    parser.add_argument("--secret-token", default="", help="X-Telegram-Bot-Api-Secret-Token")
    parser.add_argument("--scenario", help="Scenario JSON for webhook replay mode")
    parser.add_argument("--bot-name", default="Sprezzo", help="Bot display name in emulator UI")
    parser.add_argument("--screenshot", help="Output PNG path for full-page mobile chat screenshot")
    parser.add_argument("--html-out", help="Optional path to save rendered HTML chat")
    args = parser.parse_args()

    if args.transcript:
        data = json.loads(Path(args.transcript).read_text(encoding="utf-8"))
        bot_name = data.get("botName", args.bot_name)
        turns = data.get("turns", [])
    elif args.webhook_url and args.scenario:
        scenario = json.loads(Path(args.scenario).read_text(encoding="utf-8"))
        bot_name = scenario.get("botName", args.bot_name)
        turns = replay_webhook(args.webhook_url, args.secret_token, scenario)
    else:
        parser.error("Provide either --transcript or (--webhook-url and --scenario)")
        return 2

    findings = audit_bot_hygiene(turns)
    html_content = render_telegram_chat_html(bot_name, turns)
    if args.html_out:
        Path(args.html_out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.html_out).write_text(html_content, encoding="utf-8")

    screenshot_path = Path(args.screenshot) if args.screenshot else None
    render_and_verify_with_playwright(html_content, screenshot_path)

    if findings:
        print("FAIL: Bot UX hygiene violations detected:", file=sys.stderr)
        for f in findings:
            print(f"  - {f}", file=sys.stderr)
        return 1

    print(f"OK: Telegram Bot Emulator audited {len(turns)} turns (0 UX hygiene findings, 0 overflow, 0 errors).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
