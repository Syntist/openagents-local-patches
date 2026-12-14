# -*- coding: utf-8 -*-
"""Local password login endpoint for self-hosted deployments without Firebase."""

import hmac
import os
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db
from app.firebase_auth import mint_workspace_session, workspace_session_enabled
from app.response import ResponseCode, json_response, success_response

router = APIRouter(prefix="/v1/auth", tags=["Auth"])


class LocalLoginRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=512)


@router.post("/local-login")
def local_login(body: LocalLoginRequest, db: Session = Depends(get_db)):
    """Verify LOCAL_ADMIN_PASSWORD and mint a workspace session JWT for admin@localhost."""
    expected = os.environ.get("LOCAL_ADMIN_PASSWORD", "")
    if not expected:
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "LOCAL_ADMIN_PASSWORD is not configured",
            status_code=503,
        )
    if not workspace_session_enabled():
        return json_response(
            ResponseCode.INTERNAL_ERROR,
            "WORKSPACE_SESSION_SECRET is not configured",
            status_code=503,
        )
    if not hmac.compare_digest(body.password, expected):
        return json_response(
            ResponseCode.UNAUTHORIZED,
            "Invalid password",
            status_code=401,
        )

    email = "admin@localhost"
    display_name = "Admin"
    db.execute(
        text(
            """
            INSERT INTO users (email, display_name, email_verified_at)
            VALUES (:email, :display_name, now())
            ON CONFLICT (email) DO UPDATE
            SET display_name = EXCLUDED.display_name,
                email_verified_at = COALESCE(users.email_verified_at, now())
            """
        ),
        {"email": email, "display_name": display_name},
    )
    db.commit()

    token, exp = mint_workspace_session(
        {"email": email, "display_name": display_name, "email_verified": True}
    )
    return success_response(
        {
            "session_token": token,
            "expires_at": datetime.fromtimestamp(exp, tz=timezone.utc).isoformat(),
            "email": email,
            "display_name": display_name,
        }
    )
