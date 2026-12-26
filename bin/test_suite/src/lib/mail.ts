import { fileURLToPath } from "node:url";
import PostalMime from "postal-mime";
import { assert } from "./assert.js";
import { parseEnvFile } from "./config.js";
import { waitFor } from "./wait.js";

const started = Date.now();
const inspected = new Set<string>();

/** Optional, isolated Mailpit only. Match private content inside the attached original. */
export async function capturedMail(
  env: Record<string, string>,
  subject: string,
  containing?: string,
  base = process.env.TEST_MAILPIT_URL?.replace(/\/+$/, ""),
): Promise<{ HTML: string; Text: string; Subject: string }> {
  assert(base && ["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Mail capture must be local");
  const sink =
    env.SMTP_SIMULATED_MAIL_ADDRESS ??
    parseEnvFile(fileURLToPath(new URL("../../../../src/directus/.env.example", import.meta.url)))
      .SMTP_SIMULATED_MAIL_ADDRESS;
  assert(sink, "Expected simulation address is missing");
  return waitFor("matching message in the test SMTP capture", async () => {
    const response = await fetch(`${base}/api/v1/messages?limit=200`, { redirect: "error" });
    assert(response.ok, "Test SMTP capture must be reachable");
    const data = (await response.json()) as {
      messages: Array<{ ID: string; Created: string; Subject: string }>;
    };
    for (const item of data.messages) {
      if (item.Subject !== subject || Date.parse(item.Created) < started || inspected.has(item.ID)) continue;
      const raw = await fetch(`${base}/api/v1/message/${encodeURIComponent(item.ID)}/raw`, { redirect: "error" });
      assert(raw.ok, "Captured mail content must be readable");
      const wrapper = await PostalMime.parse(await raw.arrayBuffer(), { forceRfc822Attachments: true });
      assert(
        wrapper.to?.length === 1 && wrapper.to[0]?.address === sink && !wrapper.cc?.length && !wrapper.bcc?.length,
        "Only the simulation mailbox may receive captured mail",
      );
      const [attachment] = wrapper.attachments;
      assert(
        wrapper.attachments.length === 1 &&
          attachment?.mimeType === "message/rfc822" &&
          attachment.filename === "original.eml" &&
          attachment.disposition === "attachment",
        "Simulated mail must attach exactly one original email",
      );
      const original = await PostalMime.parse(attachment.content);
      assert(original.subject === subject, "Attached message must preserve the subject");
      const { html = "", text = "" } = original;
      if (containing && !html.includes(containing) && !text.includes(containing)) continue;
      inspected.add(item.ID);
      return { HTML: html, Text: text, Subject: original.subject };
    }
  });
}
