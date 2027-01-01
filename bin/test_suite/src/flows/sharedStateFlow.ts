import { solveNativeAltcha } from "../lib/captcha.js";
import { reloadPage, visitPage } from "../lib/browserPacing.js";
import { deepEqual } from "node:assert/strict";
import type { Browser } from "playwright";
import { FeedbackTypeSchema } from "../../../../src/frontend/shared/contracts/submissions.js";
import { assert } from "../lib/assert.js";
import { newContext, waitForHydration, collectPublicPageErrors } from "../lib/browser.js";
import type { TestRunner } from "../lib/runner.js";

export async function runSharedStateFlow(runner: TestRunner, frontendUrl: string, browser: Browser): Promise<void> {
  await runContactFeedbackFlow(runner, frontendUrl, browser);
  await runner.step(
    "Shared state: German, English and Italian SSR/hydration, theme persistence and search controls",
    async () => {
      await Promise.all(
        ["de-DE", "en-GB", "it-IT"].map(async (locale) => {
          const context = await newContext(browser, {
            locale: locale === "it-IT" ? "en-GB" : locale,
            colorScheme: "light",
          });
          try {
            // A saved preference must override the browser's language as well.
            if (locale === "it-IT") await context.addCookies([{ name: "slk_locale", value: locale, url: frontendUrl }]);
            const page = await context.newPage();
            const errors = collectPublicPageErrors(page);
            const response = await visitPage(page, `${frontendUrl}/tools?language-check=1#language-check`, {
              waitUntil: "domcontentloaded",
            });
            if (!response) throw new Error(`${locale}: navigation returned no response`);
            assert(response.ok(), `${locale}: public SSR returns 200`);
            assert(
              new RegExp(`<html[^>]+lang=["']${locale}["']`).test(await response.text()),
              `${locale}: SSR language matches request`,
            );
            await waitForHydration(page);
            const injected = await page.evaluate(() => {
              type Root = Element & {
                __vue_app__?: {
                  config: {
                    globalProperties: { $nuxt?: { $locale: string; $t: (key: string) => string; $directus?: unknown } };
                  };
                };
              };
              const app = [...document.querySelectorAll<Root>("#nuxt-root, #__nuxt")]
                .map((root) => root.__vue_app__?.config.globalProperties.$nuxt)
                .find(Boolean);
              return { locale: app?.$locale, translated: app?.$t("search.input_placeholder"), sdk: !!app?.$directus };
            });
            assert(injected.locale === locale, `${locale}: browser reuses SSR locale`);
            assert(
              injected.translated && injected.translated !== "search.input_placeholder",
              `${locale}: translations are hydrated`,
            );
            assert(!injected.sdk, `${locale}: public SDK is absent`);
            assert(
              (await page.locator("[data-translation-legal-note]").count()) === (locale === "de-DE" ? 0 : 1),
              `${locale}: only non-German footers contain the legal note`,
            );
            assert(
              (await page.locator("main [data-translation-legal-note]").count()) === 0,
              `${locale}: no prominent content disclaimer`,
            );
            if (locale !== "de-DE")
              assert(
                (await page.locator("footer [data-translation-legal-note]").count()) === 1,
                `${locale}: legal note stays in footer`,
              );

            await page.locator(".settings-trigger:visible").first().click();
            const toggle = page.locator(".theme-toggle:visible").first();
            await toggle.click();
            await page.waitForFunction(() => document.documentElement.dataset.theme === "staedteChallengeDark");
            assert(
              (await page.evaluate(() => localStorage.getItem("slk_theme_preference"))) === "dark",
              `${locale}: theme preference persists`,
            );
            await reloadPage(page, { waitUntil: "domcontentloaded" });
            await waitForHydration(page);
            await page.waitForFunction(() => document.documentElement.dataset.theme === "staedteChallengeDark");
            const input = page.locator("header input:visible").first();
            await input.click();
            await page.locator('[role="dialog"]:visible').waitFor();
            await page.keyboard.press("Escape");
            await page.locator('[role="dialog"]:visible').waitFor({ state: "hidden" });
            const nextLanguage =
              locale === "de-DE"
                ? { locale: "en-GB", label: "EN" }
                : locale === "en-GB"
                  ? { locale: "it-IT", label: "IT" }
                  : { locale: "de-DE", label: "DE" };
            const previousUrl = page.url();
            await page.locator(".settings-trigger:visible").first().click();
            const [reload] = await Promise.all([
              page.waitForNavigation({ waitUntil: "domcontentloaded" }),
              page.locator('header [role="group"]:visible button').filter({ hasText: nextLanguage.label }).click(),
            ]);
            await waitForHydration(page);
            const actualLocale = await page.locator("html").getAttribute("lang");
            const savedLocale = (await context.cookies()).find((cookie) => cookie.name === "slk_locale")?.value;
            const requestLocale = /(?:^|;\s*)slk_locale=([^;]*)/.exec(
              (await reload?.request().headerValue("cookie")) ?? "",
            )?.[1];
            assert(
              actualLocale === nextLanguage.locale,
              `${locale}: selector reloads into ${nextLanguage.locale} (HTML=${actualLocale}, saved=${savedLocale}, request=${requestLocale})`,
            );
            assert(page.url() === previousUrl, `${locale}: switching preserves the route, query and fragment`);
            assert(savedLocale === nextLanguage.locale, `${locale}: selector persists the chosen locale`);
            assert(
              errors.length === 0,
              `${locale}: no public request, runtime or hydration errors: ${errors.join("; ")}`,
            );
          } finally {
            await context.close();
          }
        }),
      );
    },
  );
  await runner.step("Footer: clearing the address removes login and newsletter errors", async () => {
    const context = await newContext(browser);
    try {
      const page = await context.newPage();
      await page.route("**/api/editor/session/login", (route) =>
        route.fulfill({ status: 401, json: { message: "Invalid user credentials" } }),
      );
      await page.route("**/api/math-challenge?purpose=newsletter", (route) =>
        route.fulfill({ json: { num1: 12, num2: 3, token: "fixture" } }),
      );
      let submissions = 0;
      await page.route("**/api/newsletter-subscribe", (route) => {
        submissions++;
        return route.abort();
      });
      await visitPage(page, frontendUrl + "/tools", { waitUntil: "domcontentloaded" });
      await waitForHydration(page);
      const form = page.locator("footer:visible").getByTestId("newsletter-form");
      const address = form.locator('input[type="email"]');
      await address.fill("test@example.invalid");
      const answer = form.locator('input[inputmode="numeric"]');
      await answer.fill("1");
      // The widget's required checkbox must pass native validation before Vue sees the wrong answer.
      await solveNativeAltcha(page);
      await answer.press("Enter");
      await form.getByRole("alert").filter({ hasText: "Die Antwort auf das CAPTCHA ist leider falsch." }).waitFor();
      await address.fill("");
      await form.locator("p[role=alert]").waitFor({ state: "hidden" });
      assert((await answer.inputValue()) === "" && submissions === 0, "Clearing cannot submit the newsletter");
      await page.getByRole("button", { name: "Interner Login" }).click();
      const email = page.locator("#login-email");
      const password = page.locator("#login-password");
      await email.fill("test@example.invalid");
      await password.fill("fixture");
      await password.press("Enter");
      await page.getByRole("alert").filter({ hasText: "Anmeldung fehlgeschlagen." }).waitFor();
      await email.fill("");
      await page.getByRole("dialog").filter({ has: email }).getByRole("alert").waitFor({ state: "hidden" });
      assert((await password.inputValue()) === "", "Clearing the login address clears its password");
    } finally {
      await context.close();
    }
  });
  await runner.step("Onboarding calendar: lazy native iframe, translated title and closing on mobile", async () => {
    const context = await newContext(browser, { viewport: { width: 390, height: 844 } });
    try {
      const page = await context.newPage();
      await page.route("https://app.cal.com/**", (route) =>
        route.fulfill({ contentType: "text/html", body: "<html><body>Calendar fixture</body></html>" }),
      );
      await visitPage(page, frontendUrl + "/municipalities", { waitUntil: "domcontentloaded" });
      await waitForHydration(page);
      const frame = page.locator('iframe[src*="app.cal.com/stadt-land-klima/onboarding"]');
      assert((await frame.count()) === 0, "Calendar is not loaded before an explicit click");
      await page.locator("button:visible").filter({ hasText: "Termin buchen" }).first().click();
      await frame.waitFor({ state: "visible" });
      assert(!!(await frame.getAttribute("title")), "Calendar has a translated accessible title");
      assert(
        (await frame.getAttribute("referrerpolicy")) === "no-referrer",
        "Calendar does not receive invitation/preview referrers",
      );
      assert(
        !(await page.locator('script[src*="cal.com"]').count()),
        "No third-party script runs in the parent origin",
      );
      await page.locator("button:visible").filter({ hasText: "✕" }).last().click();
      await frame.waitFor({ state: "detached" });
      assert((await page.evaluate(() => document.body.style.overflow)) !== "hidden", "Closing restores scrolling");
    } finally {
      await context.close();
    }
  });
}

export async function runContactFeedbackFlow(runner: TestRunner, frontendUrl: string, browser: Browser): Promise<void> {
  await runner.step(
    "Contact form: translated department categories and accessible localteam onboarding guidance",
    async () => {
      for (const scenario of [
        { locale: "de-DE", colorScheme: "light" as const, width: 1440 },
        { locale: "de-DE", colorScheme: "dark" as const, width: 390 },
        { locale: "en-GB", colorScheme: "dark" as const, width: 1440 },
        { locale: "it-IT", colorScheme: "light" as const, width: 390 },
      ]) {
        const context = await newContext(browser, {
          locale: scenario.locale,
          colorScheme: scenario.colorScheme,
          viewport: { width: scenario.width, height: 900 },
          reducedMotion: "reduce",
        });
        try {
          await context.addCookies([{ name: "slk_locale", value: scenario.locale, url: frontendUrl }]);
          const page = await context.newPage();
          const errors = collectPublicPageErrors(page);
          let calendarRequests = 0;
          await page.route("https://app.cal.com/**", (route) => {
            calendarRequests++;
            return route.fulfill({ contentType: "text/html", body: "<html><body>Calendar fixture</body></html>" });
          });
          const response = await visitPage(page, `${frontendUrl}/contact?type=onboarding`, {
            waitUntil: "domcontentloaded",
          });
          assert(response?.ok(), "Contact route responds successfully");
          await waitForHydration(page);
          const category = page.locator("#feedback-type");
          const hint = page.locator("#feedback-onboarding-hint");
          await hint.waitFor();
          assert((await category.inputValue()) === "localteam", "Legacy onboarding link opens the combined category");
          const options = await category
            .locator("option")
            .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
          deepEqual(
            options,
            ["", ...FeedbackTypeSchema.options],
            "Contact categories should match the allowed submission types",
          );
          const thesisLabel = (await category.locator('option[value="thesis"]').textContent())?.trim();
          assert(thesisLabel && thesisLabel !== "feedback.type.thesis", "The thesis category is translated");
          assert(
            await category.evaluate((element) => element.nextElementSibling?.id === "feedback-onboarding-hint"),
            "Warning appears immediately below category selection",
          );
          assert(
            (await hint.locator('a[href="/register_localteam"]').count()) === 1,
            "Warning links to self-registration",
          );
          const text = await hint.innerText();
          assert(!text.includes("feedback.onboarding.") && text.length > 150, "Warning is translated");
          const expected = {
            "de-DE": "technisches Problem",
            "en-GB": "technical problem",
            "it-IT": "problema tecnico",
          };
          assert(
            text.includes(expected[scenario.locale as keyof typeof expected]),
            "Guidance covers registration problems in the selected language",
          );
          assert(calendarRequests === 0, "Calendar stays unloaded before choosing personal onboarding");
          const appointment = hint.getByRole("button");
          await appointment.focus();
          await page.keyboard.press("Enter");
          const dialog = page.locator("dialog[open]");
          await dialog.waitFor();
          const calendar = dialog.locator("iframe");
          await calendar.waitFor();
          assert(
            (await calendar.getAttribute("src"))?.includes("app.cal.com/stadt-land-klima/onboarding"),
            "Personal onboarding uses the existing calendar",
          );
          assert(!!(await calendar.getAttribute("title")), "Calendar has an accessible title");
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          assert(
            await appointment.evaluate((element) => element === document.activeElement),
            "Closing returns keyboard focus to the booking action",
          );
          await appointment.click();
          await dialog.waitFor();
          await dialog.getByRole("button").click();
          await dialog.waitFor({ state: "hidden" });
          await category.selectOption("bug");
          const screenshot = page.locator("#feedback-screenshot");
          let uploads = 0;
          page.on("request", (request) => {
            if (
              ["POST", "PUT", "PATCH"].includes(request.method()) &&
              (/\/(files|upload|submit-feedback)(\/|$)/.test(new URL(request.url()).pathname) ||
                /^(multipart\/form-data|image\/)/.test(request.headers()["content-type"] ?? ""))
            )
              uploads++;
          });
          await screenshot.focus();
          assert(await screenshot.evaluate((el) => el === document.activeElement), "Screenshot input accepts focus");
          await screenshot.setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
          await page.locator('#feedback-screenshot[aria-invalid="true"]').waitFor();
          await screenshot.setInputFiles({
            name: "sample.png",
            mimeType: "image/png",
            buffer: await page.locator("#feedback-title").screenshot(),
          });
          const preview = page.locator('form img[src^="data:image/jpeg;base64,"]');
          await preview.waitFor();
          await category.selectOption("suggestion");
          await preview.waitFor({ state: "detached" });
          assert((await screenshot.inputValue()) === "", "Changing category discards the previous attachment");
          assert(uploads === 0, "Picking, previewing and discarding a screenshot must stay local");
          await category.selectOption("press");
          await screenshot.waitFor({ state: "detached" });
          await hint.waitFor({ state: "hidden" });
          assert((await category.inputValue()) === "press", "Press selection hides localteam-only guidance");
          await category.selectOption("localteam");
          await hint.waitFor();
          assert(
            (await category.locator('option[value="localteam_join"],option[value="onboarding"]').count()) === 0,
            "Only one localteam category is offered",
          );
          await category.selectOption("bug");
          const body = page.locator("#feedback-content");
          await body.fill("ordinary draft");
          const reportLink = page.locator('a[href="/contact?type=illegal_content"]:visible').first();
          await reportLink.click();
          const location = page.locator('form input[type="url"]');
          await location.waitFor();
          assert(
            (await category.inputValue()) === "illegal_content" && !(await body.inputValue()),
            "Footer activates a separate protected draft",
          );
          await location.fill("https://example.invalid/test");
          await body.fill("confidential draft");
          const declaration = page.locator("form input.checkbox[required]");
          await declaration.check();
          await category.selectOption("bug");
          assert((await body.inputValue()) === "ordinary draft", "A protected message stays out of ordinary email");
          await page.waitForURL(/type=bug/);
          await reportLink.click();
          await location.waitFor();
          assert(
            (await body.inputValue()) === "confidential draft" &&
              !(await declaration.isChecked()) &&
              (await location.inputValue()) === "https://example.invalid/test",
            "Reopening a notice restores its URL and requires a fresh declaration",
          );
          await category.selectOption("privacy_request");
          assert(!(await body.inputValue()), "Privacy requests use their own draft");
          await visitPage(page, frontendUrl + "/contact", { waitUntil: "domcontentloaded" });
          await waitForHydration(page);
          assert(await page.locator("#feedback-title").isDisabled(), "Choose a category before typing a title");
          await category.selectOption("privacy_request");
          await page.locator("#feedback-title").fill("Private title");
          await category.selectOption("bug");
          assert(!(await page.locator("#feedback-title").inputValue()), "A private title stays out of the bug report");
          await visitPage(page, frontendUrl + "/contact?type=localteam&municipality=Leipzig&intent=contact", {
            waitUntil: "domcontentloaded",
          });
          await waitForHydration(page);
          assert(
            (await category.inputValue()) === "localteam" &&
              (await body.inputValue()).includes("Leipzig") &&
              !(await hint.isVisible()),
            "Contacting an existing team keeps the municipality without founding guidance",
          );
          await category.selectOption("bug");
          await category.selectOption("localteam");
          assert(
            (await body.inputValue()).includes("Leipzig") && !(await hint.isVisible()),
            "Restored team inquiry keeps its original intent",
          );
          await visitPage(page, frontendUrl + "/contact?type=localteam_join&municipality=Berlin", {
            waitUntil: "domcontentloaded",
          });
          await waitForHydration(page);
          assert(
            (await category.inputValue()) === "localteam" && (await body.inputValue()).includes("Berlin"),
            "Legacy join links retain the municipality",
          );
          await category.selectOption("other");
          assert(!(await body.inputValue()), "Join details stay in the localteam draft");
          assert(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            "Contact form fits narrow and desktop layouts",
          );
          assert(errors.length === 0, `Contact form has no runtime or hydration errors: ${errors.join("; ")}`);
        } finally {
          await context.close();
        }
      }
    },
  );
}
