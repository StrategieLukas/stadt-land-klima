<template>
  <main class="stats-page w-full py-8">
    <header class="mb-10">
      <h1 class="mb-4 font-heading text-4xl font-black text-orange sm:text-6xl">{{ $t("stats.title") }}</h1>
      <p class="max-w-3xl text-lg leading-relaxed text-gray">{{ $t("stats.hero.description") }}</p>
      <div class="mt-6 flex flex-wrap gap-3">
        <CanonicalButton
          :label="$t('stats.measures.title')"
          href="#massnahmenstatistiken"
          icon-slug="mdi:chart-box-outline"
          color="orange"
          text-color="white"
        />
        <CanonicalButton
          :label="$t('stats.view_ranking')"
          href="/municipalities"
          icon-slug="mdi:format-list-bulleted"
          color="orange"
          text-color="white"
        />
      </div>
    </header>
    <p v-if="statsError" role="alert">{{ $t("generic.technical_error") }}</p>

    <section id="massnahmenstatistiken" class="mb-8">
      <!-- Filter panel — full width -->
      <div class="slk-filter-panel slk-filter-theme-stats mb-4 flex flex-col gap-0 rounded-xs px-3 py-3">
        <!-- Collapsible toggle (only shown below xs breakpoint) -->
        <button
          class="slk-filter-panel-icon flex w-full items-center justify-between py-1 text-sm font-medium xs:hidden"
          @click="filterOpen = !filterOpen"
        >
          <span class="flex items-center gap-2">
            <svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M3 4a1 1 0 011-1h16a1 1 0 01.707 1.707L14 12.414V19a1 1 0 01-1.447.894l-4-2A1 1 0 018 17v-4.586L3.293 5.707A1 1 0 013 5V4z"
              />
            </svg>
            <span>{{ $t("generic.filter") }}</span>
            <span
              v-if="activeFilterCount > 0"
              class="slk-filter-count rounded-full px-1.5 py-0.5 text-xs leading-none font-bold"
              >{{ activeFilterCount }}</span
            >
          </span>
          <svg
            class="h-4 w-4 shrink-0 transition-transform duration-200"
            :class="filterOpen ? 'rotate-180' : ''"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            stroke-width="2"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        <!-- Filter rows (always visible at xs+, collapsible below xs) -->
        <div v-show="filterOpen" class="xs:block!">
          <!-- Row 0: catalog + type -->
          <div class="grid grid-cols-[1.5rem_1fr] items-center gap-x-3 py-1.5">
            <svg
              class="slk-filter-panel-icon h-4 w-4 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-for="v in catalogVersions"
                :key="v.id"
                class="slk-filter-pill"
                :class="selectedCatalogVersionId === v.id ? 'slk-filter-pill--active' : ''"
                @click="onCatalogVersionChange(v.id)"
              >
                {{ v.name }}
              </button>
              <div class="slk-filter-divider mx-1 hidden w-px self-stretch sm:block" />
              <button
                v-for="opt in typeOptions"
                :key="opt.value ?? 'alltype'"
                class="slk-filter-pill"
                :class="filterType === opt.value ? 'slk-filter-pill--active' : ''"
                @click="filterType = opt.value"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="slk-filter-rule my-0.5 border-t" />

          <!-- Row 1: state dropdown -->
          <div class="grid grid-cols-[1.5rem_1fr] items-start gap-x-3 py-1.5">
            <svg
              class="slk-filter-panel-icon mt-1 h-4 w-4 shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              stroke-width="2"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M3 4a1 1 0 011-1h16a1 1 0 01.707 1.707L14 12.414V19a1 1 0 01-1.447.894l-4-2A1 1 0 018 17v-4.586L3.293 5.707A1 1 0 013 5V4z"
              />
            </svg>
            <div class="flex flex-wrap items-center gap-2">
              <FilterBadgeDropdown
                v-model="filterState"
                label="Alle Bundesländer"
                :options="availableStates.map((s) => ({ label: s, value: s }))"
                width="min-w-52"
                :dark="false"
              />
            </div>
          </div>
        </div>
      </div>
      <!-- /filter panel -->

      <!-- desktop content padding wrapper -->
      <div class="md:px-4 md:pt-4 md:pb-6">
        <!-- KPI grid — filter-dependent, shown below the filters -->
        <div class="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <template v-if="statsLoading">
            <div
              v-for="i in 5"
              :key="i"
              class="flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list"
              :class="i === 5 ? 'col-span-2 sm:col-span-1' : ''"
            >
              <div class="mb-1 h-8 w-10 animate-pulse rounded-sm bg-gray-200"></div>
              <div class="mt-1 h-3 w-16 animate-pulse rounded-sm bg-gray-100"></div>
            </div>
          </template>
          <template v-else>
            <div class="flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list">
              <span class="text-2xl leading-none font-bold text-[#1a4a6e]">{{ kpi.totalCompleted }}</span>
              <span class="mt-1 text-xs leading-tight text-gray-500">{{ $t("stats.kpi.fully_rated") }}</span>
            </div>
            <div class="flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list">
              <span class="text-2xl leading-none font-bold text-[#1a4a6e]">{{ kpi.totalInProgress }}</span>
              <span class="mt-1 text-xs leading-tight text-gray-500">{{ $t("stats.kpi.in_progress") }}</span>
            </div>
            <div class="flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list">
              <span class="text-2xl leading-none font-bold text-[#1a4a6e]">{{ kpi.totalMunicipalities }}</span>
              <span class="mt-1 text-xs leading-tight text-gray-500">{{ $t("stats.kpi.total_municipalities") }}</span>
            </div>
            <div class="flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list">
              <span class="text-2xl leading-none font-bold text-[#1a4a6e]">{{ kpi.totalMeasures }}</span>
              <span class="mt-1 text-xs leading-tight text-gray-500">{{ $t("stats.kpi.measures_in_catalog") }}</span>
            </div>
            <div
              class="col-span-2 flex flex-col items-center rounded-xs bg-white p-3 text-center shadow-list sm:col-span-1"
            >
              <span class="text-2xl leading-none font-bold text-[#1a4a6e]">{{
                kpi.totalFilledRatings.toLocaleString("de-DE")
              }}</span>
              <span class="mt-1 text-xs leading-tight text-gray-500">{{ $t("stats.kpi.completed_ratings") }}</span>
            </div>
          </template>
        </div>

        <p class="mb-5 text-sm text-(--slk-text-muted)">{{ $t("stats.kpi.participation") }}</p>
        <!-- Tabs -->
        <div class="mb-4 flex gap-1 overflow-x-auto border-b border-gray-200">
          <button
            class="shrink-0 border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
            :class="
              activeTab === 'measures'
                ? 'border-gray-700 text-gray-800'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            "
            @click="activeTab = 'measures'"
          >
            {{ $t("stats.measures.singular_title") }}
          </button>
          <button
            class="shrink-0 border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
            :class="
              activeTab === 'clustering'
                ? 'border-gray-700 text-gray-800'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            "
            @click="switchToClusteringTab"
          >
            {{ $t("stats.clustering.title") }}
          </button>
          <button
            class="shrink-0 border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors"
            :class="
              activeTab === 'dominance'
                ? 'border-gray-700 text-gray-800'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            "
            @click="switchToDominanceTab"
          >
            {{ $t("stats.dominance.tab") }}
          </button>
        </div>

        <!-- TAB: Maßnahmenstatistik -->
        <div v-show="activeTab === 'measures'">
          <!-- Mobile sub-tabs (only shown on small screens) -->
          <CanonicalToggleGroup
            v-if="isSmall"
            v-model="mobileMeasuresTab"
            class="mb-4"
            color="stats"
            :label="$t('generic.view.label')"
            :options="[
              { value: 'selection', label: $t('stats.view.selection'), icon: 'mdi:cursor-default-click-outline' },
              { value: 'plot', label: $t('stats.view.bars'), icon: 'mdi:chart-bar' },
              { value: 'list', label: $t('stats.municipalities'), icon: 'mdi:format-list-bulleted' },
            ]"
          />

          <!-- Main interactive panel: sunburst (left) + distribution chart (right) -->
          <div class="mb-6 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
            <!-- Skeleton: sunburst card -->
            <div v-if="statsLoading" class="flex flex-col rounded-xs bg-white p-5 shadow-list">
              <div class="-mx-5 -mt-5 mb-4 rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3">
                <div class="mb-1 h-4 w-40 animate-pulse rounded-sm bg-gray-200"></div>
                <div class="mt-1 h-3 w-56 animate-pulse rounded-sm bg-gray-100"></div>
              </div>
              <div class="flex flex-1 items-center justify-center" style="min-height: 300px">
                <div class="animate-pulse rounded-full bg-gray-200" style="width: 220px; height: 220px"></div>
              </div>
            </div>

            <!-- Skeleton: distribution card -->
            <div v-if="statsLoading" class="flex flex-col rounded-xs bg-white p-5 shadow-list">
              <div class="-mx-5 -mt-5 mb-4 rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3">
                <div class="mb-1 h-4 w-48 animate-pulse rounded-sm bg-gray-200"></div>
                <div class="mt-1 h-3 w-60 animate-pulse rounded-sm bg-gray-100"></div>
              </div>
              <div class="flex flex-1 flex-col justify-end gap-2 px-2" style="min-height: 300px">
                <div v-for="i in 7" :key="i" class="flex items-end gap-2">
                  <div class="h-3 w-8 shrink-0 animate-pulse rounded-sm bg-gray-100"></div>
                  <div
                    class="animate-pulse rounded-sm bg-gray-200"
                    :style="{ height: '12px', width: `${30 + i * 8}%` }"
                  ></div>
                </div>
              </div>
            </div>

            <!-- Sunburst / List view card -->
            <div
              v-show="!statsLoading && (!isSmall || mobileMeasuresTab === 'selection')"
              class="flex flex-col rounded-xs bg-white p-5 shadow-list"
            >
              <!-- Card header with toggle -->
              <div
                class="-mx-5 -mt-5 mb-4 flex items-center justify-between rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3"
              >
                <div>
                  <h2 class="text-base font-bold">Sektoren &amp; Maßnahmen{{ filterSuffix }}</h2>
                  <p class="mt-0.5 text-xs text-gray-500">
                    <span v-if="!showListView || isSmall">Klick auf Sektor oder Maßnahme für Details →</span>
                    <span v-else>Sektor oder Maßnahme auswählen für Details →</span>
                  </p>
                </div>
                <!-- Toggle only on non-small screens -->
                <CanonicalToggleGroup
                  v-if="!isSmall"
                  :model-value="showListView ? 'list' : 'sunburst'"
                  :label="$t('generic.view.label')"
                  :options="[
                    { value: 'sunburst', label: $t('stats.view.sunburst'), icon: 'mdi:chart-donut' },
                    { value: 'list', label: $t('generic.view.list'), icon: 'mdi:format-list-bulleted' },
                  ]"
                  color="stats"
                  roundedness="medium"
                  padding="large"
                  @update:model-value="(value) => (showListView = value === 'list')"
                />
              </div>

              <!-- Sunburst (non-small + diagram mode, ref kept alive always) -->
              <div v-show="!isSmall && !showListView" style="height: 420px" class="relative">
                <div class="h-full w-full">
                  <div ref="sunburstContainer" class="h-full w-full"></div>
                </div>
              </div>

              <!-- Desktop/midi list view -->
              <div
                v-show="!isSmall && showListView"
                style="height: 420px"
                class="flex flex-col overflow-hidden rounded-lg border border-gray-100"
              >
                <button
                  class="flex w-full shrink-0 items-center gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm font-medium transition-colors"
                  :class="!sunburstSelection.type ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'"
                  @click="clearSunburstSelection"
                >
                  <span class="h-5 w-5 shrink-0 opacity-40">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 3 L12 21 M3 12 L21 12" stroke-width="1.2" />
                    </svg>
                  </span>
                  <span class="flex-1 font-semibold">Gesamtbewertung</span>
                  <span
                    v-if="overallMeanScore != null"
                    class="slk-rating-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                    :style="{ background: ratingToColor(overallMeanScore), color: ratingTextColor(overallMeanScore) }"
                    >{{ (overallMeanScore * 100).toFixed(0) }}%</span
                  >
                </button>
                <div class="flex-1 overflow-y-auto">
                  <div v-for="sector in allSectorsOrdered" :key="sector.sectorKey">
                    <button
                      class="flex w-full items-center gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm font-semibold transition-colors"
                      :class="
                        sunburstSelection.sectorKey === sector.sectorKey && sunburstSelection.type === 'sector'
                          ? 'bg-blue-50 text-blue-700'
                          : 'hover:bg-gray-50'
                      "
                      @click="onChooserSectorClick(sector)"
                    >
                      <img
                        v-if="sectorIcon(sectorsBySlug.get(sector.sectorKey))"
                        :src="sectorIcon(sectorsBySlug.get(sector.sectorKey))"
                        class="slk-filter-sector-icon h-5 w-5 shrink-0 opacity-70 mix-blend-multiply grayscale invert"
                      />
                      <span class="flex-1 text-left">{{ shortSectorName(sector.sectorKey) }}</span>
                      <span
                        v-if="sectorMeanScores.get(sector.sectorKey) != null"
                        class="slk-rating-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                        :style="{
                          background: ratingToColor(sectorMeanScores.get(sector.sectorKey)),
                          color: ratingTextColor(sectorMeanScores.get(sector.sectorKey)),
                        }"
                        >{{ ((sectorMeanScores.get(sector.sectorKey) ?? 0) * 100).toFixed(0) }}%</span
                      >
                      <svg
                        class="h-4 w-4 shrink-0 text-gray-400 transition-transform duration-150"
                        :class="expandedSectorKey === sector.sectorKey ? 'rotate-180' : ''"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    <div v-show="expandedSectorKey === sector.sectorKey">
                      <button
                        v-for="measure in Object.values(sector.measures)"
                        :key="measure.id"
                        class="flex w-full items-center gap-2 border-b border-gray-50 py-1.5 pr-3 pl-8 text-left text-xs transition-colors"
                        :class="
                          sunburstSelection.measureId === measure.id
                            ? 'bg-blue-50 font-semibold text-blue-700'
                            : 'text-gray-700 hover:bg-gray-50'
                        "
                        @click="onChooserMeasureClick(measure, sector.sectorKey)"
                      >
                        <span class="flex-1 text-left">{{ measure.name }}</span>
                        <span
                          v-if="meanMeasureRatings.get(measure.id) != null"
                          class="slk-rating-chip ml-1 shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold text-white"
                          :style="{
                            background: ratingToColor(meanMeasureRatings.get(measure.id)),
                            color: ratingTextColor(meanMeasureRatings.get(measure.id)),
                          }"
                          >{{ ((meanMeasureRatings.get(measure.id) ?? 0) * 100).toFixed(0) }}%</span
                        >
                        <span v-else class="ml-1 shrink-0 text-xs text-gray-300">–</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Small-screen hierarchical chooser -->
              <div
                v-show="isSmall"
                style="height: 420px"
                class="flex flex-col overflow-hidden rounded-lg border border-gray-100"
              >
                <button
                  class="flex w-full shrink-0 items-center gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm font-medium transition-colors"
                  :class="!sunburstSelection.type ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50'"
                  @click="clearSunburstSelection"
                >
                  <span class="h-5 w-5 shrink-0 opacity-40">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 3 L12 21 M3 12 L21 12" stroke-width="1.2" />
                    </svg>
                  </span>
                  <span class="flex-1 font-semibold">Gesamtbewertung</span>
                  <span
                    v-if="overallMeanScore != null"
                    class="slk-rating-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                    :style="{ background: ratingToColor(overallMeanScore), color: ratingTextColor(overallMeanScore) }"
                    >{{ (overallMeanScore * 100).toFixed(0) }}%</span
                  >
                </button>
                <div class="flex-1 overflow-y-auto">
                  <div v-for="sector in allSectorsOrdered" :key="sector.sectorKey">
                    <button
                      class="flex w-full items-center gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm font-semibold transition-colors"
                      :class="
                        sunburstSelection.sectorKey === sector.sectorKey && sunburstSelection.type === 'sector'
                          ? 'bg-blue-50 text-blue-700'
                          : 'hover:bg-gray-50'
                      "
                      @click="onChooserSectorClick(sector)"
                    >
                      <img
                        v-if="sectorIcon(sectorsBySlug.get(sector.sectorKey))"
                        :src="sectorIcon(sectorsBySlug.get(sector.sectorKey))"
                        class="slk-filter-sector-icon h-5 w-5 shrink-0 opacity-70 mix-blend-multiply grayscale invert"
                      />
                      <span class="flex-1 text-left">{{ shortSectorName(sector.sectorKey) }}</span>
                      <span
                        v-if="sectorMeanScores.get(sector.sectorKey) != null"
                        class="slk-rating-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                        :style="{
                          background: ratingToColor(sectorMeanScores.get(sector.sectorKey)),
                          color: ratingTextColor(sectorMeanScores.get(sector.sectorKey)),
                        }"
                        >{{ ((sectorMeanScores.get(sector.sectorKey) ?? 0) * 100).toFixed(0) }}%</span
                      >
                      <svg
                        class="h-4 w-4 shrink-0 text-gray-400 transition-transform duration-150"
                        :class="expandedSectorKey === sector.sectorKey ? 'rotate-180' : ''"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    <div v-show="expandedSectorKey === sector.sectorKey">
                      <button
                        v-for="measure in Object.values(sector.measures)"
                        :key="measure.id"
                        class="flex w-full items-center gap-2 border-b border-gray-50 py-1.5 pr-3 pl-8 text-left text-xs transition-colors"
                        :class="
                          sunburstSelection.measureId === measure.id
                            ? 'bg-blue-50 font-semibold text-blue-700'
                            : 'text-gray-700 hover:bg-gray-50'
                        "
                        @click="onChooserMeasureClick(measure, sector.sectorKey)"
                      >
                        <span class="flex-1 text-left">{{ measure.name }}</span>
                        <span
                          v-if="meanMeasureRatings.get(measure.id) != null"
                          class="slk-rating-chip ml-1 shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold text-white"
                          :style="{
                            background: ratingToColor(meanMeasureRatings.get(measure.id)),
                            color: ratingTextColor(meanMeasureRatings.get(measure.id)),
                          }"
                          >{{ ((meanMeasureRatings.get(measure.id) ?? 0) * 100).toFixed(0) }}%</span
                        >
                        <span v-else class="ml-1 shrink-0 text-xs text-gray-300">–</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <!-- Clear selection button -->
              <div class="mt-3 flex items-center justify-center gap-2">
                <template v-if="sunburstSelection.label">
                  <button
                    class="px-1 text-xs text-gray-400 hover:text-gray-600"
                    title="Zurück (←)"
                    @click="navigateSunburstSelection(-1)"
                  >
                    ◀
                  </button>
                  <button
                    class="inline-flex items-center gap-1.5 rounded-full border-2 border-blue-600 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                    @click="clearSunburstSelection"
                  >
                    <span
                      >{{ sunburstSelection.type === "sector" ? "Sektor" : "Maßnahme" }}:
                      {{ sunburstSelection.label }}</span
                    >
                    <span class="text-sm leading-none font-bold">×</span>
                  </button>
                  <button
                    class="px-1 text-xs text-gray-400 hover:text-gray-600"
                    title="Vorwärts (→)"
                    @click="navigateSunburstSelection(1)"
                  >
                    ▶
                  </button>
                  <NuxtLink
                    v-if="sunburstSelectionLink"
                    :to="sunburstSelectionLink"
                    class="ml-1 inline-flex items-center gap-1 rounded-full border border-[#1a4a6e] bg-white px-2.5 py-1 text-xs font-semibold text-[#1a4a6e] transition-colors hover:bg-[#1a4a6e] hover:text-white"
                    title="Zur Maßnahmen-Seite"
                  >
                    <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                      />
                    </svg>
                    Zur Seite
                  </NuxtLink>
                </template>
                <span v-else class="text-xs text-gray-400">{{ $t("stats.sunburst.click_ring_hint") }}</span>
              </div>
            </div>

            <!-- Distribution chart card -->
            <div
              v-show="!statsLoading && (!isSmall || mobileMeasuresTab === 'plot')"
              class="flex flex-col rounded-xs bg-white p-5 shadow-list"
            >
              <div class="-mx-5 -mt-5 mb-4 rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3">
                <h2 class="text-base font-bold">
                  <span v-if="!sunburstSelection.type">{{
                    $t("stats.histogram.all_municipalities", { ":filter": filterSuffix })
                  }}</span>
                  <span v-else-if="sunburstSelection.type === 'sector'">{{
                    $t("stats.histogram.sector", { ":sector": sunburstSelection.label, ":filter": filterSuffix })
                  }}</span>
                  <span v-else>{{
                    $t("stats.histogram.rating_distribution", { ":label": sunburstSelection.label })
                  }}</span>
                </h2>
                <p class="mt-0.5 text-xs text-gray-500">
                  <span v-if="!sunburstSelection.type">{{ $t("stats.histogram.total_score_description") }}</span>
                  <span v-else-if="sunburstSelection.type === 'sector'">{{
                    $t("stats.histogram.sector_score_description", {
                      ":sector": shortSectorName(sunburstSelection.sectorKey) ?? sunburstSelection.sectorKey,
                    })
                  }}</span>
                  <span v-else>{{ $t("stats.histogram.rating_distribution_description") }}</span>
                </p>
              </div>
              <div ref="distPanelContainer" class="w-full flex-1" style="min-height: 360px"></div>
              <!-- Selection marker, matching sunburst badge style -->
              <div class="mt-3 flex items-center justify-center gap-2">
                <template v-if="panelMunFilter.active">
                  <button
                    class="inline-flex items-center gap-1.5 rounded-full border-2 border-blue-600 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                    @click="clearPanelMunFilter"
                  >
                    <span>{{ panelMunFilter.label }}</span>
                    <span class="text-sm leading-none font-bold">×</span>
                  </button>
                </template>
                <span v-else-if="sunburstSelection.type" class="text-xs text-gray-400">{{
                  $t("stats.histogram.click_bar_hint")
                }}</span>
              </div>
            </div>
          </div>
          <!-- /top row -->

          <!-- Skeleton: municipality list card -->
          <div v-if="statsLoading" class="mb-8 rounded-xs bg-white p-5 shadow-list">
            <div class="-mx-5 -mt-5 mb-4 rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3">
              <div class="h-4 w-32 animate-pulse rounded-sm bg-gray-200"></div>
            </div>
            <div class="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              <div v-for="i in 10" :key="i" class="flex items-center gap-3 border-b border-gray-100 py-1.5">
                <div class="h-3 w-5 shrink-0 animate-pulse rounded-sm bg-gray-100"></div>
                <div class="h-3 flex-1 animate-pulse rounded-sm bg-gray-200"></div>
                <div class="h-5 w-10 shrink-0 animate-pulse rounded-full bg-gray-200"></div>
              </div>
            </div>
          </div>

          <!-- Municipality list card -->
          <div
            v-show="!statsLoading && (!isSmall || mobileMeasuresTab === 'list')"
            class="mb-8 rounded-xs bg-white p-5 shadow-list"
          >
            <div
              class="-mx-5 -mt-5 mb-4 flex items-center justify-between rounded-t-sm border-b border-gray-200 bg-gray-100 px-5 py-3"
            >
              <h3 class="text-base font-semibold text-gray-800">
                <span v-if="!panelMunFilter.active">
                  {{ $t("stats.top_10") }}<span v-if="sunburstSelection.label">: {{ sunburstSelection.label }}</span
                  ><span v-else> {{ $t("stats.municipalities") }}{{ filterSuffix }}</span>
                </span>
                <span v-else>{{ $t("stats.municipalities_with", { ":label": panelMunFilter.label }) }}</span>
              </h3>
              <button
                v-if="panelMunFilter.active"
                class="ml-2 shrink-0 text-xs text-blue-600 hover:underline"
                @click="clearPanelMunFilter"
              >
                × {{ $t("stats.filter.clear") }}
              </button>
            </div>
            <div class="grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              <div
                v-for="(ms, i) in panelMunicipalities"
                :key="ms.id ?? ms.slug ?? i"
                class="flex items-center gap-3 border-b border-gray-100 py-1.5 last:border-0"
              >
                <span v-if="!panelMunFilter.active" class="w-5 shrink-0 text-right text-xs font-bold text-gray-400">{{
                  i + 1
                }}</span>
                <NuxtLink
                  :to="ms.slug ? municipalityHref(ms.slug) : '#'"
                  class="flex-1 truncate text-sm text-blue-600 hover:text-blue-800 hover:underline"
                  >{{ ms.name }}</NuxtLink
                >
                <span
                  v-if="ms.score_total != null"
                  class="slk-rating-chip shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white"
                  :style="{
                    background: ratingToColor(parseNumber(ms.score_total) / 100),
                    color: ratingTextColor(parseNumber(ms.score_total) / 100),
                  }"
                  >{{ parseNumber(ms.score_total).toFixed(1) }}</span
                >
              </div>
              <p v-if="!panelMunicipalities.length" class="col-span-full py-2 text-xs text-gray-400">
                {{ $t("generic.no_data") }}
              </p>
            </div>
          </div>
        </div>
        <!-- end tab: measures -->

        <!-- TAB: Kommunen-Clustering -->
        <div v-show="activeTab === 'clustering'">
          <div class="mb-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_320px]">
            <!-- Scatter plot -->
            <div class="rounded-xl bg-white p-6 shadow-lg">
              <div class="mb-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 class="text-xl font-bold">{{ $t("stats.clustering.title") }}</h2>
                  <p class="mt-1 text-sm text-gray-500">{{ $t("stats.clustering.click_hint") }} →</p>
                </div>
                <div class="flex shrink-0 items-center gap-3">
                  <label class="text-sm font-semibold whitespace-nowrap">k =</label>
                  <input v-model.number="kClusters" type="range" min="2" max="10" class="range w-28 range-sm" />
                  <span class="w-4 text-sm font-bold">{{ kClusters }}</span>
                  <CanonicalButton
                    class="ml-2"
                    :label="$t('stats.analysis.start')"
                    color="orange"
                    icon-slug="mdi:chart-scatter-plot"
                    @click="computeClusteringAndRender"
                  />
                </div>
              </div>
              <!-- Methodology note -->
              <div class="mb-3 text-xs leading-relaxed text-gray-400">
                <span v-html="sanitizeHtml($t('stats.clustering.methodology'))"></span>
              </div>
              <div ref="clusterContainer" class="w-full" style="min-height: 100px"></div>
              <p v-if="clusteringError" class="mt-2 text-sm text-error">{{ clusteringError }}</p>
            </div>

            <!-- Cluster profile panel -->
            <div class="rounded-xs bg-white p-5 shadow-list">
              <h3 class="mb-3 text-base font-bold">
                <span v-if="!clusterProfile.clusterLabel">{{ $t("stats.clustering.profile") }}</span>
                <span v-else>{{ clusterProfile.clusterLabel }}</span>
              </h3>
              <p v-if="!clusterProfile.clusterLabel" class="text-sm text-gray-400">
                {{ $t("stats.clustering.empty_profile") }}
              </p>
              <template v-else>
                <p class="mb-3 text-xs text-gray-500">
                  {{
                    $t("stats.clustering.profile_summary", {
                      ":count": clusterProfile.count,
                      ":score": clusterProfile.avgTotal,
                    })
                  }}
                </p>
                <div class="mb-4 flex flex-col gap-2">
                  <div v-for="sector in sectorOrder" :key="sector" class="flex items-center gap-2">
                    <span
                      class="w-24 shrink-0 truncate text-right text-xs"
                      :style="{ color: sectorsBySlug.get(sector)?.color ?? '#9D9D9C' }"
                      >{{ shortSectorName(sector) }}</span
                    >
                    <div class="h-3 flex-1 overflow-hidden rounded-full bg-gray-100">
                      <div
                        class="h-3 rounded-full transition-all"
                        :style="{
                          width: `${Math.min(100, clusterProfile.sectorMeans[sector] ?? 0)}%`,
                          background: sectorsBySlug.get(sector)?.color ?? '#9D9D9C',
                        }"
                      ></div>
                    </div>
                    <span class="w-10 shrink-0 font-mono text-xs">{{
                      (clusterProfile.sectorMeans[sector] ?? 0).toFixed(1)
                    }}</span>
                  </div>
                </div>
                <div class="border-t pt-3">
                  <p class="mb-2 text-xs font-semibold text-gray-600">
                    {{ $t("stats.clustering.municipalities_in_cluster") }}
                  </p>
                  <div class="columns-2 gap-x-3">
                    <NuxtLink
                      v-for="m in clusterProfile.municipalities"
                      :key="m.slug"
                      :to="municipalityHref(m.slug)"
                      class="block truncate py-0.5 text-xs text-blue-600 hover:underline"
                      >{{ m.name }}</NuxtLink
                    >
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
        <!-- end tab: clustering -->

        <!-- TAB: Paarweiser Vergleich -->
        <div v-show="activeTab === 'dominance'">
          <!-- Method description -->
          <div class="mb-6 rounded-xs bg-white p-5 shadow-list">
            <h2 class="mb-2 text-base font-bold">{{ $t("stats.dominance.title") }}</h2>
            <p class="mb-2 text-sm leading-relaxed text-gray-600">
              <span v-html="sanitizeHtml($t('stats.dominance.description_1'))"></span>
            </p>
            <p class="mb-2 text-sm leading-relaxed text-gray-600">
              <span v-html="sanitizeHtml($t('stats.dominance.description_2'))"></span>
            </p>
            <p class="mb-3 text-xs text-gray-400">{{ $t("stats.dominance.filter_note") }}</p>
            <CanonicalButton
              :label="$t('stats.analysis.start')"
              color="orange"
              icon-slug="mdi:chart-bar"
              @click="computeDominanceAndRender"
            />
          </div>

          <!-- Win rate ranking chart -->
          <div class="mb-6 rounded-xs bg-white p-5 shadow-list">
            <h3 class="mb-1 text-sm font-bold">{{ $t("stats.dominance.win_rate_ranking") }}</h3>
            <p class="mb-3 text-xs text-gray-500">{{ $t("stats.dominance.win_rate_ranking.description") }}</p>
            <div ref="dominanceRankContainer" class="w-full" style="min-height: 60px"></div>
            <p v-if="dominanceError" class="mt-2 text-sm text-error">{{ dominanceError }}</p>
          </div>

          <!-- Dominance heatmap -->
          <div class="mb-8 rounded-xs bg-white p-5 shadow-list">
            <h3 class="mb-1 text-sm font-bold">{{ $t("stats.dominance.matrix_top_40") }}</h3>
            <p class="mb-3 text-xs text-gray-500">{{ $t("stats.dominance.matrix.description") }}</p>
            <div ref="dominanceHeatmapContainer" class="w-full overflow-x-auto" style="min-height: 60px"></div>
          </div>

          <!-- Force-directed dominance network -->
          <div class="mb-8 rounded-xs bg-white p-5 shadow-list">
            <h3 class="mb-1 text-sm font-bold">{{ $t("stats.dominance.network") }}</h3>
            <p class="mb-2 text-xs text-gray-500">{{ $t("stats.dominance.network.description") }}</p>
            <p class="mb-3 text-xs text-gray-400">
              <span v-html="sanitizeHtml($t('stats.dominance.network.note'))"></span>
            </p>
            <div ref="dominanceForceContainer" class="w-full" style="min-height: 700px"></div>
          </div>
        </div>
        <!-- end tab: dominance -->
      </div>
      <!-- /desktop content padding -->
    </section>
    <!-- /Gesamtstatistik -->
  </main>
</template>

<script setup lang="ts">
import { clientFailure } from "~/shared/securityLog";

import { sanitizeHtml } from "~/utils/sanitizeHtml";
import type { LayerSpec, UnitSpec } from "vega-lite/types_unstable/spec/index.d.ts";
import type { View } from "vega";
import type { VisualizationSpec, EmbedOptions } from "vega-embed";
import type { SimulationNodeDatum, SimulationLinkDatum } from "d3-force";
import type { Statistics } from "~/shared/contracts/municipality";
import type { Sector } from "~/shared/domain";
import { kMeans, statisticsDatum, pairwiseDominance, matrixValue } from "~/shared/statistics";
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { Chart, BarController, BarElement, CategoryScale, LinearScale, Title, Tooltip, Legend } from "chart.js";
import { selectCatalogVersion } from "~/composables/getCatalogVersion";
import { getAllCatalogVersions } from "~/composables/getAllCatalogVersions";
import { sectorsForMeasures, UNASSIGNED_SECTOR } from "~/shared/contracts/sectors";
import { isMunicipalityScoreComplete, isMunicipalityScorePublished } from "~/shared/municipality-score-publishing";
import { municipalityType } from "~/shared/municipalityClassification";
import { municipalityAssessmentHref } from "~/shared/municipalityLinks";
const fetchContent = useContentFetch();
const { sectorIcon, sectorLabel } = useSectorPresentation();

type Measure = Statistics["measures"][number];
type MunicipalitySummary = { id: string; name: string; slug: string; score_total?: number | null | undefined };
type SectorStats = {
  sectorKey: Sector;
  sectorName: string;
  measures: Record<
    string,
    Pick<Measure, "id" | "measure_id" | "name" | "slug"> & { ratings: Record<string, MunicipalitySummary[]> }
  >;
};
type Selection =
  | { type: null; sectorKey: null; measureId: null; label: string }
  | { type: "sector"; sectorKey: Sector; measureId: null; label: string }
  | { type: "measure"; sectorKey: Sector; measureId: string; label: string };
type PanelFilter = {
  active: boolean;
  label: string;
  type: "measure-rating" | "sector-bin" | "global-bin" | null;
  measureId: string | null;
  ratingKey: string | null;
  sectorKey: Sector | null;
  binRange: [number, number] | null;
};
type ClusterRow = { name: string; slug: string; x: number; y: number; scoreTotal: string; cluster: string };
type ForceNode = SimulationNodeDatum & { id: string; rank: number; name: string; winRate: number };
type ForceLink = SimulationLinkDatum<ForceNode> & { dominance: number; rate: number };

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Title, Tooltip, Legend);

const { isDark } = useTheme();

const VEGA_LIGHT_BACKGROUND = "#ffffff";
const VEGA_DARK_BACKGROUND = "#17212b";

const darkVegaConfig = {
  background: VEGA_DARK_BACKGROUND,
  view: { fill: VEGA_DARK_BACKGROUND, stroke: "#344454" },
  axis: {
    labelColor: "#8aa4b8",
    titleColor: "#8aa4b8",
    gridColor: "#243444",
    domainColor: "#344454",
    tickColor: "#344454",
  },
  title: { color: "#d0dce5", subtitleColor: "#8aa4b8" },
  legend: { labelColor: "#8aa4b8", titleColor: "#8aa4b8" },
  header: { labelColor: "#8aa4b8", titleColor: "#8aa4b8" },
};

function vegaEmbedOpts(extra: EmbedOptions = {}): EmbedOptions {
  return {
    ast: true,
    defaultStyle: false,
    tooltip: { disableDefaultStyle: true },
    renderer: "svg",
    actions: false,
    ...extra,
    ...(isDark.value ? { config: darkVegaConfig } : {}),
  };
}

function themedVegaSpec(spec: VisualizationSpec): VisualizationSpec {
  return {
    ...spec,
    background: isDark.value ? VEGA_DARK_BACKGROUND : VEGA_LIGHT_BACKGROUND,
  };
}

const { $t, $translateDynamic } = useNuxtApp();

const route = useRoute();
const router = useRouter();
const municipalityNameCollator = new Intl.Collator("de-DE", {
  numeric: true,
  sensitivity: "base",
});

function compareByScoreThenName(
  a: { score_total?: number | null | undefined; name?: string | undefined },
  b: { score_total?: number | null | undefined; name?: string | undefined },
) {
  const scoreDifference = (b.score_total ?? 0) - (a.score_total ?? 0);
  if (scoreDifference !== 0) return scoreDifference;
  return municipalityNameCollator.compare(a.name ?? "", b.name ?? "");
}
const catalogVersions = ref(await getAllCatalogVersions());
const selectedCatalogVersion = ref(selectCatalogVersion(catalogVersions.value, route));
const selectedCatalogVersionId = ref(selectedCatalogVersion.value.id);

usePageSeo({ title: ref($t("stats.title")) });

// ── Filter state ─────────────────────────────────────────────────────────────
const filterState = ref<string | null>(null);
const filterType = ref<string | null>(null);
const filterOpen = ref(false);
const activeFilterCount = computed(() => {
  let count = 0;
  if (filterState.value) count++;
  if (filterType.value) count++;
  return count;
});
const typeOptions = [
  { label: $t("stats.type.all_municipalities"), value: null },
  { label: $t("stats.type.big_cities"), value: "big_city" },
  { label: $t("stats.type.small_cities"), value: "small_city" },
];

const filterSuffix = computed(() => {
  const parts = [];
  if (filterState.value) parts.push(filterState.value);
  if (filterType.value) parts.push(typeOptions.find((o) => o.value === filterType.value)?.label ?? filterType.value);
  return parts.length ? ` (${parts.join(", ")})` : "";
});

// ── Chart/UI state ────────────────────────────────────────────────────────────
// sectorStats is a computed so it reacts to filterState / filterType changes.
// It uses filteredMunScores (already honours all active filters) to populate
// the per-measure rating buckets shown in the distribution panel.
const sectorStats = computed(() => {
  if (!statsData.value) return [];
  const { measures, ratings } = statsData.value;

  // Build localteam → municipality map from FILTERED completed scores only
  const localteamToMunicipality: Record<string, MunicipalitySummary> = {};
  filteredMunScores.value.forEach((ms) => {
    const mun = ms.municipality;
    if (mun?.localteam_id)
      localteamToMunicipality[mun.localteam_id?.id] = { id: mun.id, name: mun.name, slug: mun.slug };
  });

  const sectorData = new Map<Sector, SectorStats>();
  measures.forEach((measure) => {
    const key = measure.sector ?? UNASSIGNED_SECTOR;
    const sector: SectorStats = sectorData.get(key) ?? {
      sectorKey: key,
      sectorName: sectorLabel(measure.sectorDetails),
      measures: {},
    };
    sectorData.set(key, sector);
    sector.measures[measure.id] = {
      id: measure.id,
      measure_id: measure.measure_id,
      name: measure.name,
      slug: measure.slug,
      ratings: { "-1": [], 0: [], 0.25: [], 0.5: [], 0.75: [], 1: [] },
    };
  });

  ratings.forEach((r) => {
    const measure = measures.find((m) => m.id === r.measure_id);
    if (!measure) return;
    const sector = sectorData.get(measure.sector ?? UNASSIGNED_SECTOR);
    if (!sector?.measures[measure.id]) return;
    const rk = !r.applicable ? "-1" : r.rating !== null ? String(r.rating) : null;
    if (rk === null) return;
    const mun = localteamToMunicipality[r.localteam_id];
    if (mun) (sector.measures[measure.id]!.ratings[rk] ??= []).push(mun);
  });

  return [...sectorData.values()];
});

const sunburstContainer = ref<HTMLElement | null>(null);
const distPanelContainer = ref<HTMLElement | null>(null);
let vegaViewSunburst: View | null = null;
let vegaViewDist: View | null = null;
const clusterContainer = ref<HTMLElement | null>(null);
let vegaViewCluster: View | null = null;

const dominanceRankContainer = ref<HTMLElement | null>(null);
const dominanceHeatmapContainer = ref<HTMLElement | null>(null);
const dominanceError = ref("");
let vegaViewDominance: View | null = null;
let vegaViewDominanceHeatmap: View | null = null;
const dominanceForceContainer = ref<HTMLElement | null>(null);
let vegaViewDominanceForce: View | null = null;

const kClusters = ref(4);
const clusteringError = ref("");
const activeTab = ref("measures");

// Sunburst selection state
const sunburstSelection = ref<Selection>({ type: null, sectorKey: null, measureId: null, label: "" });
// Mobile sub-tab for the measures panel (only active when isSmall)
const mobileMeasuresTab = ref("selection"); // 'selection' | 'plot' | 'list'
// Municipality panel filter (set when user clicks a bar in the distribution)
const panelMunFilter = ref<PanelFilter>({
  active: false,
  label: "",
  type: null,
  measureId: null,
  ratingKey: null,
  sectorKey: null,
  binRange: null,
});
// Cluster profile panel
const clusterProfile = ref<{
  clusterLabel: string | null;
  count: number;
  avgTotal: string;
  sectorMeans: Partial<Record<Sector, number>>;
  municipalities: { name: string; slug: string }[];
}>({ clusterLabel: null, count: 0, avgTotal: "–", sectorMeans: {}, municipalities: [] });
// Raw cluster data for profile lookup (populated after computeClusteringAndRender)
const clusterData = ref<ClusterRow[]>([]);

// ── Constants ────────────────────────────────────────────────────────────────
const catalogueSectors = computed(() => sectorsForMeasures(statsData.value?.measures ?? []));
const sectorsBySlug = computed(() => new Map(catalogueSectors.value.map((sector) => [sector.slug, sector])));
const sectorOrder = computed(() => catalogueSectors.value.map((sector) => sector.slug));
const sectorGroupOrder = computed(() =>
  sectorStats.value.some(({ sectorKey }) => sectorKey === UNASSIGNED_SECTOR)
    ? [...sectorOrder.value, UNASSIGNED_SECTOR]
    : sectorOrder.value,
);

function shortSectorName(key: Sector) {
  const translationKey = `stats.sector_short.${key}`;
  const label = $translateDynamic(translationKey);
  return label === translationKey ? sectorLabel(sectorsBySlug.value.get(key)) : label;
}

function readSectorScore(score: { sector_scores?: Record<string, number | null> }, key: Sector) {
  const sector = sectorsBySlug.value.get(key);
  return sector ? (score.sector_scores?.[sector.id] ?? null) : null;
}

const ratingColors: Record<string, string> = {
  "-1": "#9CA3AF",
  0: "#D9000D",
  0.25: "#F27C00",
  0.5: "#FFD400",
  0.75: "#AFCA0B",
  1: "#1DA64A",
};

const ratingLabelsMap: Record<string, string> = {
  "-1": $t("rating.not_applicable"),
  0: $t("rating.hardly_or_not"),
  0.25: $t("rating.initial_steps"),
  0.5: $t("rating.halfway"),
  0.75: $t("rating.mostly"),
  1: $t("rating.fullfilled"),
};

function parseNumber(value: number | string | null | undefined) {
  return value == null ? NaN : Number.parseFloat(String(value));
}
function getRatingKeys() {
  return selectedCatalogVersion.value.name === "beta"
    ? ["-1", "0", "0.25", "0.75", "1"]
    : ["-1", "0", "0.25", "0.5", "0.75", "1"];
}

const vegaColorScale = {
  domain: [-0.1, 0, 0.25, 0.5, 0.75, 1.0],
  range: ["#9CA3AF", "#D9000D", "#F27C00", "#FFD400", "#AFCA0B", "#1DA64A"],
};

function ratingToColor(r: number | null | undefined) {
  if (r == null || isNaN(r)) return "#9CA3AF";
  const stops: [number, [number, number, number]][] = [
    [0, [217, 0, 13]],
    [0.25, [242, 124, 0]],
    [0.5, [255, 212, 0]],
    [0.75, [175, 202, 11]],
    [1, [29, 166, 74]],
  ];
  const clamped = Math.max(0, Math.min(1, r));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i]!;
    const [t1, c1] = stops[i + 1]!;
    if (clamped <= t1) {
      const t = (clamped - t0) / (t1 - t0);
      return `rgb(${Math.round(c0[0] + t * (c1[0] - c0[0]))},${Math.round(c0[1] + t * (c1[1] - c0[1]))},${Math.round(c0[2] + t * (c1[2] - c0[2]))})`;
    }
  }
  return "#1DA64A";
}

function ratingTextColor(r: number | null | undefined) {
  if (r == null || isNaN(r)) return "#000000";
  return Math.max(0, Math.min(1, r)) < 0.095 ? "#ffffff" : "#000000";
}

// ── Computed ─────────────────────────────────────────────────────────────────
const publishedMunicipalityScores = computed(() => {
  if (!statsData.value) return [];
  return statsData.value.municipalityScores.filter((ms) => {
    if (!ms.municipality || !isMunicipalityScorePublished(ms)) return false;
    if (filterState.value && ms.municipality.state !== filterState.value) return false;
    if (filterType.value && municipalityType(ms.municipality) !== filterType.value) return false;
    return true;
  });
});

const visibleMunicipalityScores = computed(() => publishedMunicipalityScores.value.filter(isMunicipalityScoreComplete));

const filteredMunScores = computed(() => visibleMunicipalityScores.value);

const availableStates = computed(() => {
  if (!statsData.value) return [];
  const states = new Set<string>();
  statsData.value.participation?.forEach(({ state }) => {
    if (state) states.add(state);
  });
  return [...states].sort();
});

const kpi = computed(() => {
  if (!statsData.value) {
    return {
      totalCompleted: 0,
      totalInProgress: 0,
      totalMunicipalities: 0,
      totalMeasures: 0,
      totalFilledRatings: 0,
    };
  }
  const { measures, ratings, participation } = statsData.value;
  const completed = filteredMunScores.value;
  const groups = (participation ?? []).filter(
    ({ state, type }) =>
      (!filterState.value || state === filterState.value) && (!filterType.value || type === filterType.value),
  );
  // Count ratings that are filled (rating != null OR applicable == false) for completed municipalities
  const ltSet = new Set();
  completed.forEach((ms) => {
    if (ms.municipality?.localteam_id) ltSet.add(ms.municipality.localteam_id?.id);
  });
  const filledRatings = ratings.filter(
    (r) => ltSet.has(r.localteam_id) && (r.rating != null || r.applicable === false),
  ).length;
  return {
    totalCompleted: groups.reduce((sum, row) => sum + row.completed, 0),
    totalInProgress: groups.reduce((sum, row) => sum + row.inProgress, 0),
    totalMunicipalities: groups.reduce((sum, row) => sum + row.total, 0),
    totalMeasures: measures.length,
    totalFilledRatings: filledRatings,
  };
});

const top10 = computed(() => {
  const sel = sunburstSelection.value;
  if (sel.type === "sector" && sel.sectorKey) {
    const sectorKey = sel.sectorKey;
    return [...filteredMunScores.value]
      .map((ms) => {
        const v = parseNumber(readSectorScore(ms, sectorKey));
        return {
          id: ms.municipality?.id,
          name: ms.municipality?.name,
          slug: ms.municipality?.slug,
          score_total: isNaN(v) ? null : v,
        };
      })
      .filter((ms) => ms.score_total != null)
      .sort(compareByScoreThenName)
      .slice(0, 10);
  }
  if (sel.type === "measure" && sel.measureId) {
    const ratingByLtId = new Map<string, number>();
    statsData.value?.ratings?.forEach((r) => {
      if (r.measure_id === sel.measureId && r.applicable !== false && r.rating != null)
        ratingByLtId.set(r.localteam_id, parseNumber(r.rating));
    });
    return [...filteredMunScores.value]
      .filter((ms) => ms.municipality?.localteam_id && ratingByLtId.has(ms.municipality.localteam_id?.id))
      .map((ms) => {
        const v = ratingByLtId.get(ms.municipality.localteam_id?.id ?? "") ?? 0;
        return {
          id: ms.municipality?.id,
          name: ms.municipality?.name,
          slug: ms.municipality?.slug,
          score_total: v * 100,
        };
      })
      .sort(compareByScoreThenName)
      .slice(0, 10);
  }
  return [...filteredMunScores.value]
    .filter((ms) => ms.score_total != null)
    .map((ms) => ({
      id: ms.municipality?.id,
      name: ms.municipality?.name,
      slug: ms.municipality?.slug,
      score_total: parseNumber(ms.score_total),
    }))
    .filter((ms) => !isNaN(ms.score_total))
    .sort(compareByScoreThenName)
    .slice(0, 10);
});

function municipalityHref(slug: string) {
  const filter = panelMunFilter.value;
  const selection = sunburstSelection.value;
  const measureId = filter.active ? filter.measureId : selection.measureId;
  const sector = filter.active ? filter.sectorKey : selection.sectorKey;
  const measureCode = statsData.value?.measures.find((measure) => measure.id === measureId)?.measure_id;
  return municipalityAssessmentHref(slug, selectedCatalogVersion.value.name, {
    measureCode: measureCode ?? null,
    sector,
  });
}

// Municipality list shown in the detail panel — re-derives reactively from filteredMunScores
const panelMunicipalities = computed(() => {
  if (!panelMunFilter.value.active) return top10.value;
  const { type, measureId, ratingKey, sectorKey, binRange } = panelMunFilter.value;
  if (type === "measure-rating" && measureId != null && ratingKey != null) {
    const filteredMunIds = new Set(
      filteredMunScores.value.filter((ms) => ms.municipality?.id).map((ms) => ms.municipality.id),
    );
    for (const sector of sectorStats.value) {
      const m = sector.measures?.[measureId];
      if (m) return (m.ratings[ratingKey] ?? []).filter((mun) => filteredMunIds.has(mun.id));
    }
    return [];
  }
  if (type === "sector-bin" && sectorKey && binRange) {
    const [bin0, bin1] = binRange;
    return filteredMunScores.value
      .filter((ms) => {
        const s = parseNumber(readSectorScore(ms, sectorKey));
        return !isNaN(s) && s >= bin0 && s < bin1 + 0.0001;
      })
      .map((ms) => ({
        id: ms.municipality?.id,
        name: ms.municipality?.name,
        slug: ms.municipality?.slug,
        score_total: parseNumber(readSectorScore(ms, sectorKey)),
      }));
  }
  if (type === "global-bin" && binRange) {
    const [bin0, bin1] = binRange;
    return filteredMunScores.value
      .filter((ms) => {
        const s = parseNumber(ms.score_total);
        return !isNaN(s) && s >= bin0 && s < bin1 + 0.0001;
      })
      .map((ms) => ({
        id: ms.municipality?.id,
        name: ms.municipality?.name,
        slug: ms.municipality?.slug,
        score_total: parseNumber(ms.score_total),
      }))
      .sort(compareByScoreThenName);
  }
  return top10.value;
});

const meanMeasureRatings = computed(() => {
  if (!statsData.value) return new Map<string, number | null>();
  const { ratings, measures } = statsData.value;
  const completed = filteredMunScores.value;
  if (!completed.length) return new Map<string, number | null>();
  const ltSet = new Set();
  completed.forEach((ms) => {
    if (ms.municipality?.localteam_id) ltSet.add(ms.municipality.localteam_id?.id);
  });
  const sums = new Map<string, number>();
  const counts = new Map<string, number>();
  ratings.forEach((r) => {
    if (!ltSet.has(r.localteam_id)) return;
    if (!r.applicable) return;
    if (r.rating == null) return;
    const val = parseNumber(r.rating);
    if (isNaN(val)) return;
    const mid = r.measure_id;
    sums.set(mid, (sums.get(mid) ?? 0) + val);
    counts.set(mid, (counts.get(mid) ?? 0) + 1);
  });
  const result = new Map<string, number | null>();
  measures.forEach((m) => {
    const s = sums.get(m.id) ?? 0;
    const c = counts.get(m.id);
    result.set(m.id, c ? s / c : null);
  });
  return result;
});

// ── Data fetching ────────────────────────────────────────────────────────────
async function fetchStatsForCatalog(catalogVersionId: string) {
  const catalog = catalogVersions.value.find((version) => version.id === catalogVersionId);
  if (!catalog) throw new Error("Catalog not found");
  const result = await fetchContent(`/api/public/stats/${encodeURIComponent(catalog.name)}`, {
    query: { view: "statistics" },
  });
  return { ...result, municipalityScores: result.scores };
}

const statsData = ref<(Statistics & { municipalityScores: Statistics["scores"] }) | null>(null);
const statsLoading = ref(true);
const statsError = ref(false);
let statsGeneration = 0;
async function refreshStatistics(catalogId: string) {
  const generation = ++statsGeneration;
  statsLoading.value = true;
  statsError.value = false;
  try {
    const result = await fetchStatsForCatalog(catalogId);
    if (generation === statsGeneration) statsData.value = result;
  } catch {
    if (generation === statsGeneration) {
      statsData.value = null;
      statsError.value = true;
    }
  } finally {
    if (generation === statsGeneration) statsLoading.value = false;
  }
}

// ── Sunburst (Vega-Lite two-layer arc) ───────────────────────────────────────
async function renderSunburst() {
  if (!sunburstContainer.value) return;
  try {
    const { default: vegaEmbed } = await import("vega-embed");
    if (vegaViewSunburst) {
      vegaViewSunburst.finalize();
      vegaViewSunburst = null;
    }
    if (!sunburstContainer.value) return;
    sunburstContainer.value.innerHTML = "";
    if (!statsData.value?.measures?.length) return;
    const { measures } = statsData.value;
    const mmr = meanMeasureRatings.value;
    const innerRows: { name: string; theta: number; meanRating: number; order: number; sectorKey: Sector }[] = [];
    const outerRows: {
      name: string;
      sectorName: string;
      theta: number;
      meanRatingDisplay: number;
      meanRating: number | null | undefined;
      order: number;
      measureId: string;
      sectorKey: Sector;
    }[] = [];
    sectorGroupOrder.value.forEach((sKey, si) => {
      const sector = sectorStats.value.find((s) => s.sectorKey === sKey);
      if (!sector) return;
      const sectorMeasures = measures.filter((m) => (m.sector ?? UNASSIGNED_SECTOR) === sKey);
      if (!sectorMeasures.length) return;
      const measureMeans = sectorMeasures.map((m) => mmr.get(m.id)).filter((v) => v != null);
      const sectorMeanRating = measureMeans.length
        ? measureMeans.reduce((a, b) => a + b, 0) / measureMeans.length
        : null;
      // inner ring theta = sum of weights for this sector (proportional to total weight)
      const sectorWeight = sectorMeasures.reduce((s, m) => s + parseNumber(m.weight ?? 1), 0);
      innerRows.push({
        name: shortSectorName(sKey) ?? sKey,
        theta: sectorWeight,
        meanRating: sectorMeanRating ?? -0.05,
        order: si,
        sectorKey: sKey,
      });
      sectorMeasures.forEach((m, mi) => {
        const mr = mmr.get(m.id);
        outerRows.push({
          name: m.name,
          sectorName: sector.sectorName,
          theta: parseNumber(m.weight ?? 1),
          meanRatingDisplay: mr ?? -0.05,
          meanRating: mr,
          order: si * 1000 + mi,
          measureId: m.id,
          sectorKey: sKey,
        });
      });
    });
    const sel = sunburstSelection.value;
    const omScore = overallMeanScore.value;
    // Center circle — clickable (clears selection), no text label
    const centerLayers: (LayerSpec<string> | UnitSpec<string>)[] =
      omScore != null
        ? [
            {
              data: { values: [{ v: 1, isCenter: true }] },
              mark: {
                type: "arc",
                innerRadius: 0,
                outerRadius: 48,
                color: ratingToColor(omScore),
                cursor: "pointer",
                stroke: sel.type == null ? "#1d4ed8" : "white",
                strokeWidth: sel.type == null ? 3 : 1,
              },
              encoding: {
                theta: { field: "v", type: "quantitative" },
                tooltip: {
                  value: `Gesamtbewertung: ${(omScore * 100).toFixed(0)}%${sel.type != null ? " — klicken zum Zurücksetzen" : ""}`,
                },
              },
            },
          ]
        : [];
    // Sort so selected arc is rendered last in SVG (on top), preventing adjacent arcs from
    // painting their white stroke over the selected arc's blue highlight stroke.
    const sortedInnerRows =
      sel.type === "sector"
        ? [...innerRows].sort((a, b) => (a.sectorKey === sel.sectorKey ? 1 : b.sectorKey === sel.sectorKey ? -1 : 0))
        : innerRows;
    const sortedOuterRows =
      sel.type === "measure"
        ? [...outerRows].sort((a, b) => (a.measureId === sel.measureId ? 1 : b.measureId === sel.measureId ? -1 : 0))
        : outerRows;
    const spec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: 360,
      view: { stroke: null },
      layer: [
        ...centerLayers,
        // Inner ring (sectors) — highlight stroke applied directly (no overlay layer)
        {
          data: { values: sortedInnerRows },
          mark: { type: "arc", innerRadius: 55, outerRadius: 118 },
          encoding: {
            theta: { field: "theta", type: "quantitative", stack: true },
            color: { field: "meanRating", type: "quantitative", scale: vegaColorScale, legend: null },
            order: { field: "order", type: "ordinal" },
            tooltip: [
              { field: "name", title: $t("stats.chart.sector") },
              { field: "meanRating", format: ".3f", title: $t("stats.chart.average_rating") },
            ],
            stroke:
              sel.type === "sector"
                ? { condition: { test: `datum.sectorKey === '${sel.sectorKey}'`, value: "#1d4ed8" }, value: "white" }
                : { value: "white" },
            strokeWidth:
              sel.type === "sector"
                ? { condition: { test: `datum.sectorKey === '${sel.sectorKey}'`, value: 3 }, value: 0.5 }
                : { value: 1 },
          },
        },
        // Outer ring (measures) — highlight stroke applied directly (no overlay layer)
        {
          data: { values: sortedOuterRows },
          mark: { type: "arc", innerRadius: 123, outerRadius: 195 },
          encoding: {
            theta: { field: "theta", type: "quantitative", stack: true },
            color: { field: "meanRatingDisplay", type: "quantitative", scale: vegaColorScale, legend: null },
            order: { field: "order", type: "ordinal" },
            tooltip: [
              { field: "name", title: $t("stats.chart.measure") },
              { field: "sectorName", title: $t("stats.chart.sector") },
              { field: "meanRating", format: ".3f", title: $t("stats.chart.average_rating") },
            ],
            stroke:
              sel.type === "measure"
                ? {
                    condition: { test: `datum.measureId === ${JSON.stringify(sel.measureId)}`, value: "#1d4ed8" },
                    value: "white",
                  }
                : { value: "white" },
            strokeWidth:
              sel.type === "measure"
                ? { condition: { test: `datum.measureId === ${JSON.stringify(sel.measureId)}`, value: 3 }, value: 0.3 }
                : { value: 0.5 },
          },
        },
      ],
      resolve: { scale: { theta: "independent", color: "independent" } },
    };
    const result = await vegaEmbed(sunburstContainer.value, themedVegaSpec(spec), vegaEmbedOpts());
    if (!sunburstContainer.value) {
      result.view.finalize();
      return;
    }
    vegaViewSunburst = result.view;

    // Click handler: update selection, re-render sunburst with highlight + dist panel
    result.view.addEventListener("click", (_event, item) => {
      const d = statisticsDatum(item);
      if (!d) return;
      if (d.isCenter) {
        clearSunburstSelection();
        return;
      }
      if (d.measureId && d.sectorKey) {
        sunburstSelection.value = { type: "measure", sectorKey: d.sectorKey, measureId: d.measureId, label: d.name };
      } else if (d.sectorKey) {
        sunburstSelection.value = { type: "sector", sectorKey: d.sectorKey, measureId: null, label: d.name };
      }
      clearPanelMunFilter();
      void nextTick(() => {
        void renderSunburst();
        void renderDistPanel();
      });
    });
  } catch (e) {
    clientFailure("app.pages.stats.index.renderSunburst.failed", e);
  }
}

function clearSunburstSelection() {
  sunburstSelection.value = { type: null, sectorKey: null, measureId: null, label: "" };
  clearPanelMunFilter();
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
}

function clearPanelMunFilter() {
  panelMunFilter.value = {
    active: false,
    label: "",
    type: null,
    measureId: null,
    ratingKey: null,
    sectorKey: null,
    binRange: null,
  };
}

// ── Detail panel: distribution chart ─────────────────────────────────────────
async function renderDistPanel() {
  if (!distPanelContainer.value) return;
  const { default: vegaEmbed } = await import("vega-embed");
  if (vegaViewDist) {
    vegaViewDist.finalize();
    vegaViewDist = null;
  }
  if (!distPanelContainer.value) return;
  distPanelContainer.value.innerHTML = "";

  const sel = sunburstSelection.value;

  if (!sel.type) {
    // Global: score histogram of all filtered municipalities
    const BIN_STEP = 5;
    const scores = filteredMunScores.value
      .filter((ms) => ms.score_total != null)
      .map((ms) => {
        const s = parseNumber(ms.score_total);
        if (isNaN(s)) return null;
        const bin_start = Math.floor(s / BIN_STEP) * BIN_STEP;
        return { score: s, bin_start, bin_end: bin_start + BIN_STEP };
      })
      .filter(Boolean);
    if (!scores.length) return;
    const selectedBin0Global = panelMunFilter.value.type === "global-bin" ? panelMunFilter.value.binRange?.[0] : null;
    const spec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: 360,
      data: { values: scores },
      mark: { type: "bar", cursor: "pointer", strokeWidth: 2.5 },
      encoding: {
        x: {
          field: "bin_start",
          bin: "binned",
          type: "quantitative",
          title: $t("stats.chart.total_score_percent"),
          scale: { domain: [0, 100] },
        },
        x2: { field: "bin_end" },
        y: {
          aggregate: "count",
          type: "quantitative",
          title: $t("stats.municipalities"),
          axis: { tickMinStep: 1, format: "d", labelExpr: "datum.value % 1 === 0 ? datum.label : ''" },
        },
        color: {
          field: "bin_start",
          type: "quantitative",
          scale: {
            type: "threshold",
            domain: [25, 50, 75, 100],
            range: ["#D9000D", "#F27C00", "#FFD400", "#AFCA0B", "#1DA64A"],
          },
          legend: null,
        },
        tooltip: [
          { field: "bin_start", title: $t("stats.chart.score_from"), format: ".1f" },
          { field: "bin_end", title: $t("stats.chart.to"), format: ".1f" },
          { aggregate: "count", type: "quantitative", title: $t("stats.municipalities") },
        ],
        stroke:
          selectedBin0Global != null
            ? { condition: { test: `datum.bin_start === ${selectedBin0Global}`, value: "#1d4ed8" }, value: null }
            : { value: null },
      },
    };
    const res = await vegaEmbed(distPanelContainer.value, themedVegaSpec(spec), vegaEmbedOpts());
    if (!distPanelContainer.value) {
      res.view.finalize();
      return;
    }
    vegaViewDist = res.view;
    res.view.addEventListener("click", (_e, item) => {
      if (!item?.datum) return;
      const datum = statisticsDatum(item);
      const bin0 = datum?.bin_start;
      const bin1 = datum?.bin_end;
      if (bin0 === undefined || bin1 === undefined) return;
      if (bin0 == null) return;
      panelMunFilter.value = {
        active: true,
        label: `Gesamtscore ${bin0}–${bin1}`,
        type: "global-bin",
        measureId: null,
        ratingKey: null,
        sectorKey: null,
        binRange: [bin0, bin1],
      };
      if (isSmall.value) mobileMeasuresTab.value = "list";
      void nextTick(() => renderDistPanel());
    });
    return;
  }

  if (sel.type === "sector") {
    // Sector score distribution (binned histogram), clickable bins
    const sKey = sel.sectorKey;
    const BIN_STEP = 5;
    const scores = filteredMunScores.value
      .map((ms) => {
        const s = parseNumber(readSectorScore(ms, sKey));
        if (isNaN(s)) return null;
        const bin_start = Math.floor(s / BIN_STEP) * BIN_STEP;
        return {
          score: s,
          bin_start,
          bin_end: bin_start + BIN_STEP,
          name: ms.municipality?.name,
          slug: ms.municipality?.slug,
        };
      })
      .filter(Boolean);
    if (!scores.length) return;
    const selectedBin0 =
      panelMunFilter.value.type === "sector-bin" && panelMunFilter.value.sectorKey === sKey
        ? panelMunFilter.value.binRange?.[0]
        : null;
    const spec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: 360,
      data: { values: scores },
      mark: { type: "bar", cursor: "pointer", strokeWidth: 2.5 },
      encoding: {
        x: {
          field: "bin_start",
          bin: "binned",
          type: "quantitative",
          title: `Score ${shortSectorName(sKey)}`,
          scale: { domain: [0, 100] },
        },
        x2: { field: "bin_end" },
        y: {
          aggregate: "count",
          type: "quantitative",
          title: $t("stats.municipalities"),
          axis: { tickMinStep: 1, format: "d", labelExpr: "datum.value % 1 === 0 ? datum.label : ''" },
        },
        color: {
          field: "bin_start",
          type: "quantitative",
          scale: {
            type: "threshold",
            domain: [25, 50, 75, 100],
            range: ["#D9000D", "#F27C00", "#FFD400", "#AFCA0B", "#1DA64A"],
          },
          legend: null,
        },
        tooltip: [
          { field: "bin_start", title: $t("stats.chart.score_from"), format: ".1f" },
          { field: "bin_end", title: $t("stats.chart.to"), format: ".1f" },
          { aggregate: "count", type: "quantitative", title: $t("stats.municipalities") },
        ],
        stroke:
          selectedBin0 != null
            ? { condition: { test: `datum.bin_start === ${selectedBin0}`, value: "#1d4ed8" }, value: null }
            : { value: null },
      },
    };
    const res = await vegaEmbed(distPanelContainer.value, themedVegaSpec(spec), vegaEmbedOpts());
    if (!distPanelContainer.value) {
      res.view.finalize();
      return;
    }
    vegaViewDist = res.view;
    // Click on a bin: filter municipality list to that bin
    res.view.addEventListener("click", (_e, item) => {
      if (!item?.datum) return;
      const datum = statisticsDatum(item);
      const bin0 = datum?.bin_start;
      const bin1 = datum?.bin_end;
      if (bin0 === undefined || bin1 === undefined) return;
      if (bin0 == null) return;
      panelMunFilter.value = {
        active: true,
        label: `${shortSectorName(sKey)} ${bin0.toFixed(2)}–${bin1.toFixed(2)}`,
        type: "sector-bin",
        measureId: null,
        ratingKey: null,
        sectorKey: sKey,
        binRange: [bin0, bin1],
      };
      if (isSmall.value) mobileMeasuresTab.value = "list";
      void nextTick(() => renderDistPanel());
    });
    return;
  }

  if (sel.type === "measure") {
    // Measure: rating distribution (categorical), clickable
    const measureId = sel.measureId;
    const sKey = sel.sectorKey;
    const sector = sectorStats.value.find((s) => s.sectorKey === sKey);
    const measureEntry = sector?.measures?.[measureId];
    if (!measureEntry) return;
    const ratingKeys = getRatingKeys();
    const values = ratingKeys.map((k) => ({
      label: ratingLabelsMap[k] ?? k,
      ratingKey: k,
      count: measureEntry.ratings[k]?.length ?? 0,
      color: ratingColors[k] ?? "#9CA3AF",
      municipalities: measureEntry.ratings[k] ?? [],
    }));
    const selectedRk =
      panelMunFilter.value.type === "measure-rating" && panelMunFilter.value.measureId === measureId
        ? panelMunFilter.value.ratingKey
        : null;
    const spec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: 360,
      data: { values },
      mark: { type: "bar", cornerRadiusTopLeft: 3, cornerRadiusTopRight: 3, cursor: "pointer", strokeWidth: 2.5 },
      encoding: {
        x: { field: "label", type: "nominal", sort: null, title: $t("stats.chart.rating"), axis: { labelAngle: -20 } },
        y: {
          field: "count",
          type: "quantitative",
          title: $t("stats.municipalities"),
          axis: { tickMinStep: 1, format: "d", labelExpr: "datum.value % 1 === 0 ? datum.label : ''" },
        },
        color: { field: "color", type: "nominal", scale: null, legend: null },
        tooltip: [
          { field: "label", title: $t("stats.chart.rating") },
          { field: "count", title: $t("stats.municipalities") },
        ],
        stroke: {
          condition: { test: `datum.ratingKey === ${JSON.stringify(selectedRk)}`, value: "#1d4ed8" },
          value: null,
        },
      },
    };
    const res = await vegaEmbed(distPanelContainer.value, themedVegaSpec(spec), vegaEmbedOpts());
    if (!distPanelContainer.value) {
      res.view.finalize();
      return;
    }
    vegaViewDist = res.view;
    // Click on a bar: filter municipality list to that rating
    res.view.addEventListener("click", (_e, item) => {
      if (!item?.datum) return;
      const rk = statisticsDatum(item)?.ratingKey;
      if (!rk) return;
      panelMunFilter.value = {
        active: true,
        label: ratingLabelsMap[rk] ?? rk,
        type: "measure-rating",
        measureId,
        ratingKey: rk,
        sectorKey: null,
        binRange: null,
      };
      if (isSmall.value) mobileMeasuresTab.value = "list";
      void nextTick(() => renderDistPanel());
    });
  }
}

// ── Arrow-key / button navigation through sectors & measures ─────────────────
const orderedMeasures = computed(() => {
  if (!statsData.value?.measures) return [];
  const result: Measure[] = [];
  sectorGroupOrder.value.forEach((sKey) => {
    statsData.value!.measures.filter((m) => (m.sector ?? UNASSIGNED_SECTOR) === sKey).forEach((m) => result.push(m));
  });
  return result;
});

function navigateSunburstSelection(dir: number) {
  const sel = sunburstSelection.value;
  if (!sel.type) return;
  if (sel.type === "sector") {
    const idx = sectorGroupOrder.value.indexOf(sel.sectorKey);
    if (idx === -1) return;
    const newIdx = (idx + dir + sectorGroupOrder.value.length) % sectorGroupOrder.value.length;
    const newKey = sectorGroupOrder.value[newIdx]!;
    sunburstSelection.value = {
      type: "sector",
      sectorKey: newKey,
      measureId: null,
      label: shortSectorName(newKey) ?? newKey,
    };
  } else {
    const measures = orderedMeasures.value;
    const idx = measures.findIndex((m) => m.id === sel.measureId);
    if (idx === -1) return;
    const newIdx = (idx + dir + measures.length) % measures.length;
    const m = measures[newIdx];
    if (!m) return;
    sunburstSelection.value = {
      type: "measure",
      sectorKey: m.sector ?? UNASSIGNED_SECTOR,
      measureId: m.id,
      label: m.name,
    };
  }
  clearPanelMunFilter();
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
}

function handleArrowKey(e: KeyboardEvent) {
  if (activeTab.value !== "measures") return;
  if (!sunburstSelection.value.type) return;
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    navigateSunburstSelection(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    navigateSunburstSelection(1);
  }
}
// ── Reactive re-render on filter change ──────────────────────────────────────
watch([filterState, filterType], () => {
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
});

// ── Re-render all active Vega charts when theme changes ───────────────────────
watch(isDark, () => {
  void nextTick(() => {
    if (vegaViewSunburst) {
      vegaViewSunburst.finalize();
      vegaViewSunburst = null;
    }
    if (vegaViewDist) {
      vegaViewDist.finalize();
      vegaViewDist = null;
    }
    if (vegaViewCluster) {
      vegaViewCluster.finalize();
      vegaViewCluster = null;
    }
    if (vegaViewDominance) {
      vegaViewDominance.finalize();
      vegaViewDominance = null;
    }
    if (vegaViewDominanceHeatmap) {
      vegaViewDominanceHeatmap.finalize();
      vegaViewDominanceHeatmap = null;
    }
    void renderSunburst();
    void renderDistPanel();
  });
});

function switchToClusteringTab() {
  activeTab.value = "clustering";
}

function switchToDominanceTab() {
  activeTab.value = "dominance";
  void nextTick(() => {
    void computeDominanceAndRender();
  });
}

// ── Pairwise Dominance Analysis ───────────────────────────────────────────────
async function computeDominanceAndRender() {
  dominanceError.value = "";
  try {
    await nextTick();
    if (!dominanceRankContainer.value || !dominanceHeatmapContainer.value || !dominanceForceContainer.value) {
      dominanceError.value = "Die Diagramm-Container konnten nicht initialisiert werden.";
      return;
    }

    const data = filteredMunScores.value;
    if (data.length < 3) {
      dominanceError.value = "Mindestens 3 Kommunen im aktuellen Filter benötigt.";
      return;
    }

    if (!statsData.value) return;
    const { ratings: allRatings, measures: allMeasures } = statsData.value;

    const munData = data.filter((ms) => ms.municipality?.localteam_id);
    const N = munData.length;
    const ltIds = munData.map((ms) => ms.municipality.localteam_id?.id);
    const names = munData.map((ms) => ms.municipality.name);

    // Build rating map per localteam: lt -> { measureId -> numeric 0-1 } (exclude N/A and null)
    const ltSet = new Set(ltIds);
    const ratingMap: Record<string, Record<string, number>> = {};
    allRatings.forEach((r) => {
      if (!ltSet.has(r.localteam_id)) return;
      if (r.applicable === false || r.rating == null) return;
      const v = parseNumber(r.rating);
      if (isNaN(v)) return;
      if (!ratingMap[r.localteam_id]) ratingMap[r.localteam_id] = {};
      ratingMap[r.localteam_id]![r.measure_id] = v;
    });

    // Per-measure rating arrays indexed by municipality
    const measureIds = allMeasures.map((m) => m.id);
    const ratingArrays = measureIds.map((mid) => ltIds.map((lt) => ratingMap[lt ?? ""]?.[mid] ?? null));

    // matrixValue(wins, i, j) = #measures where municipality i beat j
    // matrixValue(compared, i, j) = #measures where both had a valid rating
    const { wins, compared } = pairwiseDominance(ratingArrays, N);

    // Win rate per municipality
    const winRates = Array.from({ length: N }, (_, i) => {
      let totalW = 0,
        totalC = 0;
      for (let j = 0; j < N; j++) {
        totalW += matrixValue(wins, i, j);
        totalC += matrixValue(compared, i, j);
      }
      return totalC > 0 ? totalW / totalC : 0;
    });

    // Sort indices by win rate descending
    const sortedIdx = Array.from({ length: N }, (_, i) => i).sort((a, b) => (winRates[b] ?? 0) - (winRates[a] ?? 0));

    // Ranking data for bar chart
    const rankingData = sortedIdx.map((i, rank) => ({
      name: names[i] ?? "",
      winRate: winRates[i] ?? 0,
      wins: Array.from(wins[i] ?? []).reduce((s, v) => s + v, 0),
      losses: Array.from({ length: N }, (_, j) => matrixValue(wins, j, i)).reduce((s, v) => s + v, 0),
      rank: rank + 1,
    }));

    // Top 40 for heatmap, sorted by win rate → topNames defines display order
    const topN = Math.min(40, N);
    const topIdx = sortedIdx.slice(0, topN);
    const topNames = topIdx.map((i) => names[i] ?? "");

    const heatmapData = [];
    for (let ii = 0; ii < topN; ii++) {
      for (let jj = 0; jj < topN; jj++) {
        if (ii === jj) continue;
        const i = topIdx[ii]!,
          j = topIdx[jj]!;
        const rate = matrixValue(compared, i, j) > 0 ? matrixValue(wins, i, j) / matrixValue(compared, i, j) : 0.5;
        heatmapData.push({ row: names[i] ?? "", col: names[j], rate });
      }
    }

    const { default: vegaEmbed } = await import("vega-embed");

    // ── Win rate ranking bar chart ─────────────────────────────────────────────
    if (vegaViewDominance) {
      vegaViewDominance.finalize();
      vegaViewDominance = null;
    }
    if (!dominanceRankContainer.value) return;
    dominanceRankContainer.value.innerHTML = "";

    const rankSpec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: { step: 18 },
      data: { values: rankingData },
      mark: { type: "bar", cornerRadiusEnd: 2 },
      encoding: {
        y: {
          field: "name",
          type: "nominal",
          sort: { field: "winRate", order: "descending" },
          title: null,
          axis: { labelFontSize: 10 },
        },
        x: {
          field: "winRate",
          type: "quantitative",
          title: $t("stats.chart.win_rate"),
          axis: { format: ".0%", labelFontSize: 10 },
          scale: { domain: [0, 1] },
        },
        color: {
          field: "winRate",
          type: "quantitative",
          scale: { domain: [0.25, 0.5, 0.75], range: ["#ef4444", "#f59e0b", "#1d4ed8"] },
          legend: null,
        },
        tooltip: [
          { field: "rank", type: "quantitative", title: $t("stats.chart.rank") },
          { field: "name", title: $t("stats.chart.municipality") },
          { field: "winRate", format: ".1%", title: $t("stats.chart.win_rate") },
          { field: "wins", title: $t("stats.chart.wins") },
          { field: "losses", title: $t("stats.chart.losses") },
        ],
      },
    };

    const r1 = await vegaEmbed(dominanceRankContainer.value, themedVegaSpec(rankSpec), vegaEmbedOpts());
    if (!dominanceRankContainer.value) {
      r1.view.finalize();
      return;
    }
    vegaViewDominance = r1.view;

    // ── Dominance heatmap ──────────────────────────────────────────────────────
    if (vegaViewDominanceHeatmap) {
      vegaViewDominanceHeatmap.finalize();
      vegaViewDominanceHeatmap = null;
    }
    if (!dominanceHeatmapContainer.value) return;
    dominanceHeatmapContainer.value.innerHTML = "";

    const step = Math.max(10, Math.floor(500 / topN));
    const heatSpec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: { step },
      height: { step },
      data: { values: heatmapData },
      mark: { type: "rect" },
      encoding: {
        y: {
          field: "row",
          type: "nominal",
          sort: topNames,
          title: null,
          axis: { labelFontSize: Math.min(10, step - 1) },
        },
        x: {
          field: "col",
          type: "nominal",
          sort: topNames,
          title: null,
          axis: { labelAngle: -45, labelFontSize: Math.min(10, step - 1) },
        },
        color: {
          field: "rate",
          type: "quantitative",
          scale: { domain: [0, 0.5, 1], range: ["#d62728", "#f0f0f0", "#1d4ed8"] },
          legend: { title: $t("stats.chart.win_rate") },
        },
        tooltip: [
          { field: "row", title: $t("stats.chart.row_wins") },
          { field: "col", title: $t("stats.chart.column_loses") },
          { field: "rate", format: ".1%", title: $t("stats.chart.row_win_rate") },
        ],
      },
    };

    const r2 = await vegaEmbed(dominanceHeatmapContainer.value, themedVegaSpec(heatSpec), vegaEmbedOpts());
    if (!dominanceHeatmapContainer.value) {
      r2.view.finalize();
      return;
    }
    vegaViewDominanceHeatmap = r2.view;

    // ── Force-directed graph ──────────────────────────────────────────────────
    if (vegaViewDominanceForce) {
      vegaViewDominanceForce.finalize();
      vegaViewDominanceForce = null;
    }
    if (!dominanceForceContainer.value) return;
    dominanceForceContainer.value.innerHTML = "";

    const { forceSimulation, forceManyBody, forceLink, forceCenter, forceCollide } = await import("d3-force");
    if (!dominanceForceContainer.value) return;

    const forceNodes: ForceNode[] = sortedIdx.map((i, pos) => ({
      id: String(pos),
      rank: pos + 1,
      name: names[i] ?? "",
      winRate: winRates[i] ?? 0,
    }));

    const forceLinks: ForceLink[] = [];
    for (let ii = 0; ii < N; ii++) {
      for (let jj = ii + 1; jj < N; jj++) {
        const i = sortedIdx[ii]!;
        const j = sortedIdx[jj]!;
        if (matrixValue(compared, i, j) === 0) continue;

        const rateIJ = matrixValue(wins, i, j) / matrixValue(compared, i, j);
        const dominance = Math.abs(rateIJ - 0.5) * 2;
        if (dominance < 0.08) continue;

        const winner = rateIJ >= 0.5 ? ii : jj;
        const loser = rateIJ >= 0.5 ? jj : ii;
        const topRate = Math.max(rateIJ, 1 - rateIJ);

        forceLinks.push({
          source: String(winner),
          target: String(loser),
          dominance,
          rate: topRate,
        });
      }
    }

    const visibleLinks = forceLinks.filter((l) => l.rate >= 0.68);
    const containerWidth = dominanceForceContainer.value.clientWidth || 900;
    const width = containerWidth;
    const height = Math.max(700, Math.min(1100, 300 + N * 14));

    const simulation = forceSimulation(forceNodes)
      .force("charge", forceManyBody().strength(-(70 + N * 2.5)))
      .force("center", forceCenter(width / 2, height / 2))
      .force(
        "collide",
        forceCollide<ForceNode>()
          .radius((d) => 7 + d.winRate * 7)
          .iterations(2),
      )
      .force(
        "link",
        forceLink<ForceNode, ForceLink>(forceLinks)
          .id((d) => d.id)
          .distance((d) => 140 - d.dominance * 95)
          .strength((d) => 0.08 + d.dominance * 0.35),
      )
      .stop();

    for (let i = 0; i < 300; i++) simulation.tick();

    // Normalize positions to fill the canvas
    const xs = forceNodes.map((n) => n.x ?? width / 2);
    const ys = forceNodes.map((n) => n.y ?? height / 2);
    const minX = Math.min(...xs),
      maxX = Math.max(...xs);
    const minY = Math.min(...ys),
      maxY = Math.max(...ys);
    const pad = 60;
    const scale = Math.min((width - 2 * pad) / (maxX - minX || 1), (height - 2 * pad) / (maxY - minY || 1));
    const offX = (width - (maxX - minX) * scale) / 2 - minX * scale;
    const offY = (height - (maxY - minY) * scale) / 2 - minY * scale;
    forceNodes.forEach((n) => {
      n.x = offX + (n.x ?? width / 2) * scale;
      n.y = offY + (n.y ?? height / 2) * scale;
    });

    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", String(height));
    svg.style.display = "block";
    svg.style.background = isDark.value ? "#17212b" : "white";

    const linksGroup = document.createElementNS(ns, "g");
    const nodesGroup = document.createElementNS(ns, "g");
    const labelsGroup = document.createElementNS(ns, "g");

    visibleLinks.forEach((link) => {
      const source = typeof link.source === "object" ? link.source : forceNodes.find((n) => n.id === link.source);
      const target = typeof link.target === "object" ? link.target : forceNodes.find((n) => n.id === link.target);
      if (!source || !target) return;
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(source.x));
      line.setAttribute("y1", String(source.y));
      line.setAttribute("x2", String(target.x));
      line.setAttribute("y2", String(target.y));
      line.setAttribute("stroke", "#93c5fd");
      line.setAttribute("stroke-opacity", String(0.1 + (link.rate - 0.68) * 1.4));
      line.setAttribute("stroke-width", String(0.6 + (link.rate - 0.68) * 4));
      linksGroup.appendChild(line);
    });

    const colorForWinRate = (r: number) => {
      if (r < 0.38) return "#ef4444";
      if (r < 0.5) return "#f59e0b";
      if (r < 0.62) return "#60a5fa";
      return "#1d4ed8";
    };

    forceNodes.forEach((node, idx) => {
      const circle = document.createElementNS(ns, "circle");
      circle.setAttribute("cx", String(node.x));
      circle.setAttribute("cy", String(node.y));
      circle.setAttribute("r", String(4 + node.winRate * 7));
      circle.setAttribute("fill", colorForWinRate(node.winRate));
      circle.setAttribute("fill-opacity", "0.9");
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "1");

      const title = document.createElementNS(ns, "title");
      title.textContent = `${node.rank}. ${node.name} — Gewinnrate ${(node.winRate * 100).toFixed(1)}%`;
      circle.appendChild(title);
      nodesGroup.appendChild(circle);

      if (idx < forceNodes.length) {
        const label = document.createElementNS(ns, "text");
        label.setAttribute("x", String((node.x ?? 0) + 7));
        label.setAttribute("y", String((node.y ?? 0) - 7));
        label.setAttribute("font-size", "10");
        label.setAttribute("fill", "#374151");
        label.textContent = node.name;
        labelsGroup.appendChild(label);
      }
    });

    svg.appendChild(linksGroup);
    svg.appendChild(nodesGroup);
    svg.appendChild(labelsGroup);
    dominanceForceContainer.value.appendChild(svg);
    vegaViewDominanceForce = null;
  } catch (e) {
    clientFailure("app.pages.stats.index.computeDominanceAndRender.failed", e);
    dominanceError.value = `Fehler beim Rendern: ${e instanceof Error ? e.message : "Unknown error"}`;
  }
}
async function computeClusteringAndRender() {
  clusteringError.value = "";
  if (!clusterContainer.value) return;
  const data = filteredMunScores.value;
  if (!data.length) {
    clusteringError.value = "Keine vollständig bewerteten Kommunen im aktuellen Filter.";
    return;
  }
  if (data.length < kClusters.value + 1) {
    clusteringError.value = `Zu wenige Kommunen (${data.length}) für k=${kClusters.value} Cluster.`;
    return;
  }

  // Build feature matrix: individual measure ratings + log(population)
  if (!statsData.value) return;
  const { measures: allMeasures, ratings: allRatings } = statsData.value;

  // Ordered list of measure IDs used as feature columns
  const measureIds = allMeasures.map((m) => m.id);

  // Build lookup: localteam_id -> { measureId -> numeric score (0..1, -1 = N/A, null = missing) }
  const ltRatingMap: Record<string, Record<string, number | null>> = {};
  allRatings.forEach((r) => {
    if (!ltRatingMap[r.localteam_id]) ltRatingMap[r.localteam_id] = {};
    ltRatingMap[r.localteam_id]![r.measure_id] =
      r.applicable === false ? -1 : r.rating != null ? parseNumber(r.rating) : null;
  });

  const munItems = data
    .filter((ms) => ms.municipality?.localteam_id)
    .map((ms) => {
      const lt = ms.municipality.localteam_id?.id;
      const munRatings = ltRatingMap[lt ?? ""] ?? {};
      // Measure scores: use actual rating (0..1), 0 for N/A or missing
      const measureVec = measureIds.map((mid) => {
        const v = munRatings[mid];
        if (v == null || isNaN(v) || v < 0) return 0;
        return v;
      });
      return {
        name: ms.municipality.name,
        slug: ms.municipality.slug,
        scoreTotal: parseNumber(ms.score_total) || 0,
        vec: measureVec,
      };
    });

  if (munItems.length < kClusters.value + 1) {
    clusteringError.value = "Zu wenige Datenpunkte.";
    return;
  }

  try {
    const { PCA } = await import("ml-pca");
    const matrix = munItems.map((m) => m.vec);
    const pca = new PCA(matrix, { center: true, scale: false });
    const projected = pca.predict(matrix, { nComponents: 2 }).to2DArray();

    const points = projected.map((row) => ({ x: row[0] ?? NaN, y: row[1] ?? NaN }));
    if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) throw new Error("Invalid PCA projection");
    const clusterLabels = kMeans(points, kClusters.value);

    const palette = [
      "#1f77b4",
      "#ff7f0e",
      "#2ca02c",
      "#d62728",
      "#9467bd",
      "#8c564b",
      "#e377c2",
      "#7f7f7f",
      "#bcbd22",
      "#17becf",
    ];
    const rows = munItems.map((m, i) => ({
      name: m.name,
      slug: m.slug,
      x: points[i]!.x,
      y: points[i]!.y,
      scoreTotal: m.scoreTotal.toFixed(1),
      cluster: `Cluster ${clusterLabels[i]! + 1}`,
    }));

    const clusterDomain = Array.from({ length: kClusters.value }, (_, i) => `Cluster ${i + 1}`);
    const clusterRange = clusterDomain.map((_, i) => palette[i % palette.length]!);

    const spec: VisualizationSpec = {
      $schema: "https://vega.github.io/schema/vega-lite/v6.json",
      width: "container",
      height: 460,
      data: { values: rows },
      mark: { type: "point", filled: true, size: 100, opacity: 0.85 },
      encoding: {
        x: { field: "x", type: "quantitative", title: "PC 1", axis: { grid: true } },
        y: { field: "y", type: "quantitative", title: "PC 2", axis: { grid: true } },
        color: {
          field: "cluster",
          type: "nominal",
          scale: { domain: clusterDomain, range: clusterRange },
          legend: { title: $t("stats.chart.cluster") },
        },
        tooltip: [
          { field: "name", type: "nominal", title: $t("stats.chart.municipality") },
          { field: "cluster", type: "nominal", title: $t("stats.chart.cluster") },
          { field: "scoreTotal", type: "nominal", title: "Score (%)" },
          { field: "x", type: "quantitative", title: "PC 1", format: ".3f" },
          { field: "y", type: "quantitative", title: "PC 2", format: ".3f" },
        ],
      },
    };

    const { default: vegaEmbed } = await import("vega-embed");
    if (vegaViewCluster) {
      vegaViewCluster.finalize();
      vegaViewCluster = null;
    }
    if (!clusterContainer.value) return;
    clusterContainer.value.innerHTML = "";
    const result = await vegaEmbed(clusterContainer.value, themedVegaSpec(spec), vegaEmbedOpts());
    if (!clusterContainer.value) {
      result.view.finalize();
      return;
    }
    vegaViewCluster = result.view;

    // Store rows for profile lookup — keep slug for sector-score lookup
    clusterData.value = rows.map((r, i) => ({
      ...r,
      slug: munItems[i]!.slug,
    }));

    // Click on a point: show cluster profile
    result.view.addEventListener("click", (_e, item) => {
      if (!item?.datum) return;
      const clickedCluster = statisticsDatum(item)?.cluster;
      if (!clickedCluster) return;
      const members = clusterData.value.filter((r) => r.cluster === clickedCluster);
      if (!members.length) return;

      // Look up sector scores from the original filtered data (0-100 scale)
      const slugSet = new Set(members.map((m) => m.slug));
      const memberScores = filteredMunScores.value.filter((ms) => slugSet.has(ms.municipality?.slug));
      const sectorMeans: Partial<Record<Sector, number>> = {};
      sectorOrder.value.forEach((sk) => {
        const vals = memberScores.map((ms) => parseNumber(readSectorScore(ms, sk))).filter((v) => !isNaN(v));
        sectorMeans[sk] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      });

      const totals = members.map((m) => parseNumber(m.scoreTotal)).filter((v) => !isNaN(v));
      const avgTotal = totals.length ? (totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(1) : "–";
      clusterProfile.value = {
        clusterLabel: clickedCluster,
        count: members.length,
        avgTotal,
        sectorMeans,
        municipalities: members.map((m) => ({ name: m.name, slug: m.slug })),
      };
    });
  } catch (e) {
    clientFailure("app.pages.stats.index.computeClusteringAndRender.failed", e);
    clusteringError.value = `Fehler: ${e instanceof Error ? e.message : "Unknown error"}`;
  }
}

// ── Small-screen hierarchical chooser ───────────────────────────────────────
const isSmall = ref(false);
function updateIsSmall() {
  isSmall.value = window.innerWidth < 640;
}
const expandedSectorKey = ref<Sector | null>(null);
const showListView = ref(false);

const allSectorsOrdered = computed(() =>
  sectorGroupOrder.value.flatMap((k) => {
    const sector = sectorStats.value.find((s) => s.sectorKey === k);
    return sector ? [sector] : [];
  }),
);

const sunburstSelectionLink = computed(() => {
  const sel = sunburstSelection.value;
  if (!sel.type) return null;
  const query = new URLSearchParams({ v: selectedCatalogVersion.value.name });
  if (sel.sectorKey !== UNASSIGNED_SECTOR) query.set("sector", sel.sectorKey);
  const sector = sectorStats.value.find((group) => group.sectorKey === sel.sectorKey);
  const measure = sel.type === "measure" ? sector?.measures[sel.measureId] : undefined;
  return `${measure?.slug ? `/measures/${measure.slug}` : "/measures"}?${query}`;
});

const sectorMeanScores = computed(() => {
  const mmr = meanMeasureRatings.value;
  const result = new Map<string, number | null>();
  for (const sector of sectorStats.value) {
    const vals = Object.keys(sector.measures)
      .map((id) => mmr.get(id))
      .filter((v) => v != null);
    result.set(sector.sectorKey, vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
  }
  return result;
});

const overallMeanScore = computed(() => {
  const scores = [...sectorMeanScores.value.values()].filter((v) => v != null);
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
});

// Keep expandedSectorKey in sync when selection changes via keyboard / sunburst click
watch(
  sunburstSelection,
  (sel) => {
    expandedSectorKey.value = sel.sectorKey ?? null;
  },
  { deep: true },
);

// Re-render when switching away from small mode
watch(isSmall, (small) => {
  if (!small)
    void nextTick(() => {
      void renderSunburst();
      void renderDistPanel();
    });
});

// Re-render sunburst when switching to diagram view (container was hidden when last render ran)
watch(showListView, (listView) => {
  if (!listView) void nextTick(() => renderSunburst());
});

// On mobile, re-render the plot when switching to the 'plot' tab because the container was
// hidden (display:none) when Vega last rendered, causing it to measure 0 width.
watch(mobileMeasuresTab, (tab) => {
  if (tab === "plot") void nextTick(() => renderDistPanel());
  if (tab === "selection") void nextTick(() => renderSunburst());
});

function onChooserSectorClick(sector: SectorStats) {
  const key = sector.sectorKey;
  // Toggle expand; always update selection
  expandedSectorKey.value = expandedSectorKey.value === key ? null : key;
  sunburstSelection.value = { type: "sector", sectorKey: key, measureId: null, label: shortSectorName(key) ?? key };
  clearPanelMunFilter();
  if (isSmall.value) {
    mobileMeasuresTab.value = "plot";
  }
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
}

function onChooserMeasureClick(measure: Pick<Measure, "id" | "name">, sectorKey: Sector) {
  sunburstSelection.value = { type: "measure", sectorKey, measureId: measure.id, label: measure.name };
  clearPanelMunFilter();
  if (isSmall.value) {
    mobileMeasuresTab.value = "plot";
  }
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
}

// ── Lifecycle ────────────────────────────────────────────────────────────────
onMounted(async () => {
  updateIsSmall();
  window.addEventListener("resize", updateIsSmall);
  window.addEventListener("keydown", handleArrowKey);

  await refreshStatistics(selectedCatalogVersion.value.id);

  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
});

onBeforeUnmount(() => {
  statsGeneration++;
  window.removeEventListener("resize", updateIsSmall);
  window.removeEventListener("keydown", handleArrowKey);
  if (vegaViewSunburst) vegaViewSunburst.finalize();
  if (vegaViewCluster) vegaViewCluster.finalize();
  if (vegaViewDist) vegaViewDist.finalize();
  if (vegaViewDominance) vegaViewDominance.finalize();
  if (vegaViewDominanceHeatmap) vegaViewDominanceHeatmap.finalize();
  if (vegaViewDominanceForce) vegaViewDominanceForce.finalize();
});

// ── Catalog version change ───────────────────────────────────────────────────
async function onCatalogVersionChange(newId: string) {
  const newVersion = catalogVersions.value.find((v) => v.id === newId);
  if (!newVersion) return;
  selectedCatalogVersionId.value = newId;
  selectedCatalogVersion.value = newVersion;
  void router.replace({ query: { ...route.query, v: newVersion.name } });
  filterState.value = null;
  filterType.value = null;
  await refreshStatistics(newVersion.id);
  if (selectedCatalogVersion.value.id !== newVersion.id) return;
  if (vegaViewSunburst) {
    vegaViewSunburst.finalize();
    vegaViewSunburst = null;
  }
  if (vegaViewCluster) {
    vegaViewCluster.finalize();
    vegaViewCluster = null;
  }
  if (vegaViewDist) {
    vegaViewDist.finalize();
    vegaViewDist = null;
  }
  sunburstSelection.value = { type: null, sectorKey: null, measureId: null, label: "" };
  expandedSectorKey.value = null;
  panelMunFilter.value = {
    active: false,
    label: "",
    type: null,
    measureId: null,
    ratingKey: null,
    sectorKey: null,
    binRange: null,
  };
  void nextTick(() => {
    void renderSunburst();
    void renderDistPanel();
  });
}
</script>
