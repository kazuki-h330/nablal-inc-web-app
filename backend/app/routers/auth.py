import base64
import binascii
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, hash_password, require_admin, verify_password
from ..database import get_db
from ..models import User
from ..operation_log import log_operation
from ..models import utcnow
from ..schemas import (
    AvatarUpdate,
    LoginRequest,
    PasswordChange,
    PasswordReset,
    UserCreateAdmin,
    UserRead,
    UserUpdateAdmin,
)

router = APIRouter(prefix="/auth", tags=["auth"])


ROLE_LABELS = {"admin": "管理者", "manager": "マネージャー", "staff": "スタッフ"}


@router.post("/login", response_model=UserRead)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> User:
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="メールアドレスまたはパスワードが正しくありません。",
        )
    request.session["user_id"] = user.id
    user.last_login_at = utcnow()
    db.commit()
    return user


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
