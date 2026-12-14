import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

type Transport = {
  verify(): Promise<boolean>;
  sendMail(message: { from: string; to: string; subject: string; text: string }): Promise<{ accepted: string[] }>;
  close(): void;
};
type SmtpOptions = {
  auth?: { user?: string; pass?: string };
  host?: string;
  port?: number;
  ignoreTLS?: boolean;
  tls?: { rejectUnauthorized?: boolean };
};
type Smtp = { options: SmtpOptions; from: string; createTransport(options: SmtpOptions): Transport };

// Use the same pinned Directus mail settings, including its private file loader and TLS options.
// A separate short-lived transport avoids touching the application's connection pool.
async function configuredSmtp(): Promise<Smtp> {
  const root = createRequire("/directus/package.json");
  const api = createRequire(root.resolve("@directus/api/package.json"));
  const { useEnv } = api("@directus/env") as { useEnv(): Record<string, unknown> };
  const env = useEnv();
  if (env.EMAIL_TRANSPORT !== "smtp" || typeof env.EMAIL_FROM !== "string") throw new Error("SMTP required");
  const moduleUrl = new URL("./dist/mailer.js", pathToFileURL(root.resolve("@directus/api/package.json")));
  const { default: getMailer } = (await import(moduleUrl.href)) as {
    default(): { options: SmtpOptions; close(): void };
  };
  const mailer = getMailer();
  const options = mailer.options;
  mailer.close();
  const { createTransport } = api("nodemailer") as Pick<Smtp, "createTransport">;
  return { options, from: env.EMAIL_FROM, createTransport };
}

export async function probeMail(
  mode: string,
  recipient: string,
  load: () => Promise<Smtp> = configuredSmtp,
): Promise<"ok" | "configuration" | "authentication" | "connection" | "submission"> {
  if (mode !== "smtp" && mode !== "delivery") return "configuration";
  if (mode === "delivery" && !/^[a-z0-9._+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,63}$/i.test(recipient))
    return "configuration";
  let transport: Transport | undefined;
  try {
    const { options, from, createTransport } = await load();
    if (
      !options.host ||
      !options.port ||
      !options.auth?.user ||
      !options.auth.pass ||
      options.ignoreTLS ||
      options.tls?.rejectUnauthorized === false ||
      !from
    )
      return "configuration";
    const settings = {
      ...options,
      pool: false,
      requireTLS: true,
      forceAuth: true,
      debug: false,
      logger: false,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    };
    transport = createTransport(settings);
    if (mode === "smtp") return (await transport.verify()) ? "ok" : "connection";
    const sent = await transport.sendMail({
      from,
      to: recipient,
      subject: "SLK mail delivery check",
      text: "Scheduled synthetic delivery check.",
    });
    return sent.accepted.includes(recipient) ? "ok" : "submission";
  } catch (error) {
    if (!transport) return "configuration";
    if (
      error &&
      typeof error === "object" &&
      (("code" in error && error.code === "EAUTH") || ("responseCode" in error && error.responseCode === 535))
    )
      return "authentication";
    return mode === "delivery" ? "submission" : "connection";
  } finally {
    transport?.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const mode = process.argv[2] ?? "";
  const result = await probeMail(mode, mode === "delivery" ? readFileSync(0, "utf8").trim() : "").catch(
    () => "configuration",
  );
  process.stdout.write(result + "\n");
}
