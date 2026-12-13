"""Disposable-stack HTTP checks; never use real operator credentials or DSNs."""

import concurrent.futures
import http.cookiejar
import json
import os
import urllib.error
import urllib.request
import uuid

HOST = os.environ["ALLOWED_HOSTS"]
BASE = "http://127.0.0.1:8000"


def request(opener, route, payload=None, headers=None):
    values = {"Host": HOST, **(headers or {})}
    data = None if payload is None else json.dumps(payload).encode()
    if data is not None:
        values["Content-Type"] = "application/json"
    query = urllib.request.Request(BASE + route, data=data, headers=values)
    try:
        with opener.open(query, timeout=45) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        # Do not include response bodies, which may contain request credentials.
        return error.code, b""


def login():
    # The isolated probe talks directly to loopback, bypassing TLS at Caddy.
    # Permit Secure cookies on that test-only HTTP hop; keep server flags intact.
    cookies = http.cookiejar.CookieJar(
        policy=http.cookiejar.DefaultCookiePolicy(secure_protocols=("http", "https"))
    )
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor(cookies)
    )
    status, _ = request(opener, "/_allauth/browser/v1/config")
    assert status == 200, ("auth config", status)
    csrf = next(cookie.value for cookie in cookies if cookie.name == "csrftoken")
    status, _ = request(
        opener,
        "/_allauth/browser/v1/auth/login",
        {"email": "admin@example.com", "password": os.environ["SMOKE_PASSWORD"]},
        {"X-CSRFToken": csrf, "Origin": "https://" + HOST},
    )
    assert status == 200, ("login", status)
    status, body = request(opener, "/api/0/users/me/")
    assert status == 200, ("authenticated profile", status)
    assert json.loads(body)["email"] == "admin@example.com"
    return "authenticated"


def rejected_envelope(index):
    # Valid UUID syntax, nonexistent project/key: traverses the same database
    # cache and project-auth path as SDK ingestion, without storing any event.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    status, _ = request(
        opener,
        f"/api/{1000000 + index}/envelope/",
        {},
        {"X-Sentry-Auth": f"Sentry sentry_version=7,sentry_key={uuid.uuid4().hex}"},
    )
    assert status in (400, 401, 403, 404), ("invalid DSN rejection", status)
    return status


# Repeat beyond the pool size to detect unreleased slots as well as short
# bursts. Verify login before, alongside, and after the ingest traffic.
login()
statuses = []
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
    for batch in range(3):
        jobs = [executor.submit(rejected_envelope, batch * 16 + i) for i in range(16)]
        authenticated = executor.submit(login)
        statuses.extend(job.result() for job in jobs)
        assert authenticated.result() == "authenticated"
login()
print(json.dumps({"rejectedEnvelopes": len(statuses), "authenticatedLogins": 5}))