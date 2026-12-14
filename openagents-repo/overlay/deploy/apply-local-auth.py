#!/usr/bin/env python3
"""Idempotently apply local password login overlay without blocking git pull."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT / "workspace" / "backend" / "app"
FRONTEND_DIR = ROOT / "workspace" / "frontend" / "app"

LOCAL_AUTH_PY = '''# -*- coding: utf-8 -*-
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
'''

LOGIN_PAGE_TSX = """'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useOpenAgentsAuth } from '@/lib/openagents-auth-context';
import { getApiBaseUrl } from '@/lib/api-base';
import { saveWorkspaceSession } from '@/lib/workspace-session';
import { Button } from '@/components/ui/reui/button';

function LocalLogin() {
  const { user, idToken, loading } = useOpenAgentsAuth();
  const params = useSearchParams();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const target = params.get('returnTo') || '/';
  const returnTo =
    target.startsWith('/') &&
    !target.startsWith('//') &&
    !target.includes('\\\\') &&
    !target.startsWith('/login')
      ? target
      : '/';

  useEffect(() => {
    if (!loading && user && idToken) {
      window.location.replace(returnTo);
    }
  }, [loading, user, idToken, returnTo]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${getApiBaseUrl()}/v1/auth/local-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data?.session_token) {
        throw new Error(json?.message || `Sign-in failed (${res.status})`);
      }
      saveWorkspaceSession({
        token: json.data.session_token,
        email: json.data.email,
        displayName: json.data.display_name ?? null,
        expiresAt: Math.floor(new Date(json.data.expires_at).getTime() / 1000),
      });
      window.location.replace(returnTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
      <form
        onSubmit={onSubmit}
        className="flex w-full max-w-sm flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm"
      >
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">OpenAgents Sign In</h1>
          <p className="text-sm text-muted-foreground">
            Enter your admin password to continue.
          </p>
        </div>
        <input
          type="password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          className="h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <Button type="submit" disabled={loading || busy || !password}>
          {busy ? 'Signing in...' : 'Sign In'}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LocalLogin />
    </Suspense>
  );
}
"""


def main() -> None:
    (BACKEND_DIR / "routers" / "local_auth.py").write_text(LOCAL_AUTH_PY, encoding="utf-8")

    main_py = BACKEND_DIR / "main.py"
    src = main_py.read_text(encoding="utf-8")
    if "from app.routers import local_auth" not in src:
        src = src.replace(
            "from app.routers import public_profiles\n",
            "from app.routers import public_profiles\nfrom app.routers import local_auth\n",
            1,
        )
    if "app.include_router(local_auth.router)" not in src:
        src = src.replace(
            "app.include_router(auth.router)\n",
            "app.include_router(auth.router)\napp.include_router(local_auth.router)\n",
            1,
        )
    main_py.write_text(src, encoding="utf-8")

    (FRONTEND_DIR / "login" / "page.tsx").write_text(LOGIN_PAGE_TSX, encoding="utf-8")
    print("Applied local password login overlay.")


if __name__ == "__main__":
    main()
