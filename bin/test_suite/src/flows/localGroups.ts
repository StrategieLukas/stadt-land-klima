import { equal, rejects } from "node:assert/strict";
import type { DirectusClient } from "../lib/directus.js";

export async function assertLocalGroups(admin: DirectusClient) {
  const logoFolder = "64d8f39b-4561-48d3-9667-c2691c5ffaea";
  const { meta } = await admin.request<{ meta: { options: { folder: string } } }>("GET", "/fields/local_groups/logo");
  equal(meta.options.folder, logoFolder);
  const links: string[] = [];
  const group = await admin.createItem<{ id: string; url: string; status: string }>("local_groups", {
    name: "Temporary local group",
    url: "example.org/group",
  });
  async function upload(folder?: string) {
    const file = await admin.uploadFile<{ id: string }>(
      "group.svg",
      "image/svg+xml",
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'),
      "Local group fixture",
      folder,
    );
    links.push(file.id);
    return file.id;
  }
  const update = (payload: Record<string, unknown>) =>
    admin.updateItem<{ logo: string | null }>("local_groups", group.id, payload);
  try {
    equal(group.url, "https://example.org/group");
    equal(group.status, "draft");
    await rejects(update({ status: "published" }), /400.*Logo/);
    await rejects(update({ url: "https://user:password@example.org" }), /400.*HTTP/);
    await rejects(update({ status: "bad" }), /400.*Entwurf/);
    await rejects(update({ logo: await upload() }), /400.*local_group_logos/);
    const first = await upload(logoFolder);
    equal((await update({ logo: { id: first } })).logo, first);
    await update({ status: "published" });
    const replacement = await upload(logoFolder);
    equal((await update({ logo: replacement })).logo, replacement);
    await rejects(update({ logo: null }), /400.*Logo/);
    await rejects(update({ logo: { id: first, title: "Nested change" } }), /400.*local_group_logos/);
    equal((await update({ status: "draft", logo: null })).logo, null);
  } finally {
    await admin.deleteItem("local_groups", group.id);
    for (const id of links) await admin.request("DELETE", `/files/${id}`);
  }
}
