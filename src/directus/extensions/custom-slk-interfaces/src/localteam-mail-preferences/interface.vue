<template>
  <div class="localteam-mail-preferences">
    <div v-if="!userId" class="notice">
      {{ $t("directus.interfaces.localteam_mail_preferences.save_user_first") }}
    </div>
    <div v-else-if="loading" class="state">
      <v-progress-circular indeterminate />
      <span>{{ $t("directus.interfaces.localteam_mail_preferences.loading") }}</span>
    </div>
    <div v-else-if="loadFailed" class="notice danger">
      {{ $t("directus.interfaces.localteam_mail_preferences.error_loading") }}
      <button type="button" class="text-button" @click="load">{{ $t("generic.try_again") }}</button>
    </div>
    <div v-else-if="teams.length === 0" class="notice">
      {{ $t("directus.interfaces.localteam_mail_preferences.no_teams") }}
    </div>
    <fieldset v-else class="teams">
      <legend>{{ $t("directus.interfaces.localteam_mail_preferences.intro") }}</legend>
      <label v-for="team in teams" :key="team.id" class="team" :class="{ locked: team.admin }">
        <input
          type="checkbox"
          :checked="team.admin || team.receiveMail"
          :disabled="disabled || team.admin || team.saving || team.membershipId === null"
          :aria-describedby="team.admin ? `localteam-mail-admin-${team.id}` : undefined"
          @input.stop
          @change.stop="toggle(team, $event)"
        />
        <span class="name">{{ team.name }}</span>
        <small v-if="team.admin" :id="`localteam-mail-admin-${team.id}`" class="hint">
          {{ $t("directus.interfaces.localteam_mail_preferences.admin_hint") }}
        </small>
      </label>
      <p v-if="saveFailed" class="notice danger" role="alert">
        {{ $t("directus.interfaces.localteam_mail_preferences.error_saving") }}
      </p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { clientFailure } from "../../../../../frontend/shared/securityLog";
import { computed, inject, ref, watch, type Ref } from "vue";

defineOptions({ inheritAttrs: false });

type ApiResponse<T> = Promise<{ data?: { data?: T } }>;
type Api = {
  get: <T = unknown>(path: string) => ApiResponse<T>;
  patch: <T = unknown>(path: string, data: Record<string, unknown>) => ApiResponse<T>;
};
type TeamRecord = { id?: unknown; name?: unknown; municipality_name?: unknown; status?: unknown };
type MembershipRecord = { id?: unknown; receive_mail?: unknown; localteam_id?: TeamRecord | null };
type Team = {
  id: string;
  name: string;
  admin: boolean;
  membershipId: string | number | null;
  receiveMail: boolean;
  saving: boolean;
};

const ACTIVE_STATES = ["draft", "published"];

const props = defineProps<{
  disabled?: boolean;
  primaryKey?: string | number | null;
}>();
defineEmits<{ (event: "input", value: null): void }>();

const api = inject<Api>("api");
const loading = ref(false);
const loadFailed = ref(false);
const saveFailed = ref(false);
const teams: Ref<Team[]> = ref([]);
const userId = computed(() =>
  props.primaryKey === null || props.primaryKey === undefined || props.primaryKey === "+"
    ? null
    : String(props.primaryKey),
);

watch(userId, () => load(), { immediate: true });

function teamName(team: TeamRecord): string {
  for (const value of [team.name, team.municipality_name]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return String(team.id);
}

/** People without localteam permissions get 403: for them this is simply "no teams". */
async function readOrEmpty<T>(path: string): Promise<T[]> {
  try {
    return (await api!.get<T[]>(path)).data?.data ?? [];
  } catch (error) {
    const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
    if (status === 403) return [];
    throw error;
  }
}

function query(filter: Record<string, unknown>, fields: string[]): string {
  return `filter=${encodeURIComponent(JSON.stringify(filter))}&fields=${fields.join(",")}&limit=-1`;
}

async function load(): Promise<void> {
  teams.value = [];
  saveFailed.value = false;
  if (!api || !userId.value) return;
  loading.value = true;
  loadFailed.value = false;
  try {
    const [memberships, administered] = await Promise.all([
      readOrEmpty<MembershipRecord>(
        `/items/junction_directus_users_localteams?${query({ directus_users_id: { _eq: userId.value } }, [
          "id",
          "receive_mail",
          "localteam_id.id",
          "localteam_id.name",
          "localteam_id.municipality_name",
          "localteam_id.status",
        ])}`,
      ),
      readOrEmpty<TeamRecord>(
        `/items/localteams?${query({ admin_id: { _eq: userId.value }, status: { _in: ACTIVE_STATES } }, [
          "id",
          "name",
          "municipality_name",
        ])}`,
      ),
    ]);
    const byId = new Map<string, Team>();
    for (const row of memberships) {
      const team = row.localteam_id;
      if (!team || typeof team.id !== "string" || !ACTIVE_STATES.includes(String(team.status))) continue;
      if (typeof row.id !== "string" && typeof row.id !== "number") continue;
      byId.set(team.id, {
        id: team.id,
        name: teamName(team),
        admin: false,
        membershipId: row.id,
        receiveMail: row.receive_mail === true,
        saving: false,
      });
    }
    for (const team of administered) {
      if (typeof team.id !== "string") continue;
      const existing = byId.get(team.id);
      byId.set(team.id, {
        id: team.id,
        name: teamName(team),
        admin: true,
        membershipId: existing?.membershipId ?? null,
        receiveMail: true,
        saving: false,
      });
    }
    teams.value = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
  } catch (error) {
    clientFailure("app.custom-slk-interfaces.localteam-mail-preferences.interface.load.failed", error);
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

async function toggle(team: Team, event: Event): Promise<void> {
  const input = event.target;
  if (!api || team.admin || team.membershipId === null || !(input instanceof HTMLInputElement)) return;
  const previous = team.receiveMail;
  team.receiveMail = input.checked;
  team.saving = true;
  saveFailed.value = false;
  try {
    await api.patch(`/items/junction_directus_users_localteams/${encodeURIComponent(String(team.membershipId))}`, {
      receive_mail: team.receiveMail,
    });
  } catch (error) {
    clientFailure("app.custom-slk-interfaces.localteam-mail-preferences.interface.save.failed", error);
    team.receiveMail = previous;
    input.checked = previous;
    saveFailed.value = true;
  } finally {
    team.saving = false;
  }
}
</script>

<style scoped>
.localteam-mail-preferences {
  font-family: var(--theme--fonts--sans--font-family);
  color: var(--theme--foreground);
}

.teams {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;
}

.teams legend {
  margin-bottom: 8px;
  color: var(--theme--foreground-subdued);
}

.team {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: 12px;
  padding: 10px 12px;
  border: var(--theme--border-width, 1px) solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  background: var(--theme--background);
  cursor: pointer;
}

.team.locked {
  background: var(--theme--background-subdued);
  cursor: default;
}

.team input {
  width: 18px;
  height: 18px;
  margin: 0;
  accent-color: var(--theme--primary);
}

.team input:focus-visible {
  outline: 2px solid var(--theme--primary);
  outline-offset: 2px;
}

.hint {
  grid-column: 2;
  color: var(--theme--foreground-subdued);
}

.state {
  display: flex;
  align-items: center;
  gap: 8px;
}

.notice {
  padding: 10px 12px;
  border-radius: var(--theme--border-radius);
  background: var(--theme--background-subdued);
  color: var(--theme--foreground-subdued);
}

.notice.danger {
  background: var(--theme--danger-background);
  color: var(--theme--danger);
}

.text-button {
  margin-left: 8px;
  border: 0;
  background: none;
  color: inherit;
  text-decoration: underline;
  cursor: pointer;
}
</style>
