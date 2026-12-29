#!/usr/bin/env bash
# Apply the local-only feedback bootstrap, then run repo migrations.
# Do not run this against the live project.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f scripts/local-supabase-bootstrap.sql
supabase migration up
