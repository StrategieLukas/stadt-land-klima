import { test } from "node:test";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { launchBrowser, newContext, loginDirectus, gotoDirectusContent } from "./lib/browser.js";
import { loadConfig } from "./lib/config.js";
import { createAdminClient } from "./lib/directus.js";
import { TestFixture } from "./lib/fixture.js";

test(
  "Studio shows all duplicate addresses and candidates before any Wahlcheck reservation",
  { timeout: 150_000 },
  async () => {
    const config = loadConfig(["http://localhost:8081", "http://localhost:8080", "../../src/directus/.env"]);
    const admin = await createAdminClient(config.backendUrl, config.env);
    const fixture = new TestFixture(config, admin);
    const browser = await launchBrowser(true);
    try {
      await fixture.setup();
      // Intentionally omit all questions and the deadline. Even without the
      // duplicate check this fixture cannot reach the transport.
      const election = await admin.createItem<{ id: string }>("elections", {
        descriptor: "Duplicate addresses " + config.runId,
        localteam: fixture.localteam.id,
        is_approved: true,
        is_public: false,
      });
      const candidates = [];
      for (const [index, email] of [
        fixture.candidateAEmail,
        fixture.candidateAEmail,
        fixture.candidateBEmail,
        fixture.candidateBEmail,
      ].entries()) {
        candidates.push(
          await admin.createItem<{ id: string; name: string }>("candidate", {
            election: election.id,
            name: "Test Person " + (index + 1),
            salutation: "neutral",
            party: "Gruene",
            email,
          }),
        );
      }
      for (const [width, colorScheme] of [
        [1440, "light"],
        [390, "dark"],
        [390, "light"],
        [1440, "dark"],
      ] as const) {
        const context = await newContext(browser, {
          colorScheme,
          viewport: { width, height: 900 },
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        page.on("dialog", (dialog) => dialog.accept());
        const actor = fixture.wahlcheckAdmin;
        await loginDirectus(page, config.backendUrl, actor.email, actor.password);
        await gotoDirectusContent(page, config.backendUrl, "elections", election.id);
        const button = page.locator(".election-actions button").filter({ hasText: "E-Mails versenden" }).first();
        await expect(button).toBeEnabled();
        await button.scrollIntoViewIfNeeded();
        // Studio opens its navigation and comments drawers on narrow screens.
        if (width === 390) {
          await page.mouse.click(15, 450);
          await page.waitForTimeout(400);
          await page.mouse.click(370, 450);
          await page.waitForTimeout(400);
        }
        const response = page.waitForResponse(
          (r) => new URL(r.url()).pathname.endsWith("/election-actions/send-mails") && r.request().method() === "POST",
          { timeout: 8000 },
        );
        if (width === 390) await button.click({ timeout: 5000 });
        else {
          await button.focus();
          await button.press("Enter");
        }
        const rejection = await response;
        assert.equal(rejection.status(), 422);
        assert.match(rejection.headers()["cache-control"] ?? "", /no-store/);
        const notice = page.locator(".duplicate-recipients");
        await expect(notice).toBeVisible();
        await expect(notice).toContainText("korrigiere");
        for (const email of [fixture.candidateAEmail, fixture.candidateBEmail])
          await expect(notice).toContainText(email);
        for (const candidate of candidates) {
          await expect(notice).toContainText(candidate.name);
          await expect(notice).toContainText(candidate.id);
        }
        assert.ok(await notice.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
        await context.close();
      }
      assert.deepEqual(
        await admin.readItems("election_mail_deliveries", {
          filter: { election: { _eq: election.id } },
          fields: ["id"],
        }),
        [],
      );
      assert.equal(
        (await admin.readItem<{ already_sent_mails: boolean }>("elections", election.id, ["already_sent_mails"]))
          .already_sent_mails,
        false,
      );
    } finally {
      await browser.close();
      await fixture.cleanup();
    }
  },
);
