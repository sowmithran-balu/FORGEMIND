"""Readiness and liveness probe for the FORGEMIND FastAPI engine."""

from __future__ import annotations

import json
import sys
import urllib.request


def check_health(base_url: str = "http://127.0.0.1:8787") -> dict[str, object]:
    url = f"{base_url.rstrip('/')}/api/v1/health"
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787"
    print(json.dumps(check_health(target), indent=2))
