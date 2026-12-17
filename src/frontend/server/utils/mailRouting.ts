import type { FeedbackType } from "~/shared/contracts/submissions";
import {
  parseAuthentikMailGroups,
  parseConfigMap,
  parseMailAddress,
  readAuthentikMailGroup,
  type AuthentikMailGroup,
} from "./authentikMail";

const community = "community@stadt-land-klima.de";
const defaults = {
  legal: "legal@stadt-land-klima.de",
  illegal_content: "legal@stadt-land-klima.de",
  privacy_request: "legal@stadt-land-klima.de",
  inaccuracy: "legal@stadt-land-klima.de",
  bug: "info@stadt-land-klima.de",
  suggestion: "info@stadt-land-klima.de",
  cooperation: "kooperationen@stadt-land-klima.de",
  press: "presse@stadt-land-klima.de",
  localteam: community,
  localteam_registration: community,
  thesis: "abschlussarbeiten@stadt-land-klima.de",
  other: "info@stadt-land-klima.de",
  erfolgsprojekte: "presse@stadt-land-klima.de",
} satisfies Record<FeedbackType | "localteam_registration" | "erfolgsprojekte", string>;

type MailRoute = keyof typeof defaults;
type MailConfig = {
  mailRecipients?: string;
  authentikMailGroups?: string;
  authentikUrl?: string;
  authentikToken?: string;
};

const groupsInCache = new Map<string, { expires: number; value: Promise<AuthentikMailGroup> }>();

export function readMailGroup(config: MailConfig, id: string) {
  const now = Date.now();
  const cached = groupsInCache.get(id);
  if (cached && cached.expires > now) return cached.value;
  const entry = {
    expires: now + 60_000,
    value: readAuthentikMailGroup(config.authentikUrl ?? "", config.authentikToken ?? "", id).catch(
      (error: unknown) => {
        entry.expires = Date.now() + 10_000;
        throw error;
      },
    ),
  };
  groupsInCache.set(id, entry);
  return entry.value;
}

export async function resolveMailRecipient(config: MailConfig, route: MailRoute, fallback = defaults[route]) {
  const routes = parseConfigMap(config.mailRecipients ?? "", "mail recipients");
  const recipient =
    routes.get(route) ??
    (route === "localteam" ? (routes.get("localteam_join") ?? routes.get("onboarding")) : undefined);
  if (!recipient || recipient.includes("@")) return parseMailAddress(recipient ?? fallback);

  const group = parseAuthentikMailGroups(config.authentikMailGroups ?? "").get(recipient);
  if (!group) throw new Error("Mail route refers to an unknown Authentik group");
  return (await readMailGroup(config, group)).address;
}
