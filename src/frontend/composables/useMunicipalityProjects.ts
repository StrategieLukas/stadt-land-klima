import { clientFailure } from "~/shared/securityLog";
import { isRaster } from "~/shared/utils";
import type { Project } from "~/types/components/content";

export function useMunicipalityProjects(name?: string) {
  const fetchContent = useContentFetch();
  const projects = ref<Project[]>([]);
  if (!name?.trim()) return projects;
  onMounted(async () => {
    try {
      const { articles } = await fetchContent("/api/public/articles", {
        query: { municipality: name, limit: 5, sort: "-date_created" },
      });
      projects.value = articles.map((article) => ({
        id: article.id,
        slug: article.slug,
        title: article.title,
        date: article.date_created,
        municipality_name: article.municipality_name,
        state: article.state,
        abstract: article.abstract,
        author: article.author,
        organisation: article.organisation,
        image_id: article.image?.id ?? null,
        image_is_raster: isRaster(article.image?.type),
        image_credits: article.image_credits,
      }));
    } catch (error) {
      clientFailure("app.components.DetailMunicipality.fetchMunicipalityProjects.failed", error);
    }
  });
  return projects;
}
