import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSources, inspectSource, sourceInventory, publicAddress } from "./ratingSources.ts";

const row = {
  rating: "r",
  team: "t",
  catalog: "c",
  measure: "m",
  source: "Siehe https://stadt.example/bericht#seite1, https://stadt.example/bericht#seite2.",
};
test("group duplicate links without losing rating or team references and avoid requests during inventory", async () => {
  const rows = [row, { ...row, team: "other", rating: "r2" }];
  const links = sourceInventory(rows);
  assert.equal(links.size, 1);
  assert.deepEqual(
    links.get("https://stadt.example/bericht")?.map((ref) => ref.rating),
    ["r", "r2"],
  );
  const inventory = await checkSources(rows, false, new Map(), async () => {
    throw new Error("unexpected request");
  });
  assert.equal(inventory[0].state, "unchecked");
  assert.equal(JSON.stringify(inventory).includes("Siehe"), false);
  assert.equal(sourceInventory([{ ...row, source: "docs@example.org and ftp://files.example/doc" }]).size, 0);
});
test("rating source checker refuses private address ranges, embedded credentials and redirect escapes", async () => {
  for (const address of [
    "127.0.0.1",
    "0.0.0.0",
    "10.0.0.2",
    "192.168.9.4",
    "169.254.169.254",
    "100.64.0.2",
    "::1",
    "fc00::4",
    "fe80::a",
    "::ffff:127.0.0.1",
    "2001:db8::1",
    "64:ff9b::1",
  ])
    assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress("93.184.216.34"), true);
  for (const href of [
    "https://user:pass@example.org",
    "http://[::1]/",
    "http://0x7f000001/",
    "https://host.local",
    "http://localhost/",
    "file:///etc/hosts",
    "https://example.org:8443/path",
  ]) {
    let count = 0;
    assert.equal(
      (
        await inspectSource(href, async () => {
          count++;
          return { status: 200 };
        })
      ).state,
      "blocked",
    );
    assert.equal(count, 0);
    assert.equal(
      (await inspectSource("https://stadt.example", async () => ({ status: 302, location: href }))).state,
      "blocked",
    );
  }
});
test("dead, uncertain, changed and recovered sources are distinct", async () => {
  const url = "https://stadt.example/bericht";
  for (const status of [404, 410, 401, 403, 429, 500])
    assert.equal(
      (await inspectSource(url, async () => ({ status }))).state,
      [404, 410].includes(status) ? "dead" : "review",
    );
  assert.equal(
    (
      await inspectSource(url, async () => {
        throw new Error();
      })
    ).state,
    "unreachable",
  );
  assert.equal((await inspectSource(url, async () => ({ status: 301, location: "/next" }))).state, "review");
  assert.equal(
    (
      await inspectSource(url, async (u) =>
        u.pathname === "/next" ? { status: 200 } : { status: 302, location: "/next" },
      )
    ).state,
    "ok",
  );
  const previous = new Map([[url, "old"]]);
  for (const digest of [undefined, "old", "new"]) {
    const [result] = await checkSources([row], true, previous, async () => ({ state: "ok", digest }));
    assert.ok("changed" in result);
    assert.equal(result.changed, digest ? digest === "new" : null);
    assert.equal(result.lastDigest, digest ?? "old");
  }
});
