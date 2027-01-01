<template>
  <div class="roster" data-testid="localteam-roster">
    <p v-if="!team">{{ $t("localteam.roster.save") }}</p>
    <p v-else-if="loading" role="status">{{ $t("generic.loading") }}</p>
    <p v-else-if="restricted">{{ $t("localteam.roster.restricted") }}</p>
    <p v-else-if="failed" role="alert">
      {{ $t("localteam.roster.error") }}
      <v-button small secondary @click="load">{{ $t("generic.try_again") }}</v-button>
    </p>
    <p v-else-if="!members.length">{{ $t("localteam.roster.none") }}</p>
    <ul v-else>
      <li v-for="member in members" :key="member.id">
        <div class="contact">
          <strong>{{
            [member.first_name, member.last_name].filter(Boolean).join(" ") || $t("localteam.roster.unnamed")
          }}</strong>
          <span v-if="member.email">{{ member.email }}</span>
        </div>
        <span v-if="member.leader">{{ $t("localteam.roster.admin") }}</span>
        <span v-if="member.status !== 'active'">{{ $t(member.status) }}</span>
        <span class="verification">
          <v-icon :name="member.verified ? 'verified' : 'pending'" small />
          {{ $t(member.verified ? "localteam.roster.verified" : "localteam.roster.unverified") }}
        </span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { useApi } from "@directus/extensions-sdk";
import { computed, ref, watch } from "vue";
defineOptions({ inheritAttrs: false });
const props = defineProps<{ primaryKey?: string | number | null }>();
const api = useApi();

type Member = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  verified: boolean | null;
  status: string;
  leader: boolean;
};

const team = computed(() => (typeof props.primaryKey === "string" && props.primaryKey !== "+" ? props.primaryKey : ""));
const members = ref<Member[]>([]);
const loading = ref(false);
const failed = ref(false);
const restricted = ref(false);

async function load() {
  const id = team.value;
  members.value = [];
  if (!id) return;
  loading.value = true;
  failed.value = restricted.value = false;
  try {
    const response = await api.get<{ data: Member[] }>(`/localteam-roster-api/${encodeURIComponent(id)}`);
    if (team.value === id) members.value = response.data.data;
  } catch (error) {
    if (team.value !== id) return;
    restricted.value = (error as { response?: { status?: number } })?.response?.status === 403;
    failed.value = !restricted.value;
  } finally {
    if (team.value === id) loading.value = false;
  }
}
watch(team, load, { immediate: true });
</script>

<style scoped>
.roster {
  color: var(--theme--foreground);
  border: var(--theme--border-width) solid var(--theme--border-color);
  border-radius: var(--theme--border-radius);
  background: var(--theme--background);
}
.roster p,
li {
  padding: 12px 16px;
}
li,
.verification {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
}
li + li {
  border-top: 1px solid var(--theme--border-color);
}
.contact {
  display: grid;
  flex: 1 1 15rem;
  min-width: 0;
  overflow-wrap: anywhere;
}
.contact span {
  color: var(--theme--foreground-subdued);
}
.verification {
  background: var(--theme--background-subdued);
  border-radius: var(--theme--border-radius);
  padding: 4px 8px;
  gap: 4px;
}
</style>
