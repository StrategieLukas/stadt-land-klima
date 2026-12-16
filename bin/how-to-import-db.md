# Sanitized development data

From the repository root:

```bash
umask 077
./bin/slk database sanitize --env production > sanitized_dump.sql
./bin/slk database import --env development < sanitized_dump.sql
```

The sanitized export clones the source into a temporary database, removes personal
data there, and leaves the source unchanged. Keep dumps private. Ordinary exports
use `slk database export`; use `slk database sql -- -c 'SELECT 1'` for explicit SQL.

## Regaining access to a sanitized development copy

Sanitization clears every public profile address, password, static token, two-factor
secret and external login identifier on Directus users. Only the exact active
Frontend-Server, Frontend-Public and Frontend-Preview role and address pairs
retain their service addresses. They get fresh tokens in the copy. A matching
display name or part of a name never exempts a person.

Use development-only credentials. With the development database and Directus
running, look up the administrator role on the restored copy.

```bash
./bin/slk database sql --env development -- -c \
  'SELECT DISTINCT r.name, r.id FROM directus_roles r JOIN directus_access a ON a.role = r.id JOIN directus_policies p ON a.policy = p.id WHERE p.admin_access;'
```

Create a local administrator with the pinned Directus CLI using that role ID.
Inspect the options with the following command and keep secrets out of shell
history and shared logs.

```bash
./bin/slk stack compose --env development -- exec directus node /directus/cli.js users create --help
```

Sign in to the local Studio, issue a fresh administrator token and set
`CLI_DIRECTUS_STATIC_TOKEN` in the private development Directus dotenv file.
Restart Directus, run the configuration import and restart the frontend to
synchronize its private service credentials.

```bash
./bin/slk stack restart --env development directus
./bin/slk cms import --env development
./bin/slk stack restart --env development frontend
```
