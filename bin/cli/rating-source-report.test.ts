import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { saveSourceReport } from "./rating-source-report.ts";

test("source reports retain a private baseline through failed or truncated checks", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "slk-source-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = JSON.stringify({ sources: [{ url: "https://example.org" }] });
  assert.equal(
    saveSourceReport(dir, (previous) => {
      assert.deepEqual(JSON.parse(previous), { sources: [] });
      return first;
    }),
    1,
  );
  assert.equal(statSync(join(dir, "latest.json")).mode & 0o777, 0o600);
  assert.throws(() => saveSourceReport(dir, () => "{"));
  assert.throws(() =>
    saveSourceReport(dir, () => {
      throw new Error("CMS unavailable");
    }),
  );
  saveSourceReport(dir, (previous) => {
    assert.equal(previous, first);
    return first;
  });
});
