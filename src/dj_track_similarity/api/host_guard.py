"""Refuse requests addressed to a foreign domain name (DNS rebinding)."""

from __future__ import annotations

from ipaddress import ip_address
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send


def _is_local_host(host: str) -> bool:
    try:
        name = urlsplit(f"//{host}").hostname or ""
        if name == "localhost" or name.endswith(".localhost"):
            return True
        ip_address(name)
    except ValueError:
        return False
    return True


def guard_host(app: ASGIApp) -> ASGIApp:
    """Serve only IP-literal and localhost hosts: rebinding needs a domain name."""

    async def guarded(scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            host = Headers(scope=scope).get("host", "")
            if not _is_local_host(host):
                response = JSONResponse(
                    {"detail": f"Host {host!r} is not allowed: open the app by IP address or localhost"},
                    status_code=403,
                )
                await response(scope, receive, send)
                return
        await app(scope, receive, send)

    return guarded
