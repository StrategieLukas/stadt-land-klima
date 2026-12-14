import { test } from "node:test";
import assert from "node:assert/strict";
import { probeMail } from "./mailProbe.ts";

function fixture() {
  const actions: string[] = [];
  const options = { host: "smtp.invalid", port: 2465, auth: { user: "fixture", pass: "private" } };
  const load = async () => ({
    from: "sender@example.org",
    options,
    createTransport(settings: { port?: number }) {
      assert.equal(settings.port, 2465);
      assert.ok("requireTLS" in settings && settings.requireTLS);
      assert.ok("forceAuth" in settings && settings.forceAuth);
      return {
        async verify() {
          actions.push("verify");
          return true;
        },
        async sendMail(message: { to: string; subject: string; text: string }) {
          actions.push("send");
          assert.doesNotMatch(message.text + message.subject, /private|smtp.invalid|@/);
          return { accepted: [message.to] };
        },
        close() {
          actions.push("closed");
        },
      };
    },
  });
  return { actions, load };
}

test("SMTP verification never sends and only delivery mode can use one dedicated address", async () => {
  const { actions, load } = fixture();
  assert.equal(await probeMail("smtp", "", load), "ok");
  assert.deepEqual(actions, ["verify", "closed"]);
  for (const recipient of ["", "a@b.test,c@d.test", "a@b.test\r\nBcc: other@example.org"]) {
    assert.equal(await probeMail("delivery", recipient, load), "configuration");
  }
  assert.equal(await probeMail("delivery", "check@example.org", load), "ok");
  assert.deepEqual(actions, ["verify", "closed", "send", "closed"]);
});

test("SMTP probe classifies authentication and network failures without reporting provider text", async () => {
  for (const code of ["EAUTH", "ECONNREFUSED", "ETIMEDOUT"]) {
    const { actions, load } = fixture();
    const config = await load();
    const error = Object.assign(new Error("provider private text"), { code });
    const createTransport = () => ({
      async verify(): Promise<boolean> {
        throw error;
      },
      async sendMail(): Promise<never> {
        throw error;
      },
      close() {
        actions.push("closed");
      },
    });
    const failing = async () => ({ ...config, createTransport });
    assert.equal(await probeMail("smtp", "", failing), code === "EAUTH" ? "authentication" : "connection");
    assert.equal(
      await probeMail("delivery", "check@example.org", failing),
      code === "EAUTH" ? "authentication" : "submission",
    );
    assert.deepEqual(actions, ["closed", "closed"]);
  }
});

test("missing credentials, TLS bypass and an unaccepted recipient cannot pass the mail probe", async () => {
  const { load } = fixture();
  const config = await load();
  for (const extra of [{ ignoreTLS: true }, { tls: { rejectUnauthorized: false } }, { auth: { user: "", pass: "" } }]) {
    const unsafe = async () => ({ ...config, options: { ...config.options, ...extra } });
    assert.equal(await probeMail("smtp", "", unsafe), "configuration");
  }
  const rejected = async () => ({
    ...config,
    createTransport: () => ({
      async verify() {
        return true;
      },
      async sendMail() {
        return { accepted: [] };
      },
      close() {},
    }),
  });
  assert.equal(await probeMail("delivery", "check@example.org", rejected), "submission");
});
