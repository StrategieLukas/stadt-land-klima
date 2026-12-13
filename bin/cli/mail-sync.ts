import { parseAuthentikMailGroups, readAuthentikMailGroup } from "../../src/frontend/server/utils/authentikMail.ts";
import { authentikMailMarker, reconcileMailLists } from "../../src/frontend/shared/stalwartMailingLists.ts";

export async function syncGroupMail(action: "plan" | "apply", env = process.env) {
  const groupsByKey = parseAuthentikMailGroups(env.NUXT_AUTHENTIK_MAIL_GROUPS ?? "");
  if (!groupsByKey.size) throw new Error("Set NUXT_AUTHENTIK_MAIL_GROUPS to the departments and projects to sync");
  const authentik = env.NUXT_AUTHENTIK_URL;
  const authentikToken = env.NUXT_AUTHENTIK_TOKEN;
  if (!authentik || !authentikToken) throw new Error("Set the Authentik mail-sync origin and token");
  const groups = await Promise.all(
    [...groupsByKey].map(async ([key, id]) => ({
      key,
      ...(await readAuthentikMailGroup(authentik, authentikToken, id)),
    })),
  );
  const result = await reconcileMailLists(action, groups, authentikMailMarker, {
    origin: env.SLK_STALWART_URL ?? "",
    token: env.SLK_STALWART_TOKEN ?? "",
  });
  return result.map(({ key, change }) => ({ group: key, change }));
}
