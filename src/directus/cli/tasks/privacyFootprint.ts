import { lstat, open, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type Subject = { caseReference: string; userId?: string; email?: string };
type Row = Record<string, unknown>;

function record(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSubject(value: unknown): Subject {
  if (
    !record(value) ||
    Object.keys(value).some((key) => !["caseReference", "userId", "email"].includes(key)) ||
    typeof value.caseReference !== "string" ||
    !/^[a-zA-Z0-9-]{8,64}$/.test(value.caseReference) ||
    (value.userId !== undefined &&
      (typeof value.userId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.userId))) ||
    (value.email !== undefined &&
      (typeof value.email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) ||
        value.email.length > 255)) ||
    (!value.userId && !value.email)
  ) {
    throw new Error("Provide a case reference and an authorised actor UUID or email in the private request file.");
  }
  return {
    caseReference: value.caseReference,
    userId: typeof value.userId === "string" ? value.userId.toLowerCase() : undefined,
    email: value.email as string | undefined,
  };
}

export async function collectPrivacyFootprint(
  subject: Subject,
  read: (path: string, fields: string, filter: Row) => Promise<Row[]>,
) {
  const requested = subject.email?.toLowerCase();
  // Directus has no case-insensitive equality operator. Discard all non-exact
  // candidates before using an account ID or adding a record to the report.
  const matches = (value: unknown, email: string) => typeof value === "string" && value.toLowerCase() === email;
  const rows = await read(
    "/users",
    "id,first_name,last_name,email,phone,title,status,last_access",
    subject.userId ? { id: { _eq: subject.userId } } : { email: { _icontains: requested } },
  );
  const accounts = rows.filter((row) =>
    subject.userId ? row.id === subject.userId : requested && matches(row.email, requested),
  );
  if (accounts.length > 1 || (subject.userId && accounts.length !== 1))
    throw new Error("The requested account could not be verified in Directus.");
  const accountEmail = accounts[0]?.email;
  if (subject.userId && requested && !matches(accountEmail, requested))
    throw new Error("The supplied address does not match the verified account.");
  const email = requested ?? (typeof accountEmail === "string" ? accountEmail.toLowerCase() : undefined);
  const scope: Array<{ key: string; path: string; fields: string; filter: Row; emailField?: string }> = [];
  if (email) {
    for (const [collection, match, fields] of [
      ["feedback", "sender_contact", "id,case_reference,type,title,content,status,date_created"],
      ["form_responses", "sender_email", "id,form_title,page_path,response_data,status,date_created"],
      ["articles", "submitter_email", "id,title,status,image,image_credits,date_created"],
      ["candidate", "email", "id,election,name,party,has_answered"],
      ["election_mail_deliveries", "recipient", "id,election,mail_kind,delivery_state,reserved_at,completed_at"],
    ] as const) {
      scope.push({
        key: collection,
        path: `/items/${collection}`,
        fields,
        emailField: match,
        filter: { [match]: { _icontains: email } },
      });
    }
  }

  const accountIds = accounts.map(({ id }) => id);
  if (accountIds.length) {
    for (const [collection, field, fields] of [
      ["editors", "user_id", "id,localteam_id,organisation,date_created"],
      ["junction_directus_users_localteams", "directus_users_id", "id,localteam_id,receive_mail"],
      ["user_consent", "user_id", "id,consent_target,date_created,accepted_language,accepted_text_hash"],
      ["ratings_measures", "user_updated", "id,localteam_id,measure_id,date_updated"],
      ["directus_files", "uploaded_by", "id,title,folder,uploaded_on"],
    ] as const) {
      scope.push({
        key: collection,
        path: collection === "directus_files" ? "/files" : `/items/${collection}`,
        fields,
        filter: { [field]: { _in: accountIds } },
      });
    }
    scope.push({
      key: "activity",
      path: "/activity",
      fields: "id,action,timestamp,collection,item",
      filter: { user: { _in: accountIds } },
    });
  }

  const records = Object.fromEntries(
    await Promise.all(
      scope.map(async ({ key, path, fields, filter, emailField }) => {
        if (!emailField || !email) return [key, await read(path, fields, filter)];
        const includeMatch = fields.split(",").includes(emailField);
        const candidates = await read(path, includeMatch ? fields : fields + "," + emailField, filter);
        const records = candidates.filter((row) => matches(row[emailField], email));
        return [key, includeMatch ? records : records.map(({ [emailField]: _match, ...row }) => row)];
      }),
    ),
  );
  return { caseReference: subject.caseReference, collectedAt: new Date().toISOString(), accounts, records };
}

async function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || process.argv.length !== 4)
    throw new Error("Usage: node privacyFootprint.ts /private/request.json /private/review.json");
  const metadata = await lstat(input);
  if (
    !metadata.isFile() ||
    metadata.uid !== process.getuid?.() ||
    (metadata.mode & 0o077) !== 0 ||
    metadata.size > 4096
  )
    throw new Error("Use an owner-only regular request file, at most 4 KiB.");

  const subject = parseSubject(JSON.parse(await readFile(input, "utf8")) as unknown);
  const origin = new URL(process.env.DIRECTUS_URL || "http://127.0.0.1:8055");
  const token = process.env.CLI_DIRECTUS_STATIC_TOKEN;
  if (
    !token ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    !["http:", "https:"].includes(origin.protocol) ||
    (origin.protocol !== "https:" && !["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname))
  )
    throw new Error("A private Directus administrator credential and approved service origin are required.");

  async function read(path: string, fields: string, filter: Row): Promise<Row[]> {
    const url = new URL(path, origin);
    url.searchParams.set("fields", fields);
    url.searchParams.set("filter", JSON.stringify(filter));
    url.searchParams.set("sort", "id");
    url.searchParams.set("limit", "100");
    const rows: Row[] = [];
    do {
      url.searchParams.set("offset", String(rows.length));
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`The checked Directus read for ${path} returned HTTP ${response.status}.`);
      const result: unknown = await response.json();
      if (!record(result) || !Array.isArray(result.data) || !result.data.every(record))
        throw new Error("Directus returned an unexpected response.");
      if (!result.data.length) return rows;
      rows.push(...result.data);
    } while (rows.length <= 2000);
    throw new Error("The result exceeded 2,000 records. Narrow the lookup and review it manually.");
  }

  const footprint = await collectPrivacyFootprint(subject, read);
  const file = await open(output, "wx", 0o600);
  try {
    await file.writeFile(JSON.stringify(footprint, null, 2) + "\n");
  } finally {
    await file.close();
  }
  console.info("Private review export created.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error && error.name === "Error" ? error.message : "The private export failed.");
    process.exitCode = 1;
  });
}
