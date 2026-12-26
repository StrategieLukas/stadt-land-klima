import { z } from "zod";

export const ProjectSignals = z.object({
  slug: z.string().regex(/^[a-z0-9-]{1,160}$/),
  status: z.literal("published"),
  profile_stage: z.string().nullish(),
  state: z.string().nullish(),
  organisation: z.union([z.number(), z.string()]).nullish(),
  sectors: z.array(z.string()).nullish(),
  public_impact_effects: z.array(z.string()).nullish(),
  ghg_savings_level: z.string().nullish(),
});
type Project = z.output<typeof ProjectSignals>;

export function isProjectDestination(project: Project) {
  return project.profile_stage !== "preview" && project.slug !== "tours" && project.slug !== "submit";
}

function overlap(a: string[] | null | undefined, b: string[] | null | undefined) {
  if (!a?.length || !b?.length) return 0;
  const union = new Set([...a, ...b]);
  return [...union].filter((tag) => a.includes(tag) && b.includes(tag)).length / union.size;
}

// A common sector or organisation outweighs geography alone. Missing tags are never a match.
function similarity(a: Project, b: Project) {
  return (
    6 * overlap(a.sectors, b.sectors) +
    2 * overlap(a.public_impact_effects, b.public_impact_effects) +
    (a.organisation != null && a.organisation === b.organisation ? 3 : 0) +
    (a.state && a.state === b.state ? 1 : 0) +
    (a.ghg_savings_level && a.ghg_savings_level === b.ghg_savings_level ? 1 : 0)
  );
}
function pick(options: { slug: string; weight: number }[], random: () => number) {
  let draw = random() * options.reduce((total, row) => total + row.weight, 0);
  for (const row of options) {
    draw -= row.weight;
    if (draw < 0) return row.slug;
  }
  return null;
}
export function recommendProjects(slug: string, projects: Project[], random = Math.random) {
  const current = projects.find((row) => row.slug === slug);
  if (!current) return { similar: null, different: null };
  const similar = [];
  const different = [];
  for (const row of projects) {
    if (row.slug === slug || !isProjectDestination(row)) continue;
    const score = similarity(current, row);
    if (score >= 2) similar.push({ slug: row.slug, weight: score ** 2 });
    else if (current.sectors?.length && row.sectors?.length && !overlap(current.sectors, row.sectors))
      different.push({ slug: row.slug, weight: (2 - score) ** 2 });
  }
  return { similar: pick(similar, random), different: pick(different, random) };
}
