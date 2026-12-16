import { defineEventHandler } from "h3";

// Container liveness exercises Nitro only. Release readiness still checks rendered pages and CMS reads.
export default defineEventHandler(() => "ok");
