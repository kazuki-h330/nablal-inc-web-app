"""二段階認証 (two-step login): 6-digit codes from an authenticator app.

Standard TOTP (RFC 6238: SHA-1, 6 digits, 30-second steps), as Google Authenticator, Microsoft
Authenticator and browser authenticator extensions use. Also one-time 復旧コード (recovery
codes) for a lost phone, and the signed cookie that lets a browser skip the code for 30 days.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import struct
import time
from urllib.parse import quote

import segno
from itsdangerous import BadSignature, URLSafeTimedSerializer

from .config import settings
from .models import User

ISSUER = "Nablal"
STEP_SECONDS = 30
DIGITS = 6
# Also accept the step before and after, for a phone clock that is a little off.
DRIFT_STEPS = 1

RECOVERY_CODE_COUNT = 10
RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # no 0/o, 1/l/i
RECOVERY_ITERATIONS = 50_000

TRUSTED_DAYS = 30
TRUSTED_MAX_AGE = TRUSTED_DAYS * 24 * 60 * 60


# ---- TOTP ----

def new_secret() -> str:
    """160 random bits as base32, the form authenticator apps take."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def code_at(secret: str, step: int) -> str:
    key = base64.b32decode(secret.upper() + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(value % 10**DIGITS).zfill(DIGITS)


def matching_step(secret: str, code: str, last_step: int | None, now: float | None = None) -> int | None:
    """The time step `code` is valid for, or None. Steps up to `last_step` were already used."""
    code = re.sub(r"\s+", "", code or "")
    if not re.fullmatch(rf"\d{{{DIGITS}}}", code):
        return None
    current = int((time.time() if now is None else now) // STEP_SECONDS)
    for step in range(current - DRIFT_STEPS, current + DRIFT_STEPS + 1):
        if last_step is not None and step <= last_step:
            continue
        if hmac.compare_digest(code_at(secret, step), code):
            return step
    return None


def provisioning_uri(secret: str, account: str) -> str:
    label = quote(f"{ISSUER}:{account}", safe="")
    return f"otpauth://totp/{label}?secret={secret}&issuer={quote(ISSUER)}&algorithm=SHA1&digits={DIGITS}&period={STEP_SECONDS}"


def qr_data_uri(text: str) -> str:
    return segno.make(text, error="m").svg_data_uri(scale=5, border=2)


# ---- 復旧コード ----

def _hash_recovery(code: str, salt: str) -> str:
    normalized = re.sub(r"[\s-]+", "", code).lower()
    return hashlib.pbkdf2_hmac("sha256", normalized.encode(), salt.encode(), RECOVERY_ITERATIONS).hex()


def new_recovery_codes() -> tuple[list[str], str]:
    """The codes to show once, and what to store: a salt and their hashes (users.otp_recovery)."""
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(10))
        codes.append(f"{raw[:5]}-{raw[5:]}")
    salt = secrets.token_hex(16)
    stored = json.dumps({"salt": salt, "codes": [_hash_recovery(code, salt) for code in codes]})
    return codes, stored


def use_recovery_code(user: User, code: str) -> bool:
    """True if `code` is one of the user's unused 復旧コード; it is then used up."""
    if not user.otp_recovery or not re.fullmatch(r"[a-zA-Z0-9]{5}-?[a-zA-Z0-9]{5}", (code or "").strip()):
        return False
    data = json.loads(user.otp_recovery)
    hashed = _hash_recovery(code, data["salt"])
    for index, stored in enumerate(data["codes"]):
        if stored and hmac.compare_digest(stored, hashed):
            data["codes"][index] = None
            user.otp_recovery = json.dumps(data)
            return True
    return False


def recovery_codes_left(user: User) -> int:
    if not user.otp_recovery:
        return 0
    return sum(1 for code in json.loads(user.otp_recovery)["codes"] if code)


# ---- このブラウザでは30日間コードを省略 ----

def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.secret_key, salt="trusted-browser")


def _trust_version(user: User) -> str:
    # Changes when the password or the authenticator changes, which ends every remembered browser.
    return hashlib.sha256(f"{user.otp_secret}|{user.password_hash}".encode()).hexdigest()[:16]


def trusted_cookie_name(user: User) -> str:
    return f"trusted_{user.id}"


def trusted_cookie_value(user: User) -> str:
    return _serializer().dumps({"u": user.id, "v": _trust_version(user)})


def is_trusted_browser(user: User, value: str | None) -> bool:
    if not value or not user.otp_secret:
        return False
    try:
        data = _serializer().loads(value, max_age=TRUSTED_MAX_AGE)
    except BadSignature:  # also covers an expired cookie (SignatureExpired)
        return False
    return data.get("u") == user.id and hmac.compare_digest(str(data.get("v")), _trust_version(user))
