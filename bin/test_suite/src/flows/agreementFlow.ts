import { randomUUID } from "node:crypto";
import type { Browser } from "playwright";
import { assert, assertEqual } from "../lib/assert.js";
import { loginDirectus, newContext } from "../lib/browser.js";
import { visitPage } from "../lib/browserPacing.js";
import type { TestFixture } from "../lib/fixture.js";

// Exercise the first real Studio session. No fixture receipts for this user.
export async function checkAgreementOnboarding(
  browser: Browser,
  fixture: TestFixture,
  userId: string,
  email: string,
  activationLink?: string,
) {
  const base = fixture.config.backendUrl;
  const password = randomUUID() + "!aA9";
  const activation =
    activationLink ??
    (await fixture.admin.request<{ url: string }>("POST", "/generate-reset-link", { body: { email } })).url;
  const target = new URL(activation);
  const invite = target.pathname.endsWith("/accept-invite");
  assert(
    target.origin === new URL(base).origin &&
      target.pathname === new URL(base + "/admin/" + (invite ? "accept-invite" : "reset-password")).pathname,
    "Activation must stay on the test CMS",
  );
  const context = await newContext(browser);
  const page = await context.newPage();
  const receipts = () =>
    fixture.admin.readItems<{ consent_target: string; accepted_text_hash: string }>("user_consent", {
      filter: { user_id: { _eq: userId } },
      fields: ["consent_target", "accepted_text_hash"],
    });
  try {
    assertEqual((await receipts()).length, 0, "Signup cannot infer consent");
    await visitPage(page, activation, { waitUntil: "domcontentloaded" });
    const input = page.locator('input[type="password"]:visible').first();
    await input.fill(password);
    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url() === base + (invite ? "/users/invite/accept" : "/auth/password/reset"),
    );
    await input.press("Enter");
    assert((await saved).ok(), "Activation should allow setting a password");
    const bootstrapErrors: string[] = [];
    page.on("pageerror", (error) => bootstrapErrors.push(error.name));
    await loginDirectus(page, base, email, password);
    const review = () => page.waitForURL((url) => url.pathname.endsWith("/consent/review"));
    await review();
    assertEqual(bootstrapErrors.length, 0, "Studio must redirect before hydration");
    assertEqual(await page.locator("nav, #app, aside").count(), 0, "No Studio navigation while locked");
    assertEqual(await page.getByRole("checkbox").count(), 2, "Both current documents need confirmation");
    const api = context.request;
    for (const [method, path] of [
      ["GET", "/users/me"],
      ["GET", "/items/municipalities"],
      ["POST", "/items/municipalities"],
      ["GET", "/consent/newsletter"],
    ] as const) {
      const response = await api.fetch(base + path, { method, ...(method === "POST" ? { data: {} } : {}) });
      assertEqual(response.status(), 403, "Pending account is locked on " + path);
      assertEqual(response.headers()["x-slk-agreement"], "required", "Only agreement denials trigger review");
    }
    const status: Record<"terms" | "privacy", { id: string; hash: string }> = await (
      await api.get(base + "/consent/status")
    ).json();
    const terms = { id: status.terms.id, hash: status.terms.hash };
    const privacy = { id: status.privacy.id, hash: status.privacy.hash };
    assertEqual(
      (await api.post(base + "/consent/accept", { data: { account: userId, terms_of_service: terms } })).status(),
      409,
      "No partial acceptance",
    );
    assertEqual((await receipts()).length, 0, "Incomplete confirmation leaves no receipts");
    await page.locator("#sign-out").click();
    await page.waitForURL((url) => url.pathname.endsWith("/admin/login"));
    assertEqual((await api.get(base + "/consent/status")).status(), 401, "Sign-out ends the review session");
    await loginDirectus(page, base, email, password);
    await review();
    const destination = base + "/admin/content/municipalities";
    await visitPage(page, destination, { waitUntil: "domcontentloaded" });
    await review();
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 360, height: 740 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Review fits mobile width");
    const submit = page.locator("form button");
    assert(await submit.isDisabled(), "No preselection");
    const boxes = page.getByRole("checkbox");
    await boxes.first().focus();
    await page.keyboard.press("Space");
    assert(await submit.isDisabled(), "One confirmation does not unlock the workspace");
    await boxes.last().check();
    await submit.click();
    await page.waitForURL(destination);
    assert((await api.get(base + "/users/me")).ok(), "Studio access resumes");
    const rows = await receipts();
    assertEqual(rows.length, 2, "One receipt per document");
    for (const doc of [terms, privacy]) {
      assert(
        rows.some((row) => row.consent_target === doc.id && row.accepted_text_hash === doc.hash),
        "Receipt matches the displayed version and text",
      );
    }
  } finally {
    await context.close();
  }
}
