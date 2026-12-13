/** Exact, dated dispositions. New advisories/versions never inherit an exception. */
// Reassessed against current upstream advisories and rebuilt-image controls on
// 2026-12-07. See PROJECT_DECISIONS.md for evidence and version constraints.
export const IMAGE_REVIEW_EXPIRES = "2026-12-14";
export const IMAGE_ADVISORY_REVIEW = [
  {
    name: "directus",
    version: "11.17.4",
    id: "GHSA-7h45-q5jx-7r87",
    control:
      "Exact-source upstream share-update backport rejects creator reassignment and validates full/partial target changes before mutation; rebuilt-image regression checks forbidden updates have no side effects.",
  },
  {
    name: "directus",
    version: "11.17.4",
    id: "GHSA-c6w9-5g5j-jh2p",
    control: "Response cache is forced off in the maintained Compose configuration.",
  },
  {
    name: "directus",
    version: "11.17.4",
    id: "GHSA-j5h6-vqc3-phqh",
    control:
      "Exact-source unspecified-address guard, connection-time IP validation and production deny-list; image regression rejects literal, DNS and unspecified loopback targets.",
  },
  {
    name: "stream-json",
    version: "1.9.1",
    id: "GHSA-hqr4-qq8f-hg3x",
    control: "JSONC parser/verifier is absent in 1.9.1; the base JSON parser does not accept comments.",
  },
  {
    name: "stream-json",
    version: "1.9.1",
    id: "GHSA-mjw6-4jj6-33hc",
    control: "Exact-source backport uses own-property definitions, tested with __proto__ data.",
  },
  {
    name: "stream-json",
    version: "1.9.1",
    id: "GHSA-528h-pc64-c93x",
    control:
      "Exact-source parser/assembler depth bounds limit filter path work; adversarial depth test rejects before processing.",
  },
  {
    name: "esbuild",
    version: "0.27.3",
    id: "GHSA-g7r4-m6w7-qqqr",
    platform: "linux",
    control:
      "Windows-only development-server advisory; this audited image is Linux and exposes no esbuild development server.",
  },
  {
    name: "braintrust",
    version: "3.3.0",
    id: "GHSA-h8xp-g5cq-35xw",
    control:
      "Only Claude Agent SDK instrumentation leaks keys; the image has no @anthropic-ai/claude-agent-sdk, and Directus loads only the @braintrust/otel span processor when AI_TELEMETRY_ENABLED selects braintrust, which maintained configuration never sets.",
  },
  {
    name: "pm2",
    version: "6.0.14",
    id: "GHSA-x5gf-qvw8-r2rm",
    control:
      "Operator monitoring CLI regex; maintained start scripts run Directus directly, not PM2. No request-controlled regex reaches its CLI.",
  },
  {
    name: "glob",
    version: "7.2.3",
    id: "GHSA-c6wh-w8c3-cv3g",
    control:
      "Exact-source v7 ignore implementation compiles patterns directly. The image regression verifies the source for both v7 entry points and their shared ignore code.",
  },
] as const;
