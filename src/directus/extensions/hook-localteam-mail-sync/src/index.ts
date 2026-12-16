import { defineHook } from "@directus/extensions-sdk";
import { registerLocalteamMailSync } from "./register.ts";

export default defineHook((register, context) => {
  registerLocalteamMailSync(register, context);
});
