import { checkAgreementOnboarding } from "./agreementFlow.js";
import { visitPage } from "../lib/browserPacing.js";
import { rejects } from "node:assert/strict";
import { solveMathChallenge } from "../lib/captcha.js";
import type { Browser, Page } from "playwright";
import { assert, assertEqual, assertIncludes, assertNotIncludes } from "../lib/assert.js";
import { gotoDirectusContent, loginDirectus, newContext, visibleText } from "../lib/browser.js";
import type { DirectusClient } from "../lib/directus.js";
import type { TestFixture } from "../lib/fixture.js";
import type { TestRunner } from "../lib/runner.js";
import { waitFor } from "../lib/wait.js";
import { capturedMail } from "../lib/mail.js";

interface DirectusUser {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  status?: string | null;
  verified?: boolean | null;
  role?: string | { id: string; name?: string | null };
}

interface DirectusPresentationLink {
  icon?: string | null;
  label?: string | null;
  url?: string | null;
}

interface DirectusMunicipalityCollection {
  meta?: {
    preview_url?: string | null;
  } | null;
}

interface DirectusMunicipalityField {
  meta?: {
    options?: {
      links?: DirectusPresentationLink[];
    } | null;
  } | null;
}

interface Localteam {
  id: string;
  name: string;
  municipality_name: string;
  admin_id?: string | { id: string } | null;
  status?: string | null;
  slug?: string | null;
}

interface Municipality {
  id: string;
  name: string;
  slug?: string | null;
  ars?: string | null;
  creator_verified?: boolean | null;
  preview_token?: string | null;
  localteam_id?: string | { id: string } | null;
}

interface MunicipalityScore {
  id: string;
  municipality: string | { id: string };
  catalog_version: string | { id: string; isCurrentBackend?: boolean | null };
  percentage_rated?: string | number | null;
  published?: boolean | null;
}

interface LocalteamUserJunction {
  id: string;
  directus_users_id: string | { id: string };
  localteam_id: string | { id: string };
}

interface BrowserErrorCollector {
  assertNoErrors: () => void;
}

const REGISTER_PAGE_ERROR_PATTERNS = [
  /Es ist ein Fehler/i,
  /Fehler beim Laden/i,
  /Registration Failed/i,
  /Registrierung ist momentan nicht verfügbar/i,
  /CAPTCHA.*fehlgeschlagen/i,
  /Account konnte nicht erstellt/i,
  /Lokalteam konnte nicht angelegt/i,
  /access denied/i,
];

function relationId(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "object" ? value.id : value;
}

function roleName(user: DirectusUser): string | undefined | null {
  return typeof user.role === "object" ? user.role.name : undefined;
}

function roleId(user: DirectusUser): string | null {
  if (typeof user.role === "string") return user.role;
  return user.role?.id ?? null;
}

function configuredPreviewUrl(fixture: TestFixture): string {
  const frontendBaseUrl = fixture.config.env.FRONTEND_BASE_URL?.trim().replace(/\/+$/, "");
  assert(frontendBaseUrl, "Backend env must define FRONTEND_BASE_URL for Directus previews");
  return `${frontendBaseUrl}/municipalities/{{slug}}?preview={{preview_token}}`;
}

function validTestArs(runId: string, offset: number): string {
  let hash = offset;
  for (const char of runId) {
    hash = (hash * 31 + char.charCodeAt(0)) % 10_000_000_000;
  }
  return `16${String(hash).padStart(10, "0")}`;
}

function watchPageErrors(page: Page, label: string): BrowserErrorCollector {
  const errors: string[] = [];

  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    const text = message.text();
    const isIgnoredDevtoolsSocketError =
      text.includes("vite_devtools_auth_token") || text.includes("ws://localhost:7812/");
    if (message.type() === "error" && !isIgnoredDevtoolsSocketError) {
      errors.push(`console.error: ${text}`);
    }
  });

  return {
    assertNoErrors: () => {
      assert(errors.length === 0, `${label} must not emit browser errors:\n${errors.join("\n")}`);
    },
  };
}

function assertNoVisibleErrorMessages(text: string, label: string): void {
  const match = REGISTER_PAGE_ERROR_PATTERNS.find((pattern) => pattern.test(text));
  assert(!match, `${label} must not show an error message matching ${String(match)}`);
}

async function openRegisterPage(
  page: Page,
  frontendUrl: string,
  ars?: string,
  name?: string,
  slug?: string,
): Promise<string> {
  const url = new URL("/register_localteam", frontendUrl);
  if (ars) url.searchParams.set("ars", ars);
  if (name) url.searchParams.set("name", name);
  if (slug) url.searchParams.set("slug", slug);

  await visitPage(page, url.toString(), { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  if (ars) {
    await page.getByRole("button", { name: /^(Lokalteam gründen|Lokalteam beitreten)$/ }).waitFor();
  } else {
    await page.locator("[data-area-search-input]").waitFor();
  }
  return visibleText(page);
}

async function readCurrentBackendScore(
  admin: DirectusClient,
  municipalityId: string,
): Promise<MunicipalityScore | undefined> {
  const scores = await admin.readItems<MunicipalityScore>("municipality_scores", {
    filter: {
      municipality: { _eq: municipalityId },
      catalog_version: { isCurrentBackend: { _eq: true } },
    },
    fields: [
      "id",
      "municipality",
      "percentage_rated",
      "published",
      "catalog_version.id",
      "catalog_version.isCurrentBackend",
    ],
    limit: 1,
  });
  return scores[0];
}

async function mockStadtlandzahlArea(page: Page, ars: string, name: string): Promise<void> {
  await page.route(
    (url) => url.pathname === `/api/stadtlandzahl/api/areas/${ars}/` && url.searchParams.get("format") === "json",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          prefix: "Gemeinde",
          name,
          ars,
          contained_by: [{ ars: "010000000000", prefix: "Land", level: 2, name: "Schleswig-Holstein" }],
          data_products: {
            population_data: {
              population: 12_345,
            },
          },
          stadtlandklima_data: [
            {
              slug: name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/(^-|-$)/g, ""),
            },
          ],
        }),
      });
    },
  );
}

async function solveAltcha(page: Page): Promise<void> {
  // In dev mode, the altcha-widget is replaced with a bypass message, so there's nothing to solve.
  const widgetCount = await page.locator("altcha-widget").count();
  if (widgetCount === 0) {
    return;
  }

  await page.locator("altcha-widget").waitFor({ state: "attached", timeout: 20_000 });
  await page.waitForFunction(() => typeof (document.querySelector("altcha-widget") as any)?.verify === "function", {
    timeout: 20_000,
  });

  const result = await page.evaluate(async () => {
    const widget = document.querySelector("altcha-widget") as any;
    const verifyResult = await widget.verify();
    return {
      state: widget.getState?.(),
      hasPayload: Boolean(verifyResult?.payload),
    };
  });

  assert(result.hasPayload, `Altcha verification must return a payload. State: ${result.state ?? "unknown"}`);
  await page.waitForFunction(() => (document.querySelector("altcha-widget") as any)?.getState?.() === "verified", {
    timeout: 60_000,
  });
}

async function readUserByEmail(admin: DirectusClient, email: string): Promise<DirectusUser | undefined> {
  const users = await admin.readUsers<DirectusUser>({
    filter: { email: { _eq: email } },
    fields: ["id", "email", "first_name", "last_name", "phone", "status", "verified", "role.id", "role.name"],
    limit: 1,
  });
  return users[0];
}

async function readLocalteamByName(admin: DirectusClient, name: string): Promise<Localteam | undefined> {
  const localteams = await admin.readItems<Localteam>("localteams", {
    filter: { name: { _eq: name } },
    fields: ["id", "name", "municipality_name", "admin_id", "status", "slug"],
    limit: 1,
  });
  return localteams[0];
}

async function readMunicipalityByLocalteam(
  admin: DirectusClient,
  localteamId: string,
): Promise<Municipality | undefined> {
  const municipalities = await admin.readItems<Municipality>("municipalities", {
    filter: { localteam_id: { _eq: localteamId } },
    fields: ["id", "name", "slug", "ars", "creator_verified", "preview_token", "localteam_id"],
    limit: 1,
  });
  return municipalities[0];
}

async function readLocalteamUserJunctions(
  admin: DirectusClient,
  userId: string,
  localteamId: string,
): Promise<LocalteamUserJunction[]> {
  return admin.readItems<LocalteamUserJunction>("junction_directus_users_localteams", {
    filter: {
      directus_users_id: { _eq: userId },
      localteam_id: { _eq: localteamId },
    },
    fields: ["id", "directus_users_id", "localteam_id"],
    limit: -1,
  });
}

async function createExistingLocalteamFixture(
  fixture: TestFixture,
  municipalityName: string,
  ars: string,
  scenario = "default",
): Promise<{ localteam: Localteam; municipality: Municipality }> {
  const localteam = await fixture.admin.createItem<Localteam>("localteams", {
    name: `Automated Existing Lokalteam ${scenario} ${fixture.config.runId}`,
    municipality_name: municipalityName,
    slug: `automated-existing-localteam-${scenario}-${fixture.config.runId}`,
    status: "published",
  });

  const generatedMunicipality = await waitFor(
    "municipality created for existing register_localteam scenario",
    async () => readMunicipalityByLocalteam(fixture.admin, localteam.id) ?? false,
    { timeoutMs: 45_000 },
  );

  await fixture.admin.updateItem<Municipality>("municipalities", generatedMunicipality.id, {
    ars,
  });

  const municipality = await waitFor(
    "frontend-readable existing localteam municipality",
    async () => {
      const rows = await fixture.admin.readItems<Municipality>("municipalities", {
        filter: {
          ars: { _eq: ars },
          localteam_id: { _nnull: true },
        },
        fields: ["id", "slug", "ars", "localteam_id"],
        limit: 1,
      });
      return rows[0] ?? false;
    },
    { timeoutMs: 15_000 },
  );

  return { localteam, municipality };
}

async function withCurrentRatings(
  fixture: TestFixture,
  teamId: string,
  score: MunicipalityScore,
  check: (ratings: { id: string }[]) => Promise<void>,
) {
  const catalogueId = relationId(score.catalog_version);
  assert(catalogueId, "A current backend catalogue is required for the partial rating fixture");
  const publishedMeasures = await fixture.admin.readItems<{ id: string }>("measures", {
    filter: { catalog_version: { _eq: catalogueId }, status: { _eq: "published" } },
    fields: ["id"],
    limit: 2,
  });
  const testMeasures: string[] = [];
  try {
    // Fresh development databases can ship with fewer than two published measures.
    // Use disposable measures so losing one rating produces real partial completion.
    for (let index = publishedMeasures.length; index < 2; index++) {
      const measure = await fixture.admin.createItem<{ id: string }>("measures", {
        name: `Registration measure ${index} ${fixture.config.runId}`,
        measure_id: `REG-${fixture.config.runId}-${index}`,
        slug: `registration-${fixture.config.runId}-${index}`,
        catalog_version: catalogueId,
        status: "published",
        sector: "energy",
        weight: 1,
        choices_rating: "0",
        must_be_rated_again: false,
        description_about: "Registration progress fixture",
        description_evaluation_criteria: "Registration progress criteria",
        description_verification: "Registration progress verification",
      });
      testMeasures.push(measure.id);
    }
    const ratings = await waitFor(
      "ratings initialized for the current catalogue",
      async () => {
        const rows = await fixture.admin.readItems<{ id: string }>("ratings_measures", {
          filter: {
            localteam_id: { _eq: teamId },
            measure_id: { catalog_version: { _eq: catalogueId }, status: { _eq: "published" } },
          },
          fields: ["id"],
          limit: -1,
        });
        return rows.length > 1 ? rows : false;
      },
      { timeoutMs: 45_000 },
    );
    await check(ratings);
  } finally {
    for (const id of testMeasures) await fixture.admin.deleteItem("measures", id);
  }
}

export async function runRegisterLocalteamFlow(
  runner: TestRunner,
  fixture: TestFixture,
  browser: Browser,
): Promise<void> {
  const newArs = validTestArs(fixture.config.runId, 17);
  const existingArs = validTestArs(fixture.config.runId, 31);
  const inProgressArs = validTestArs(fixture.config.runId, 47);
  const publishedArs = validTestArs(fixture.config.runId, 59);
  const staleSlugArs = validTestArs(fixture.config.runId, 71);
  const newMunicipalityName = `Automated Register New ${fixture.config.runId}`;
  const existingMunicipalityName = `Automated Register Existing ${fixture.config.runId}`;
  const inProgressMunicipalityName = `Automated Register In Progress ${fixture.config.runId}`;
  const publishedMunicipalityName = `Automated Register Published ${fixture.config.runId}`;
  const staleSlugMunicipalityName = `Automated Register No Team ${fixture.config.runId}`;
  const newUserEmail = `automated-register-new-${fixture.config.runId}@stadt-land-klima.de`;
  const newLocalteamName = `Stadt.Land.Klima! ${newMunicipalityName}`;
  let founderActivation: string | undefined;
  let newUserId: string | null = null;
  let newLocalteamId: string | null = null;

  await runner.step("Register localteam: municipality search excludes higher-level regions", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await page.route(
        (url) => url.pathname === "/api/area-search",
        async (route) =>
          route.fulfill({
            status: 200,
            contentType: "application/json",
            body: "[]",
          }),
      );
      await openRegisterPage(page, fixture.config.frontendUrl);
      const [request] = await Promise.all([
        page.waitForRequest((request) => request.url().includes("/api/area-search?")),
        page.locator("[data-area-search-input]").pressSequentially("Bayern"),
      ]);
      const mode = new URL(request.url()).searchParams.get("mode");
      assertEqual(mode, "reasonable", "Register search must request only reasonable municipalities");
    } finally {
      await context.close();
    }
  });

  await runner.step("Register localteam: frontend page creates a new localteam request", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    const browserErrors = watchPageErrors(page, "Register new localteam page");

    try {
      await mockStadtlandzahlArea(page, newArs, newMunicipalityName);
      const initialText = await openRegisterPage(page, fixture.config.frontendUrl);
      assertIncludes(
        initialText,
        "Für ein Lokalteam registrieren",
        "Register page must render the unified entry point",
      );
      assertIncludes(
        initialText,
        "Suche nach deiner Gemeinde oder Stadt",
        "Register page must expose municipality search",
      );

      await page.route(
        (url) => url.pathname === "/api/area-search",
        (route) =>
          route.fulfill({
            json: [
              {
                ars: newArs,
                name: newMunicipalityName,
                prefix: "Gemeinde",
                level: 5,
                isReasonableForMunicipalRating: true,
                stadtlandklimaDataAll: [],
              },
            ],
          }),
      );
      await page.locator("[data-area-search-input]").fill("Automated");
      await page.locator(".slk-area-search-result").filter({ hasText: newMunicipalityName }).click();
      const create = page.getByRole("button", { name: "Lokalteam gründen", exact: true });
      await create.focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Deine Kontaktdaten" }).waitFor();
      const text = await visibleText(page);
      assertIncludes(text, newMunicipalityName, "The form must display the selected municipality");
      assertEqual(await page.locator("#reg-notify-members").count(), 0, "Creation does not ask to notify members");
      assertNotIncludes(
        text,
        "Lokalteam aktiv - Bewertung läuft",
        "New municipality must not show the join-existing-team state",
      );
      assertNoVisibleErrorMessages(text, "Register new localteam page");

      await page.locator("#reg-firstname").fill("Automated");
      await page.locator("#reg-lastname").fill("Register");
      await page.locator("#reg-email").fill(newUserEmail);
      await page.locator("#reg-phone").fill("+4915112345678");
      await solveMathChallenge(page);
      await solveAltcha(page);

      const responsePromise = page.waitForResponse(
        (response) => response.url().includes("/api/register-municipality") && response.request().method() === "POST",
        { timeout: 60_000 },
      );
      await page.getByRole("button", { name: /Lokalteam gründen/i }).click();
      const response = await responsePromise;
      assert(response.ok(), `Registration submit must succeed. Got HTTP ${response.status()}.`);
      if (process.env.TEST_MAILPIT_URL) {
        const result = await response.json();
        assert(
          result.steps?.notify === true,
          "Registration must complete the authenticated administrator notification",
        );
        assert(result.steps?.welcome === true, "Registration must complete the authenticated welcome email");
        const welcome = await capturedMail(
          fixture.config.env,
          `Willkommen bei Stadt.Land.Klima! – Dein Lokalteam für ${newMunicipalityName} ist eingerichtet`,
        );
        assertIncludes(welcome.HTML, "token=", "Welcome email must retain the password activation link");
        founderActivation = welcome.HTML.match(/href=["']([^"']+\/admin\/reset-password\?[^"']+)["']/)?.[1]?.replaceAll(
          "&amp;",
          "&",
        );
        assert(founderActivation, "Password setup link required");
        assertIncludes(welcome.HTML, "Automated", "Welcome email must retain the recipient name");
        const notification = await capturedMail(
          fixture.config.env,
          `Neues Lokalteam registriert: ${newMunicipalityName}`,
        );
        assertIncludes(notification.HTML, newUserEmail, "Administrator email must identify the registering user");
      }

      await page.getByText("Durchstarten!").waitFor({ state: "visible", timeout: 30_000 });
      const successText = await visibleText(page);
      assertIncludes(successText, "Account erstellen", "Success state must show the account creation step");
      assertIncludes(successText, "Lokalteam anlegen", "Success state must show the localteam creation step");
      assertIncludes(successText, "Passwort-E-Mail versenden", "Success state must show the password email step");
      assertIncludes(successText, "Aktivierungs-E-Mail", "Success state must explain the activation email");
      assertIncludes(successText, newUserEmail, "Success state must mention the submitted email address");
      assertIncludes(successText, newMunicipalityName, "Success state must mention the requested municipality");
      assertNoVisibleErrorMessages(successText, "Register new localteam success state");
      browserErrors.assertNoErrors();
    } finally {
      await context.close();
    }

    const user = await waitFor(
      "Directus user created by register_localteam frontend submit",
      async () => readUserByEmail(fixture.admin, newUserEmail) ?? false,
      { timeoutMs: 45_000 },
    );
    newUserId = user.id;
    assertEqual(user.status, "active", "Register localteam must create an active Directus user");
    assertEqual(user.verified, false, "Register localteam user must start unverified");
    assertEqual(roleName(user), "LokalteamMitglied", "Register localteam user must be a LokalteamMitglied");
    assert(user.role, "Register localteam user must have a role assigned");
    assertEqual(
      roleId(user),
      fixture.roles.get("LokalteamMitglied")?.id ?? null,
      "Register localteam user must receive the current LokalteamMitglied role id",
    );
    assertEqual(user.first_name, "Automated", "Register localteam user must keep the first name");
    assertEqual(user.last_name, "Register", "Register localteam user must keep the last name");
    assertEqual(user.phone, "+4915112345678", "Register localteam must store the optional phone on the user");

    const localteam = await waitFor(
      "localteam created by register_localteam frontend submit",
      async () => readLocalteamByName(fixture.admin, newLocalteamName) ?? false,
      { timeoutMs: 45_000 },
    );
    newLocalteamId = localteam.id;
    assertEqual(localteam.municipality_name, newMunicipalityName, "Created localteam must keep the municipality name");
    assertEqual(localteam.status, "draft", "Created localteam must start as draft");
    assertEqual(relationId(localteam.admin_id), user.id, "Created localteam must assign the registering user as admin");

    const junctions = await readLocalteamUserJunctions(fixture.admin, user.id, localteam.id);
    assertEqual(
      junctions.length,
      1,
      "Register localteam must link the new admin user to the new localteam exactly once",
    );

    const municipality = await waitFor(
      "municipality patched by register_localteam frontend submit",
      async () => {
        const row = await readMunicipalityByLocalteam(fixture.admin, localteam.id);
        return row?.ars === newArs ? row : false;
      },
      { timeoutMs: 45_000 },
    );
    assertEqual(municipality.name, newMunicipalityName, "Created municipality must keep the selected name");
    assertEqual(municipality.creator_verified, false, "Created municipality must start unverified");
    assertEqual(
      relationId(municipality.localteam_id),
      localteam.id,
      "Created municipality must link to the new localteam",
    );
    assert(municipality.preview_token, "Created municipality must get a preview token");
    await waitFor(
      "the new municipality’s current-catalogue score",
      async () => (await readCurrentBackendScore(fixture.admin, municipality.id)) ?? false,
      { timeoutMs: 30_000 },
    );
  });

  await runner.step("Register localteam: first login requires terms and privacy before Studio", async () => {
    assert(newUserId, "Founder ID required");
    await checkAgreementOnboarding(browser, fixture, newUserId, newUserEmail, founderActivation);
  });

  await runner.step("Register localteam: Directus preview uses the configured frontend URL", async () => {
    const expectedTemplate = configuredPreviewUrl(fixture);
    const collection = await fixture.admin.request<DirectusMunicipalityCollection>(
      "GET",
      "/collections/municipalities",
    );
    assertEqual(
      collection.meta?.preview_url ?? null,
      expectedTemplate,
      "Municipality collection preview must use FRONTEND_BASE_URL",
    );

    const field = await fixture.admin.request<DirectusMunicipalityField>("GET", "/fields/municipalities/links-g1sxxi");
    const previewLink = field.meta?.options?.links?.find(
      (link) => link.icon === "preview" || link.label === "$t:municipalities.preview",
    );
    assert(previewLink, "Municipality presentation links must include the preview link");
    assertEqual(
      previewLink.url ?? null,
      expectedTemplate,
      "Municipality presentation preview must use FRONTEND_BASE_URL",
    );

    assert(fixture.municipality.slug, "Fixture municipality must have a slug for preview link testing");
    assert(
      fixture.municipality.preview_token,
      "Fixture municipality must have a preview token for preview link testing",
    );
    const expectedOrigin = new URL(expectedTemplate).origin;
    const expectedPath = `/municipalities/${fixture.municipality.slug}`;
    const expectedToken = fixture.municipality.preview_token;

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "municipalities", fixture.municipality.id);

      const previewLinkElement = page.locator('a[href*="/municipalities/"][href*="preview="]').first();
      await previewLinkElement.waitFor({ state: "visible", timeout: 20_000 });
      const href = await previewLinkElement.getAttribute("href");
      assert(href, "Directus municipality preview must render as a link");
      const resolvedHref = new URL(href, fixture.config.backendUrl);
      assertEqual(resolvedHref.origin, expectedOrigin, "Directus preview link must use the configured frontend host");
      assertEqual(resolvedHref.pathname, expectedPath, "Directus preview link must use the municipality slug");
      assertEqual(
        resolvedHref.searchParams.get("preview"),
        expectedToken,
        "Directus preview link must preserve the municipality preview token",
      );

      if ((await previewLinkElement.getAttribute("target")) === "_blank") {
        const popupPromise = context.waitForEvent("page", { timeout: 20_000 });
        await previewLinkElement.click();
        const previewPage = await popupPromise;
        await previewPage.waitForLoadState("domcontentloaded");
        assertEqual(
          new URL(previewPage.url()).origin,
          expectedOrigin,
          "Preview click must open the configured frontend",
        );
        await previewPage.close();
      } else {
        await Promise.all([
          page.waitForURL((url) => url.origin === expectedOrigin && url.pathname === expectedPath, { timeout: 20_000 }),
          previewLinkElement.click(),
        ]);
      }
    } finally {
      await context.close();
    }
  });

  await runner.step(
    "Register localteam: existing team signup invites a referenced member with optional notification",
    async () => {
      const { localteam } = await createExistingLocalteamFixture(
        fixture,
        existingMunicipalityName,
        existingArs,
        "not-started",
      );
      const notificationMember = await fixture.createMemberForTeam(localteam.id, "notification");

      for (const notifyMembers of [true, false]) {
        const joiningEmail = `automated-register-join-${notifyMembers}-${fixture.config.runId}@stadt-land-klima.de`;
        const firstName = notifyMembers ? "Mitteilung" : "OhneMitteilung";
        const context = await newContext(browser, {
          viewport: { width: 390, height: 900 },
          colorScheme: "dark",
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        const browserErrors = watchPageErrors(page, "Join existing localteam page");
        try {
          await mockStadtlandzahlArea(page, existingArs, existingMunicipalityName);
          const text = await openRegisterPage(page, fixture.config.frontendUrl, existingArs, existingMunicipalityName);
          assertIncludes(
            text,
            "Lokalteam aktiv – Bewertung noch nicht begonnen",
            "The page shows the current rating state",
          );
          const join = page.getByRole("button", { name: "Lokalteam beitreten", exact: true });
          await join.focus();
          await page.keyboard.press("Enter");
          const heading = page.getByRole("heading", { name: "Deine Kontaktdaten" });
          await heading.waitFor();
          assert(await heading.evaluate((el) => el === document.activeElement), "Form heading receives keyboard focus");
          assertEqual(new URL(page.url()).pathname, "/register_localteam", "Join opens the form on the same route");
          const checkbox = page.locator("#reg-notify-members");
          assert(await checkbox.isChecked(), "Team notification must default to checked");
          if (!notifyMembers) await checkbox.uncheck();
          await page.locator("#reg-firstname").fill(firstName);
          await page.locator("#reg-lastname").fill("RegisterPrivate");
          await page.locator("#reg-email").fill(joiningEmail);
          await solveMathChallenge(page);
          await solveAltcha(page);
          const submitted = page.waitForResponse(
            (response) =>
              response.url().endsWith("/api/register-municipality") && response.request().method() === "POST",
          );
          await page.getByRole("button", { name: /Lokalteam beitreten/ }).click();
          const response = await submitted;
          assert(response.ok(), `Join must succeed, got ${response.status()}`);
          const result = await response.json();
          assertEqual(result.steps.email, true, "Join mails the Directus invitation");
          assertEqual(result.steps.notify, true, "Both join paths notify the central inbox");
          assertEqual(result.membersNotified, notifyMembers, "Only opt-in delivers a team notice");
          await page.getByText("Durchstarten!").waitFor();
          assertIncludes(await visibleText(page), joiningEmail, "Confirmation identifies the invitation address");
          assert(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            "Join fits on mobile",
          );
          browserErrors.assertNoErrors();
        } finally {
          await context.close();
        }

        const user = await readUserByEmail(fixture.admin, joiningEmail);
        assert(user, "Join must create a Directus user");
        assertEqual(user.status, "invited", "Join uses the native invitation lifecycle");
        assertEqual(user.verified, false, "Joined users start unverified");
        assertEqual(user.first_name, firstName, "First name is stored on the account");
        assertEqual(user.last_name, "RegisterPrivate", "Last name is stored on the account");
        assertEqual(user.phone ?? null, null, "Phone is optional");
        assertEqual(
          roleId(user),
          fixture.roles.get("LokalteamMitglied")?.id ?? null,
          "Join grants exactly the member role",
        );
        assertEqual(
          (await readLocalteamUserJunctions(fixture.admin, user.id, localteam.id)).length,
          1,
          "The account belongs to the existing team",
        );
        const records = await fixture.admin.readItems<{ user_id: string; localteam_id: string; email?: string }>(
          "editors",
          {
            filter: { user_id: { _eq: user.id } },
          },
        );
        assertEqual(records.length, 1, "Join creates exactly one editor record");
        assertEqual(records[0]?.localteam_id, localteam.id, "The editor belongs to the existing team");
        assert(!("email" in records[0]!), "Editor must not store duplicate email data");
        if (process.env.TEST_MAILPIT_URL) {
          const invitation = await capturedMail(fixture.config.env, "Willkommen bei Stadt.Land.Klima!");
          assertIncludes(invitation.HTML, "/admin/accept-invite", "Join uses the Directus acceptance link");
          const link = invitation.HTML.match(/href=["']([^"']+\/admin\/accept-invite\?[^"']+)["']/)?.[1];
          assert(link, "Invitation link required");
          if (notifyMembers)
            await checkAgreementOnboarding(browser, fixture, user.id, joiningEmail, link.replaceAll("&amp;", "&"));
          const notification = await capturedMail(
            fixture.config.env,
            `Neuer Lokalteam-Beitritt: ${existingMunicipalityName}`,
            joiningEmail,
          );
          assertIncludes(notification.HTML, joiningEmail, "The central inbox gets a notice for each signup");
          if (notifyMembers) {
            const memberMail = await capturedMail(
              fixture.config.env,
              `Verstärkung für dein Lokalteam ${existingMunicipalityName}`,
              joiningEmail,
            );
            assertIncludes(memberMail.HTML, firstName, "Notification tells the team the new member’s first name");
            assertIncludes(memberMail.HTML, joiningEmail, "Notification gives the team the new member’s email");
            assertNotIncludes(memberMail.HTML, "RegisterPrivate", "Notification omits the last name");
          }
        }
      }

      const currentTeam = await fixture.admin.readItem<Localteam>("localteams", localteam.id);
      assertEqual(relationId(currentTeam.admin_id), null, "Joining does not replace the team admin");
    },
  );

  await runner.step(
    "Register localteam: rejects stale actions, duplicates and unauthorized Directus callers",
    async () => {
      const join = {
        mode: "join",
        ars: existingArs,
        municipalityName: existingMunicipalityName,
        firstName: "Duplicate",
        lastName: "Registration",
        email: fixture.localteamMember.email.toUpperCase(),
      };
      const register = (body: object) => fixture.admin.request("POST", "/localteam-registration", { body });
      await rejects(register(join), /409/);
      await rejects(register({ ...join, mode: "create" }), /409/);
      await rejects(register({ ...join, ars: staleSlugArs, municipalityName: staleSlugMunicipalityName }), /409/);
      await rejects(register({ ...join, role: "admin" }), /400/);
      const response = await fetch(new URL("/localteam-registration", fixture.config.backendUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(join),
      });
      assertEqual(response.status, 403, "The private CMS endpoint refuses anonymous registration");
      await rejects(fixture.localteamMember.client.request("POST", "/localteam-registration", { body: join }), /403/);
    },
  );

  await runner.step("Register localteam: concurrent founding creates one municipality and one admin", async () => {
    const ars = validTestArs(fixture.config.runId, 85);
    const name = `Automated Register Concurrent ${fixture.config.runId}`;
    const emails = ["first", "second"].map(
      (label) => `automated-register-${label}-${fixture.config.runId}@stadt-land-klima.de`,
    );
    const submissions = await Promise.allSettled(
      emails.map((email) =>
        fixture.admin.request("POST", "/localteam-registration", {
          body: { mode: "create", ars, municipalityName: name, firstName: "Test", lastName: "Founder", email },
        }),
      ),
    );
    assertEqual(
      submissions.filter((result) => result.status === "fulfilled").length,
      1,
      "Exactly one founding request succeeds",
    );
    assert(
      submissions.some((result) => result.status === "rejected" && String(result.reason).includes("409")),
      "The other request must refresh its action",
    );
    const persisted = await fixture.admin.readItems<Municipality>("municipalities", {
      filter: { ars: { _eq: ars } },
    });
    assertEqual(persisted.length, 1, "Founding creates only one municipality");
    const municipality = persisted[0];
    assert(municipality, "The winning request creates the municipality");
    assert(municipality.localteam_id, "The municipality references the new team");
    const teams = await fixture.admin.readItems<Localteam>("localteams", {
      filter: { municipality_name: { _eq: name } },
    });
    assertEqual(teams.length, 1, "Founding creates only one localteam");
    const users = await Promise.all(emails.map((email) => readUserByEmail(fixture.admin, email)));
    assertEqual(users.filter(Boolean).length, 1, "Only the winning request creates a user");
  });

  await runner.step("Register localteam: started current rating is shown as in progress", async () => {
    const { localteam, municipality } = await createExistingLocalteamFixture(
      fixture,
      inProgressMunicipalityName,
      inProgressArs,
      "in-progress",
    );
    const score = await waitFor(
      "current backend score for in-progress register_localteam scenario",
      async () => readCurrentBackendScore(fixture.admin, municipality.id) ?? false,
      { timeoutMs: 30_000 },
    );
    // The initializer can overwrite a synthetic percentage after the score is created.
    // Assess one measure and wait for the real unpublished progress instead.
    await withCurrentRatings(fixture, localteam.id, score, async (ratings) => {
      await fixture.admin.updateItem("ratings_measures", ratings[0]!.id, {
        applicable: true,
        rating: "1",
        status: "published",
      });
      await waitFor("unpublished score reflects the first assessment", async () => {
        const row = await fixture.admin.readItem<MunicipalityScore>("municipality_scores", score.id);
        return !row.published && Number(row.percentage_rated) > 0 && Number(row.percentage_rated) < 100;
      });

      const context = await newContext(browser);
      const page = await context.newPage();
      try {
        await mockStadtlandzahlArea(page, inProgressArs, inProgressMunicipalityName);
        const text = await openRegisterPage(
          page,
          fixture.config.frontendUrl,
          inProgressArs,
          inProgressMunicipalityName,
        );
        assertIncludes(
          text,
          "Lokalteam aktiv - Bewertung läuft",
          "A started unpublished current rating must be in progress",
        );
        assertNotIncludes(text, "Bewertung abgeschlossen", "An unpublished current rating must not be complete");
        assertNotIncludes(
          text,
          "Bewertung noch nicht begonnen",
          "A started rating must not show the not-started state",
        );
      } finally {
        await context.close();
      }
    });
  });

  await runner.step(
    "Register localteam: published current rating with missing measures remains in progress",
    async () => {
      const { localteam, municipality } = await createExistingLocalteamFixture(
        fixture,
        publishedMunicipalityName,
        publishedArs,
        "published",
      );
      const score = await waitFor(
        "current backend score for published register_localteam scenario",
        async () => readCurrentBackendScore(fixture.admin, municipality.id) ?? false,
        { timeoutMs: 30_000 },
      );
      await withCurrentRatings(fixture, localteam.id, score, async (ratings) => {
        const progressMember = await fixture.createMemberForTeam(localteam.id, "progress");
        const actor = await fixture.admin.request<{ verified: boolean }>("GET", `/users/${progressMember.id}`, {
          query: { fields: "verified" },
        });
        await fixture.admin.updateUser(progressMember.id, { verified: true });
        try {
          await fixture.admin.request("PATCH", "/items/ratings_measures", {
            body: { keys: ratings.map((row) => row.id), data: { applicable: true, rating: "1", status: "published" } },
          });
          // Publish through the real verified-actor/full-assessment gate, then
          // model subsequent assessment loss without bypassing that boundary.
          await progressMember.client.updateItem<MunicipalityScore>("municipality_scores", score.id, {
            published: true,
          });
          await fixture.admin.updateItem("ratings_measures", ratings[0]!.id, { rating: null });
        } finally {
          await fixture.admin.updateUser(progressMember.id, { verified: actor.verified });
        }
        await waitFor("published score retains partial progress after an assessment is cleared", async () => {
          const row = await fixture.admin.readItem<MunicipalityScore>("municipality_scores", score.id);
          return row.published === true && Number(row.percentage_rated) > 0 && Number(row.percentage_rated) < 100;
        });

        const context = await newContext(browser);
        const page = await context.newPage();
        try {
          await mockStadtlandzahlArea(page, publishedArs, publishedMunicipalityName);
          const text = await openRegisterPage(
            page,
            fixture.config.frontendUrl,
            publishedArs,
            publishedMunicipalityName,
          );
          assertIncludes(
            text,
            "Lokalteam aktiv - Bewertung läuft",
            "A published current rating with missing measures must remain in progress",
          );
          assertNotIncludes(
            text,
            "Bewertung abgeschlossen",
            "An incomplete current rating must not be marked complete",
          );
          assertNotIncludes(
            text,
            "Bewertung noch nicht begonnen",
            "A published current rating must not be not-started",
          );
        } finally {
          await context.close();
        }
      });
    },
  );

  await runner.step("Register localteam: lookup failures never show the wrong action", async () => {
    const context = await newContext(browser, { viewport: { width: 390, height: 900 }, colorScheme: "light" });
    try {
      const page = await context.newPage();
      await mockStadtlandzahlArea(page, existingArs, existingMunicipalityName);
      let lookupAvailable = false;
      await page.route(
        (url) => url.pathname === "/api/register-check",
        (route) => {
          if (!lookupAvailable) return route.fulfill({ status: 503, json: { statusCode: 503 } });
          return route.continue();
        },
      );
      const url = new URL("/register_localteam", fixture.config.frontendUrl);
      url.searchParams.set("ars", existingArs);
      url.searchParams.set("name", existingMunicipalityName);
      url.searchParams.set("mode", "join");
      await visitPage(page, url.href, { waitUntil: "domcontentloaded" });
      await page.getByRole("alert").filter({ hasText: "Der Lokalteam-Status konnte nicht geprüft werden" }).waitFor();
      assertEqual(
        await page.getByRole("button", { name: "Lokalteam gründen" }).count(),
        0,
        "A lookup outage cannot enable founding",
      );
      assertEqual(await page.locator("#reg-firstname").count(), 0, "Join links must wait for a confirmed team");
      lookupAvailable = true;
      await page.getByRole("button", { name: "Erneut versuchen" }).click();
      await page.getByRole("button", { name: "Lokalteam beitreten" }).waitFor();
      await page.locator("#reg-notify-members").waitFor();
    } finally {
      await context.close();
    }
  });

  await runner.step("Register localteam: stale slug cannot impersonate an existing team", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await mockStadtlandzahlArea(page, staleSlugArs, staleSlugMunicipalityName);
      const text = await openRegisterPage(
        page,
        fixture.config.frontendUrl,
        staleSlugArs,
        staleSlugMunicipalityName,
        "berlin",
      );
      assertIncludes(text, "Lokalteam gründen", "A stale URL slug without a matching team must offer to found a team");
      assertNotIncludes(text, "Lokalteam aktiv", "A stale URL slug must not create an existing-team state");
      assertNotIncludes(text, "Bewertung abgeschlossen", "A stale URL slug must not create a completed state");
    } finally {
      await context.close();
    }
  });

  runner.addManualCheck(
    "register_localteam_flow",
    `Verify a welcome/activation email to ${newUserEmail} for the newly registered localteam ${newLocalteamName}.`,
  );

  assert(newUserId, "Register new localteam scenario did not create a user id");
  assert(newLocalteamId, "Register new localteam scenario did not create a localteam id");
}
