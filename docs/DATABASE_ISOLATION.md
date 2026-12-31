# Hybrid Neon Database Isolation & Workspace Database Manager

## Why Hybrid Isolation Instead of One Neon Branch Per Workspace

Odoo assigns a separate PostgreSQL database to each company. On serverless **Neon PostgreSQL**:
- Neon Free caps projects at **10 branches** and shares connection limits across a single backend process (`PG_POOL_MAX`).
- Spawning a physical Postgres database per workspace breaks cross-workspace user identity (`ac_users` / `ac_memberships` / Managed Better Auth) and multiplies connection pools and 28+ schema migrations per tenant.

AfriCore therefore implements **Hybrid Tenant Isolation**:
1. **Shared Neon PostgreSQL + Transaction-Scoped RLS Context (`src/db/adapter.ts`)**:
   - Every `/api/v1/organizations/:org/*` request enters `runWithTenantContext(org, environment, next)`.
   - Every PostgreSQL transaction automatically executes `SELECT set_config('app.current_org_id', $1, true), set_config('app.current_env', $2, true)` inside `BEGIN`, enabling PostgreSQL Row-Level Security enforcement alongside AfriCore's service-level authorization checks.
2. **Odoo-Style Workspace Database Manager (`src/db/tenant-db.ts`)**:
   - Every workspace gets a logical database alias (e.g., `ac_ws_<id>`), live row/storage telemetry across all canonical tables, SHA-256 checksummed snapshots, portable JSON backup exports (strictly excluding credentials, password hashes, and provider secrets), Odoo-style **Clone Workspace** (copies apps, services, products, and optional customers while keeping financial history pristine), and owner-confirmed **Sandbox Reset**.
3. **Pluggable Dedicated-DSN Pool Router (Enterprise Ready)**:
   - Owners can bind an enterprise dedicated Neon PostgreSQL DSN (`sslmode=verify-full` required, sealed at rest with org-bound context) when `AFRICORE_ALLOW_DEDICATED_TENANT_DSN=true`. `src/db/adapter.ts` transparently routes that workspace's queries to its dedicated bounded pool without changing application code.
