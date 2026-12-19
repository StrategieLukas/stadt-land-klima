import { createError, defineEventHandler, getQuery, setResponseHeader } from "h3";
import { locales } from "~/shared/i18n";
import { previewRoute } from "~/shared/socialPreview";
import { queryChoice, queryText } from "~/server/utils/publicQuery";
import { rateLimit } from "~/server/utils/rateLimit";
import { socialContent } from "~/server/utils/socialContent";
import { sendSocialImage } from "~/server/utils/socialRenderer";

export default defineEventHandler(async (event) => {
  setResponseHeader(event, "Cache-Control", "no-store");
  if (!(await rateLimit(event, "page-social-image")))
    throw createError({ statusCode: 429, statusMessage: "Too many requests" });
  const query = getQuery(event);
  const route = previewRoute(queryText(query.path, 256) ?? "");
  const locale = queryChoice(query.lang, locales, "de-DE") ?? "de-DE";
  const version = queryText(query.v, 100);
  if (
    !route ||
    route.kind === "static" ||
    Object.keys(query).some((key) => !["path", "v", "lang"].includes(key)) ||
    (version && route.kind !== "measures")
  )
    throw createError({ statusCode: 400, statusMessage: "Invalid image request" });
  return sendSocialImage(event, await socialContent(route, locale, version));
});
