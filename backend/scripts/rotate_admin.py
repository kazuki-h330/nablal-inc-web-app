"""Rotate the single admin account.

Usage:
    set "NEW_ADMIN_ID=..."
    set "NEW_ADMIN_PASSWORD=..."
    .venv\\Scripts\\python.exe scripts\\rotate_admin.py
"""

import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from app.auth import hash_password  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import User  # noqa: E402


def main() -> None:
    new_id = os.environ.get("NEW_ADMIN_ID", "").strip().lower()
    new_password = os.environ.get("NEW_ADMIN_PASSWORD", "")
    if len(new_id) < 6:
        raise SystemExit("NEW_ADMIN_ID must be at least 6 characters")
    if len(new_password) < 12:
        raise SystemExit("NEW_ADMIN_PASSWORD must be at least 12 characters")

    db = SessionLocal()
    try:
        users = db.query(User).all()
        if len(users) > 1:
            raise SystemExit("More than one user exists; refusing to delete all users")
        for user in users:
            db.delete(user)
        db.add(
            User(
                email=new_id,
                name="管理者",
                password_hash=hash_password(new_password),
                role="admin",
                is_active=True,
            )
        )
        db.commit()
        print(f"admin rotated: {new_id}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
