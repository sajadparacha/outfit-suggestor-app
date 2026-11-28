"""Authenticated client capabilities (additive feature flags).

This is the only server surface for the Virtual Dressing Room toggle. It never
accepts or returns images: body photos, landmarks, masks and previews stay on the
device. The flag is computed per request from configuration, so a backend restart
with a different ``VIRTUAL_TRY_ON_ENABLED`` value is picked up immediately.
"""
from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel

from config import Config
from dependencies import get_current_active_user
from models.user import User

router = APIRouter(prefix="/api", tags=["capabilities"])


class FeatureFlags(BaseModel):
    """Known capability flags. New keys are additive; older clients ignore them."""

    virtual_try_on_enabled: bool


class CapabilitiesResponse(BaseModel):
    features: FeatureFlags


@router.get("/capabilities", response_model=CapabilitiesResponse)
async def get_capabilities(
    response: Response,
    _current_user: User = Depends(get_current_active_user),
) -> CapabilitiesResponse:
    """Return feature flags for the authenticated user.

    Missing or invalid configuration already reads as ``False`` (see
    ``utils.feature_flags``), so this endpoint fails closed by construction.
    ``no-store`` keeps a killed flag from being served stale by an intermediary.
    """
    response.headers["Cache-Control"] = "no-store"
    return CapabilitiesResponse(
        features=FeatureFlags(
            virtual_try_on_enabled=bool(Config.VIRTUAL_TRY_ON_ENABLED),
        )
    )
