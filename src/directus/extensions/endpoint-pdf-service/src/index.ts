import { assessmentTime } from "../../../../frontend/shared/assessmentTime.ts";
import { municipalityAssessmentHref } from "../../../../frontend/shared/municipalityLinks.ts";
import { categoryComparison, type ComparisonScore } from "./comparison.ts";
import { reportSectors } from "./polarChart.ts";
import { readSectorIcon } from "../../shared/sectorIcon.ts";
import { extensionDiagnostic } from "../../shared/securityLogger.ts";
import { municipalityType } from "../../../../frontend/shared/municipalityClassification.ts";
import path from "path";
import { catalogFilename, reportFilename, inlinePdfDisposition } from "./filename.ts";
import { execFile } from "child_process";
import { promisify } from "util";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { convert } from "html-to-text";
import type { Request, Response, Router } from "express";
import { readMeasureCatalog } from "./measureCatalog.ts";
import type {
  Accountability,
  ApiExtensionContext,
  SchemaOverview,
  AbstractService,
  FieldFilter,
} from "@directus/types";

type ItemsService = AbstractService;
type Schema = SchemaOverview;

const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MAX_PDF_BUFFER = 50 * 1024 * 1024; // 50 MB
const PDF_COMPILE_TIMEOUT_MS = 30_000; // 30 seconds

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MunicipalityScore {
  comparison?: ReturnType<typeof categoryComparison>;
  assessmentUrl?: string;
  id: string;
  assessedAt?: ReturnType<typeof assessmentTime>;
  published: boolean;
  catalog_version: { hidden: boolean; name: string };
  date_updated: string;
  score_total: number;
  sector_scores: Record<string, number | null> | null;
  sectors?: ReturnType<typeof reportSectors>;
  percentage_rated: number;
  rank: number;
  municipality: {
    status: string;
    id: number;
    name: string;
    slug: string;
    localteam_id: string;
    municipality_type: string;
    population?: number | string | null;
    state: string;
    overall_status_comment: string | null;
  };
}

interface Sector {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  report_title: string | null;
  sort: number | null;
  report_sort: number | null;
  icon: Parameters<typeof readSectorIcon>[0];
  icon_dark: Parameters<typeof readSectorIcon>[0];
}

interface Measure {
  id: string;
  measure_id: string;
  weight: number | null;
  sector_id: Sector | null;
}

interface RatingMeasure {
  assessment_edited_at?: string | null;
  date_created?: string | null;
  measure_id: string;
  rating?: string | number | null;
  applicable: boolean;
  url?: string;
  measure?: Measure;
}

interface MeasureText {
  description_benefit?: string;
}

interface AuthenticatedRequest extends Request {
  accountability?: { admin: boolean; role: string | null };
  params: { slug: string; version: string };
  body: { measure_text?: MeasureText[]; includeSectors?: boolean };
}

interface ExtensionContext {
  database: ApiExtensionContext["database"];
  services: { ItemsService: new (...args: any[]) => ItemsService };
  getSchema: () => Promise<Schema>;
}

type SortedMeasures = Record<string, RatingMeasure[]>;
type ReportData = [MunicipalityScore, SortedMeasures];

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sortMeasuresBySector(ratingMeasures: RatingMeasure[], measures: Measure[]): SortedMeasures {
  if (!Array.isArray(ratingMeasures) || !Array.isArray(measures)) return {};

  const measureMap = new Map(measures.map((m) => [m.id, m]));
  const result = new Map<string, RatingMeasure[]>();

  for (const item of ratingMeasures) {
    const measure = measureMap.get(item.measure_id);
    if (!measure) continue;
    const key = measure.sector_id?.id ?? "unassigned";
    const group = result.get(key) ?? [];
    const rating = item.rating == null ? null : Number(item.rating);
    group.push({ ...item, rating: Number.isFinite(rating) ? rating : null, measure });
    result.set(key, group);
  }

  return Object.fromEntries(result);
}

/** Returns a new array with HTML stripped from description_benefit (non-mutating). */
function withPlainTextDescriptions(data: MeasureText[]): MeasureText[] {
  return data.map((item) =>
    item.description_benefit ? { ...item, description_benefit: convert(item.description_benefit) } : item,
  );
}

/**
 * Creates a writable per-request Typst root with static assets plus JSON inputs.
 * The source Typst extension directory can stay read-only in production.
 */
function createTypstWorkspace(
  typstAssetsDir: string,
  files: Record<string, unknown>,
): { typstRoot: string; inputs: Record<string, string>; cleanup: () => void } {
  const baseDir = resolveTempBaseDir();
  mkdirSync(baseDir, { recursive: true });

  const requestDir = mkdtempSync(path.join(baseDir, "request-"));
  const typstRoot = path.join(requestDir, "typst-root");
  const inputsDir = path.join(typstRoot, "inputs");
  const inputs: Record<string, string> = {};

  try {
    cpSync(typstAssetsDir, typstRoot, { recursive: true });
    mkdirSync(inputsDir, { recursive: true });

    for (const [key, data] of Object.entries(files)) {
      const filepath = path.join(inputsDir, `${key}.json`);
      writeFileSync(filepath, JSON.stringify(data));
      inputs[key] = toTypstRootPath(filepath, typstRoot);
    }
  } catch (err) {
    rmSync(requestDir, { recursive: true, force: true });
    throw err;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      rmSync(requestDir, { recursive: true, force: true });
    } catch {
      extensionDiagnostic("error", "app.endpoint-pdf-service.index.createTypstWorkspace.failed");
    }
  };

  return { typstRoot, inputs, cleanup };
}

function resolveTempBaseDir(): string {
  const tempPath = process.env.TEMP_PATH ? path.resolve(process.env.TEMP_PATH) : path.join(process.cwd(), ".tmp");
  return path.join(tempPath, "pdf-service");
}

function toTypstRootPath(filePath: string, typstRoot: string): string {
  const relativePath = path.relative(typstRoot, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`PDF temp path "${filePath}" must be inside Typst root "${typstRoot}"`);
  }

  return `/${relativePath.split(path.sep).join("/")}`;
}

// ---------------------------------------------------------------------------
// Data fetching
// ---------------------------------------------------------------------------

async function fetchReportData(
  req: AuthenticatedRequest,
  schema: Schema,
  ItemsServiceClass: new (...args: any[]) => ItemsService,
  includeComparison: boolean,
): Promise<ReportData> {
  const { slug: municipalitySlug, version: catalogVersionName } = req.params;
  const accountability = req.accountability;

  const makeService = (collection: string) => new ItemsServiceClass(collection, { schema, accountability });

  // Raw ItemsService filters follow only the first path inside each relation.
  // Keep every condition on a related field in its own root _and clause.
  const visibleCatalog: FieldFilter[] = [
    { catalog_version: { name: { _eq: catalogVersionName } } },
    { catalog_version: { hidden: { _eq: false } } },
  ];
  const publishedScores: FieldFilter[] = [
    { published: { _eq: true } },
    { percentage_rated: { _gte: 100 } },
    ...visibleCatalog,
    { municipality: { status: { _eq: "published" } } },
  ];

  const extended = includeComparison && req.body?.includeSectors === true;
  // Scores and measures are independent — fetch in parallel.
  const [scores, measures] = await Promise.all([
    makeService("municipality_scores").readByQuery({
      fields: [
        "id",
        "published",
        "catalog_version.hidden",
        "catalog_version.name",
        "municipality.status",
        "date_updated",
        "score_total",
        "sector_scores",
        "percentage_rated",
        "rank",
        "municipality.id",
        "municipality.name",
        "municipality.slug",
        "municipality.localteam_id",
        "municipality.municipality_type",
        "municipality.population",
        "municipality.state",
        "municipality.overall_status_comment",
      ],
      filter: { _and: [...publishedScores, { municipality: { slug: { _eq: municipalitySlug } } }] },
      limit: 1,
    }) as Promise<MunicipalityScore[]>,

    makeService("measures").readByQuery({
      filter: { _and: [...visibleCatalog, { status: { _eq: "published" } }] },
      fields: [
        "id",
        "measure_id",
        "name",
        "sector_id.id",
        "sector_id.title",
        ...(extended ? ["sector_id.description"] : []),
        "sector_id.slug",
        "sector_id.report_title",
        "sector_id.sort",
        "sector_id.report_sort",
        "sector_id.icon.type",
        "sector_id.icon.storage",
        "sector_id.icon.filename_disk",
        "sector_id.icon_dark.type",
        "sector_id.icon_dark.storage",
        "sector_id.icon_dark.filename_disk",
        "weight",
        "impact",
        ...(includeComparison ? ["social_impact"] : []),
        "feasibility_political",
        "feasibility_economical",
      ],
      limit: 501,
    }) as Promise<Measure[]>,
  ]);

  if (
    !scores?.[0] ||
    scores[0].published !== true ||
    !Number.isFinite(Number(scores[0].percentage_rated)) ||
    Number(scores[0].percentage_rated) < 100 ||
    scores[0].municipality.slug !== municipalitySlug ||
    scores[0].catalog_version.name !== catalogVersionName ||
    scores[0].municipality.status !== "published" ||
    scores[0].catalog_version.hidden !== false
  ) {
    throw new HttpError(404, `No scores found for municipality "${municipalitySlug}" or access denied`);
  }
  if (!measures?.length) {
    throw new HttpError(404, "Measures not found or access denied");
  }

  const municipalityScore = scores[0];
  // Use the verified public edit history, as on the profile. Recalculating
  // a score or saving a private draft must never advance the printed date.
  const history = await makeService("municipality_rating_updates").readByQuery({
    fields: ["assessed_at"],
    filter: { score: { _eq: municipalityScore.id }, assessed_at: { _nnull: true } },
    sort: ["-assessed_at"],
    limit: 1,
  });
  const assessedAt = history[0]?.assessed_at;
  municipalityScore.assessedAt = assessedAt ? assessmentTime(assessedAt, "de-DE") : null;
  municipalityScore.municipality.municipality_type = municipalityType(municipalityScore.municipality) ?? "";
  if (includeComparison) {
    municipalityScore.assessmentUrl =
      "https://www.stadt-land-klima.de" + municipalityAssessmentHref(municipalitySlug, catalogVersionName);
  }
  if (includeComparison && municipalityScore.municipality.municipality_type) {
    const peers = (await makeService("municipality_scores").readByQuery({
      fields: [
        "id",
        "published",
        "percentage_rated",
        "score_total",
        "rank",
        "municipality.status",
        "municipality.name",
        "municipality.slug",
        "municipality.population",
        "municipality.municipality_type",
      ],
      filter: { _and: publishedScores },
      limit: 5001,
    })) as ComparisonScore[];
    // Never print a rank from a truncated group.
    if (peers.length <= 5000) municipalityScore.comparison = categoryComparison(peers, municipalitySlug);
  }
  const { localteam_id } = municipalityScore.municipality;

  const ratingMeasures = (await makeService("ratings_measures").readByQuery({
    filter: {
      _and: [
        { localteam_id: { _eq: localteam_id } },
        { approved: { _eq: true } },
        { measure_published: { _eq: true } },
        { status: { _eq: "published" } },
        { measure_id: { status: { _eq: "published" } } },
        ...visibleCatalog.map((condition) => ({ measure_id: condition })),
      ],
    },
    fields: ["measure_id", "rating", "applicable", "assessment_edited_at", "date_created"],
    limit: 501,
  })) as RatingMeasure[];

  if (!ratingMeasures) throw new HttpError(404, "Rating measures not found or access denied");
  if (measures.length > 500 || ratingMeasures.length > 500) throw new HttpError(502, "Report data limit exceeded");
  // A stale 100% flag must not turn a partial result into a complete report.
  const complete = new Set(
    ratingMeasures.filter((row) => row.applicable === false || row.rating != null).map((row) => row.measure_id),
  );
  if (measures.some((measure) => !complete.has(measure.id))) throw new HttpError(404, "Incomplete assessment");
  const sectors = new Map<string, Sector>();
  for (const { sector_id } of measures) {
    if (sector_id) sectors.set(sector_id.id, sector_id);
  }
  const ordered = [...sectors.values()].sort(
    (a, b) => (a.sort ?? Infinity) - (b.sort ?? Infinity) || a.slug.localeCompare(b.slug),
  );
  const uploads = process.env.STORAGE_LOCAL_ROOT || "/directus/uploads";
  const report = [];
  for (const sector of ordered) {
    report.push({
      ...sector,
      score: Number(municipalityScore.sector_scores?.[sector.id] ?? 0),
      icon: await readSectorIcon(sector.icon, uploads),
      icon_dark: await readSectorIcon(sector.icon_dark, uploads),
    });
  }
  const groups = sortMeasuresBySector(ratingMeasures, measures);
  municipalityScore.sectors = reportSectors(report);
  if (extended) {
    // Match the score denominator, including measures without a sector.
    const weights = new Map<string, number>();
    let total = 0;
    for (const [sector, rows] of Object.entries(groups)) {
      let weight = 0;
      for (const row of rows) {
        row.url =
          "https://www.stadt-land-klima.de" +
          municipalityAssessmentHref(municipalitySlug, catalogVersionName, { measureCode: row.measure?.measure_id });
        const value = Number(row.measure?.weight);
        if (row.applicable && row.rating != null && Number.isFinite(value) && value > 0) weight += value;
      }
      weights.set(sector, weight);
      total += weight;
    }
    for (const sector of municipalityScore.sectors) {
      sector.share = total > 0 ? (100 * (weights.get(sector.id) ?? 0)) / total : null;
      const description = sectors.get(sector.id)?.description;
      if (description) {
        const plain = convert(description.slice(0, 2000), { wordwrap: false })
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/[*_#`]+/g, "")
          .replace(/\s+/g, " ")
          .trim();
        const excerpt = plain.slice(0, 360);
        const sentence = excerpt.lastIndexOf(". ");
        sector.description =
          plain.length <= 360
            ? plain
            : sentence >= 120
              ? excerpt.slice(0, sentence + 1)
              : excerpt.replace(/\s+\S*$/, "") + "…";
      }
    }
  }
  return [municipalityScore, groups];
}

// ---------------------------------------------------------------------------
// PDF compilation
// ---------------------------------------------------------------------------

async function compilePdf(
  typstFilePath: string,
  typstRoot: string,
  typstDir: string,
  inputs: Record<string, string>,
): Promise<Buffer> {
  const args = [
    "compile",
    "--root",
    typstRoot,
    ...Object.entries(inputs).flatMap(([k, v]) => ["--input", `${k}=${v}`]),
    "--font-path",
    path.join(typstDir, "fonts"),
    typstFilePath,
    "-",
  ];

  const result = await execFileAsync("typst", args, {
    maxBuffer: MAX_PDF_BUFFER,
    encoding: "buffer",
    timeout: PDF_COMPILE_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  if (result.stderr.length) extensionDiagnostic("warn", "app.endpoint-pdf-service.index.compilePdf.degraded");
  return result.stdout;
}

function reportDates(measures: SortedMeasures, fallback: string): string[] {
  const dates = Object.values(measures)
    .flat()
    .map((measure) => measure.assessment_edited_at || measure.date_created)
    .filter((value): value is string => Boolean(value));
  return dates.length ? dates : [fallback];
}

function sendPdf(res: Response, pdf: Buffer, filename = "output.pdf"): void {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", inlinePdfDisposition(filename));
  res.status(200).send(pdf);
}

function resolveTypstDir(): string {
  const candidates = [
    path.join(process.cwd(), "extensions/directus-extension-endpoint-pdf-service/typst"),
    path.join(process.cwd(), "extensions/endpoint-pdf-service/typst"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }

  throw new HttpError(500, "Typst assets directory not found for PDF generation");
}

// ---------------------------------------------------------------------------
// Shared route logic
// ---------------------------------------------------------------------------

type RouteHandler = (req: AuthenticatedRequest, res: Response) => Promise<void>;

function makeRouteHandler(
  ItemsService: new (...args: any[]) => ItemsService,
  getSchema: () => Promise<Schema>,
  report: "municipality" | "elections",
  buildPdf: (
    data: ReportData,
    req: AuthenticatedRequest,
    typstDir: string,
  ) => Promise<{ pdf: Buffer; filename?: string }>,
): RouteHandler {
  return async (req, res) => {
    const schema = await getSchema();
    let data: ReportData;

    try {
      data = await fetchReportData(req, schema, ItemsService, report === "municipality");
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).send(err.message);
        return;
      }
      extensionDiagnostic("error", "app.endpoint-pdf-service.index.makeRouteHandler.failed");
      res.status(500).send("Server error: failed to fetch municipality data");
      return;
    }

    let typstDir: string;
    try {
      typstDir = resolveTypstDir();
    } catch {
      extensionDiagnostic("error", "app.endpoint-pdf-service.index.makeRouteHandler.failed");
      res.status(500).send("PDF generation failed");
      return;
    }

    try {
      const { pdf, filename } = await buildPdf(data, req, typstDir);
      sendPdf(res, pdf, filename);
    } catch {
      extensionDiagnostic("error", "app.endpoint-pdf-service.index.makeRouteHandler.failed");
      res.status(500).send("PDF generation failed");
    }
  };
}

// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

export default {
  id: "pdf-service",

  handler: async (router: Router, { services, getSchema, database }: ExtensionContext) => {
    const { ItemsService } = services;

    router.post(
      "/measure-catalog/:catalogId",
      async (req: Request & { accountability?: Accountability }, res: Response) => {
        const actor = req.accountability;
        if (!actor?.user || actor.share || !actor.role) return res.sendStatus(403);
        const { catalogId } = req.params;
        if (typeof catalogId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(catalogId)) {
          return res.sendStatus(400);
        }
        try {
          // Only the rate-limited Nuxt proxy can trigger compilation.
          const role = await database("directus_roles").where({ id: actor.role, name: "Frontend-Server" }).first("id");
          if (!role) return res.sendStatus(403);
          const measures = new ItemsService("measures", { schema: await getSchema(), accountability: actor });
          const catalog = await readMeasureCatalog(measures, catalogId);
          if (!catalog) return res.sendStatus(404);

          const { typstRoot, inputs, cleanup } = createTypstWorkspace(resolveTypstDir(), { catalog });
          try {
            const pdf = await compilePdf(path.join(typstRoot, "measure_catalog.typ"), typstRoot, typstRoot, inputs);
            sendPdf(res, pdf, catalogFilename(catalog.version));
          } finally {
            cleanup();
          }
        } catch {
          extensionDiagnostic("error", "app.endpoint-pdf-service.index.measureCatalog.failed");
          res.status(500).send("PDF generation failed");
        }
      },
    );

    // ── Municipality summary ──────────────────────────────────────────────

    router.post(
      "/municipality/:slug/:version",
      makeRouteHandler(
        ItemsService,
        getSchema,
        "municipality",
        async ([municipalityScore, sortedMeasures], req, typstDir) => {
          const { typstRoot, inputs, cleanup } = createTypstWorkspace(typstDir, {
            municipalityScore,
            measures: sortedMeasures,
          });
          try {
            const pdf = await compilePdf(path.join(typstRoot, "municipality_summary.typ"), typstRoot, typstRoot, {
              municipalityScore: inputs.municipalityScore,
              measures: inputs.measures,
              includeSectors: String(req.body?.includeSectors === true),
            });
            return {
              pdf,
              filename: reportFilename(
                municipalityScore.municipality.name,
                reportDates(sortedMeasures, municipalityScore.date_updated),
                "Bewertung",
              ),
            };
          } finally {
            cleanup();
          }
        },
      ),
    );

    // ── Election guide ────────────────────────────────────────────────────

    router.post(
      "/elections/:slug/:version",
      makeRouteHandler(
        ItemsService,
        getSchema,
        "elections",
        async ([municipalityScore, sortedMeasures], req, typstDir) => {
          const rawMeasureText: MeasureText[] = req.body.measure_text ?? [];
          const measureText = withPlainTextDescriptions(rawMeasureText);

          const { typstRoot, inputs, cleanup } = createTypstWorkspace(typstDir, {
            electionGuideText: { measure_text: measureText },
            municipalityScore,
            measures: sortedMeasures,
          });
          try {
            const pdf = await compilePdf(
              path.join(typstRoot, "local_election_checklist_guide.typ"),
              typstRoot,
              typstRoot,
              {
                municipality: req.params.slug,
                electionGuideText: inputs.electionGuideText,
                municipalityScore: inputs.municipalityScore,
                measures: inputs.measures,
              },
            );
            return {
              pdf,
              filename: reportFilename(
                municipalityScore.municipality.name,
                reportDates(sortedMeasures, municipalityScore.date_updated),
                "Wahlcheck",
              ),
            };
          } finally {
            cleanup();
          }
        },
      ),
    );
  },
};
