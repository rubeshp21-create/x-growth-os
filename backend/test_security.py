import os
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

os.environ["XGROWTH_DB"] = ":memory:"

import main
from fastapi import HTTPException
import jwt


TEST_SECRET = "unit-test-signing-secret-with-sufficient-entropy"
TEST_URL = "https://project.supabase.co"
TEST_OWNER = "owner-1"


def signed_token(**overrides):
    now = int(time.time())
    claims = {
        "sub": TEST_OWNER,
        "aud": "authenticated",
        "iss": f"{TEST_URL}/auth/v1",
        "iat": now,
        "exp": now + 300,
        "aal": "aal2",
    }
    claims.update(overrides)
    return jwt.encode(claims, TEST_SECRET, algorithm="HS256")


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
        request = SimpleNamespace(headers={"forwarded": "for=192.0.2.1"}, client=SimpleNamespace(host="127.0.0.1"))
        with patch.object(main, "API_TOKEN", ""):
            with patch.dict(os.environ, {"XGROWTH_ALLOW_TOKENLESS_LOOPBACK": "1"}):
                with self.assertRaises(HTTPException) as error:
                    main.require_token(request, None)
                self.assertEqual(error.exception.status_code, 401)

    def test_protected_routes_reject_legacy_token_fallback_without_supabase_config(self):
        with patch.dict(os.environ, {}, clear=True):
            request = SimpleNamespace(headers={"authorization": ""})
            for _token in ("wrong", "test-token"):
                with self.assertRaises(HTTPException) as error:
                    main.require_auth(request)
                self.assertEqual(error.exception.status_code, 503)

    def test_proxy_mode_and_tls_enforcement(self):
        remote = SimpleNamespace(client=SimpleNamespace(host="192.0.2.1"), url=SimpleNamespace(scheme="http"), headers={})
        with patch.object(main, "API_TOKEN", ""):
            with patch.dict(os.environ, {"XGROWTH_PROXY_MODE": "1"}):
                with self.assertRaises(HTTPException):
                    main.require_token(remote, None)
        with patch.object(main, "API_TOKEN", "test-token"):
            with patch.dict(os.environ, {"XGROWTH_PROXY_MODE": "1"}):
                with self.assertRaises(HTTPException):
                    main.require_token(remote, "test-token")
        with patch.object(main, "API_TOKEN", "test-token"):
            with patch.dict(os.environ, {"XGROWTH_REQUIRE_TLS": "1"}):
                with self.assertRaises(HTTPException):
                    main.require_token(remote, "test-token")
                remote.url = SimpleNamespace(scheme="https")
                main.require_token(remote, "test-token")

    def test_supabase_aal2_rejects_missing_and_aal1_sessions(self):
        request = SimpleNamespace(headers={})
        env = {"SUPABASE_URL": TEST_URL, "SUPABASE_OWNER_ID": TEST_OWNER, "SUPABASE_JWT_SECRET": TEST_SECRET}
        with patch.dict(os.environ, env, clear=False):
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 401)

        request = SimpleNamespace(headers={"authorization": f"Bearer {signed_token(aal='aal1')}"})
        with patch.dict(os.environ, env, clear=False):
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 403)

    def test_supabase_aal2_accepts_owner_and_rejects_cross_user(self):
        env = {"SUPABASE_URL": TEST_URL, "SUPABASE_JWT_SECRET": TEST_SECRET, "SUPABASE_OWNER_ID": TEST_OWNER}
        request = SimpleNamespace(headers={"authorization": f"Bearer {signed_token()}"})
        with patch.dict(os.environ, env, clear=False):
            main.verify_supabase_aal2(request)
            request.headers["authorization"] = f"Bearer {signed_token(sub='other-2')}"
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 403)

    def test_protected_route_enforces_signed_aal2_session(self):
        env = {"SUPABASE_URL": TEST_URL, "SUPABASE_JWT_SECRET": TEST_SECRET, "SUPABASE_OWNER_ID": TEST_OWNER}
        with patch.dict(os.environ, env, clear=False):
            with self.assertRaises(HTTPException) as error:
                main.require_auth(SimpleNamespace(headers={}))
            self.assertEqual(error.exception.status_code, 401)
            main.require_auth(SimpleNamespace(headers={"authorization": f"Bearer {signed_token()}"}))
            with self.assertRaises(HTTPException) as error:
                main.require_auth(SimpleNamespace(headers={"authorization": f"Bearer {signed_token(aal='aal1')}"}))
            self.assertEqual(error.exception.status_code, 403)

    def test_supabase_aal2_rejects_expired_and_invalid_sessions(self):
        env = {"SUPABASE_URL": TEST_URL, "SUPABASE_JWT_SECRET": TEST_SECRET, "SUPABASE_OWNER_ID": TEST_OWNER}
        with patch.dict(os.environ, env, clear=False):
            request = SimpleNamespace(headers={"authorization": f"Bearer {signed_token(exp=int(time.time()) - 10)}"})
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 401)

            no_exp = jwt.encode({"sub": TEST_OWNER, "aud": "authenticated", "iss": f"{TEST_URL}/auth/v1", "aal": "aal2"}, TEST_SECRET, algorithm="HS256")
            request.headers["authorization"] = f"Bearer {no_exp}"
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 401)

            bad_signature = jwt.encode({"sub": TEST_OWNER, "aud": "authenticated", "iss": f"{TEST_URL}/auth/v1", "exp": int(time.time()) + 300, "aal": "aal2"}, "wrong-secret-with-sufficient-entropy", algorithm="HS256")
            request.headers["authorization"] = f"Bearer {bad_signature}"
            with self.assertRaises(HTTPException) as error:
                main.verify_supabase_aal2(request)
            self.assertEqual(error.exception.status_code, 401)

    def test_supabase_aal2_rejects_wrong_audience_and_issuer(self):
        env = {"SUPABASE_URL": TEST_URL, "SUPABASE_JWT_SECRET": TEST_SECRET, "SUPABASE_OWNER_ID": TEST_OWNER}
        with patch.dict(os.environ, env, clear=False):
            for token in (signed_token(aud="other"), signed_token(iss="https://attacker.example/auth/v1")):
                request = SimpleNamespace(headers={"authorization": f"Bearer {token}"})
                with self.assertRaises(HTTPException) as error:
                    main.verify_supabase_aal2(request)
                self.assertEqual(error.exception.status_code, 401)

    def test_missing_production_configuration_fails_closed_on_route(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(HTTPException) as error:
                main.require_auth(SimpleNamespace(headers={}))
            self.assertEqual(error.exception.status_code, 503)
        for route in main.app.routes:
            if getattr(route, "path", "") in {"/trends", "/account/metrics", "/runs", "/runs/{run_id}", "/drafts", "/competitors", "/export"}:
                self.assertTrue(any(dependency.dependency is main.require_auth for dependency in route.dependencies), route.path)


if __name__ == "__main__":
    unittest.main()
