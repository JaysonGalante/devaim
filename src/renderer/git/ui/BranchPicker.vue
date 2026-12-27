<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { BaseSearchPicker } from '#renderer/shared/ui/index.ts';
import { joinTexts, rawText, text } from '#shared/i18n/text.ts';
import {
  type BranchTab,
  countBranchesToSee,
  describeEntryFacts,
  describeEntryState,
  findBranchTab,
  listBranchGroups,
  searchEntries,
} from '../domain/branch-list.ts';
import { type BranchEntry, nameEntry } from '../domain/project-branches.ts';
import BranchLine from './BranchLine.vue';

// The branch whose changes show, and the dropdown that chooses another one: the pull requests of the project, and its branches
// without one, each in its tab. While it is open, no line moves: a branch that gets its pull request goes to the other tab once the
// dropdown closes. Until GitHub is read, the branches are in one list.
const { entries, chosen, hasPullRequests, commentCounts, uncommittedCounts } = defineProps<{
  entries: readonly BranchEntry[];
  chosen: BranchEntry;
  // Whether GitHub told which branches have a pull request. Not when no repository of the project is there.
  hasPullRequests: boolean;
  // By the key of the branch, and by worktree.
  commentCounts: ReadonlyMap<string, number>;
  uncommittedCounts: Readonly<Record<string, number>>;
}>();
const emit = defineEmits<{
  choose: [key: string];
  opened: [];
  closed: [];
}>();

const typed = ref('');
const tab = ref<BranchTab>('pull-requests');
const onOpening = shallowRef<{ entries: readonly BranchEntry[]; hasTabs: boolean } | null>(null);
const listed = computed(() => onOpening.value ?? { entries, hasTabs: hasPullRequests });

const matches = computed(() => searchEntries(listed.value.entries, typed.value));
const countIn = (id: BranchTab) => matches.value.filter((entry) => findBranchTab(entry) === id).length;
const tabs = computed(() =>
  listed.value.hasTabs
    ? [
        { id: 'pull-requests' as const, label: text('projects.changes.pullRequestsTab'), count: countIn('pull-requests') },
        { id: 'branches' as const, label: text('projects.changes.branchesTab'), count: countIn('branches') },
      ]
    : [],
);
const groups = computed(() =>
  listBranchGroups(matches.value, listed.value.hasTabs ? tab.value : null).map((group) => ({
    ...group,
    options: group.options.map((option) => entries.find(({ id }) => id === option.id) ?? option),
  })),
);
const emptyMessage = computed(() => {
  if (typed.value !== '') return text('projects.changes.nothingFound');
  return text(tab.value === 'branches' ? 'projects.changes.everyBranchHasOne' : 'feature.gitTree.noPullRequestYet');
});
// The search looks in both tabs.
watch(typed, () => {
  const other = tab.value === 'branches' ? 'pull-requests' : 'branches';
  if (countIn(tab.value) === 0 && countIn(other) > 0) tab.value = other;
});

const countToSee = computed(() => countBranchesToSee(entries, { chosen, commentCounts }));
const buttonLabel = computed(() => {
  const state = describeEntryState(chosen);
  const { value: count } = countToSee;
  return joinTexts(
    [
      text('projects.changes.picker'),
      chosen.pullRequest ? joinTexts([nameEntry(chosen), rawText(chosen.pullRequest.title)], ' ') : nameEntry(chosen),
      ...(state ? [state.label] : []),
      ...(count === 1 ? [text('projects.changes.otherToSee')] : []),
      ...(count > 1 ? [text('projects.changes.othersToSee', { count })] : []),
    ],
    ', ',
  );
});

function describeFacts(entry: BranchEntry) {
  return describeEntryFacts(entry, {
    commentCount: commentCounts.get(entry.key) ?? 0,
    uncommittedCount: uncommittedCounts[entry.key] ?? 0,
  });
}

function open(): void {
  onOpening.value = { entries, hasTabs: hasPullRequests };
  tab.value = findBranchTab(chosen);
  emit('opened');
}

function close(): void {
  onOpening.value = null;
  typed.value = '';
  emit('closed');
}

function choose(id: string): void {
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry) emit('choose', entry.key);
}
</script>

<template>
  <div class="branch-picker">
    <BaseSearchPicker
      v-model="typed"
      v-model:tab="tab"
      :label="text('projects.changes.picker')"
      :button-label="buttonLabel"
      :is-marked="countToSee > 0"
      :placeholder="text('projects.changes.search')"
      :tabs="tabs"
      :tabs-label="text('projects.changes.picker')"
      :groups="groups"
      :chosen-id="chosen.id"
      :empty-message="emptyMessage"
      @choose="choose"
      @opened="open"
      @closed="close"
    >
      <template #value><BranchLine class="chosen-branch" :entry="chosen" /></template>
      <template #option="{ option }">
        <BranchLine :class="['branch-option', { 'is-chosen': option.id === chosen.id }]" :entry="option" :facts="describeFacts(option)" />
      </template>
    </BaseSearchPicker>
  </div>
</template>

<style scoped lang="scss">
.branch-picker {
  display: flex;
  flex: none;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
}

// The bar under it is about the same branch.
.branch-picker:has(+ .review-bar.is-shown) {
  padding-bottom: var(--space-1);
  border-bottom-color: transparent;
}

.chosen-branch,
.is-chosen {
  font-weight: var(--font-weight-semibold);
}

// The button can be very narrow in a zoomed window. A state without room beside the name goes to a second line, which does not show:
// the bar under it has the state too.
.chosen-branch {
  flex-wrap: wrap;
}

.branch-option {
  padding: 0 var(--space-3);
}
</style>
