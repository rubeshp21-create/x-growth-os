import asyncio
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

os.environ["XGROWTH_DB"] = ":memory:"

import main
from fastapi import HTTPException


def get_status(client_host, headers=(), scheme="http"):
    messages = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        messages.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": scheme,
        "path": "/trends",
        "raw_path": b"/trends",
        "query_string": b"",
        "headers": [(key.lower().encode(), value.encode()) for key, value in headers],
        "client": (client_host, 12345),
        "server": ("testserver", 80),
    }
    asyncio.run(main.app(scope, receive, send))
    return next(message["status"] for message in messages if message["type"] == "http.response.start")


class BackendAuthTests(unittest.TestCase):
    def test_loopback_detection_including_ipv4_mapped_ipv6(self):
        self.assertTrue(main.is_loopback_host("127.0.0.1"))
        self.assertTrue(main.is_loopback_host("::1"))
        self.assertTrue(main.is_loopback_host("::ffff:127.0.0.1"))
        self.assertFalse(main.is_loopback_host("192.0.2.1"))
        self.assertFalse(main.is_loopback_host("not-an-ip"))

    def test_tokenless_access_is_loopback_only(self):
        local = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
        remote = SimpleNamespace(client=SimpleNamespace(host="192.0.2.1"))
        with patch.object(main, "API_TOKEN", ""):
            with patch.dict(os.environ, {"XGROWTH_ALLOW_TOKENLESS_LOOPBACK": "1"}):
                main.require_token(local, None)
            with self.assertRaises(HTTPException) as error:
                main.require_token(remote, None)
        self.assertEqual(error.exception.status_code, 401)

    def test_remote_access_requires_matching_configured_token(self):
        remote = SimpleNamespace(client=SimpleNamespace(host="192.0.2.1"))
        with patch.object(main, "API_TOKEN", "test-token"):
            main.require_token(remote, "test-token")
            with self.assertRaises(HTTPException) as error:
                main.require_token(remote, "wrong-token")
        self.assertEqual(error.exception.status_code, 401)

    def test_api_rejects_remote_and_reverse_proxy_requests_without_token(self):
        with patch.object(main, "API_TOKEN", ""):
            with patch.dict(os.environ, {"XGROWTH_ALLOW_TOKENLESS_LOOPBACK": "1"}):
                self.assertEqual(get_status("127.0.0.1"), 200)
                self.assertEqual(get_status("127.0.0.1", [("Forwarded", "for=192.0.2.1")]), 401)
                self.assertEqual(get_status("127.0.0.1", [("X-Real-IP", "not-an-ip")]), 401)
            with patch.dict(os.environ, {"XGROWTH_ALLOW_TOKENLESS_LOOPBACK": "1"}, clear=False):
                with patch.dict(os.environ, {"XGROWTH_BIND_HOST": "0.0.0.0"}):
                    self.assertEqual(get_status("127.0.0.1"), 401)
            self.assertEqual(get_status("127.0.0.1"), 401)
            self.assertEqual(get_status("192.0.2.1"), 401)
            self.assertEqual(get_status("127.0.0.1", [("X-Forwarded-For", "192.0.2.1")]), 401)

    def test_api_rejects_invalid_token_and_accepts_matching_token(self):
        with patch.object(main, "API_TOKEN", "test-token"):
            self.assertEqual(get_status("192.0.2.1", [("X-Growth-OS-Token", "wrong")]), 401)
            self.assertEqual(get_status("192.0.2.1", [("X-Growth-OS-Token", "test-token")]), 200)

    def test_proxy_mode_and_tls_enforcement(self):
        with patch.object(main, "API_TOKEN", ""):
            with patch.dict(os.environ, {"XGROWTH_PROXY_MODE": "1"}):
                self.assertEqual(get_status("127.0.0.1"), 401)
        with patch.object(main, "API_TOKEN", "test-token"):
            with patch.dict(os.environ, {"XGROWTH_PROXY_MODE": "1"}):
                self.assertEqual(get_status("127.0.0.1", [("X-Growth-OS-Token", "test-token")]), 401)
        with patch.object(main, "API_TOKEN", "test-token"):
            with patch.dict(os.environ, {"XGROWTH_REQUIRE_TLS": "1"}):
                self.assertEqual(get_status("192.0.2.1", [("X-Growth-OS-Token", "test-token")]), 401)
                self.assertEqual(
                    get_status("192.0.2.1", [("X-Growth-OS-Token", "test-token")], scheme="https"),
                    200,
                )


if __name__ == "__main__":
    unittest.main()
