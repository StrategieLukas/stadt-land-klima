import type { DirectusInterfaceConfig } from "../types";
import Screenshot from "./interface.vue";

export default {
  id: "feedback-screenshot",
  name: "Feedback screenshot",
  icon: "screenshot_monitor",
  component: Screenshot,
  types: ["text"],
  group: "other",
  options: null,
} satisfies DirectusInterfaceConfig;
