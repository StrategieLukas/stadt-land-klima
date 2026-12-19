import { assert } from "./assert.js";
import { waitFor } from "./wait.js";

const started = Date.now();
const inspected = new Set<string>();

/** Optional, isolated Mailpit only. The guard deliberately removes original recipients. */
export async function capturedMail(
  subject: string,
  containing?: string,
  base = process.env.TEST_MAILPIT_URL?.replace(/\/+$/, ""),
): Promise<{ HTML: string; Text: string; Subject: string }> {
  assert(base && ["localhost", "127.0.0.1"].includes(new URL(base).hostname), "Mail capture must be local");
  const message = await waitFor("matching message in the test SMTP capture", async () => {
    const response = await fetch(`${base}/api/v1/messages?limit=200`, { redirect: "error" });
    assert(response.ok, "Test SMTP capture must be reachable");
    const data = (await response.json()) as {
      messages: Array<{
        ID: string;
        Created: string;
        Subject: string;
        To?: Array<{ Address: string }>;
        Cc?: Array<{ Address: string }>;
        Bcc?: Array<{ Address: string }>;
        Snippet?: string;
      }>;
    };
    return data.messages.find(
      (item) =>
        item.Subject === subject &&
        Date.parse(item.Created) >= started &&
        !inspected.has(item.ID) &&
        (!containing || item.Snippet?.includes(containing)),
    );
  });
  assert(
    message.To?.length === 1 &&
      message.To[0]?.Address === "accounts+staging@stadt-land-klima.de" &&
      !message.Cc?.length &&
      !message.Bcc?.length,
    "Only the simulation mailbox may receive captured mail",
  );
  inspected.add(message.ID);
  const response = await fetch(`${base}/api/v1/message/${encodeURIComponent(message.ID)}`, { redirect: "error" });
  assert(response.ok, "Captured mail content must be readable");
  return response.json();
}
