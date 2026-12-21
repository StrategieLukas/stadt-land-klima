import { assertStructuredRatings } from "./structuredRatings.js";
import { assertRatingDocuments } from "./ratingDocuments.js";
import { rejects } from "node:assert/strict";
import { reloadPage, visitPage } from "../lib/browserPacing.js";
import type { Browser, BrowserContextOptions, Page } from "playwright";
import { assert, assertEqual, assertIncludes, assertNear, assertNotIncludes } from "../lib/assert.js";
import { gotoDirectusContent, loginDirectus, newContext, visibleText, waitForHydration } from "../lib/browser.js";
import type { JsonRecord } from "../lib/directus.js";
import type { TestFixture } from "../lib/fixture.js";
import { PNG_1X1 } from "../lib/images.js";
import type { TestRunner } from "../lib/runner.js";
import { waitFor } from "../lib/wait.js";
import { assertWahlcheckEmbed } from "../wahlcheckEmbed.js";

interface CatalogVersion {
  id: string;
  name?: string | null;
  isCurrentFrontend?: boolean | null;
  isCurrentBackend?: boolean | null;
}

interface Score {
  id: string;
  catalog_version: string | CatalogVersion | null;
  municipality: string;
  published: boolean | null;
  score_total: string | number | null;
  percentage_rated: string | number | null;
}

interface Rating {
  id: string;
  choices?: string | null;
  measure_id?:
    | {
        id: string;
        measure_id?: string | null;
        name?: string | null;
        sector?: string | null;
        catalog_version?: CatalogVersion | string | null;
      }
    | string
    | null;
}

interface Election {
  id: string;
  descriptor: string;
  custom_logo?: string | null;
  already_generated_questions?: boolean | null;
  already_sent_mails?: boolean | null;
  already_sent_reminder_mails?: boolean | null;
  already_sent_thank_you_mails?: boolean | null;
  review_requested?: boolean | null;
  is_approved?: boolean | null;
  is_party_election?: boolean | null;
  is_public?: boolean | null;
  has_been_public?: boolean;
  wahlcheck_completion_count?: number | null;
}

interface Question {
  id: string;
  title: string;
  thesis: string;
  sector?: string | null;
  status?: string | null;
}

interface Candidate {
  id: string;
  name: string;
  salutation?: "frau" | "herr" | "neutral" | null;
  email: string;
  party?: string | null;
  access_token?: string | null;
  has_answered?: boolean | null;
}

interface Answer {
  id: string;
  candidate: string;
  question: string;
  response: number;
  explanation?: string | null;
}

const DETAIL_SECTORS = ["energy", "transport", "agriculture", "industry", "buildings", "management"] as const;

const DETAIL_SECTOR_LABELS: Record<(typeof DETAIL_SECTORS)[number], string> = {
  energy: "Energie",
  transport: "Verkehr",
  agriculture: "Landwirtschaft, Natur & Ernährung",
  industry: "Industrie, Wirtschaft & Konsum",
  buildings: "Gebäude & Wärme",
  management: "Klimaschutzmanagement & Verwaltung",
};

const DETAIL_ERROR_PATTERNS = [
  /Es ist ein Fehler/i,
  /Fehler beim Laden/i,
  /Loading error/i,
  /Server error/i,
  /PDF generation failed/i,
  /No scores found/i,
  /access denied/i,
];

function numeric(value: string | number | null | undefined): number {
  return typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
}

function relativeLuminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = (color.match(/[\d.]+/g) ?? [])
    .slice(0, 3)
    .map(Number)
    .map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function colorContrastRatio(foregroundColor: string, backgroundColor: string): number {
  const foreground = relativeLuminance(foregroundColor);
  const background = relativeLuminance(backgroundColor);
  return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
}

function catalog(value: Score["catalog_version"]): CatalogVersion | null {
  return typeof value === "object" && value !== null ? value : null;
}

function catalogName(score: Score): string {
  return catalog(score.catalog_version)?.name ?? String(score.catalog_version ?? "");
}

function isCurrentFrontendScore(score: Score): boolean {
  return catalog(score.catalog_version)?.isCurrentFrontend === true;
}

function relationCatalogId(rating: Rating): string | null {
  const measure = rating.measure_id;
  if (!measure || typeof measure !== "object") return null;
  const version = measure.catalog_version;
  if (!version) return null;
  return typeof version === "object" ? version.id : version;
}

function relationSector(rating: Rating): string | null {
  const measure = rating.measure_id;
  return measure && typeof measure === "object" ? (measure.sector ?? null) : null;
}

function futureDate(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return date.toISOString().slice(0, 10);
}

async function currentScore(fixture: TestFixture): Promise<Score> {
  const scores = (await fixture.getScores()) as Score[];
  const score = scores.find(isCurrentFrontendScore) ?? scores[0];
  assert(score, "No municipality score exists for fixture municipality");
  return score;
}

async function waitForCurrentScore(
  fixture: TestFixture,
  predicate: (score: Score) => boolean,
  label: string,
): Promise<Score> {
  return waitFor(
    label,
    async () => {
      const score = await currentScore(fixture);
      return predicate(score) ? score : false;
    },
    { timeoutMs: 60_000, intervalMs: 1_500 },
  );
}

async function openFrontendPage(page: Page, url: string): Promise<string> {
  await visitPage(page, url, { waitUntil: "domcontentloaded" });
  await waitForHydration(page);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  return visibleText(page);
}

async function assertWahlcheckLogoLayout(page: Page, step: string, expectedCustomLogoId?: string): Promise<void> {
  const logos = page.getByAltText("Klimawahlcheck", { exact: true });
  assertEqual(await logos.count(), 1, `${step} must render the election image only once`);
  const logo = logos.first();
  await logo.waitFor({ state: "visible", timeout: 20_000 });
  const dimensions = await logo.evaluate((element) => {
    const image = element as HTMLImageElement;
    const bounds = image.getBoundingClientRect();
    return {
      height: bounds.height,
      naturalHeight: image.naturalHeight,
      naturalWidth: image.naturalWidth,
      source: image.currentSrc || image.src,
      width: bounds.width,
    };
  });
  assert(dimensions.naturalHeight > 0 && dimensions.naturalWidth > 0, `${step} logo must be loaded`);
  assertNear(
    dimensions.width / dimensions.height,
    dimensions.naturalWidth / dimensions.naturalHeight,
    0.02,
    `${step} logo must preserve its intrinsic aspect ratio`,
  );

  if (expectedCustomLogoId) {
    assertIncludes(
      dimensions.source,
      `/assets/${expectedCustomLogoId}`,
      `${step} must render the uploaded election image`,
    );
    return;
  }

  assert(dimensions.width >= 480, `${step} fallback logo must use the available desktop width`);
  const svgMarkup = await logo.evaluate(async (element) => {
    const image = element as HTMLImageElement;
    const response = await fetch(image.currentSrc || image.src);
    return response.text();
  });
  assert(!/<(?:text|tspan)\b/i.test(svgMarkup), `${step} logo must not depend on externally loaded fonts`);
}

function watchPageErrors(page: Page, label: string): () => void {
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

  return () => {
    assert(errors.length === 0, `${label} must not emit browser errors:\n${errors.join("\n")}`);
  };
}

function assertNoVisibleErrorMessages(text: string, label: string): void {
  const match = DETAIL_ERROR_PATTERNS.find((pattern) => pattern.test(text));
  assert(!match, `${label} must not show an error message matching ${String(match)}`);
}

async function visibleElementTexts(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
      })
      .map((element) => String((element as HTMLElement).innerText ?? "")),
  );
}

async function assertPdfButtonGeneratesValidPdf(
  page: Page,
  fixture: TestFixture,
  label: string,
  catalogVersion: string,
): Promise<void> {
  assert(fixture.municipality.slug, "Fixture municipality must have a slug before PDF generation");
  const responsePromise = page.context().waitForEvent("response", {
    predicate: (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === `/api/pdf/municipality/${fixture.municipality.slug}`,
    timeout: 90_000,
  });

  const pdfButton = page.getByRole("button", { name: /^PDF$/ }).filter({ visible: true }).first();
  await pdfButton.waitFor({ state: "visible", timeout: 20_000 });
  const sectors = page
    .getByTestId("municipality-assessment-summary")
    .filter({ visible: true })
    .getByRole("checkbox", { name: "Sektorseiten im PDF ergänzen" });
  assertEqual(await sectors.isChecked(), false, "Sector pages are optional");
  const [toggle, button] = await Promise.all([sectors.boundingBox(), pdfButton.boundingBox()]);
  assert(
    toggle &&
      button &&
      Math.abs(toggle.y + toggle.height / 2 - button.y - button.height / 2) < 3 &&
      toggle.x >= button.x + button.width &&
      toggle.x - button.x - button.width <= 20,
    "Sector checkbox sits directly beside the PDF button",
  );
  const includeSectors = (page.viewportSize()?.width ?? 0) < 640;
  if (includeSectors) {
    await sectors.focus();
    await sectors.press("Space");
    assert(await sectors.isChecked(), "The sector option must be keyboard accessible");
  }
  const viewerPromise = page.context().waitForEvent("page");
  await pdfButton.click();
  const viewer = await viewerPromise;

  const response = await responsePromise;
  const options = new URL(response.url()).searchParams;
  assertEqual(options.size, 2, "Only public report options belong in a PDF URL");
  assertEqual(options.get("includeSectors"), String(includeSectors), "PDF form must submit the selected variant");
  assertEqual(options.get("catalogVersion"), catalogVersion, "Export uses the selected catalogue");
  const disposition = response.headers()["content-disposition"] ?? "";
  assert(
    disposition.startsWith('inline; filename="StadtLandKlima-Bewertung_'),
    `${label} PDF must open inline with a descriptive filename`,
  );
  assert(disposition.includes("_vom-"), `${label} PDF must include the assessment date`);
  const contentType = response.headers()["content-type"] ?? "";
  const advertisedLength = Number.parseInt(response.headers()["content-length"] ?? "0", 10);
  assert(response.ok(), `${label} PDF response must be successful. Got HTTP ${response.status()}.`);
  assert(
    contentType.toLowerCase().includes("application/pdf"),
    `${label} PDF response must be application/pdf. Got "${contentType}".`,
  );
  assert(
    advertisedLength > 1_000,
    `${label} PDF button response must advertise a non-empty PDF. Got ${advertisedLength} byte(s).`,
  );

  assert(
    response.request().isNavigationRequest(),
    `${label} PDF must use native document navigation so the browser retains its filename`,
  );
  await viewer.close();

  // A copied URL must return a PDF without the original form body.
  const pdfResponse = await page.request.get(response.url());
  const body = await pdfResponse.body();
  const apiContentType = pdfResponse.headers()["content-type"] ?? "";
  assert(
    pdfResponse.ok(),
    `${label} PDF byte validation request must be successful. Got HTTP ${pdfResponse.status()}.`,
  );
  assert(
    apiContentType.toLowerCase().includes("application/pdf"),
    `${label} PDF byte validation response must be application/pdf. Got "${apiContentType}".`,
  );
  assert(body.length > 1_000, `${label} PDF must not be empty. Got ${body.length} byte(s).`);
  assertEqual(body.subarray(0, 4).toString("ascii"), "%PDF", `${label} PDF must start with a PDF header`);
}

async function assertMunicipalityDetailPageFeatures(
  browser: Browser,
  fixture: TestFixture,
  versionName: string,
  label: string,
  contextOptions: BrowserContextOptions,
): Promise<void> {
  assert(fixture.municipality.slug, "Fixture municipality must have a slug before opening detail page");
  const context = await newContext(browser, contextOptions);
  const page = await context.newPage();
  const assertNoBrowserErrors = watchPageErrors(page, label);

  try {
    const text = await openFrontendPage(
      page,
      `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${encodeURIComponent(versionName)}`,
    );
    assertIncludes(text, fixture.municipalityName, `${label} detail page must show the municipality`);
    assertIncludes(text, "PDF", `${label} detail page must show the PDF button`);
    assertNoVisibleErrorMessages(text, label);

    for (const sector of DETAIL_SECTORS) {
      const sectorCardTexts = await visibleElementTexts(page, `[name="sector-${sector}"]`);
      assert(sectorCardTexts.length >= 1, `${label} detail page must show the ${sector} sector card`);
      assert(
        sectorCardTexts.some((sectorText) => sectorText.includes(DETAIL_SECTOR_LABELS[sector])),
        `${label} detail page must show the ${DETAIL_SECTOR_LABELS[sector]} sector heading`,
      );
    }

    await assertPdfButtonGeneratesValidPdf(page, fixture, label, versionName);
    await page.waitForTimeout(500);
    assertNoVisibleErrorMessages(await visibleText(page), label);
    assertNoBrowserErrors();
  } finally {
    await context.close();
  }
}

async function assertRankingVisibility(
  browser: Browser,
  fixture: TestFixture,
  versionName: string,
  shouldContainMunicipality: boolean,
): Promise<void> {
  const context = await newContext(browser);
  const page = await context.newPage();
  try {
    const text = await openFrontendPage(
      page,
      `${fixture.config.frontendUrl}/municipalities?v=${encodeURIComponent(versionName)}`,
    );
    if (shouldContainMunicipality) {
      assertIncludes(text, fixture.municipalityName, `Ranking ${versionName} must show the published municipality`);
    } else {
      assertNotIncludes(
        text,
        fixture.municipalityName,
        `Ranking ${versionName} must not show the unpublished municipality`,
      );
    }
  } finally {
    await context.close();
  }
}

async function clickScoreCheckbox(page: Page, catalogLabel: string): Promise<void> {
  const publisher = page.locator(".municipality-scores-publisher");
  await publisher.waitFor({ state: "visible", timeout: 25_000 });
  const row = publisher.locator(".scores-row").filter({ hasText: catalogLabel }).first();
  await row.waitFor({ state: "visible", timeout: 25_000 });
  const checkbox = row.locator('input[type="checkbox"]').first();
  await checkbox.waitFor({ state: "attached", timeout: 10_000 });
  await checkbox.click({ force: true });
}

async function clickDirectusAction(page: Page, label: string): Promise<void> {
  const exactLabels = page.getByText(label, { exact: true });
  const exactLabelCount = await exactLabels.count();
  if (exactLabelCount > 0) {
    await exactLabels.nth(exactLabelCount - 1).click({ force: true });
    return;
  }

  const exactButtons = page.getByRole("button", { name: label, exact: true });
  const exactButtonCount = await exactButtons.count();
  if (exactButtonCount > 0) {
    await exactButtons.nth(exactButtonCount - 1).click({ force: true });
    return;
  }

  const buttons = page.locator("button").filter({ hasText: label });
  const buttonCount = await buttons.count();
  if (buttonCount > 0) {
    await buttons.nth(buttonCount - 1).click({ force: true });
    return;
  }

  await page.getByText(label).last().click({ force: true });
}

async function renderedControlValues(page: Page): Promise<string[]> {
  return page
    .locator("input, textarea")
    .evaluateAll((elements) => elements.map((element) => String((element as any).value ?? "")));
}

async function readElection(fixture: TestFixture, electionId: string): Promise<Election> {
  return fixture.admin.readItem<Election>("elections", electionId, [
    "id",
    "descriptor",
    "already_generated_questions",
    "already_sent_mails",
    "already_sent_reminder_mails",
    "already_sent_thank_you_mails",
    "review_requested",
    "is_approved",
    "is_public",
    "has_been_public",
    "wahlcheck_completion_count",
  ]);
}

async function readQuestions(fixture: TestFixture, electionId: string): Promise<Question[]> {
  return fixture.admin.readItems<Question>("questions", {
    filter: { election: { _eq: electionId } },
    fields: ["id", "title", "thesis", "sector", "status"],
    sort: ["date_created"],
    limit: -1,
  });
}

async function readCandidates(fixture: TestFixture, electionId: string): Promise<Candidate[]> {
  return fixture.admin.readItems<Candidate>("candidate", {
    filter: { election: { _eq: electionId } },
    fields: ["id", "name", "salutation", "email", "party", "access_token", "has_answered"],
    limit: -1,
  });
}

async function readAnswersForCandidate(fixture: TestFixture, candidateId: string): Promise<Answer[]> {
  return fixture.admin.readItems<Answer>("answers", {
    filter: { candidate: { _eq: candidateId } },
    fields: ["id", "candidate", "question", "response", "explanation"],
    limit: -1,
  });
}

async function submitCandidateAnswers(
  browser: Browser,
  fixture: TestFixture,
  candidate: Candidate,
  questions: Question[],
  responseValue: number,
): Promise<void> {
  assert(candidate.access_token, `Candidate ${candidate.name} is missing an access token`);
  const context = await newContext(browser);
  const page = await context.newPage();
  let submitAlert: string | null = null;
  try {
    page.on("dialog", (dialog) => {
      submitAlert = dialog.message();
      dialog.accept().catch(() => undefined);
    });
    const candidateUrl = `${fixture.config.frontendUrl}/elections/thesen/${candidate.access_token}`;
    const serverResponse = await context.request.get(candidateUrl);
    assertEqual(serverResponse.status(), 200, "Candidate page must render its private loading shell");
    const candidateHeaders = serverResponse.headers();
    assertIncludes(candidateHeaders["cache-control"] ?? "", "private", "Candidate HTML must be private");
    assertIncludes(candidateHeaders["cache-control"] ?? "", "no-store", "Candidate HTML must not be cached");
    assertEqual(candidateHeaders["referrer-policy"], "no-referrer", "Candidate token must not leak through referrers");
    assertNotIncludes(
      await serverResponse.text(),
      candidate.name,
      "Candidate records must not enter the SSR/Nuxt payload",
    );
    await openFrontendPage(page, candidateUrl);
    await page.getByText(candidate.name).waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(
      new URL(page.url()).pathname,
      "/elections/thesen",
      "Candidate bearer must be removed from the address bar",
    );
    const cookies = await context.cookies();
    const cookie = cookies.find((item) => item.name === "slk-candidate");
    assert(cookie?.httpOnly && cookie.sameSite === "Strict", "Candidate session must use an HttpOnly SameSite cookie");
    const blocked = await context.request.post(`${fixture.config.frontendUrl}/api/candidate/session/answers`, {
      headers: { "x-slk-candidate": "1" },
      data: { answers: [{ question: questions[0]!.id, response: responseValue }] },
    });
    assertEqual(blocked.status(), 403, "A cookie without CSRF cannot authorize answers");
    await reloadPage(page, { waitUntil: "domcontentloaded" });
    await page.getByText(candidate.name).waitFor({ state: "visible", timeout: 30000 });

    for (const question of questions) {
      const radio = page.locator(`input[name="question-${question.id}"][value="${responseValue}"]`);
      await radio.check({ force: true });
      await page
        .locator(`#explanation-${question.id}`)
        .fill(`Automated explanation ${fixture.config.runId} for ${candidate.name}`);
    }

    await page.locator("button.btn-primary").last().click();
    await page
      .getByText(/Vielen Dank|erfolgreich übermittelt|Thank you|successfully submitted|Grazie/i)
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });
    assert(!submitAlert, `Candidate answer form raised an alert: ${submitAlert}`);
  } finally {
    await context.close();
  }
}

async function completePublicWahlcheck(
  browser: Browser,
  fixture: TestFixture,
  electionId: string,
  questions: Question[],
  candidateNames: string[],
  expectedCandidateAnswerCount: number,
  customLogoId: string,
  missingAnswerExpectation?: {
    candidateName: string;
    questionTitle: string;
  },
  nonRespondingCandidateName?: string,
  scoreExpectation?: {
    candidateName: string;
    percentage: number;
  },
  missingReasoningExpectation?: {
    candidateName: string;
    questionTitle: string;
  },
): Promise<void> {
  const context = await newContext(browser);
  const page = await context.newPage();
  try {
    await openFrontendPage(page, `${fixture.config.frontendUrl}/elections/wahlcheck/${fixture.municipality.slug}`);
    await page.getByText("Klimawahlcheck").first().waitFor({ state: "visible", timeout: 30_000 });
    await assertWahlcheckLogoLayout(page, "Question step", customLogoId);

    // Nuxt can hydrate the server-rendered election without a second browser request.
    const wahlcheckDataResponse = await context.request.get(
      `${fixture.config.frontendUrl}/api/public/wahlcheck/${fixture.municipality.slug}`,
    );
    assert(
      wahlcheckDataResponse.ok(),
      `Wahlcheck data request must succeed. Got HTTP ${wahlcheckDataResponse.status()}.`,
    );
    const wahlcheckDataPayload = await wahlcheckDataResponse.json();
    const allAnswers = wahlcheckDataPayload.candidates?.flatMap((c: { answers: unknown[] }) => c.answers) || [];
    assert(Array.isArray(allAnswers), "Wahlcheck data response must contain candidate answers");
    assertEqual(
      allAnswers.length,
      expectedCandidateAnswerCount,
      "Public Wahlcheck must load every candidate answer, including datasets above the Directus page limit",
    );

    // Batch-created questions can share a timestamp; the public DTO defines the displayed order.
    const displayedQuestions = wahlcheckDataPayload.questions as Question[];
    const expectedQuestionIds = new Set(questions.map((question) => question.id));
    assert(Array.isArray(displayedQuestions), "Public Wahlcheck must return its displayed question list");
    assertEqual(displayedQuestions.length, questions.length, "Every expected question must be displayed");
    assertEqual(
      new Set(displayedQuestions.map((question) => question.id)).size,
      questions.length,
      "Displayed questions must not repeat",
    );
    assert(
      displayedQuestions.every((question) => expectedQuestionIds.has(question.id)),
      "Displayed question identities must match this election",
    );
    for (const question of displayedQuestions) {
      const radio = page.locator(`input[name="question-${question.id}"]`).first();
      await radio.waitFor({ state: "visible", timeout: 30_000 });
      if (question === displayedQuestions[1]) {
        await reloadPage(page, { waitUntil: "domcontentloaded" });
        await radio.waitFor({ state: "visible" });
      }
      await radio.click();
    }

    const weightCheckbox = page.locator('input[type="checkbox"].checkbox-primary').first();
    await weightCheckbox.waitFor({ state: "visible", timeout: 30_000 });
    await assertWahlcheckLogoLayout(page, "Summary step", customLogoId);
    await weightCheckbox.check();
    await reloadPage(page, { waitUntil: "domcontentloaded" });
    await weightCheckbox.waitFor();
    assert(await weightCheckbox.isChecked(), "Reload restores the summary and weighting");
    await page.getByTestId("wahlcheck-summary-next").click();

    for (const name of candidateNames) {
      await page.getByText(name).first().waitFor({ state: "visible", timeout: 30_000 });
    }
    await assertWahlcheckLogoLayout(page, "Results step", customLogoId);
    await reloadPage(page, { waitUntil: "domcontentloaded" });
    await page.getByTestId("wahlcheck-results-overview").waitFor();
    assert(!page.url().includes("share="), "Restoring results keeps answers out of the URL");
    assertEqual(
      await page.getByTestId("wahlcheck-results-overview").count(),
      1,
      "The match overview and detail tables must render as one unified section",
    );
    assertEqual(
      await page.getByTestId("wahlcheck-progress-match-list").count(),
      1,
      "The ranked candidates must not be repeated in a second list",
    );
    assertEqual(
      await page.getByTestId("progress-scale-maximum").count(),
      0,
      "Wahlcheck result progress bars must not render a redundant maximum label",
    );
    const progressPartyBadge = page.getByTestId("wahlcheck-progress-party-badge").first();
    await progressPartyBadge.waitFor({ state: "visible", timeout: 30_000 });
    const desktopProgressBadgeDimensions = await progressPartyBadge.evaluate((element) => {
      const style = window.getComputedStyle(element);
      return {
        fontSize: Number.parseFloat(style.fontSize),
        height: element.getBoundingClientRect().height,
        paddingLeft: Number.parseFloat(style.paddingLeft),
      };
    });
    assert(
      desktopProgressBadgeDimensions.fontSize >= 16 &&
        desktopProgressBadgeDimensions.height >= 32 &&
        desktopProgressBadgeDimensions.paddingLeft >= 16,
      `Desktop progress-bar party badges must remain clearly readable. Got ${JSON.stringify(desktopProgressBadgeDimensions)}.`,
    );
    const firstResultToggle = page.getByTestId("wahlcheck-result-toggle").first();
    assertEqual(
      await firstResultToggle.getAttribute("aria-expanded"),
      "false",
      "Match details must initially be collapsed",
    );
    await firstResultToggle.locator(".slk-progress-label").click();
    await page.getByTestId("wahlcheck-match-details").waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(
      await firstResultToggle.getAttribute("aria-expanded"),
      "true",
      "Clicking the progress-bar row must expand its detail table",
    );
    await firstResultToggle.click();
    assertEqual(
      await page.getByTestId("wahlcheck-match-details").count(),
      0,
      "Clicking an expanded progress-bar row must collapse its detail table",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await progressPartyBadge.waitFor({ state: "visible", timeout: 30_000 });
    const mobileProgressLayout = await progressPartyBadge.evaluate((element) => {
      const badgeStyle = window.getComputedStyle(element);
      const row = element.closest('[data-testid="wahlcheck-progress-match-row"]');
      const rowStyle = row ? window.getComputedStyle(row) : null;
      const rows = row?.parentElement
        ? Array.from(row.parentElement.querySelectorAll<HTMLElement>('[data-testid="wahlcheck-progress-match-row"]'))
        : [];
      const rowGap = rows.length > 1 ? rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom : 0;
      return {
        badgeFontSize: Number.parseFloat(badgeStyle.fontSize),
        badgeHeight: element.getBoundingClientRect().height,
        rowPaddingBottom: Number.parseFloat(rowStyle?.paddingBottom ?? ""),
        rowGap,
      };
    });
    assert(
      mobileProgressLayout.badgeFontSize >= 14 && mobileProgressLayout.badgeHeight >= 28,
      `Mobile progress-bar party badges must remain clearly readable. Got ${JSON.stringify(mobileProgressLayout)}.`,
    );
    assert(
      mobileProgressLayout.rowPaddingBottom <= 8 && mobileProgressLayout.rowGap <= 8.5,
      `Mobile progress-bar matches must use compact row spacing. Got ${JSON.stringify(mobileProgressLayout)}.`,
    );
    await page.setViewportSize({ width: 1440, height: 1000 });

    if (scoreExpectation) {
      const candidateLabel = page.getByText(scoreExpectation.candidateName, { exact: true }).first();
      const overviewRow = candidateLabel.locator("xpath=../../..");
      const displayedScore = Number(await overviewRow.locator(".slk-progress-label").innerText());
      assertEqual(
        displayedScore,
        scoreExpectation.percentage,
        `${scoreExpectation.candidateName} match must use all fetched candidate answers`,
      );
    }

    if (nonRespondingCandidateName) {
      await page.getByText(nonRespondingCandidateName, { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
      const noResponseBanner = page.getByText("Nicht geantwortet:", { exact: true }).locator("..");
      await page.evaluate(() => {
        document.documentElement.classList.add("dark");
        document.documentElement.dataset.theme = "staedteChallengeDark";
      });
      const bannerColors = await noResponseBanner.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return {
          background: style.backgroundColor,
          foreground: style.color,
        };
      });
      const contrastRatio = colorContrastRatio(bannerColors.foreground, bannerColors.background);
      assert(
        contrastRatio >= 4.5,
        `The non-responder banner must remain readable in dark mode. Got contrast ratio ${contrastRatio.toFixed(2)}.`,
      );
    }

    if (missingAnswerExpectation) {
      const resultCard = page
        .getByTestId("wahlcheck-progress-match-row")
        .filter({ hasText: missingAnswerExpectation.candidateName })
        .first();
      await resultCard.getByTestId("wahlcheck-result-toggle").click();

      for (const question of questions) {
        await resultCard
          .getByText(question.title, { exact: true })
          .last()
          .waitFor({ state: "visible", timeout: 30_000 });
      }

      const missingAnswerTitle = resultCard.getByText(missingAnswerExpectation.questionTitle, { exact: true }).last();
      const missingAnswerRow = missingAnswerTitle.locator("xpath=../..");
      assert(
        (await missingAnswerRow.locator(".bg-solid-gray-20").count()) > 0,
        "A missing candidate answer must render a neutral placeholder",
      );
      assertEqual(
        await missingAnswerRow.locator("button").count(),
        0,
        "A missing candidate answer must not render a reasoning indicator",
      );
    }

    if (missingReasoningExpectation) {
      const resultCard = page
        .getByTestId("wahlcheck-progress-match-row")
        .filter({ hasText: missingReasoningExpectation.candidateName })
        .first();
      await resultCard.getByTestId("wahlcheck-result-toggle").click();

      const missingReasoningTitle = resultCard
        .getByText(missingReasoningExpectation.questionTitle, { exact: true })
        .last();
      const missingReasoningRow = missingReasoningTitle.locator("xpath=../..");
      const missingReasoningMessage = "Es wurde zu dieser These keine Begründung eingereicht.";
      const missingReasoningButton = missingReasoningRow.getByRole("button", {
        name: missingReasoningMessage,
      });
      await missingReasoningButton.waitFor({ state: "visible", timeout: 30_000 });
      assertIncludes(
        (await missingReasoningButton.getAttribute("class")) ?? "",
        "text-red",
        "An answer without reasoning must render a red information indicator",
      );
      await missingReasoningButton.click();

      const reasoningDialog = page.locator("dialog[open]");
      await reasoningDialog
        .getByText(missingReasoningMessage, { exact: true })
        .waitFor({ state: "visible", timeout: 30_000 });
      const missingReasoningLayout = await reasoningDialog.evaluate((dialog) => {
        const modalBox = dialog.querySelector(".modal-box");
        const message = modalBox?.querySelector("p");
        return {
          boxWidth: modalBox?.getBoundingClientRect().width ?? 0,
          messageWidth: message?.getBoundingClientRect().width ?? 0,
        };
      });
      assert(
        missingReasoningLayout.messageWidth / missingReasoningLayout.boxWidth >= 0.85,
        "The missing-reasoning message must not leave an unnecessary empty column",
      );
      assertEqual(
        await reasoningDialog.getByText("Begründung", { exact: true }).count(),
        0,
        "The missing-reasoning dialog must only show the explanatory message",
      );
      await page.keyboard.press("Escape");

      await page.setViewportSize({ width: 390, height: 480 });
      const reasoningButton = resultCard.getByRole("button", { name: "Begründung anzeigen" }).first();
      await reasoningButton.waitFor({ state: "visible", timeout: 30_000 });
      await reasoningButton.click();
      const scrollableDialog = page.locator("dialog[open] .modal-box");
      const scrollMetrics = await scrollableDialog.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return {
          clientHeight: element.clientHeight,
          overflowY: style.overflowY,
          scrollHeight: element.scrollHeight,
        };
      });
      assert(
        scrollMetrics.scrollHeight > scrollMetrics.clientHeight,
        "A long reasoning dialog must overflow within the mobile viewport",
      );
      assert(
        ["auto", "scroll"].includes(scrollMetrics.overflowY),
        "The complete reasoning dialog must be vertically scrollable on mobile",
      );
      await scrollableDialog.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      assert(
        await scrollableDialog.evaluate((element) => element.scrollTop > 0),
        "The reasoning dialog must scroll to its full content",
      );
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 1440, height: 1000 });
    }

    const text = await visibleText(page);
    assertIncludes(text, "Klimawahlcheck", "Public Wahlcheck result page must render");
    assertIncludes(text, "1.", "Public Wahlcheck result page must rank candidates");
    assertIncludes(text, "Ergebnis teilen", "Public Wahlcheck result page must render share section");
    assertIncludes(text, "WhatsApp", "Public Wahlcheck result page must offer WhatsApp sharing");
    assertIncludes(text, "Instagram", "Public Wahlcheck result page must offer Instagram sharing");
    const personalSharepic = page.getByTestId("wahlcheck-personal-sharepic");
    await personalSharepic.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(
      await personalSharepic.getByText("...", { exact: true }).count(),
      0,
      "The generated sharepic preview must not render a more-candidates ellipsis",
    );
    const sharepicSafeArea = await personalSharepic.evaluate((preview) => {
      const cta = preview.querySelector('[data-testid="wahlcheck-sharepic-cta"]');
      const matches = preview.querySelector('[data-testid="wahlcheck-sharepic-matches"]');
      const previewBounds = preview.getBoundingClientRect();
      const ctaBounds = cta?.getBoundingClientRect();
      const matchesBounds = matches?.getBoundingClientRect();
      return {
        candidatesToCtaGap: ctaBounds && matchesBounds ? ctaBounds.top - matchesBounds.bottom : -1,
        ctaToBottomGap: ctaBounds ? previewBounds.bottom - ctaBounds.bottom : 0,
      };
    });
    assert(
      sharepicSafeArea.candidatesToCtaGap >= 0,
      `The generated sharepic CTA must not overlap the candidate cards. Got ${sharepicSafeArea.candidatesToCtaGap}px.`,
    );
    assert(
      sharepicSafeArea.ctaToBottomGap >= 60,
      `The generated sharepic must reserve space below the CTA for story UI. Got ${sharepicSafeArea.ctaToBottomGap}px.`,
    );
    const sharepicDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("wahlcheck-sharepic-download").click();
    const sharepicDownload = await sharepicDownloadPromise;
    const sharepicStream = await sharepicDownload.createReadStream();
    const sharepicChunks: Buffer[] = [];
    for await (const chunk of sharepicStream) {
      sharepicChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const sharepicPng = Buffer.concat(sharepicChunks);
    assertEqual(
      sharepicPng.subarray(1, 4).toString("ascii"),
      "PNG",
      "The personal sharepic download must be a PNG image",
    );
    assertEqual(sharepicPng.readUInt32BE(16), 1080, "The personal sharepic download must use Instagram Story width");
    assertEqual(sharepicPng.readUInt32BE(20), 1920, "The personal sharepic download must use Instagram Story height");
    const resultUrl = new URL(page.url());
    assert(
      !resultUrl.searchParams.has("share") && !resultUrl.hash.includes("share="),
      "Ordinary result URLs contain no profile",
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: resultUrl.origin });
    await page.getByTestId("wahlcheck-share-link-copy").click();
    const copied = await waitFor("explicit profile link in clipboard", async () => {
      const value = await page.evaluate(() => navigator.clipboard.readText());
      return value || false;
    });
    const copiedUrl = new URL(copied);
    assert(new URLSearchParams(copiedUrl.hash.slice(1)).has("share"), "Explicit share links use a fragment");
    assert(!copiedUrl.searchParams.has("share"), "Copying never puts a profile in the HTTP query");
    assertEqual(page.url(), resultUrl.href, "Copying keeps the browser URL clear");

    await waitFor(
      "public Wahlcheck completion tracked",
      async () => {
        const election = await readElection(fixture, electionId);
        return election.wahlcheck_completion_count === 1 ? election : false;
      },
      { timeoutMs: 10_000, intervalMs: 500 },
    );

    await page.getByTestId("wahlcheck-results-prev").click();
    await page.getByTestId("wahlcheck-summary-next").click();
    await page.waitForTimeout(1_000);

    const electionAfterRecalculation = await readElection(fixture, electionId);
    assertEqual(
      electionAfterRecalculation.wahlcheck_completion_count,
      1,
      "Recalculating results in the same browser session must not increment the completion counter again",
    );
  } finally {
    await context.close();
  }
}

async function completeWahlcheckForCounterRegression(
  page: Page,
  fixture: TestFixture,
  municipalitySlug: string,
  electionId: string,
  electionDescriptor: string,
  questions: Question[],
  partyExpectation?: { partyName: string; hiddenCandidateName: string },
): Promise<void> {
  await openFrontendPage(page, `${fixture.config.frontendUrl}/elections/wahlcheck/${municipalitySlug}`);
  await page.getByText(electionDescriptor, { exact: true }).first().waitFor({ state: "visible", timeout: 30_000 });
  if (partyExpectation) {
    assertIncludes(
      await visibleText(page),
      "Antworten der Parteien verglichen",
      "Party-election question step must use party wording",
    );
  }

  for (const question of questions) {
    const radio = page.locator(`input[name="question-${question.id}"]`).first();
    await radio.waitFor({ state: "visible", timeout: 30_000 });
    await radio.click();
  }

  await page.locator('input[type="checkbox"].checkbox-primary').first().waitFor({ state: "visible", timeout: 30_000 });
  const completionResponsePromise = page.waitForResponse(
    (response) => {
      const url = new URL(response.url());
      return response.request().method() === "POST" && url.pathname.endsWith("/api/wahlcheck-complete");
    },
    { timeout: 30_000 },
  );
  await page.getByTestId("wahlcheck-summary-next").click();

  const completionResponse = await completionResponsePromise;
  assert(
    completionResponse.ok(),
    `Completion request for ${electionDescriptor} must succeed. Got HTTP ${completionResponse.status()}.`,
  );
  const completionRequestBody = completionResponse.request().postDataJSON() as { electionId?: string };
  assertEqual(
    completionRequestBody.electionId,
    electionId,
    `Completion request for ${electionDescriptor} must target its own election`,
  );

  if (partyExpectation) {
    await page
      .getByText("Deine Übereinstimmungen mit den Parteien", { exact: true })
      .waitFor({ state: "visible", timeout: 30_000 });
    await page
      .getByText(partyExpectation.partyName, { exact: true })
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(
      await page.getByText(partyExpectation.hiddenCandidateName, { exact: true }).count(),
      0,
      "Party-election results must hide the candidate name",
    );
  }

  await waitFor(
    `${electionDescriptor} completion counter`,
    async () => {
      const completedElection = await readElection(fixture, electionId);
      return completedElection.wahlcheck_completion_count === 1 ? completedElection : false;
    },
    { timeoutMs: 10_000, intervalMs: 500 },
  );
}

export async function runRatingWahlcheckFlow(
  runner: TestRunner,
  fixture: TestFixture,
  browser: Browser,
): Promise<void> {
  let currentCatalogName = "beta";
  let election: Election;
  let generatedQuestions: Question[] = [];
  let extraQuestion: Question;
  let candidates: Candidate[] = [];
  let customLogoId = "";

  await runner.step("Ratings: municipality is hidden before scores are published", async () => {
    const score = await currentScore(fixture);
    currentCatalogName = catalogName(score) || currentCatalogName;
    await assertRankingVisibility(browser, fixture, currentCatalogName, false);
  });

  await runner.step("Ratings: fill current catalog ratings including not-applicable measures", async () => {
    const score = await currentScore(fixture);
    const currentCatalogId = catalog(score.catalog_version)?.id;
    assert(currentCatalogId, "Current catalog score must include a catalog version id");

    const ratings = await fixture.localteamMember.client.readItems<Rating>("ratings_measures", {
      fields: [
        "id",
        "choices",
        "measure_id.id",
        "measure_id.measure_id",
        "measure_id.name",
        "measure_id.sector",
        "measure_id.catalog_version.id",
      ],
      limit: -1,
    });
    const currentRatings = ratings.filter((rating) => relationCatalogId(rating) === currentCatalogId);
    assert(currentRatings.length >= 10, "Current catalog must expose enough ratings to complete the flow");
    const currentSectors = new Set(
      currentRatings.map(relationSector).filter((sector): sector is string => Boolean(sector)),
    );
    for (const sector of DETAIL_SECTORS) {
      assert(currentSectors.has(sector), `Current catalog must include the ${sector} sector`);
    }

    for (let i = 0; i < currentRatings.length; i += 1) {
      const rating = currentRatings[i];
      const body: JsonRecord =
        i < 3
          ? {
              applicable: false,
              rating: null,
              why_not_applicable: `Automated not applicable reason ${fixture.config.runId}`,
              current_progress: null,
              source: null,
              status: "published",
            }
          : {
              applicable: true,
              rating: "1",
              why_not_applicable: null,
              current_progress: `Automated progress ${fixture.config.runId} for rating ${i + 1}`,
              source: `https://stadt-land-klima.de/automated-test/${fixture.config.runId}/${i + 1}`,
              status: "published",
            };
      if (i === 0) {
        body.assessment_edited_at = "2001-01-01T00:00:00Z";
        body.rating_cleared_at = "2001-01-01T00:00:00Z";
      }
      await fixture.localteamMember.client.updateItem("ratings_measures", rating.id, body);
      if (i === 0) {
        const dates = await fixture.admin.readItem<{ assessment_edited_at: string; rating_cleared_at: string }>(
          "ratings_measures",
          rating.id,
          ["assessment_edited_at", "rating_cleared_at"],
        );
        for (const date of [dates.assessment_edited_at, dates.rating_cleared_at]) {
          assert(Math.abs(Date.parse(date) - Date.now()) < 120_000, "The scoring hook must replace client timestamps");
        }
      }
    }

    const updated = await waitForCurrentScore(
      fixture,
      (item) => numeric(item.percentage_rated) >= 100 && numeric(item.score_total) >= 99,
      "score recalculated after rating updates",
    );
    assertNear(
      numeric(updated.score_total),
      100,
      1,
      "All applicable automated green ratings should produce a full score",
    );
  });

  await runner.step("Ratings: private PDF evidence, owner download and explicit citation", async () => {
    const [row] = await fixture.localteamMember.client.readItems<{ id: string }>("ratings_measures", {
      fields: ["id"],
      filter: {
        applicable: { _eq: true },
        source: { _starts_with: "https://stadt-land-klima.de/automated-test/" + fixture.config.runId + "/" },
      },
      limit: 1,
    });
    assert(row, "The test must use a rating owned by this disposable team");
    await assertRatingDocuments(browser, fixture, row.id);
  });

  await runner.step("Ratings: category and numeric answers persist in private Studio drafts", async () => {
    await assertStructuredRatings(browser, fixture);
  });

  await runner.step("Ratings: preview is token-protected and not part of the public ranking", async () => {
    await fixture.admin.updateUser(fixture.localteamAdmin.id, { verified: true });
    await fixture.localteamAdmin.client.updateItem("municipality_scores", (await currentScore(fixture)).id, {
      preview_enabled: true,
    });
    await fixture.admin.updateUser(fixture.localteamAdmin.id, { verified: false });
    await assertRankingVisibility(browser, fixture, currentCatalogName, false);

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      const lockedText = await openFrontendPage(
        page,
        `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${encodeURIComponent(currentCatalogName)}`,
      );
      assertIncludes(
        lockedText,
        "Bewertung läuft",
        "Unverified unpublished municipality must be locked without preview token",
      );

      assert(fixture.municipality.preview_token, "Fixture municipality must have a preview token");
      const previewText = await openFrontendPage(
        page,
        `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${encodeURIComponent(currentCatalogName)}&preview=${fixture.municipality.preview_token}`,
      );
      assertIncludes(previewText, fixture.municipalityName, "Preview token must unlock municipality detail page");
      assertIncludes(previewText, "Vorschau", "Preview page must identify itself as unpublished preview");
      assertIncludes(previewText, "100", "Preview page must show the current score");
    } finally {
      await context.close();
    }
  });

  await runner.step("Ratings: unverified localteam member cannot publish via Directus checkbox", async () => {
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
      await clickScoreCheckbox(page, currentCatalogName);
      await page.getByText("Freigabe nicht möglich").waitFor({ state: "visible", timeout: 20_000 });
      // Escape must work even when focus has left the interface root.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Escape");
      await page.getByText("Freigabe nicht möglich").waitFor({ state: "hidden" });
      const score = await currentScore(fixture);
      assertEqual(score.published, false, "Unverified checkbox click must not publish score");
    } finally {
      await context.close();
    }
  });

  await runner.step("Ratings: verified localteam member can publish and unpublish via Directus checkbox", async () => {
    await fixture.admin.updateUser(fixture.localteamMember.id, { verified: true });
    await fixture.refreshUserClients();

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

      await clickScoreCheckbox(page, currentCatalogName);
      await waitForCurrentScore(fixture, (item) => item.published === true, "score published by verified user");
      await assertRankingVisibility(browser, fixture, currentCatalogName, true);

      await clickScoreCheckbox(page, currentCatalogName);
      await waitForCurrentScore(fixture, (item) => item.published === false, "score unpublished by verified user");
      await assertRankingVisibility(browser, fixture, currentCatalogName, false);

      await clickScoreCheckbox(page, currentCatalogName);
      await waitForCurrentScore(fixture, (item) => item.published === true, "score republished by verified user");
    } finally {
      await context.close();
    }

    const scores = (await fixture.getScores()) as Score[];
    for (const score of scores) {
      if (catalogName(score) !== currentCatalogName) {
        assertEqual(score.published, false, `Non-current catalog ${catalogName(score)} must remain unpublished`);
      }
    }
  });

  await runner.step("Ratings: published score with missing ratings stays in progress and off the ranking", async () => {
    const score = await currentScore(fixture);
    const originalPercentage = score.percentage_rated;
    assertEqual(score.published, true, "The score must be published before testing detail visibility");
    assert(originalPercentage != null, "The original completion percentage must be present");

    try {
      await fixture.admin.updateItem("municipality_scores", score.id, { percentage_rated: 99 });
      await assertRankingVisibility(browser, fixture, currentCatalogName, false);
      const context = await newContext(browser);
      const page = await context.newPage();
      try {
        const url = `${fixture.config.frontendUrl}/municipalities/${fixture.municipality.slug}?v=${encodeURIComponent(currentCatalogName)}`;
        const lockedText = await openFrontendPage(page, url);
        assertIncludes(lockedText, "Bewertung läuft", "Published incomplete score must show the locked view");
        const previewText = await openFrontendPage(page, `${url}&preview=true`);
        assertIncludes(
          previewText,
          "Lokalteam unterstützen",
          "A bare preview flag must retain the locked support action",
        );
        assertIncludes(previewText, fixture.municipalityName, "In-progress preview must show the municipality");
      } finally {
        await context.close();
      }
    } finally {
      await fixture.admin.updateItem("municipality_scores", score.id, { percentage_rated: originalPercentage });
    }
    await assertRankingVisibility(browser, fixture, currentCatalogName, true);
  });

  await runner.step("Ratings: municipality detail page sector cards and PDF work on desktop and mobile", async () => {
    await fixture.admin.updateItem("municipalities", fixture.municipality.id, { population: 50000 });
    await assertMunicipalityDetailPageFeatures(browser, fixture, currentCatalogName, "Desktop municipality detail", {
      viewport: { width: 1440, height: 1000 },
    });
    await assertMunicipalityDetailPageFeatures(browser, fixture, currentCatalogName, "Mobile municipality detail", {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
  });

  await runner.step("Wahlcheck: template collection is visible and has the expected amount of entries", async () => {
    const templates = await fixture.localteamMember.client.readItems<{ id: string }>("measure_questions_template", {
      fields: ["id"],
      limit: -1,
    });
    assert(
      templates.length >= 30 && templates.length <= 50,
      `Expected 30 to 50 measure question templates, found ${templates.length}`,
    );

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      const text = await gotoDirectusContent(page, fixture.config.backendUrl, "measure_questions_template");
      assertIncludes(text, "Vorlagen", "Template collection must be visible in the Directus app");
    } finally {
      await context.close();
    }
  });

  await runner.step("Wahlcheck: create election and generate ten theses from Directus action UI", async () => {
    const customLogo = await fixture.admin.uploadFile<{ id: string }>(
      `automated-wahlcheck-logo-${fixture.config.runId}.png`,
      "image/png",
      PNG_1X1,
      `Automated Wahlcheck Logo ${fixture.config.runId}`,
    );
    assert(customLogo.id, "Uploaded Wahlcheck logo must include an id");
    customLogoId = customLogo.id;

    election = await fixture.localteamMember.client.createItem<Election>("elections", {
      descriptor: `AutomatedElectionTest ${fixture.config.runId}`,
      localteam: fixture.localteam.id,
      custom_logo: customLogo.id,
      candidate_email_reply_to: fixture.localteamMember.email,
      is_party_election: false,
    });

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      let text = await gotoDirectusContent(page, fixture.config.backendUrl, "elections", election.id);
      assertIncludes(text, "Parteiwahlcheck", "Election editor must expose the party-election flag");
      assertIncludes(text, "Thesen generieren", "Election action interface must expose thesis generation");
      assertIncludes(text, "Review der Thesen anfragen", "Election action interface must expose review request");
      assertNotIncludes(text, "E-Mails versenden", "Candidate email action must be hidden before approval");

      // No eligible measures is an HTTP 200 response. Only intercept the first attempt so the retry is live.
      await page.route(
        "**/election-actions/generate",
        (route) => route.fulfill({ json: { success: false, count: 0, message: "No valid measures found." } }),
        { times: 1 },
      );
      await clickDirectusAction(page, "Thesen generieren");
      await page.getByText("Es wurden keine Thesen erstellt.", { exact: false }).waitFor({ state: "visible" });
      const reviewButton = page.locator("button").filter({ hasText: "Review der Thesen anfragen" });
      assert(await reviewButton.isDisabled(), "An empty generation result must not unlock review");
      assertNotIncludes(
        await visibleText(page),
        "Thesen generiert",
        "Empty generation must not mark the election as ready",
      );

      await clickDirectusAction(page, "Thesen generieren");
      await page.getByText("Thesen wurden erfolgreich generiert.").waitFor({ state: "visible", timeout: 60_000 });
      await waitFor(
        "ten generated Wahlcheck questions",
        async () => {
          generatedQuestions = await readQuestions(fixture, election.id);
          return generatedQuestions.length === 10 ? generatedQuestions : false;
        },
        { timeoutMs: 60_000, intervalMs: 1_000 },
      );
      text = await visibleText(page);
      assertIncludes(text, "Thesen generiert", "Election action interface must mark generated theses");
    } finally {
      await context.close();
    }

    generatedQuestions = await readQuestions(fixture, election.id);
    assertEqual(generatedQuestions.length, 10, "Generate action must create exactly ten questions");
    for (const question of generatedQuestions) {
      assert(question.title, "Generated question must have a title");
      assert(question.thesis, "Generated question must have a thesis");
      assert(question.sector, "Generated question must have a sector");
      assertEqual(question.status, "published", "Generated question must be published");
    }
  });

  await runner.step("Wahlcheck: add an extra thesis and verify question visibility", async () => {
    const [sector] = await fixture.admin.readItems<{ id: string }>("sectors", {
      filter: { slug: { _eq: "energy" } },
      fields: ["id"],
      limit: 1,
    });
    assert(sector, "Seeded energy sector must be available");
    extraQuestion = await fixture.localteamMember.client.createItem<Question>("questions", {
      election: election.id,
      title: `Automated Extra Thesis ${fixture.config.runId}`,
      thesis: `Automated extra thesis body ${fixture.config.runId}`,
      sector_id: sector.id,
      status: "published",
    });
    generatedQuestions = await readQuestions(fixture, election.id);
    assertEqual(generatedQuestions.length, 11, "Election must have ten generated and one custom question");

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      const text = await gotoDirectusContent(page, fixture.config.backendUrl, "questions");
      assertIncludes(text, extraQuestion.title, "Questions list must show the custom thesis to the localteam user");
    } finally {
      await context.close();
    }
  });

  await runner.step("Wahlcheck: create candidates and verify the empty answers collection", async () => {
    let missingSalutationError: Error | null = null;
    try {
      await fixture.localteamMember.client.createItem<Candidate>("candidate", {
        election: election.id,
        name: `AutomatedCandidateWithoutSalutation ${fixture.config.runId}`,
        email: fixture.candidateAEmail,
      });
    } catch (error) {
      missingSalutationError = error instanceof Error ? error : new Error(String(error));
    }
    assert(missingSalutationError, "Creating a candidate without a salutation must be rejected");
    assertIncludes(
      missingSalutationError.message,
      "salutation",
      "Missing candidate salutation error must identify the required field",
    );

    let nullSalutationError: Error | null = null;
    try {
      await fixture.localteamMember.client.createItem<Candidate>("candidate", {
        election: election.id,
        name: `AutomatedCandidateWithNullSalutation ${fixture.config.runId}`,
        salutation: null,
        email: fixture.candidateAEmail,
      });
    } catch (error) {
      nullSalutationError = error instanceof Error ? error : new Error(String(error));
    }
    assert(nullSalutationError, "Creating a candidate with a null salutation must be rejected");
    assertIncludes(
      nullSalutationError.message,
      "salutation",
      "Null candidate salutation error must identify the required field",
    );

    await fixture.localteamMember.client.createItem<Candidate>("candidate", {
      election: election.id,
      name: `AutomatedCandidateA ${fixture.config.runId}`,
      salutation: "neutral",
      email: fixture.candidateAEmail,
      party: "Gruene",
    });
    await fixture.localteamMember.client.createItem<Candidate>("candidate", {
      election: election.id,
      name: `AutomatedCandidateB ${fixture.config.runId}`,
      salutation: "herr",
      email: fixture.candidateBEmail,
      party: `AutomatedParty ${fixture.config.runId}`,
    });

    candidates = await readCandidates(fixture, election.id);
    assertEqual(candidates.length, 2, "Election must have exactly two candidates");
    assert(
      candidates.some((candidate) => candidate.email === fixture.candidateAEmail),
      "Candidate A must exist",
    );
    assert(
      candidates.some((candidate) => candidate.email === fixture.candidateBEmail),
      "Candidate B must exist",
    );
    assert(
      candidates.some((candidate) => candidate.salutation === "neutral"),
      "Candidate A must retain the selected salutation",
    );
    assert(
      candidates.some((candidate) => candidate.salutation === "herr"),
      "Candidate B must retain the selected salutation",
    );

    const answers = await fixture.localteamMember.client.readItems<Answer>("answers", {
      fields: ["id"],
      limit: -1,
    });
    assertEqual(answers.length, 0, "Answers collection must be visible but empty before candidate responses");

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      let text = await gotoDirectusContent(page, fixture.config.backendUrl, "candidate");
      assertIncludes(text, `AutomatedCandidateA ${fixture.config.runId}`, "Candidate list must show candidate A");
      assertIncludes(text, `AutomatedCandidateB ${fixture.config.runId}`, "Candidate list must show candidate B");
      text = await gotoDirectusContent(page, fixture.config.backendUrl, "answers");
      assertNotIncludes(
        text,
        `AutomatedCandidateA ${fixture.config.runId}`,
        "Answers list must not show answers before responses",
      );
      assertNotIncludes(
        text,
        `AutomatedCandidateB ${fixture.config.runId}`,
        "Answers list must not show answers before responses",
      );
    } finally {
      await context.close();
    }
  });

  await runner.step("Wahlcheck: request thesis review and approve with WahlcheckAdmin", async () => {
    await fixture.localteamMember.client.updateItem("elections", election.id, {
      response_cutoff_date: futureDate(7),
    });

    const memberContext = await newContext(browser);
    const memberPage = await memberContext.newPage();
    try {
      await loginDirectus(
        memberPage,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      let text = await gotoDirectusContent(memberPage, fixture.config.backendUrl, "elections", election.id);
      assertNotIncludes(text, "E-Mails versenden", "Send emails button must not be available before approval");
      assertNotIncludes(text, "Test-E-Mail senden", "Test email button must not be available before approval");
      await clickDirectusAction(memberPage, "Review der Thesen anfragen");
      await memberPage.getByText("Review der Thesen wurde angefragt.").waitFor({ state: "visible", timeout: 30_000 });
      election = await waitFor(
        "review_requested flag set",
        async () => {
          const item = await readElection(fixture, election.id);
          return item.review_requested ? item : false;
        },
        { timeoutMs: 30_000 },
      );
      text = await visibleText(memberPage);
      assertIncludes(text, "Review angefragt", "Election action interface must show review-requested state");
    } finally {
      await memberContext.close();
    }

    const adminContext = await newContext(browser);
    const adminPage = await adminContext.newPage();
    try {
      await loginDirectus(
        adminPage,
        fixture.config.backendUrl,
        fixture.wahlcheckAdmin.email,
        fixture.wahlcheckAdmin.password,
      );
      const text = await gotoDirectusContent(adminPage, fixture.config.backendUrl, "elections", election.id);
      assertIncludes(text, "Review angefragt", "WahlcheckAdmin must see the review-requested state");
      assertIncludes(text, "Einladungs-E-Mail", "WahlcheckAdmin must see the collapsed invitation email settings");
      assertIncludes(text, "Reminder-E-Mail", "WahlcheckAdmin must see the collapsed reminder email settings");
      assertIncludes(text, "Dankes-E-Mail", "WahlcheckAdmin must see the collapsed thank-you email settings");
      const values = await renderedControlValues(adminPage);
      assert(
        values.some((value) => value.includes(election.descriptor)),
        "WahlcheckAdmin must see the review-requested election descriptor in the Directus form",
      );
    } finally {
      await adminContext.close();
    }

    election = await fixture.wahlcheckAdmin.client.updateItem<Election>("elections", election.id, {
      is_approved: true,
    });
    assertEqual(election.is_approved, true, "WahlcheckAdmin must be able to approve the Wahlcheck");

    runner.addManualCheck(
      "rating_wahlcheck_flow",
      `Verify the review request email for "${election.descriptor}" arrived at ${fixture.config.env.WAHLCHECK_EMAIL || "info@stadt-land-klima.de"} and links to ${fixture.config.backendUrl}/admin/content/elections/${election.id}.`,
    );
  });

  await runner.step("Wahlcheck: send candidate emails from Directus action UI and generate stable tokens", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      page.on("dialog", (dialog) => dialog.accept());
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      const text = await gotoDirectusContent(page, fixture.config.backendUrl, "elections", election.id);
      assertIncludes(text, "E-Mails versenden", "Send emails action must be available after approval");
      assertIncludes(text, "Test-E-Mail senden", "Test email action must be available after approval");
      const reminderButton = page.locator("button").filter({ hasText: "Reminder-E-Mails versenden" }).last();
      await reminderButton.waitFor({ state: "visible", timeout: 30_000 });
      assert(await reminderButton.isDisabled(), "Reminder action must be disabled before invitation emails are sent");
      await clickDirectusAction(page, "E-Mails versenden");
      await page.getByText("Versandübersicht").waitFor({ state: "visible", timeout: 60_000 });
    } finally {
      await context.close();
    }

    candidates = await waitFor(
      "candidate access tokens generated",
      async () => {
        const items = await readCandidates(fixture, election.id);
        return items.length === 2 && items.every((candidate) => candidate.access_token) ? items : false;
      },
      { timeoutMs: 30_000 },
    );
    const tokens = new Set(candidates.map((candidate) => candidate.access_token));
    assertEqual(tokens.size, 2, "Each candidate must have a unique stable access token");

    election = await readElection(fixture, election.id);
    if (!election.already_sent_mails) {
      // The local Directus mail transport may be unavailable. Simulate a
      // successful production delivery so the dependent reminder flow can be
      // exercised without weakening the production flag semantics.
      election = await fixture.admin.updateItem<Election>("elections", election.id, {
        already_sent_mails: true,
      });
    }

    runner.addManualCheck(
      "rating_wahlcheck_flow",
      `Verify candidate invitation emails to ${fixture.candidateAEmail} and ${fixture.candidateBEmail}. Each should include a personal thesis link. In local dev, SMTP is usually disabled, so the test verifies generated tokens and uses ${fixture.config.frontendUrl}/elections/thesen/<token>.`,
    );
  });

  await runner.step("Wahlcheck: one candidate submits answers before reminders", async () => {
    generatedQuestions = await readQuestions(fixture, election.id);
    assertEqual(generatedQuestions.length, 11, "Candidate answer form must be backed by eleven questions");

    const candidateA = candidates.find((candidate) => candidate.email === fixture.candidateAEmail);
    assert(candidateA, "Candidate A missing before answer submission");
    await submitCandidateAnswers(browser, fixture, candidateA, generatedQuestions, 4);

    await waitFor(
      `${candidateA.name} answer persistence before reminder`,
      async () => {
        const [fresh] = (await readCandidates(fixture, election.id)).filter((item) => item.id === candidateA.id);
        const answers = await readAnswersForCandidate(fixture, candidateA.id);
        return fresh?.has_answered === true && answers.length === generatedQuestions.length
          ? { fresh, answers }
          : false;
      },
      { timeoutMs: 45_000, intervalMs: 1_000 },
    );
  });

  await runner.step("Wahlcheck: send one-time reminders only after candidate invitations", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      page.on("dialog", (dialog) => dialog.accept());
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "elections", election.id);
      const reminderButton = page.locator("button").filter({ hasText: "Reminder-E-Mails versenden" }).last();
      await reminderButton.waitFor({ state: "visible", timeout: 30_000 });
      assert(!(await reminderButton.isDisabled()), "Reminder action must be enabled after invitation emails are sent");
      await reminderButton.click();
      await page.getByText("Versandübersicht").waitFor({ state: "visible", timeout: 60_000 });
      const summaryText = await page.locator(".mail-summary-dialog").innerText();
      assertIncludes(
        summaryText,
        `AutomatedCandidateB ${fixture.config.runId}`,
        "Reminder must include the candidate without answers",
      );
      assertNotIncludes(
        summaryText,
        `AutomatedCandidateA ${fixture.config.runId}`,
        "Reminder must exclude the candidate who answered",
      );
    } finally {
      await context.close();
    }

    election = await readElection(fixture, election.id);
    if (!election.already_sent_reminder_mails) {
      election = await fixture.admin.updateItem<Election>("elections", election.id, {
        already_sent_reminder_mails: true,
      });
    }

    runner.addManualCheck(
      "rating_wahlcheck_flow",
      `Verify the reminder email was sent only to ${fixture.candidateBEmail}, because candidate A had already submitted answers.`,
    );
  });

  await runner.step("Wahlcheck: candidates answer all theses through their public links", async () => {
    const candidateA = candidates.find((candidate) => candidate.email === fixture.candidateAEmail);
    const candidateB = candidates.find((candidate) => candidate.email === fixture.candidateBEmail);
    assert(candidateA, "Candidate A missing before answer submission");
    assert(candidateB, "Candidate B missing before answer submission");

    await submitCandidateAnswers(browser, fixture, candidateB, generatedQuestions, 0);

    for (const candidate of [candidateA, candidateB]) {
      await waitFor(
        `${candidate.name} answer persistence`,
        async () => {
          const [fresh] = (await readCandidates(fixture, election.id)).filter((item) => item.id === candidate.id);
          const answers = await readAnswersForCandidate(fixture, candidate.id);
          return fresh?.has_answered === true && answers.length === generatedQuestions.length
            ? { fresh, answers }
            : false;
        },
        { timeoutMs: 45_000, intervalMs: 1_000 },
      );
      const answers = await readAnswersForCandidate(fixture, candidate.id);
      assertEqual(answers.length, generatedQuestions.length, `${candidate.name} must have one answer per thesis`);
      for (const answer of answers) {
        assert(typeof answer.response === "number", "Each candidate answer must have a numeric response");
        assertIncludes(
          answer.explanation ?? "",
          fixture.config.runId,
          "Each candidate answer must keep its explanation",
        );
      }
    }
  });

  await runner.step("Wahlcheck: localteam member can filter candidate answers", async () => {
    const filteredAnswers = await fixture.localteamMember.client.readItems<Answer>("answers", {
      filter: { response: { _eq: 4 } },
      fields: ["id", "candidate", "question", "response", "explanation"],
      limit: -1,
    });

    assertEqual(
      filteredAnswers.length,
      generatedQuestions.length,
      "Localteam member must be able to filter answers by response",
    );
    assert(
      filteredAnswers.every((answer) => answer.response === 4),
      "Filtered answers must contain only the requested response value",
    );
  });

  await runner.step("Wahlcheck: first publication permanently blocks all mail except thank-yous", async () => {
    election = await fixture.localteamMember.client.updateItem<Election>("elections", election.id, {
      is_public: true,
    });
    assertEqual(election.is_public, true, "Localteam member must be able to publish an approved Wahlcheck");

    const expectBlocked = async (endpoint: string) => {
      await rejects(
        fixture.localteamMember.client.request("POST", `/election-actions/${endpoint}`, {
          body: { election_id: election.id },
        }),
        /failed with 422: Nach der Veröffentlichung/,
      );
    };
    for (const endpoint of ["send-mails", "send-reminders", "test-mail", "request-review"])
      await expectBlocked(endpoint);

    await fixture.localteamMember.client.updateItem("elections", election.id, { is_public: false });
    const hidden = await readElection(fixture, election.id);
    assertEqual(hidden.is_public, false, "Hiding the election must remain possible");
    assertEqual(hidden.has_been_public, true, "Publication history must survive hiding the election");
    await expectBlocked("test-mail");
    await fixture.localteamMember.client.updateItem("elections", election.id, { is_public: true });
  });

  await runner.step("Wahlcheck: send one-time thank-you emails to candidates who answered", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      page.on("dialog", (dialog) => dialog.accept());
      await loginDirectus(
        page,
        fixture.config.backendUrl,
        fixture.localteamMember.email,
        fixture.localteamMember.password,
      );
      await gotoDirectusContent(page, fixture.config.backendUrl, "elections", election.id);
      const actions = page.locator(".election-actions");
      await actions.locator(".published-mail-lock").waitFor({ state: "visible", timeout: 30_000 });
      const actionText = await actions.innerText();
      assertIncludes(actionText, "Du kannst nur noch Dankes-E-Mails", "Publication restriction must be visible");
      for (const label of [
        "Test-E-Mail senden",
        "Reminder-E-Mails",
        "Personalisierte E-Mails",
        "Review der Thesen anfragen",
      ]) {
        assertNotIncludes(actionText, label, "Locked mail actions must be hidden");
      }
      await clickDirectusAction(page, "Dankes-E-Mails versenden");
      await page.getByText("Versandübersicht").waitFor({ state: "visible", timeout: 60_000 });
      const summaryText = await page.locator(".mail-summary-dialog").innerText();
      assertIncludes(
        summaryText,
        `AutomatedCandidateA ${fixture.config.runId}`,
        "Thank-you email must include candidate A",
      );
      assertIncludes(
        summaryText,
        `AutomatedCandidateB ${fixture.config.runId}`,
        "Thank-you email must include candidate B",
      );
    } finally {
      await context.close();
    }

    election = await readElection(fixture, election.id);
    assertEqual(election.already_sent_thank_you_mails, true, "Thank-you delivery must still work after publication");
    await rejects(
      fixture.localteamMember.client.request("POST", "/election-actions/send-thank-you-mails", {
        body: { election_id: election.id },
      }),
      /failed with 422: .*wurde bereits versendet/,
    );

    runner.addManualCheck(
      "rating_wahlcheck_flow",
      `Verify thank-you emails were sent to ${fixture.candidateAEmail} and ${fixture.candidateBEmail}.`,
    );
  });

  await runner.step("Wahlcheck: public election appears and public wizard produces ranked results", async () => {
    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      const overviewText = await openFrontendPage(page, `${fixture.config.frontendUrl}/elections/wahlcheck`);
      assertIncludes(overviewText, election.descriptor, "Public Wahlcheck overview must list the published election");
      assertIncludes(
        overviewText,
        fixture.municipalityName,
        "Public Wahlcheck overview must show the municipality/localteam",
      );
      await page.getByTestId("wahlcheck-intro-disclaimer").waitFor({ state: "visible" });
      assertIncludes(
        overviewText,
        "Der Klimawahlcheck ist keine Wahlempfehlung, sondern ein Bildungsangebot",
        "Public Wahlcheck overview must show the voting recommendation disclaimer",
      );
    } finally {
      await context.close();
    }

    const incompleteCandidate = candidates[1];
    const missingAnswerQuestion = generatedQuestions[0];
    assert(incompleteCandidate, "A candidate is required for the incomplete-answer result regression");
    assert(missingAnswerQuestion, "A question is required for the incomplete-answer result regression");
    const incompleteCandidateAnswers = await readAnswersForCandidate(fixture, incompleteCandidate.id);
    const answerToRemove = incompleteCandidateAnswers.find((answer) => answer.question === missingAnswerQuestion.id);
    assert(answerToRemove, "The candidate answer selected for the result regression must exist");
    await fixture.admin.deleteItem("answers", answerToRemove.id);

    const paginationCandidates = await fixture.admin.request<Candidate[]>("POST", "/items/candidate", {
      body: Array.from({ length: 8 }, (_, index) => ({
        election: election.id,
        name: `PaginationParty${index + 1} ${fixture.config.runId}`,
        salutation: "neutral",
        email: `pagination-party-${index + 1}-${fixture.config.runId}@stadt-land-klima.de`,
        party: `PaginationParty${index + 1} ${fixture.config.runId}`,
        has_answered: true,
      })),
    });
    assertEqual(paginationCandidates.length, 8, "Pagination regression must create eight additional candidates");

    const paginationAnswerInput = paginationCandidates.flatMap((candidate, candidateIndex) =>
      generatedQuestions.map((question, questionIndex) => ({
        candidate: candidate.id,
        question: question.id,
        response: (candidateIndex + questionIndex) % 5,
        explanation: `Pagination regression ${fixture.config.runId}`,
      })),
    );
    const paginationAnswers = await fixture.admin.request<Answer[]>("POST", "/items/answers", {
      body: paginationAnswerInput,
    });
    assertEqual(
      paginationAnswers.length,
      paginationAnswerInput.length,
      "Pagination regression must persist every additional candidate answer",
    );
    const missingReasoningCandidate = paginationCandidates[0];
    const missingReasoningQuestion = generatedQuestions[0];
    assert(missingReasoningCandidate, "A candidate is required for the missing-reasoning regression");
    assert(missingReasoningQuestion, "A question is required for the missing-reasoning regression");
    const answerWithoutReasoning = paginationAnswers.find(
      (answer) => answer.candidate === missingReasoningCandidate.id && answer.question === missingReasoningQuestion.id,
    );
    assert(answerWithoutReasoning, "A candidate answer is required for the missing-reasoning regression");
    await fixture.admin.updateItem<Answer>("answers", answerWithoutReasoning.id, {
      explanation: null,
    });
    const longReasoningQuestion = generatedQuestions.find((question) => question.id !== missingReasoningQuestion.id);
    assert(longReasoningQuestion, "A second question is required for the long-reasoning regression");
    const answerWithLongReasoning = paginationAnswers.find(
      (answer) => answer.candidate === missingReasoningCandidate.id && answer.question === longReasoningQuestion.id,
    );
    assert(answerWithLongReasoning, "A candidate answer is required for the long-reasoning regression");
    await fixture.admin.updateItem<Answer>("answers", answerWithLongReasoning.id, {
      explanation: "Ausführliche Begründung für den mobilen Scrolltest. ".repeat(20).trim(),
    });

    const nonRespondingCandidate = await fixture.admin.createItem<Candidate>("candidate", {
      election: election.id,
      name: `NonRespondingCandidate ${fixture.config.runId}`,
      salutation: "neutral",
      email: `non-responding-party-${fixture.config.runId}@stadt-land-klima.de`,
      party: "Gruene",
      has_answered: false,
    });

    const resultCandidates = [...candidates, ...paginationCandidates];
    const expectedCandidateAnswerCount = candidates.length * generatedQuestions.length - 1 + paginationAnswers.length;
    assert(
      expectedCandidateAnswerCount > 100,
      "Pagination regression dataset must exceed the Directus default page limit",
    );

    await completePublicWahlcheck(
      browser,
      fixture,
      election.id,
      generatedQuestions,
      resultCandidates.map((candidate) => candidate.name),
      expectedCandidateAnswerCount,
      customLogoId,
      {
        candidateName: incompleteCandidate.name,
        questionTitle: missingAnswerQuestion.title,
      },
      nonRespondingCandidate.name,
      {
        candidateName: paginationCandidates[0].name,
        percentage: 42,
      },
      {
        candidateName: missingReasoningCandidate.name,
        questionTitle: missingReasoningQuestion.title,
      },
    );

    await fixture.admin.updateItem<Election>("elections", election.id, { custom_logo: null });
    const fallbackContext = await newContext(browser);
    try {
      const fallbackPage = await fallbackContext.newPage();
      await openFrontendPage(
        fallbackPage,
        `${fixture.config.frontendUrl}/elections/wahlcheck/${fixture.municipality.slug}`,
      );
      await assertWahlcheckLogoLayout(fallbackPage, "Question step fallback");
    } finally {
      await fallbackContext.close();
      election = await fixture.admin.updateItem<Election>("elections", election.id, {
        custom_logo: customLogoId,
      });
    }
  });

  await runner.step("Wahlcheck: foreign-origin embed and standalone result links", async () => {
    const slug = fixture.municipality.slug;
    assert(slug, "The embed fixture needs a municipality slug");
    await assertWahlcheckEmbed(browser, fixture.config.frontendUrl, slug);
  });

  await runner.step("Wahlcheck: count two distinct completions in one browser session", async () => {
    await fixture.admin.updateItem<Election>("elections", election.id, {
      wahlcheck_completion_count: 0,
    });

    const secondLocalteam = await fixture.admin.createItem<{ id: string; slug: string }>("localteams", {
      name: `Automated Counter Localteam ${fixture.config.runId}`,
      municipality_name: `Automated Counter Municipality ${fixture.config.runId}`,
      slug: `automated-counter-${fixture.config.runId}`,
      status: "published",
    });
    await waitFor(
      "second municipality created for Wahlcheck counter regression",
      async () => {
        const municipalities = await fixture.admin.readItems<{ id: string }>("municipalities", {
          filter: { localteam_id: { _eq: secondLocalteam.id } },
          fields: ["id"],
          limit: 1,
        });
        return municipalities[0];
      },
      { timeoutMs: 45_000 },
    );

    const secondElection = await fixture.admin.createItem<Election>("elections", {
      descriptor: `Automated Counter Election ${fixture.config.runId}`,
      localteam: secondLocalteam.id,
      is_party_election: true,
      is_approved: true,
      is_public: true,
    });
    const secondQuestion = await fixture.admin.createItem<Question>("questions", {
      election: secondElection.id,
      status: "published",
      title: `Automated Counter Question ${fixture.config.runId}`,
      thesis: `Automated counter thesis ${fixture.config.runId}`,
    });
    const secondCandidate = await fixture.admin.createItem<Candidate>("candidate", {
      election: secondElection.id,
      name: `Hidden Party Candidate ${fixture.config.runId}`,
      salutation: "neutral",
      email: `automated-counter-candidate-${fixture.config.runId}@stadt-land-klima.de`,
      party: "SPD",
      has_answered: true,
    });
    await fixture.admin.createItem<Answer>("answers", {
      candidate: secondCandidate.id,
      question: secondQuestion.id,
      response: 2,
      explanation: `Automated counter explanation ${fixture.config.runId}`,
    });

    const context = await newContext(browser);
    const page = await context.newPage();
    try {
      await completeWahlcheckForCounterRegression(
        page,
        fixture,
        fixture.municipality.slug || fixture.localteam.slug,
        election.id,
        election.descriptor,
        generatedQuestions,
      );
      await completeWahlcheckForCounterRegression(
        page,
        fixture,
        secondLocalteam.slug,
        secondElection.id,
        secondElection.descriptor,
        [secondQuestion],
        {
          partyName: "SPD",
          hiddenCandidateName: secondCandidate.name,
        },
      );

      const [firstMarker, secondMarker] = await page.evaluate(
        ([firstElectionId, secondElectionId]) => [
          sessionStorage.getItem(`wahlcheck_completion_tracked_${firstElectionId}`),
          sessionStorage.getItem(`wahlcheck_completion_tracked_${secondElectionId}`),
        ],
        [election.id, secondElection.id],
      );
      assertEqual(firstMarker, "true", "The first election must keep its own session completion marker");
      assertEqual(secondMarker, "true", "The second election must get a separate session completion marker");

      const firstElectionAfterSecondCompletion = await readElection(fixture, election.id);
      const secondElectionAfterCompletion = await readElection(fixture, secondElection.id);
      assertEqual(
        firstElectionAfterSecondCompletion.wahlcheck_completion_count,
        1,
        "Completing a second Wahlcheck in the same session must not change the first counter again",
      );
      assertEqual(
        secondElectionAfterCompletion.wahlcheck_completion_count,
        1,
        "Completing a second Wahlcheck in the same session must increment its own counter",
      );
    } finally {
      await context.close();
    }
  });
}
