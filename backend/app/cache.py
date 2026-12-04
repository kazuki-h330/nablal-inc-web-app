from __future__ import annotations

import time
from typing import Any

_CACHE: dict[str, tuple[float, Any]] = {}
_DEFAULT_TTL = 120


def get_cache(key: str) -> Any | None:
    item = _CACHE.get(key)
    if not item:
        return None
    expires, value = item
    if expires < time.time():
        _CACHE.pop(key, None)
        return None
    return value


def set_cache(key: str, value: Any, ttl: int = _DEFAULT_TTL) -> None:
    _CACHE[key] = (time.time() + ttl, value)


def clear_cache() -> None:
    _CACHE.clear()
