import { randomUUID } from "node:crypto";
import { expect, type BrowserContext } from "@playwright/test";
import { nrwCampaign } from "../../../../src/directus/cli/tasks/special/nrw2027.ts";
import { parseEditorBlocks } from "../../../../src/frontend/shared/editorBlocks.ts";
import { visitPage } from "../lib/browserPacing.js";
import { collectPublicPageErrors, waitForHydration } from "../lib/browser.js";
import { solveMathChallenge, solveNativeAltcha } from "../lib/captcha.js";
import type { TestFixture } from "../lib/fixture.js";

/** Only publish the disposable fixture, with an inert recipient, on the local test stack. */
export async function assertCampaign(context: BrowserContext, origin: string, admin: TestFixture["admin"]) {
  const [story] = parseEditorBlocks(nrwCampaign());
  if (story?.bundle !== "campaign_story") throw Error("Missing campaign");
  const form = story.props.chapters
    ?.flatMap((chapter) => (chapter.bundle === "campaign_chapter" ? (chapter.props.blocks ?? []) : []))
    .find((block) => block.bundle === "form");
  if (!form) throw Error("Missing enquiry");
  form.options.notificationEmail = "campaign-test@example.invalid";
  const slug = "campaign-test-" + randomUUID();
  const owner = await admin.createItem<{ id: string }>("pages", { slug, status: "published", name: slug });
  const page = await context.newPage();
  let responseId: string | number | undefined;
  let blockId: number | undefined;
  try {
    const block = await admin.createItem<{ id: number }>("blocks", {
      uuid: story.uuid,
      bundle: story.bundle,
      props: story.props,
      options: story.options,
      entity_type: "pages",
      entity_uuid: owner.id,
      field_name: "content",
      status: "published",
      sort_order: 0,
    });
    blockId = block.id;
    const errors = collectPublicPageErrors(page);
    await page.route("https://directus.stadt-land-klima.de/**", (route) => route.fulfill({ status: 204 }));
    await page.setViewportSize({ width: 1280, height: 875 });
    for (const mode of ["blokkliPreview", "blokkliEditing"]) {
      await visitPage(page, origin + "/" + slug + "?" + mode + "=" + owner.id, { waitUntil: "domcontentloaded" });
      await page.getByRole("main").getByRole("button", { name: "Interner Login" }).click();
      await expect(page.locator("#login-email")).toBeVisible();
      await expect(page.locator(".campaign-story")).toHaveCount(0);
    }
    await visitPage(page, origin + "/" + slug, { waitUntil: "domcontentloaded" });
    await waitForHydration(page);
    await expect(page.locator("main h1")).toHaveCount(1);
    await expect(page.locator('[data-layout="step"]')).toHaveCount(5);
    await expect(page.locator('[data-layout="voices"]')).toHaveCount(0);
    await expect(page.locator(".campaign-story .canonical-button")).toHaveCount(4);
    await expect(page.locator('[data-layout="credit"] img')).toHaveAttribute("alt", "Sue Logo 2025");
    const figures = page.locator('[data-layout="figures"] .blokkli-block-stat');
    await expect(figures).toHaveCount(3);
    await expect(figures.first().locator(".flex")).toHaveCSS("justify-content", "center");
    await expect(page.locator(".blokkli-block-form form p").filter({ hasText: "Datenschutzerklärung" })).toContainText(
      "Anfrage absenden",
    );
    const stage = page.locator(".campaign-stage");
    const steps = page.locator('[data-layout="step"]');
    for (const [index, scene] of ["check", "strategy", "council", "bike", "network"].entries()) {
      const step = steps.nth(index);
      await step.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(stage).toHaveAttribute("data-scene", scene);
      await expect(stage).toBeInViewport({ ratio: 0.95 });
      const box = await step.boundingBox();
      expect(box!.height).toBeLessThan(500);
    }
    await page.emulateMedia({ media: "print" });
    await expect(stage).toBeHidden();
    await expect(steps.last().locator(".chapter-art")).toBeVisible();
    await page.emulateMedia({ media: "screen" });
    const towns = page.locator(".campaign-map select");
    const input = page.locator('[name="municipality"]');
    if (await towns.isEnabled()) {
      const [selected] = await towns.selectOption({ index: 1 });
      await expect(input).toHaveValue(selected!);
      await input.fill("Bochum");
      await towns.selectOption({ index: 0 });
      await expect(input).toHaveValue("Bochum");
    } else await input.fill("Bochum");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".campaign-stage")).toBeHidden();
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const link = page.getByRole("link", { name: "Workshop anfragen", exact: true });
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#anfrage")).toBeFocused();
    await page.locator('[name="name"]').fill("Workshoptest");
    await page.locator('[name="email"]').fill("request@example.invalid");
    await solveMathChallenge(page);
    await solveNativeAltcha(page);
    const submitted = page.waitForResponse(
      (item) => item.url().endsWith("/api/submit-form-response") && item.request().method() === "POST",
    );
    await page.locator('.blokkli-block-form button[type="submit"]').click();
    const saved = await submitted;
    expect(saved.ok()).toBe(true);
    responseId = (await saved.json()).id;
    const record = await admin.readItem<{ notification_email: string; response_summary: string; send_copy: boolean }>(
      "form_responses",
      responseId!,
      ["notification_email", "response_summary", "send_copy"],
    );
    expect(record.notification_email).toBe("campaign-test@example.invalid");
    expect(record.send_copy).toBe(false);
    expect(record.response_summary).toContain("Bochum");
    await expect(page.locator(".blokkli-block-form .alert")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await page.close();
    if (responseId) await admin.deleteItem("form_responses", responseId);
    if (blockId) await admin.deleteItem("blocks", blockId);
    await admin.deleteItem("pages", owner.id);
  }
}
