"""
Test login rate limiting on /api/auth/login.
Uses only Python standard library (works on Windows/macOS/Linux with Python 3).

Usage:
  python scripts/test_rate_limit.py
  python scripts/test_rate_limit.py --url https://your-app.vercel.app
  python scripts/test_rate_limit.py --url http://localhost:3000 --username test_ratelimit --attempts 6
"""

import argparse
import json
import sys
import urllib.error
import urllib.request


def test_rate_limit(base_url: str, username: str, password: str, attempts: int) -> None:
    endpoint = f"{base_url.rstrip('/')}/api/auth/login"
    payload = json.dumps({"username": username, "password": password}).encode("utf-8")

    print(f"Target   : {endpoint}")
    print(f"Username : {username}")
    print(f"Attempts : {attempts}\n")

    for i in range(1, attempts + 1):
        req = urllib.request.Request(
            endpoint,
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Python-RateLimit-Tester/1.0 (Windows NT 10.0)",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                status = resp.status
                body = resp.read().decode("utf-8", errors="replace")
                retry_after = resp.headers.get("Retry-After")
        except urllib.error.HTTPError as e:
            status = e.code
            body = e.read().decode("utf-8", errors="replace")
            retry_after = e.headers.get("Retry-After")
        except urllib.error.URLError as e:
            print(f"Attempt {i}: CONNECTION ERROR -> {e.reason}")
            sys.exit(1)

        try:
            parsed = json.loads(body)
            detail = parsed.get("detail") or parsed.get("status") or body
        except json.JSONDecodeError:
            detail = body

        extra = f" | Retry-After: {retry_after}s" if retry_after else ""
        print(f"Attempt {i}: HTTP {status}{extra} -> {detail}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Test /api/auth/login rate limiting")
    parser.add_argument(
        "--url",
        default="http://localhost:3000",
        help="Base URL of your app (default: http://localhost:3000)",
    )
    parser.add_argument(
        "--username",
        default="test_ratelimit",
        help="Username to test with (default: test_ratelimit)",
    )
    parser.add_argument(
        "--password",
        default="wrongpassword",
        help="Password to send (default: wrongpassword)",
    )
    parser.add_argument(
        "--attempts",
        type=int,
        default=6,
        help="Number of login attempts to send (default: 6)",
    )
    args = parser.parse_args()
    test_rate_limit(args.url, args.username, args.password, args.attempts)


if __name__ == "__main__":
    main()
