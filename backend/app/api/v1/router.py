from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    auth,
    chat,
    health,
    internal,
    learning,
    payments,
    recall,
    students,
    super_admin,
    webhooks,
)

api_router = APIRouter()

api_router.include_router(health.router, prefix="/health", tags=["health"])
api_router.include_router(auth.router, prefix="/auth", tags=["auth"])
api_router.include_router(payments.router, prefix="/payments", tags=["payments"])
api_router.include_router(payments.router, prefix="/payment", tags=["payments"])

api_router.include_router(webhooks.router, prefix="/webhooks", tags=["webhooks"])
api_router.include_router(learning.router, tags=["learning"])
api_router.include_router(internal.router, prefix="/internal", tags=["internal"])
api_router.include_router(admin.router, prefix="/admin", tags=["admin"])
api_router.include_router(super_admin.router, tags=["super-admin"])
api_router.include_router(chat.router, tags=["chat"])
api_router.include_router(recall.router, tags=["recall"])
api_router.include_router(students.router, prefix="/students", tags=["students"])
api_router.include_router(students.router, prefix="/student", tags=["students"])
