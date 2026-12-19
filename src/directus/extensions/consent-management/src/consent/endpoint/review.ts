import MarkdownIt from "markdown-it";
import type { ApiExtensionContext } from "@directus/types";
import { agreementHash, type Agreement, requiredTypes } from "../agreements.ts";

const markdown = new MarkdownIt({ html: false, breaks: true }).disable("image");
const escapeText = markdown.utils.escapeHtml;
const keys = [
  "agreement.title",
  "agreement.terms",
  "agreement.accept_terms",
  "agreement.accept_privacy",
  "agreement.intro",
  "agreement.renew",
  "agreement.changed",
  "agreement.error",
  "agreement.retry",
  "privacy_policy.title",
  "accept_and_continue",
  "auth.logout",
];

// Render outside the Studio shell. No CMS navigation, third-party resources,
// newsletter requests or client-side access to a service credential.
export async function renderReview(
  db: ApiExtensionContext["database"],
  user: string,
  versions: Agreement[] | null,
  changed = false,
) {
  const account = await db("directus_users").where({ id: user }).first("language");
  const language = ["en-GB", "it-IT"].includes(account?.language) ? account.language : "de-DE";
  const translations: { key: string; value: string; language: string }[] = await db("directus_translations")
    .select("key", "value", "language")
    .whereIn("language", ["de-DE", language])
    .whereIn("key", keys);
  const t = (key: string) =>
    escapeText(
      translations.find((row) => row.key === key && row.language === language)?.value ??
        translations.find((row) => row.key === key)?.value ??
        key,
    );
  const pending = requiredTypes.flatMap((type) => versions?.filter((v) => v.type === type && !v.accepted) ?? []);
  const previous =
    pending.length &&
    (await db("user_consent as c")
      .join("agreement_versions as v", "v.id", "c.consent_target")
      .where("c.user_id", user)
      .whereIn(
        "v.type",
        pending.map((v) => v.type),
      )
      .first("c.id"));
  const documents = pending
    .map((v) => {
      const terms = v.type === "terms_of_service";
      return `<section><h2>${t(terms ? "agreement.terms" : "privacy_policy.title")}${v.version ? ` · ${escapeText(v.version)}` : ""}</h2>
      <article lang="${escapeText(v.language || "de-DE")}">${markdown.render(v.legal_text)}</article>
      <label><input type="checkbox" required autocomplete="off" name="${v.type}" value="${escapeText(v.id)}" data-hash="${agreementHash(v.legal_text)}">
      ${t(terms ? "agreement.accept_terms" : "agreement.accept_privacy")}</label></section>`;
    })
    .join("");
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${t("agreement.title")}</title>
  <script defer src="./studio.js"></script>
  <style>
    :root{color-scheme:light dark;--theme--background:light-dark(#fff,#17212b);--theme--foreground:light-dark(#1d3040,#edf5fb);--theme--primary:light-dark(#126b39,#90e4ae);--theme--background-subdued:light-dark(#edf8f0,#1b352d)}
    body{margin:0;background:var(--theme--background);color:var(--theme--foreground);font:1rem/1.6 system-ui,sans-serif}
    main{max-width:45rem;padding:clamp(1rem,4vw,3rem);margin:auto;overflow-wrap:anywhere}
    h1,h2{line-height:1.25}h2{font-size:1.25rem}section{margin-block:2rem}pre,table{display:block;overflow:auto}
    label{display:flex;align-items:flex-start;gap:.75rem;padding:1rem;background:var(--theme--background-subdued);cursor:pointer}
    input{accent-color:var(--theme--primary);flex:none;width:1.25rem;height:1.25rem}
    button{font:inherit;font-weight:600;cursor:pointer;background:var(--theme--primary);color:var(--theme--background);border:0;border-radius:.5rem;padding:.75rem 1rem}
    button:disabled{opacity:.55;cursor:default}#sign-out{background:none;color:inherit;margin-top:1rem;text-decoration:underline}
    :focus-visible{outline:3px solid currentColor;outline-offset:3px}button:focus-visible{outline-color:var(--theme--primary)}
  </style></head>
  <body ${versions && !pending.length ? 'data-complete="true"' : ""}><main><h1>${t("agreement.title")}</h1>
  ${pending.length ? `<p>${t(changed ? "agreement.changed" : previous ? "agreement.renew" : "agreement.intro")}</p><form data-account="${escapeText(user)}">${documents}<button disabled>${t("accept_and_continue")}</button></form>` : ""}
  <p role="alert" tabindex="-1" ${versions ? "hidden" : ""}>${t("agreement.error")} <a href="./review">${t("agreement.retry")}</a></p>
  <button id="sign-out">${t("auth.logout")}</button></main></body></html>`;
}
