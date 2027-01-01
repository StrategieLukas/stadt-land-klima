import { readAccessDefinitions } from "../tasks/import/importRolesAndPolicies.ts";

// The wrapper runs legacy data migrations before invoking import:all.
readAccessDefinitions(process.cwd());
