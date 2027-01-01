#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/.." || exit 1

# Refuse administrative writes when the maintained tooling no longer type-checks.
npm --prefix "$SCRIPT_DIR" run typecheck

"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/scripts/preflightAccess.ts"

# Inspect legacy team conflicts before schema or policy writes. Revalidate under lock at migration time.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateOrganisationTeams.ts" --preflight
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateLocalteamMemberships.ts" --preflight

# Preserve legacy content before the final snapshot removes its collections.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateSuccessProjectTours.ts" --prepare
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateSuccessProjectTours.ts"

# Link legacy members before the YAML snapshot removes duplicate email storage.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateEditorUsers.ts"

# Remove only legacy incomplete links before the YAML makes both keys mandatory.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateLocalteamMemberships.ts" --prune-incomplete

# Move users before removal of the old role can null their primary role.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateLocalteamMemberships.ts" --consolidate-roles

# Use the new import:all command which clears cache once and imports sequentially
"$SCRIPT_DIR/index.mjs" -f -r import:all
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateLocalteamMemberships.ts"

"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/installElectionMailGuard.ts"
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateFeedbackCategories.ts"
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateMeasureSectors.ts"

# Triggers are not part of the Directus YAML format. Install their maintained
# TypeScript definition only after the private outbox tables exist.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/installTranslationOutbox.ts"
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migratePackagingTaxNote.ts"

# Directus bootstrap can run migrations before newly declared collections exist.
# Seed content after the schema import so fresh and existing databases both work.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/seedTourOst2026.ts"
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/seedHomepage.ts"
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/seedDonationPage.ts"
# Rename, seed and verify team assignments in one transaction.
"$SCRIPT_DIR/node_modules/.bin/tsx" "$SCRIPT_DIR/migrateOrganisationTeams.ts"

echo "All imports completed"
