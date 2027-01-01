import type { DirectusInterfaceConfig } from "../types";
import RatingDocuments from "./interface.vue";

export default {
  id: "rating-documents",
  name: "Rating source documents",
  icon: "picture_as_pdf",
  component: RatingDocuments,
  types: ["alias"],
  localTypes: ["presentation"],
  group: "presentation",
  options: null,
} satisfies DirectusInterfaceConfig;
