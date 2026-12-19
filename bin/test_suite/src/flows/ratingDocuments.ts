import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Browser } from "playwright";
import { gotoDirectusContent, loginDirectus, newContext } from "../lib/browser.js";
import type { TestFixture } from "../lib/fixture.js";

/** Only run against the disposable team. Uploading must never publish a file or silently edit the source. */
export async function assertRatingDocuments(browser: Browser, fixture: TestFixture, rating: string) {
  const member = fixture.localteamMember;
  const backend = fixture.config.backendUrl;
  const context = await newContext(browser, { reducedMotion: "reduce" });
  const page = await context.newPage();
  const url = backend + "/rating-documents/" + rating;
  const title = "Interner Bericht " + fixture.config.runId;
  const citation = title + ", 2026-01-08, S. 4";
  const file = Buffer.from("%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n9\n%%EOF\n");
  try {
    await loginDirectus(page, backend, member.email, member.password);
    await gotoDirectusContent(page, backend, "ratings_measures", rating);
    const documents = page.getByTestId("rating-documents");
    const source = page.locator("textarea").filter({ visible: true });
    const original = await source.evaluateAll((items) =>
      items
        .map((item) => (item as HTMLTextAreaElement).value)
        .find((value) => value.startsWith("https://stadt-land-klima.de/automated-test/")),
    );
    assert.ok(original);
    await documents
      .locator("input[type=file]")
      .setInputFiles({ name: "private.pdf", mimeType: "application/pdf", buffer: file });
    await documents.getByLabel("Dokumenttitel für die Quellenangabe").fill(title);
    await documents.locator("input[type=date]").fill("2026-01-08");
    await documents.getByLabel("Seite oder Abschnitt").fill("S. 4");
    const uploaded = page.waitForResponse(
      (response) => response.url() === url && response.request().method() === "POST",
    );
    await documents.getByRole("button", { name: "PDF intern speichern" }).click();
    const response = await uploaded;
    assert.equal(response.status(), 201);
    const { data } = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ["created_at", "document_date", "id", "locator", "title"]);
    await documents.getByText(citation, { exact: true }).waitFor();
    const fileUrl = url + "/" + data.id;
    const headers = { "X-SLK-Documents": "1" };
    assert.equal((await fetch(fileUrl, { headers })).status, 403);
    const outsider = fixture.wahlcheckAdmin;
    const token = await outsider.client.login(outsider.email, outsider.password);
    const otherHeaders = { ...headers, Authorization: "Bearer " + token };
    for (const method of ["GET", "DELETE"])
      assert.equal((await fetch(fileUrl, { headers: otherHeaders, method })).status, 403);
    await assert.rejects(member.client.readItem("rating_documents", data.id, ["payload"]), /403/);
    const request = page.waitForResponse((response) => response.url() === fileUrl);
    const download = page.waitForEvent("download");
    await documents.getByRole("button", { name: "PDF herunterladen" }).click();
    const content = await request;
    assert.match(content.headers()["cache-control"], /no-store/);
    assert.match(content.headers()["content-disposition"], /^attachment/);
    assert.deepEqual(await readFile(await (await download).path()), file);
    const textValues = () => source.evaluateAll((items) => items.map((item) => (item as HTMLTextAreaElement).value));
    assert.ok((await textValues()).includes(original));
    await documents.getByRole("button", { name: "Quellenangabe übernehmen" }).click();
    assert.ok((await textValues()).includes(original + "\n" + citation));
    page.once("dialog", (dialog) => void dialog.accept());
    await documents.getByRole("button", { name: "PDF löschen" }).click();
    await documents.getByText(citation, { exact: true }).waitFor({ state: "detached" });
    assert.ok((await textValues()).includes(original + "\n" + citation));
    const dialogue = page.getByTestId("rating-dialogue");
    await dialogue.getByText("Entwurf gespeichert", { exact: true }).waitFor();
    const saved = await member.client.readItem<{ source: string; assessment_draft: { fields: { source: string } } }>(
      "ratings_measures",
      rating,
      ["source", "assessment_draft"],
    );
    assert.equal(saved.source, original, "Only a normal rating save can change the public citation");
    assert.equal(saved.assessment_draft.fields.source, original + "\n" + citation);
    await assert.rejects(outsider.client.readItem("ratings_measures", rating, ["assessment_draft"]), /403/);
    const reopened = await context.newPage();
    await gotoDirectusContent(reopened, backend, "ratings_measures", rating);
    await reopened.getByTestId("rating-dialogue").getByText("Entwurf geladen", { exact: true }).waitFor();
    const restored = await reopened
      .locator("textarea:visible")
      .evaluateAll((items) => items.map((item) => (item as HTMLTextAreaElement).value));
    assert.ok(restored.includes(original + "\n" + citation));
  } finally {
    await context.close();
  }
}
