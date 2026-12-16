from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import BearerTokenDep, CurrentUserDep, get_bearer_token
from app.core.config import get_settings
from app.core.enums import AuditAction, InviteStatus
from app.core.exceptions import BadRequestError, InvalidTokenError
from app.core.limiter import limiter
from app.core.security import (
    create_jwt,
    create_refresh_jwt,
    create_super_admin_jwt,
    create_super_admin_refresh_jwt,
    decode_jwt,
    hash_password,
)
from app.db.database import (
    consume_password_reset_token,
    create_password_reset_token,
    db_session,
    get_user_by_email,
    get_user_by_id,
    get_user_by_username,
    update_user_last_seen,
    update_user_password,
    update_user_session_id,
)
from app.db.models import SuperAdminInvite, User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    LoginResponse,
    OrgLoginRequest,
    OrgLoginResponse,
    RefreshResponse,
    RegisterRequest,
    SuperAdminLoginResponse,
    UserMeResponse,
)
from app.schemas.super_admin import AcceptInviteRequest
from app.services import auth_service
from app.services.audit import get_client_ip, write_audit_log
from app.services.redis_client import get_redis

router = APIRouter()

_COOKIE_NAME = "refresh_token"


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    """Attach the refresh token as a Secure, HttpOnly, SameSite=None cookie.

    SameSite=None is required whenever the frontend (Vercel) and backend
    (Coolify) are on different origins — SameSite=Strict/Lax silently
    blocks the cookie from being sent on cross-origin requests, breaking
    token refresh (every page refresh logs the user out with no visible
    error). SameSite=None + Secure=True is the correct pairing for
    cross-origin cookies; browsers reject SameSite=None cookies outright
    if Secure isn't also set. Controlled by the explicit COOKIE_SECURE
    setting rather than guessed from FRONTEND_URL — see config.py.
    """
    settings = get_settings()
    max_age = settings.jwt_refresh_expire_days * 24 * 60 * 60  # seconds

    is_secure = settings.cookie_secure
    samesite_val = "none" if is_secure else "lax"

    response.set_cookie(
        key=_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=is_secure,
        samesite=samesite_val,
        max_age=max_age,
        path="/",  # widened so both /refresh and /logout can receive the cookie
    )


def _clear_refresh_cookie(response: Response) -> None:
    settings = get_settings()
    is_secure = settings.cookie_secure
    samesite_val = "none" if is_secure else "lax"
    response.delete_cookie(
        key=_COOKIE_NAME,
        path="/",
        samesite=samesite_val,
        secure=is_secure,
    )


_SUPER_ADMIN_COOKIE_NAME = "recall_super_admin_refresh_token"


def _set_super_admin_refresh_cookie(response: Response, refresh_token: str) -> None:
    settings = get_settings()
    is_secure = settings.cookie_secure
    samesite_val = "none" if is_secure else "lax"
    max_age = 12 * 3600  # 12 hours absolute lifetime
    response.set_cookie(
        key=_SUPER_ADMIN_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=is_secure,
        samesite=samesite_val,
        max_age=max_age,
        path="/",
    )


def _clear_super_admin_refresh_cookie(response: Response) -> None:
    settings = get_settings()
    is_secure = settings.cookie_secure
    samesite_val = "none" if is_secure else "lax"
    response.delete_cookie(
        key=_SUPER_ADMIN_COOKIE_NAME,
        path="/",
        samesite=samesite_val,
        secure=is_secure,
    )


@router.post("/register", status_code=201)
@limiter.limit("3/minute")
async def register(request: Request, body: RegisterRequest, response: Response) -> dict:
    """Register a new individual student using a valid access code."""
    # Call the registration service
    await auth_service.register(body)

    # Fetch the newly created user by username
    user = await get_user_by_username(body.username)
    if not user:
        raise HTTPException(404, "User not found after registration")

    # Generate JWTs
    session_id = str(uuid.uuid4())
    await update_user_session_id(user["id"], session_id)

    token = create_jwt(
        subject=user["id"],
        extra_claims={"role": user["role"], "session_id": session_id},
    )
    refresh_token = create_refresh_jwt(
        subject=user["id"],
        extra_claims={"role": user["role"], "session_id": session_id},
    )
    _set_refresh_cookie(response, refresh_token)

    return {"access_token": token, "role": user["role"], "force_password_change": False}


@router.post(
    "/login",
    response_model=LoginResponse,
    summary="Login (Individual Students & Admins)",
    description=(
        "Authenticate an individual student or school admin using their username "
        "and password. Returns an access token in the body and sets the refresh "
        "token as an HttpOnly cookie."
    ),
)
@limiter.limit("5/minute")
async def login(
    request: Request, body: LoginRequest, response: Response
) -> LoginResponse:
    """Authenticate an individual student or admin; set refresh-token cookie."""
    result = await auth_service.login(body)
    _set_refresh_cookie(response, result["refresh_token"])
    return LoginResponse(
        access_token=result["access_token"],
        role=result["role"],
        force_password_change=result["force_password_change"],
    )


@router.post(
    "/super-admin/login",
    response_model=SuperAdminLoginResponse,
    summary="Super Admin Login",
    description="Authenticate a platform super admin with short-lived access token and 12-hour rotating refresh cookie.",
)
@limiter.limit("5/minute")
async def super_admin_login(
    request: Request,
    body: LoginRequest,
    response: Response,
) -> SuperAdminLoginResponse:
    xff = request.headers.get("x-forwarded-for", "")
    client_ip = (
        xff.split(",")[0].strip()
        if xff
        else request.headers.get("x-real-ip", "").strip()
        or (request.client.host if request.client else "0.0.0.0")
    )
    if not client_ip:
        client_ip = "0.0.0.0"

    try:
        result = await auth_service.super_admin_login(body, client_ip=client_ip)
    except Exception as exc:
        async with db_session() as session:
            cred = body.username_or_email.strip()
            user_row = await get_user_by_username(cred)
            if not user_row and "@" in cred:
                user_row = await get_user_by_email(cred.lower())
            actor_user_id = user_row["id"] if user_row else None
            actor_username = user_row["username"] if user_row else cred[:50]

            await write_audit_log(
                session,
                actor_user_id=actor_user_id,
                actor_username=actor_username,
                action=AuditAction.AUTH_SUPER_ADMIN_LOGIN_FAILED,
                target_type="user",
                target_id=actor_user_id,
                details={
                    "attempted_credential": cred[:100],
                    "reason": "invalid_credentials",
                },
                ip=client_ip,
            )
            await session.commit()
        raise exc

    async with db_session() as session:
        user_info = result["user"]
        await write_audit_log(
            session,
            actor_user_id=user_info["id"],
            actor_username=user_info["username"],
            action=AuditAction.AUTH_SUPER_ADMIN_LOGIN,
            target_type="user",
            target_id=user_info["id"],
            details={"email": user_info.get("email")},
            ip=client_ip,
        )
        await session.commit()

    _set_super_admin_refresh_cookie(response, result["refresh_token"])

    return SuperAdminLoginResponse(
        access_token=result["access_token"],
        role=result["role"],
        force_password_change=result["force_password_change"],
        requires_2fa=False,
    )


@router.post(
    "/super-admin/accept-invite",
    response_model=SuperAdminLoginResponse,
    status_code=200,
    summary="Accept Super Admin Invite",
)
@limiter.limit("5/minute")
async def accept_super_admin_invite(
    body: AcceptInviteRequest,
    request: Request,
    response: Response,
) -> SuperAdminLoginResponse:
    """Public endpoint: validate a single-use invite token and promote or create a super admin account."""
    client_ip = get_client_ip(request)

    # 1. Validate token format up front
    if not body.token or len(body.token) < 32:
        raise BadRequestError("Invalid or expired invite token.")
    token_hash = hashlib.sha256(body.token.encode()).hexdigest()

    # 2. Validate password requirement up front
    if body.password is not None and len(body.password) < 8:
        raise BadRequestError("Invalid or expired invite token.")

    async with db_session() as session:
        # 3. Validate token against pending invites using constant-time comparison
        result = await session.execute(
            select(SuperAdminInvite).where(
                SuperAdminInvite.status == InviteStatus.PENDING
            )
        )
        candidates = result.scalars().all()
        invite: SuperAdminInvite | None = None
        for candidate in candidates:
            if hmac.compare_digest(candidate.token_hash, token_hash):
                invite = candidate
                break

        now = datetime.now(tz=UTC)
        if invite is None or invite.expires_at < now:
            raise BadRequestError("Invalid or expired invite token.")

        # Normalized email for super admin account
        norm_email = invite.email.strip().lower()

        # Check existing user matching normalized email
        existing_user_res = await session.execute(
            select(User).where(func.lower(User.email) == norm_email)
        )
        existing_user = existing_user_res.scalar_one_or_none()

        if existing_user is not None:
            # If user is already super_admin, reject with generic error
            if existing_user.role == "super_admin":
                raise BadRequestError("Invalid or expired invite token.")
        else:
            # For new accounts, password must be provided
            if not body.password:
                raise BadRequestError("Invalid or expired invite token.")

            # Case-insensitive clash check on email AND username against all existing accounts
            clash_res = await session.execute(
                select(User.id).where(
                    or_(
                        func.lower(User.email) == norm_email,
                        func.lower(User.username) == norm_email,
                    )
                )
            )
            if clash_res.scalar_one_or_none() is not None:
                raise BadRequestError("Invalid or expired invite token.")

        # Validation passed: now construct or promote user inside try/except IntegrityError
        session_id = str(uuid.uuid4())
        try:
            if existing_user is not None:
                previous_role = existing_user.role
                existing_user.role = "super_admin"
                existing_user.previous_role = previous_role
                existing_user.current_session_id = session_id
                existing_user.last_seen_at = now
                if body.name and not existing_user.name:
                    existing_user.name = body.name

                invite.previous_role = previous_role
                invite.created_via_invite = False
                invite.accepted_by = existing_user.id
                user_id = existing_user.id
                force_password_change = existing_user.force_password_change
            else:
                pw_hash = await hash_password(body.password)
                new_user = User(
                    id=str(uuid.uuid4()),
                    username=norm_email,  # Set username to normalized email
                    email=norm_email,
                    name=body.name or norm_email.split("@")[0],
                    password_hash=pw_hash,
                    role="super_admin",
                    current_session_id=session_id,
                    force_password_change=False,
                    last_seen_at=now,
                )
                session.add(new_user)
                await session.flush()
                invite.accepted_by = new_user.id
                invite.created_via_invite = True
                user_id = new_user.id
                force_password_change = False

            invite.status = InviteStatus.ACCEPTED
            invite.accepted_at = now
            invite.token_hash = f"accepted:{invite.id}"

            # Audit log actor snapshot uses the email
            await write_audit_log(
                session,
                actor_user_id=user_id,
                actor_username=norm_email,
                action=AuditAction.SUPERADMIN_INVITE_ACCEPT,
                target_type="invite",
                target_id=invite.id,
                details={"email": norm_email},
                ip=client_ip,
            )
            await session.commit()
        except IntegrityError as err:
            await session.rollback()
            raise BadRequestError("Invalid or expired invite token.") from err

    access_token = create_super_admin_jwt(
        user_id,
        extra_claims={
            "role": "super_admin",
            "session_id": session_id,
            "email": norm_email,
        },
    )
    refresh_token = create_super_admin_refresh_jwt(
        user_id,
        extra_claims={
            "role": "super_admin",
            "session_id": session_id,
        },
    )
    _set_super_admin_refresh_cookie(response, refresh_token)

    return SuperAdminLoginResponse(
        access_token=access_token,
        role="super_admin",
        force_password_change=force_password_change,
        requires_2fa=False,
    )


@router.post(
    "/org-login",
    response_model=OrgLoginResponse,
    summary="Login (Organisational Students)",
    description=(
        "Authenticate an organisational student using their access code. "
        "The system tracks the device via IP and User-Agent. "
        "Returns an access token in the body and sets the refresh token as an HttpOnly cookie."
    ),
)
@limiter.limit("5/minute")
async def org_login(
    request: Request, body: OrgLoginRequest, response: Response
) -> OrgLoginResponse:
    """Authenticate an org student by access code; set refresh-token cookie."""
    xff = request.headers.get("x-forwarded-for", "")
    client_ip = (
        xff.split(",")[0].strip()
        if xff
        else request.headers.get("x-real-ip", "").strip()
        or (request.client.host if request.client else "0.0.0.0")
    )
    if not client_ip:
        client_ip = "0.0.0.0"

    if body.user_agent == "unknown" or not body.user_agent:
        body.user_agent = request.headers.get("user-agent", "unknown")

    result = await auth_service.org_login(body, client_ip=client_ip)
    _set_refresh_cookie(response, result["refresh_token"])
    return OrgLoginResponse(
        access_token=result["access_token"],
        role=result["role"],
    )


@router.post(
    "/refresh",
    response_model=RefreshResponse,
    summary="Refresh Access Token",
    description=(
        "Exchange a valid refresh-token cookie for a new access token. "
        "The refresh token is rotated on every successful call."
    ),
)
@limiter.limit("10/minute")
async def refresh_tokens(
    request: Request,
    response: Response,
    refresh_token: str | None = Cookie(default=None, alias=_COOKIE_NAME),
) -> RefreshResponse:
    """Read the refresh cookie, issue a new access + refresh token pair."""
    if not refresh_token:
        raise InvalidTokenError("No refresh token cookie found.")

    result = await auth_service.refresh(refresh_token)
    # Rotate the refresh token cookie
    _set_refresh_cookie(response, result["refresh_token"])
    return RefreshResponse(
        access_token=result["access_token"],
        role=result["role"],
    )


@router.post("/change-password")
@limiter.limit("3/minute")
async def change_password(
    request: Request,
    body: ChangePasswordRequest,
    token: BearerTokenDep,
) -> dict:
    """Change the authenticated user's password and clear the force-change flag."""
    return await auth_service.change_password(token, body)


@router.post(
    "/logout",
    summary="Logout",
    description="Clear the refresh-token cookie. The client must also discard the access token.",
)
async def logout(
    response: Response,
    token: str | None = Depends(get_bearer_token),
) -> dict:
    """Sign out: clear the refresh-token cookie and database session."""
    _clear_refresh_cookie(response)
    user_id = None
    if token:
        try:
            claims = decode_jwt(token)
            user_id = claims.get("sub")
        except Exception:
            # If the token is invalid or expired, continue and log out anonymously.
            pass
    return await auth_service.logout(user_id)


@router.post(
    "/super-admin/refresh",
    response_model=RefreshResponse,
    summary="Super Admin Refresh",
    description="Rotate the 12-hour super admin refresh token cookie and issue a new access token.",
)
@limiter.limit("10/minute")
async def super_admin_refresh(
    request: Request,
    response: Response,
    super_admin_refresh_token: str | None = Cookie(
        default=None, alias=_SUPER_ADMIN_COOKIE_NAME
    ),
) -> RefreshResponse:
    token = super_admin_refresh_token
    if not token:
        auth_header = request.headers.get("authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1].strip()

    if not token:
        raise InvalidTokenError("No super admin refresh token found.")

    result = await auth_service.super_admin_refresh(token)
    _set_super_admin_refresh_cookie(response, result["refresh_token"])

    return RefreshResponse(
        access_token=result["access_token"],
        role=result["role"],
    )


@router.post(
    "/super-admin/logout",
    summary="Super Admin Logout",
    description="Invalidate super admin session and clear the refresh token cookie.",
)
async def super_admin_logout(
    response: Response,
    token: str | None = Depends(get_bearer_token),
) -> dict:
    _clear_super_admin_refresh_cookie(response)
    user_id = None
    if token:
        try:
            claims = decode_jwt(token)
            if claims.get("scope") == "super_admin":
                user_id = claims.get("sub")
        except Exception:
            pass
    if user_id:
        await auth_service.logout(user_id)
    return {"status": "success"}


@router.get(
    "/me",
    response_model=UserMeResponse,
    summary="Get Current User Details",
    description="Return detailed profile information for the currently authenticated user.",
)
async def get_me(current_user: CurrentUserDep) -> UserMeResponse:
    """Fetch the fresh profile details for the currently logged-in user."""
    user = await get_user_by_id(current_user["sub"])
    if not user:
        raise InvalidTokenError("User record not found.")
    return UserMeResponse(
        id=user["id"],
        username=user["username"],
        role=user["role"],
        org_id=user["org_id"],
        name=user.get("name"),
        email=user.get("email"),
    )


@router.post(
    "/heartbeat",
    summary="User Presence Heartbeat",
    description="Update user's last_seen_at timestamp. Throttled via Redis to once per minute.",
)
async def heartbeat(current_user: CurrentUserDep) -> dict:
    """Record user activity and update last_seen_at timestamp.

    Throttled via Redis: at most once every 60 seconds per user to prevent DB write spam.
    """
    user_id: str = current_user["sub"]
    now = datetime.now(UTC)
    cache_key = f"heartbeat:{user_id}"

    try:
        redis = get_redis()
        is_throttled = await asyncio.to_thread(redis.get, cache_key)
        if is_throttled:
            return {"status": "throttled", "last_seen_at": now.isoformat()}
        await asyncio.to_thread(redis.setex, cache_key, 60, "1")
    except Exception:
        # Best effort Redis throttle; proceed to update DB on error
        pass

    await update_user_last_seen(user_id, now)
    return {"status": "ok", "last_seen_at": now.isoformat()}


# ── Forgot / Reset Password ────────────────────────────────────────────


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


@router.post("/forgot-password")
@limiter.limit("3/minute")
async def forgot_password(request: Request, body: ForgotPasswordRequest) -> dict:
    """
    Send a password-reset email to an individual student.
    Always returns 200 (even if no account exists) to avoid email enumeration.
    """
    settings = get_settings()
    user = await get_user_by_email(str(body.email))

    if user and user.get("role") == "student_individual":
        raw_token = os.urandom(32).hex()
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
        expires_at = datetime.now(UTC) + timedelta(hours=1)
        await create_password_reset_token(
            user_id=user["id"],
            token_hash=token_hash,
            expires_at=expires_at,
        )
        reset_url = (
            f"{settings.frontend_url.rstrip('/')}/auth/reset-password?token={raw_token}"
        )
        # Send email via Resend
        try:
            async with httpx.AsyncClient() as client:
                await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                    json={
                        "from": settings.from_email,
                        "to": [str(body.email)],
                        "subject": "Reset your Recall password",
                        "html": (
                            f"<p>Hi {user.get('name') or user.get('username')},</p>"
                            f"<p>Click the link below to reset your password. "
                            f"It expires in 1 hour.</p>"
                            f'<p><a href="{reset_url}">{reset_url}</a></p>'
                            f"<p>If you didn't request this, you can safely ignore this email.</p>"
                        ),
                    },
                    timeout=10,
                )
        except Exception:  # noqa: BLE001 — best-effort email
            pass

    return {
        "message": "If an account exists for that email, a reset link has been sent."
    }


@router.post("/reset-password")
@limiter.limit("5/minute")
async def reset_password(request: Request, body: ResetPasswordRequest) -> dict:
    """Consume a single-use reset token and update the user's password."""
    if len(body.new_password) < 8:
        raise BadRequestError("Password must be at least 8 characters.")

    token_hash = hashlib.sha256(body.token.encode()).hexdigest()
    record = await consume_password_reset_token(token_hash)
    if not record:
        raise HTTPException(status_code=400, detail="Invalid or expired reset token.")

    new_hash = await hash_password(body.new_password)
    await update_user_password(record["user_id"], new_hash)
    return {"message": "Password updated successfully."}
