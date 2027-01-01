import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

os.environ["XGROWTH_DB"] = ":memory:"

import main
from fastapi import HTTPException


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


if __name__ == "__main__":
    unittest.main()
