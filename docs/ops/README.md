# Klyroo Sentinel operations

Index of operational docs. Source of truth for design is `docs/plan/` (10-cicd.md, 06-reliability.md, 05-security.md).

| Doc                                            | Purpose                                     |
| ---------------------------------------------- | ------------------------------------------- |
| [environments.md](environments.md)             | Environments and where each runs            |
| [secrets.md](secrets.md)                       | Secrets inventory (names only) and rotation |
| [runbooks.md](runbooks.md)                     | Incident runbooks                           |
| [release.md](release.md)                       | Release, migration and rollback checklist   |
| [definition-of-done.md](definition-of-done.md) | Definition of Done                          |
| [launch-readiness.md](launch-readiness.md)     | Manual steps only the owner can do          |

Tooling in the repo: `.github/workflows/ci.yml` (required checks), `.github/workflows/deploy.yml` (guarded preview and production deploys), `scripts/migrations-check.mjs` (pending migrations and destructive-SQL guard), `src/lib/flags/` (kill switches backed by `system_flags`).

Note on flags: the plan names the table `feature_flags`. The implemented table is `public.system_flags (key text, value jsonb)`, readable by the `engine` role only. The flags module uses it as is.
