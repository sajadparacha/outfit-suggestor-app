"""Feature-flag helpers.

Flags are additive, server-delivered booleans. They must fail closed: a missing
or unrecognised value is ``False``. They are not a security boundary for existing
APIs; they only gate optional client surfaces.
"""
from __future__ import annotations

from typing import Any, Mapping

_TRUTHY = frozenset({"true"})


def parse_strict_bool(value: Any, default: bool = False) -> bool:
    """Parse an environment-style boolean, strictly.

    Only the literal string ``"true"`` (case-insensitive, surrounding whitespace
    ignored) is truthy. Everything else — including ``"1"``, ``"yes"``, ``"on"``,
    ``None`` and malformed input — yields ``default``. This is deliberately strict
    so a typo can never silently enable a feature in a distributed build.
    """
    if isinstance(value, bool):
        return value
    if not isinstance(value, str):
        return default
    return value.strip().lower() in _TRUTHY


def read_virtual_try_on_enabled(environ: Mapping[str, str]) -> bool:
    """Read ``VIRTUAL_TRY_ON_ENABLED`` from a mapping; absent/invalid → ``False``."""
    return parse_strict_bool(environ.get("VIRTUAL_TRY_ON_ENABLED"), default=False)
