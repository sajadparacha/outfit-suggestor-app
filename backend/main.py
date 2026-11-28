"""
Main FastAPI application entry point
Refactored with proper service architecture for multi-platform client support
"""
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
import uvicorn
import os

try:  # Support running both as a package (backend.*) and from backend/ directly
    from config import Config
except ImportError:  # When imported as backend.main
    from backend.config import Config
from routes.outfit_routes import router as outfit_router
from routes.auth_routes import router as auth_router
from routes.wardrobe_routes import router as wardrobe_router
from routes.week_plan_routes import router as week_plan_router
from routes.admin_user_routes import router as admin_user_router
from routes.access_log_routes import router as access_log_router
from routes.reports_routes import router as reports_router
from routes.integration_test_routes import router as integration_test_router
from routes.error_event_routes import router as error_event_router
from routes.capabilities_routes import router as capabilities_router
from models.database import Base, engine
# Import models to ensure they're registered with SQLAlchemy
from models.user import User  # noqa: F401
from models.outfit_history import OutfitHistory  # noqa: F401
from models.wardrobe import WardrobeItem  # noqa: F401
from models.week_plan import (  # noqa: F401
    WeeklyPlan,
    WeeklyPlanDay,
    WeeklyPlanOutfit,
    WeeklyPlanHistory,
    WeeklyPlanPreset,
)
from models.access_log import AccessLog  # noqa: F401
from models.guest_usage import GuestUsage  # noqa: F401
from models.error_event import ErrorEvent  # noqa: F401
from exceptions import GuestLimitReachedException
from fastapi.responses import JSONResponse
from fastapi import Request
from utils.error_event_capture import (
    record_http_exception,
    record_unhandled_exception,
    record_validation_error,
)

# Startup logging
print("=" * 50)
print("🚀 Starting AI Outfit Suggestor API")
print("=" * 50)
print(f"📊 Environment Variables Check:")
print(f"   PORT: {os.getenv('PORT', 'Not set (using 8001)')}")
print(f"   OPENAI_API_KEY: {'✅ Set' if os.getenv('OPENAI_API_KEY') else '❌ Not set'}")
print(f"   REPLICATE_API_TOKEN: {'✅ Set' if os.getenv('REPLICATE_API_TOKEN') else '❌ Not set (Stable Diffusion disabled)'}")
print(f"   DATABASE_URL: {'✅ Set' if os.getenv('DATABASE_URL') else '❌ Not set'}")
print(f"   IMAGE_SIMILARITY_THRESHOLD: {os.getenv('IMAGE_SIMILARITY_THRESHOLD', '5 (default)')}")
print("=" * 50)


# Initialize FastAPI app
app = FastAPI(
    title="AI Outfit Suggestor API",
    version="2.0.0",
    description="RESTful API for AI-powered outfit suggestions. Supports multiple client platforms (Web, Android, iOS)"
)

# Configure CORS
print(f"🌐 CORS Configuration:")
print(f"   Allowed Origins: {Config.ALLOWED_ORIGINS}")
app.add_middleware(
    CORSMiddleware,
    allow_origins=Config.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Add access logging middleware
try:
    from middleware.access_logging import AccessLoggingMiddleware
    app.add_middleware(AccessLoggingMiddleware)
    print("✅ Access logging middleware enabled")
except ImportError:
    print("⚠️  Access logging middleware not available")

app.add_middleware(GZipMiddleware, minimum_size=1024)

# Create database tables (simple auto-migration for now)
Base.metadata.create_all(bind=engine)

try:
    from utils.ensure_week_plan_schema import ensure_week_plan_schema

    ensure_week_plan_schema(engine)
except Exception as exc:  # pragma: no cover — never block boot on alter edge cases
    print(f"⚠️  Week plan schema ensure skipped: {exc}")

try:
    from utils.ensure_oauth_user_schema import ensure_oauth_user_schema

    ensure_oauth_user_schema(engine)
except Exception as exc:  # pragma: no cover — never block boot on alter edge cases
    print(f"⚠️  OAuth user schema ensure skipped: {exc}")

try:
    from utils.ensure_outfit_history_schema import ensure_outfit_history_schema

    ensure_outfit_history_schema(engine)
except Exception as exc:  # pragma: no cover — never block boot on alter edge cases
    print(f"⚠️  Outfit history schema ensure skipped: {exc}")

try:
    from utils.ensure_outfit_history_schema import ensure_wardrobe_schema

    ensure_wardrobe_schema(engine)
except Exception as exc:  # pragma: no cover — never block boot on alter edge cases
    print(f"⚠️  Wardrobe schema ensure skipped: {exc}")


@app.exception_handler(GuestLimitReachedException)
async def guest_limit_reached_handler(request: Request, _exc: GuestLimitReachedException):
    record_http_exception(
        request,
        StarletteHTTPException(
            status_code=403,
            detail={
                "detail": GuestLimitReachedException.message,
                "code": GuestLimitReachedException.code,
            },
        ),
    )
    return JSONResponse(
        status_code=403,
        content={
            "detail": GuestLimitReachedException.message,
            "code": GuestLimitReachedException.code,
        },
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    record_http_exception(request, exc)
    detail = exc.detail
    if isinstance(detail, dict):
        return JSONResponse(status_code=exc.status_code, content=detail)
    return JSONResponse(status_code=exc.status_code, content={"detail": detail})


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    record_validation_error(request, exc)
    return JSONResponse(status_code=422, content={"detail": exc.errors()})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    record_unhandled_exception(request, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error"},
    )


# Include routers
app.include_router(auth_router)
app.include_router(outfit_router)
app.include_router(wardrobe_router)
app.include_router(week_plan_router)
app.include_router(admin_user_router)
app.include_router(access_log_router)
app.include_router(reports_router)
app.include_router(integration_test_router)
app.include_router(error_event_router)
app.include_router(capabilities_router)


@app.get("/")
async def root():
    """Health check endpoint"""
    return {
        "message": "AI Outfit Suggestor API is running!",
        "version": "2.0.0",
        "status": "healthy"
    }


@app.get("/health")
async def health_check():
    """Detailed health check endpoint"""
    return {
        "status": "healthy",
        "service": "AI Outfit Suggestor",
        "version": "2.0.0"
    }


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=Config.PORT)
