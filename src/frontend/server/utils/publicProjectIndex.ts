import { createError, type H3Event } from "h3";
import { ProjectSignals } from "./projectRecommendations";
import { readPublicItems } from "./publicItems";
import { rateLimit } from "./rateLimit";

// One short-lived metadata index for all public articles. Keep the draw out of the cache.
export const readProjectIndex = defineCachedFunction(
  async (event: H3Event) => {
    if (!(await rateLimit(event, "project-recommendations"))) throw createError({ statusCode: 429 });
    const rows = await readPublicItems(
      "articles",
      {
        fields: Object.keys(ProjectSignals.shape),
        filter: { status: { _eq: "published" } },
      },
      15000,
      event,
    );
    return rows.flatMap((row) => {
      const checked = ProjectSignals.safeParse(row);
      return checked.success ? [checked.data] : [];
    });
  },
  { name: "project-recommendations", getKey: () => "published", maxAge: 60, swr: false },
);
