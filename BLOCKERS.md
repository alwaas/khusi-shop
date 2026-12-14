# BLOCKERS

| ID | Category | Description | Impact | Mitigation / Status |
|---|---|---|---|---|
| BLK-001 | Local Infrastructure | Docker CLI / Docker Desktop is not installed on the local Windows workstation (`docker` command not found). | Cannot execute `docker compose up` locally on this host to verify live container startup. | Full `Dockerfile`, `docker-compose.yml`, `docker-compose.prod.yml`, `Caddyfile`, and PostgreSQL backup/restore scripts will be authored and syntax-checked; all runtime, database, migration, seed, Playwright E2E, load, and backup/restore verification will execute directly against local PostgreSQL 18 (`psql 18.3`) and Node.js 22. |
