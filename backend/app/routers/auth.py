import base64
import binascii
import math
import re
import time
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from .. import two_factor
from ..auth import get_current_user, hash_password, require_admin, verify_password
from ..config import settings
from ..database import get_db
from ..models import User
from ..operation_log import log_operation
from ..models import utcnow
from ..schemas import (
    PASSWORD_MIN_LENGTH,
    AvatarUpdate,
    LoginCode,
    LoginNewPassword,
    LoginRequest,
    LoginStep,
    PasswordChange,
    PasswordReset,
    UserCreateAdmin,
    UserRead,
    UserUpdateAdmin,
)

router = APIRouter(prefix="/auth", tags=["auth"])


ROLE_LABELS = {"admin": "管理者", "manager": "マネージャー", "staff": "スタッフ"}


# ---- login: password, then the authenticator code (二段階認証), see two_factor.py ----
#
# POST /login checks the password and answers which step comes next; the session holds that
# half-done login ("pending_login") until /login/otp (and /login/password when the password is
# shorter than PASSWORD_MIN_LENGTH) completes it. Only then is session["user_id"] set.

LOCK_AFTER = 5
LOCK_MINUTES = 15
PENDING_KEY = "pending_login"
PENDING_SECONDS = 10 * 60

WRONG_LOGIN = "メールアドレスまたはパスワードが正しくありません。"
WRONG_CODE = "認証コードが正しくありません。アプリに表示されている6桁の数字を入力してください。"
EXPIRED = "時間切れです。もう一度ログインしてください。"


def _aware(value: datetime | None) -> datetime | None:
    # SQLite gives naive datetimes back; they are UTC.
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _locked_minutes(user: User) -> int:
    until = _aware(user.locked_until)
    if until is None:
        return 0
    left = (until - utcnow()).total_seconds()
    return math.ceil(left / 60) if left > 0 else 0


def _locked_error(minutes: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"ログインに{LOCK_AFTER}回続けて失敗したため、ロックしています。{minutes}分後にもう一度お試しください。",
    )


def _failure(db: Session, user: User, request: Request, reason: str, error: HTTPException) -> HTTPException:
    """Counts a wrong password or code; the 5th in a row locks the account for LOCK_MINUTES."""
    user.failed_logins = (user.failed_logins or 0) + 1
    log_operation(db, user=user, action="login_failed", detail=reason, request=request)
    if user.failed_logins >= LOCK_AFTER:
        user.failed_logins = 0
        user.locked_until = utcnow() + timedelta(minutes=LOCK_MINUTES)
        log_operation(
            db, user=user, action="login_locked",
            detail=f"{LOCK_AFTER}回続けて失敗したため{LOCK_MINUTES}分間", request=request,
        )
        request.session.pop(PENDING_KEY, None)
        error = _locked_error(LOCK_MINUTES)
    db.commit()
    return error


def _finish(db: Session, user: User, request: Request, via: str) -> LoginStep:
    request.session.pop(PENDING_KEY, None)
    request.session["user_id"] = user.id
    user.last_login_at = utcnow()
    user.failed_logins = 0
    log_operation(db, user=user, action="login", detail=via, request=request)
    db.commit()
    db.refresh(user)
    return LoginStep(step="done", user=UserRead.model_validate(user))


def _after_code(db: Session, user: User, request: Request, pending: dict, via: str, remember: bool) -> LoginStep:
    """The code is right: logged in, or first a new password when the current one is too short."""
    if pending.get("short_password"):
        request.session[PENDING_KEY] = {**pending, "stage": "password", "via": via, "remember": remember}
        db.commit()
        return LoginStep(step="password")
    return _finish(db, user, request, via)


def _remember_browser(response: Response, user: User) -> None:
    response.set_cookie(
        two_factor.trusted_cookie_name(user),
        two_factor.trusted_cookie_value(user),
        max_age=two_factor.TRUSTED_MAX_AGE,
        httponly=True,
        secure=settings.frontend_origin.startswith("https://"),
        samesite="lax",
        path="/api/auth",
    )


def _pending(request: Request, db: Session, stages: tuple[str, ...]) -> tuple[User, dict]:
    pending = request.session.get(PENDING_KEY)
    if (
        not isinstance(pending, dict)
        or pending.get("stage") not in stages
        or time.time() - pending.get("at", 0) > PENDING_SECONDS
    ):
        request.session.pop(PENDING_KEY, None)
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=EXPIRED)
    user = db.get(User, pending.get("uid"))
    if not user or not user.is_active:
        request.session.pop(PENDING_KEY, None)
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=EXPIRED)
    minutes = _locked_minutes(user)
    if minutes:
        request.session.pop(PENDING_KEY, None)
        raise _locked_error(minutes)
    return user, pending


@router.post("/login", response_model=LoginStep)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> LoginStep:
    request.session.clear()
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user:
        # Without the typed text: it could be a password typed into the ID box.
        log_operation(db, action="login_failed", detail="登録されていないID", request=request)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG_LOGIN)
    if not user.is_active:
        log_operation(db, user=user, action="login_failed", detail="無効のアカウント", request=request)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG_LOGIN)
    minutes = _locked_minutes(user)
    if minutes:
        raise _locked_error(minutes)
    if not verify_password(payload.password, user.password_hash):
        raise _failure(db, user, request, "パスワード誤り",
                       HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=WRONG_LOGIN))

    user.failed_logins = 0
    user.locked_until = None
    pending = {
        "uid": user.id,
        "at": int(time.time()),
        "short_password": len(payload.password) < PASSWORD_MIN_LENGTH,
    }
    if user.two_factor_enabled:
        trusted = request.cookies.get(two_factor.trusted_cookie_name(user))
        if two_factor.is_trusted_browser(user, trusted):
            # Keep remembering this browser if the password must change (that ends the cookie).
            return _after_code(db, user, request, pending, "記憶したブラウザ（コード省略）", remember=True)
        request.session[PENDING_KEY] = {**pending, "stage": "otp"}
        db.commit()
        return LoginStep(step="otp")

    # First login since 二段階認証 was added (or after an admin reset): set up the app. A key shown
    # before but never confirmed is shown again, so an app that already took it still works.
    if not user.otp_secret:
        user.otp_secret = two_factor.new_secret()
    request.session[PENDING_KEY] = {**pending, "stage": "setup"}
    db.commit()
    uri = two_factor.provisioning_uri(user.otp_secret, user.email)
    return LoginStep(step="setup", otp_secret=user.otp_secret, otp_uri=uri, otp_qr=two_factor.qr_data_uri(uri))


@router.post("/login/otp", response_model=LoginStep)
def login_code(
    payload: LoginCode,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> LoginStep:
    user, pending = _pending(request, db, ("otp", "setup"))
    wrong = HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=WRONG_CODE)
    if pending["stage"] == "setup":
        if user.two_factor_enabled or not user.otp_secret:
            request.session.pop(PENDING_KEY, None)
            raise HTTPException(status_code=status.HTTP_410_GONE, detail=EXPIRED)
        step = two_factor.matching_step(user.otp_secret, payload.code, None)
        if step is None:
            raise _failure(db, user, request, "認証コード誤り（初回設定）", wrong)
        user.otp_enabled_at = utcnow()
        user.otp_last_step = step
        codes, stored = two_factor.new_recovery_codes()
        user.otp_recovery = stored
        log_operation(db, user=user, action="enable_2fa", request=request)
        result = _after_code(db, user, request, pending, "二段階認証（初回設定）", payload.remember)
        result.recovery_codes = codes
    else:
        step = two_factor.matching_step(user.otp_secret, payload.code, user.otp_last_step)
        if step is not None:
            user.otp_last_step = step
            via = "二段階認証"
        elif two_factor.use_recovery_code(user, payload.code):
            via = f"復旧コード（残り{two_factor.recovery_codes_left(user)}個）"
        else:
            raise _failure(db, user, request, "認証コード誤り", wrong)
        result = _after_code(db, user, request, pending, via, payload.remember)
    # With a password still to change, the cookie is set after it (it depends on the password).
    if result.step == "done" and payload.remember:
        _remember_browser(response, user)
    return result


@router.post("/login/password", response_model=LoginStep)
def login_new_password(
    payload: LoginNewPassword,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> LoginStep:
    user, pending = _pending(request, db, ("password",))
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="今と同じパスワードは使えません。新しいパスワードを入力してください。",
        )
    user.password_hash = hash_password(payload.new_password)
    log_operation(
        db, user=user, action="change_password",
        detail=f"ログイン時（{PASSWORD_MIN_LENGTH}文字未満だったため）", request=request,
    )
    result = _finish(db, user, request, f"{pending.get('via', '二段階認証')}・パスワード変更")
    if pending.get("remember"):
        _remember_browser(response, user)
    return result


@router.post("/logout")
def logout(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, bool]:
    request.session.clear()
    return {"ok": True}


@router.get("/me", response_model=UserRead)
def me(user: User = Depends(get_current_user)) -> User:
    return user


# ---- password change (self) ----

@router.post("/change-password")
def change_password(
    payload: PasswordChange,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, bool]:
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="現在のパスワードが正しくありません。",
        )
    if verify_password(payload.new_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="今と同じパスワードは使えません。新しいパスワードを入力してください。",
        )
    # Also ends every browser remembered for 二段階認証 (two_factor._trust_version).
    user.password_hash = hash_password(payload.new_password)
    log_operation(db, user=user, action="change_password", request=request)
    db.commit()
    return {"ok": True}


# ---- profile picture (self) ----

MAX_AVATAR_BYTES = 200_000
_AVATAR_DATA_URL = re.compile(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})")


def _is_image(kind: str, raw: bytes) -> bool:
    if kind == "png":
        return raw.startswith(b"\x89PNG\r\n\x1a\n")
    if kind == "jpeg":
        return raw.startswith(b"\xff\xd8\xff")
    return raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"


def _validated_avatar(value: str) -> str:
    match = _AVATAR_DATA_URL.fullmatch(value)
    if not match:
        raise HTTPException(status_code=400, detail="画像は PNG・JPEG・WebP 形式で送信してください。")
    try:
        raw = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="画像データを読み込めませんでした。")
    if len(raw) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=400, detail="画像サイズが大きすぎます（200KBまで）。")
    if not _is_image(match.group(1), raw):
        raise HTTPException(status_code=400, detail="画像データを読み込めませんでした。")
    return value


@router.put("/me/avatar", response_model=UserRead)
def update_my_avatar(
    payload: AvatarUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> User:
    user.avatar = _validated_avatar(payload.avatar) if payload.avatar else None
    log_operation(
        db,
        user=user,
        action="update_avatar",
        detail="設定" if user.avatar else "削除",
        request=request,
    )
    db.commit()
    db.refresh(user)
    return user


# ---- user management (admin only) ----

@router.get("/users", response_model=list[UserRead])
def list_users(
    db: Session = Depends(get_db),
    _admin: User = Depends(require_admin),
) -> list[User]:
    return db.query(User).order_by(User.id).all()


@router.post("/users", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreateAdmin,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> User:
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="このメールアドレスは既に登録されています。",
        )
    new_user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        position=payload.position.strip() if payload.position else None,
    )
    db.add(new_user)
    db.flush()
    role_label = ROLE_LABELS.get(payload.role, payload.role)
    log_operation(
        db,
        user=admin,
        action="create_user",
        target_type="user",
        target_id=new_user.id,
        target_label=f"{new_user.name} ({role_label})",
        request=request,
    )
    db.commit()
    db.refresh(new_user)
    return new_user


@router.put("/users/{user_id}", response_model=UserRead)
def update_user(
    user_id: int,
    payload: UserUpdateAdmin,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> User:
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="ユーザーが見つかりません。")

    changes: list[str] = []
    if payload.name is not None and payload.name != target.name:
        target.name = payload.name
        changes.append(f"名前→{payload.name}")
    if payload.position is not None and payload.position != (target.position or ""):
        target.position = payload.position.strip() or None
        changes.append(f"役職→{payload.position or '(なし)'}")
    if payload.role is not None and payload.role != target.role:
        old_label = ROLE_LABELS.get(target.role, target.role)
        new_label = ROLE_LABELS.get(payload.role, payload.role)
        target.role = payload.role
        changes.append(f"権限 {old_label}→{new_label}")
    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        changes.append("有効" if payload.is_active else "無効化")

    if changes:
        log_operation(
            db,
            user=admin,
            action="update_user",
            target_type="user",
            target_id=target.id,
            target_label=target.name,
            detail="、".join(changes),
            request=request,
        )
    db.commit()
    db.refresh(target)
    return target


@router.post("/users/{user_id}/reset-password")
def reset_user_password(
    user_id: int,
    payload: PasswordReset,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict[str, bool]:
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="ユーザーが見つかりません。")
    target.password_hash = hash_password(payload.new_password)
    # A new password also lifts a lock from wrong attempts.
    target.failed_logins = 0
    target.locked_until = None
    log_operation(
        db,
        user=admin,
        action="reset_password",
        target_type="user",
        target_id=target.id,
        target_label=target.name,
        request=request,
    )
    db.commit()
    return {"ok": True}


@router.post("/users/{user_id}/reset-2fa")
def reset_user_two_factor(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict[str, bool]:
    """For a lost or new phone: the user sets up the authenticator again at the next login."""
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="ユーザーが見つかりません。")
    target.otp_secret = None
    target.otp_enabled_at = None
    target.otp_last_step = None
    target.otp_recovery = None
    log_operation(
        db,
        user=admin,
        action="reset_2fa",
        target_type="user",
        target_id=target.id,
        target_label=target.name,
        request=request,
    )
    db.commit()
    return {"ok": True}


@router.post("/users/{user_id}/unlock")
def unlock_user(
    user_id: int,
    request: Request,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
) -> dict[str, bool]:
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="ユーザーが見つかりません。")
    target.failed_logins = 0
    target.locked_until = None
    log_operation(
        db,
        user=admin,
        action="unlock_user",
        target_type="user",
        target_id=target.id,
        target_label=target.name,
        request=request,
    )
    db.commit()
    return {"ok": True}
