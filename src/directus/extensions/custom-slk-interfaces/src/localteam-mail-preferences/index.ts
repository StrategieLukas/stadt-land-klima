import type { DirectusInterfaceConfig } from "../types";
import InterfaceComponent from "./interface.vue";

const config: DirectusInterfaceConfig = {
  id: "localteam-mail-preferences",
  name: "Localteam Mail Preferences",
  icon: "forward_to_inbox",
  description: "Lets a person choose which local team addresses forward email to them.",
  component: InterfaceComponent,
  types: ["alias"],
  localTypes: ["presentation"],
  group: "presentation",
  options: null,
};

export default config;
