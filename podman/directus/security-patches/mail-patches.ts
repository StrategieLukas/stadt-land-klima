/** Guard the shared transport and propagate sanitized mail flow failures. */
export const mailPatches: { file: string; sha256: string; replacements: [string, string][] }[] = [
  {
    file: "dist/mailer.js",
    sha256: "a3e3b645ccc59ed970b00eb4f18bf013083dc437e9628994a2916793bd5e5ede",
    replacements: [
      [
        '\tconst transportName = env["EMAIL_TRANSPORT"].toLowerCase();',
        `  // Validate before Directus caches a transport. Both staging and production
  // use the production build profile.
  let live = false;
  try {
    const site = new URL(process.env.PUBLIC_URL);
    live = process.env.SMTP_SEND_MODE === "live" &&
      process.env.SLK_ENV === "production" && process.env.SLK_DEPLOYMENT_TARGET === "production" &&
      site.protocol === "https:" && !site.username && !site.password &&
      ["https://stadt-land-klima.de", "https://www.stadt-land-klima.de"].includes(site.origin);
  } catch { /* Missing or malformed site identity stays simulated. */ }

  const sink = process.env.SMTP_SIMULATED_MAIL_ADDRESS;
  if (!live && !require("zod").email().max(254).safeParse(sink).success)
    throw new Error("SMTP_SIMULATED_MAIL_ADDRESS must be one mailbox");
  const MailComposer = live ? null : require("nodemailer/lib/mail-composer");
  const transportName = env["EMAIL_TRANSPORT"].toLowerCase();`,
      ],
      [
        "\treturn transporter;\n}",
        `  if (!live) {
    transporter.use("compile", (mail, next) => {
      const { from, sender, replyTo, to, cc, bcc, subject, text, html, attachments } = mail.data;
      // Preserve rejection of malformed address objects instead of reporting success.
      for (const field of [to, cc, bcc]) {
        if (field == null) continue;
        for (const address of Array.isArray(field) ? field : [field]) {
          if (typeof address !== "string" && typeof address?.address !== "string")
            return next(new Error("Invalid mail recipient"));
        }
      }
      if (subject != null && typeof subject !== "string")
        return next(new Error("Invalid mail subject"));

      // Compose the post-filter message locally. Never accept raw MIME, arbitrary
      // headers, an envelope or delivery options from the caller.
      const safety = { disableFileAccess: true, disableUrlAccess: true };
      const failed = () => next(new Error("Could not compose simulated email"));
      try {
        const original = new MailComposer({
          from: from || env.EMAIL_FROM, sender, replyTo, to, cc, bcc,
          subject, text, html, attachments, ...safety
        }).compile();
        // Preserve blind recipients only inside the private preview.
        original.keepBcc = true;
        original.build((error, content) => {
          if (error) return failed();
          mail.data = {
            from: env.EMAIL_FROM, to: sink, replyTo: sink,
            envelope: { from: env.EMAIL_FROM, to: [sink] },
            subject,
            text: "Dies ist eine Testmail aus der Staging-Umgebung.\\r\\nDie Originalnachricht findest du im Anhang.",
            attachments: [{
              filename: "original.eml", contentType: "message/rfc822", contentDisposition: "attachment", content
            }],
            ...safety
          };
          next();
        });
      } catch {
        failed();
      }
    });
    transporter.use("stream", (mail, next) => {
      const recipients = mail.message.getEnvelope().to;
      if (recipients.length !== 1 || recipients[0] !== sink)
        return next(new Error("Unsafe simulated mail envelope"));
      next();
    });
  }
  // Integrations must use the same decision before preparing external state.
  Object.defineProperty(transporter, "slkSendMode", { value: live ? "live" : "simulated" });
  return transporter;
}`,
      ],
    ],
  },
  {
    file: "dist/operations/mail/index.js",
    sha256: "07c28825efa9fbd74af71a9d86a66887254e697e11f2b99a43aeb2155a17ab5d",
    replacements: [
      [
        '\t\tmailService.send(mailObject).catch((error) => {\n\t\t\tlogger.error(error, "Could not send mail in \\"mail\\" operation");\n\t\t});',
        `\t\ttry {
      // Await transport acceptance; a cancelled mail filter is not a successful send.
      if (await mailService.send(mailObject) == null) throw new Error("Mail send cancelled");
    } catch {
      logger.error({event: "directus.mail.send_failed", userId: accountability?.user ?? null, actorType: accountability?.user ? "user" : "system", severity: "error"}, "Mail transport did not accept the message");
      throw new Error("Mail transport did not accept the message");
    }`,
      ],
    ],
  },
];
