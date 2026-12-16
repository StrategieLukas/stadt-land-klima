import { readFile } from "node:fs/promises";
import { assert } from "../lib/assert.js";
import type { TestFixture } from "../lib/fixture.js";
import type { TestRunner } from "../lib/runner.js";
import { waitFor } from "../lib/wait.js";

export async function runAssetTransformFlow(runner: TestRunner, fixture: TestFixture) {
  await runner.step("Assets: only folderless images publish automatically at their original URL", async () => {
    const { admin, config } = fixture;
    const folder = await admin.request<{ id: string }>("POST", "/folders", {
      body: { name: `asset-destination-${config.runId}` },
    });
    const files: string[] = [];
    try {
      const png = await readFile(new URL("../fixtures/tour-portrait.png", import.meta.url));
      const selected = await admin.uploadFile<{ id: string }>(
        "selected.png",
        "image/png",
        png,
        "Selected folder",
        folder.id,
      );
      files.push(selected.id);
      const text = await admin.uploadFile<{ id: string }>("notes.txt", "text/plain", Buffer.from("notes"), "Notes");
      files.push(text.id);
      const image = await admin.uploadFile<{ id: string }>("automatic.png", "image/png", png, "Automatic publication");
      files.push(image.id);

      const asset = (id: string) => fetch(`${config.backendUrl}/assets/${id}`);
      const fileFolder = async (id: string) =>
        (await admin.request<{ folder: string | null }>("GET", `/files/${id}`, { query: { fields: "folder" } })).folder;
      await waitFor("automatic publication of the uploaded image", () => fileFolder(image.id));
      const response = await asset(image.id);
      assert(response.ok && response.headers.get("content-type") === "image/png", "Original image URL must be public");
      assert((await response.arrayBuffer()).byteLength > 0, "Public image must contain bytes");
      assert((await fileFolder(selected.id)) === folder.id, "Explicit folder must be preserved");
      assert((await fileFolder(text.id)) === null, "Non-image uploads must retain their original location");
      for (const id of [selected.id, text.id]) {
        const denied = await asset(id);
        await denied.arrayBuffer();
        assert([401, 403, 404].includes(denied.status), "Files outside the public folder must stay restricted");
      }
    } finally {
      for (const id of files) await admin.request("DELETE", `/files/${id}`);
      await admin.request("DELETE", `/folders/${folder.id}`);
    }
  });

  await runner.step("Assets: normal uncached transform burst works and oversized output is refused", async () => {
    const token = await fixture.admin.login(fixture.config.env.ADMIN_EMAIL!, fixture.config.env.ADMIN_PASSWORD!);
    const file = await fixture.admin.uploadFile<{ id: string }>(
      `asset-limits-${fixture.config.runId}.png`,
      "image/png",
      await readFile(new URL("../fixtures/tour-portrait.png", import.meta.url)),
      "Disposable transform fixture",
    );
    try {
      const base = fixture.config.backendUrl + "/assets/" + file.id;
      const headers = { Authorization: `Bearer ${token}` };
      const results = await Promise.all(
        Array.from({ length: 8 }, async (_, index) => {
          const response = await fetch(base + `?width=${240 + index}&height=160&fit=cover`, { headers });
          const bytes = await response.arrayBuffer();
          return {
            status: response.status,
            image: response.headers.get("content-type")?.startsWith("image/"),
            bytes: bytes.byteLength,
          };
        }),
      );
      assert(
        results.every((result) => result.status === 200 && result.image && result.bytes > 0),
        "Normal image bursts must not fail: " + JSON.stringify(results),
      );
      // 4097×1 is harmless even on an unpatched server; never probe giant rasters.
      const oversized = await fetch(base + "?width=4097&height=1", { headers });
      await oversized.arrayBuffer();
      assert(oversized.status === 400, "The pinned-runtime guard rejects output dimensions above 4096");
    } finally {
      await fixture.admin.request("DELETE", "/files/" + file.id);
    }
  });
}
