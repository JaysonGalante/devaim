<!-- The features of the Next and Later phases of ROADMAP.md. Each issue shows its status on the board, its labels and
the images of its body, as GitHub had them when the site was built. Filters by phase, label and mockups.
The logic is in scripts/coming-soon-view.ts. -->
<script setup lang="ts">
import { withBase } from 'vitepress';
import { computed, ref } from 'vue';
import rawData from '../../../.generated/coming-soon.json';
import type { ComingSoonData } from '../../../scripts/coming-soon-data.ts';
import { describeStatus, filterPhases, hasImages, listLabels } from '../../../scripts/coming-soon-view.ts';
import DocImage from './DocImage.vue';

const data = rawData as ComingSoonData;

const phase = ref('all');
const label = ref('all');
const isOnlyWithMockups = ref(false);

const labels = computed(() => [...new Set(data.phases.flatMap((item) => item.rows.flatMap(listLabels)))].sort());
const visiblePhases = computed(() =>
  filterPhases(data.phases, { phase: phase.value, label: label.value, isOnlyWithMockups: isOnlyWithMockups.value }),
);
const count = computed(() => visiblePhases.value.reduce((total, item) => total + item.rows.length, 0));
const readOn = data.readAt.slice(0, 10);
</script>

<template>
  <div class="coming-soon">
    <p>
      What devaim builds next, from the <a :href="withBase('/roadmap')">roadmap</a>. Each feature links to its issue, where the work is
      discussed. Images come from the issue: mockups and diagrams of the chosen design.
    </p>
    <p class="coming-soon__read-at">
      Read from GitHub on {{ readOn }}<template v-if="!data.hasBoard">, without the board states</template>.
    </p>

    <div class="coming-soon__filters">
      <fieldset class="coming-soon__phases">
        <legend>Phase</legend>
        <label><input v-model="phase" type="radio" name="coming-soon-phase" value="all" /> All</label>
        <label v-for="item in data.phases" :key="item.id">
          <input v-model="phase" type="radio" name="coming-soon-phase" :value="item.id" /> {{ item.name }}
        </label>
      </fieldset>
      <label class="coming-soon__label-filter">
        Label
        <select v-model="label">
          <option value="all">All labels</option>
          <option v-for="name in labels" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
      <label class="coming-soon__mockups"><input v-model="isOnlyWithMockups" type="checkbox" /> Only with mockups</label>
    </div>
    <p class="coming-soon__count" role="status">{{ count }} {{ count === 1 ? 'feature' : 'features' }}</p>

    <section v-for="item in visiblePhases" :key="item.id" class="coming-soon__phase" :aria-labelledby="`coming-soon-${item.id}`">
      <h2 :id="`coming-soon-${item.id}`">{{ item.name }}: {{ item.title }}</h2>
      <p v-if="item.intro">{{ item.intro }}</p>
      <ul class="coming-soon__cards">
        <li v-for="row in item.rows" :key="row.issues.map((issue) => issue.number).join('-')" class="coming-soon__card">
          <h3>{{ row.what }}</h3>
          <ul class="coming-soon__issues">
            <li v-for="issue in row.issues" :key="issue.number">
              <a :href="issue.url" class="coming-soon__number">#{{ issue.number }}</a>
              <span class="coming-soon__title">{{ issue.title }}</span>
              <span class="coming-soon__tags">
                <span class="coming-soon__status" :class="`coming-soon__status--${describeStatus(issue).tone}`">{{
                  describeStatus(issue).text
                }}</span>
                <span v-for="name in issue.labels" :key="name" class="coming-soon__label">{{ name }}</span>
              </span>
            </li>
          </ul>
          <p v-if="row.idea" class="coming-soon__idea">Idea from OpenChamber{{ row.idea === 'Yes' ? '' : `: ${row.idea}` }}</p>
          <div v-if="hasImages(row)" class="coming-soon__images">
            <template v-for="issue in row.issues" :key="issue.number">
              <DocImage
                v-for="image in issue.images"
                :key="image.src"
                :src="image.src"
                :alt="image.alt || `An image of #${issue.number}`"
              />
            </template>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
