<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BasePill, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { type PullRequestOffer, describePullRequest } from '../domain/pull-requests.ts';

// The pull request of the branch, with its states, or the button that asks the agent to open it. While it is first read, the
// card keeps its room. Once the agent has the request, the user can ask again: the agent may have stopped before the end.
const { offer, place, isAsked, isAsking, isAnswered } = defineProps<{
  offer: PullRequestOffer;
  // Where the branch is in its stack, when the dropdown above already names its pull request.
  place: Text | null;
  isAsked: boolean;
  isAsking: boolean;
  // Whether the pull request is the one that the user asked for: a screen reader says that it is there.
  isAnswered: boolean;
}>();
const emit = defineEmits<{ open: [url: string]; ask: [] }>();

const render = useText();
const noPullRequest = computed(() => {
  const missing = text('feature.gitTree.noPullRequestYet');
  return place ? joinTexts([missing, place], ' · ') : missing;
});
const pullRequest = computed(() => (offer.kind === 'opened' ? offer.pullRequest : null));
</script>

<template>
  <div class="pull-request-card" role="group" :aria-label="render(text('projects.changes.pullRequest'))">
    <BaseStatusMessage :message="isAnswered ? text('projects.changes.pullRequestOpened') : null" is-visually-hidden />
    <template v-if="pullRequest">
      <div class="pull-request">
        <p v-if="place" class="pull-request-place muted"><AppText :text="place" /></p>
        <p v-else class="pull-request-title" :title="pullRequest.title">
          <span class="pull-request-number">{{ `#${pullRequest.number}` }}</span> {{ pullRequest.title }}
        </p>
        <p class="pull-request-states">
          <BasePill v-for="({ label, tone }, index) in describePullRequest(pullRequest)" :key="index" :label="label" :tone="tone" />
          <span v-if="pullRequest.state !== 'open'" class="muted"><AppText :text="text('projects.changes.noNewComment')" /></span>
        </p>
      </div>
      <BaseButton :label="text('projects.changes.openOnGithub')" variant="quiet" @click="emit('open', pullRequest.url)" />
    </template>
    <p v-else-if="offer.kind === 'reading'" class="pull-request muted"><AppText :text="text('projects.changes.pullRequestReading')" /></p>
    <template v-else>
      <BaseStatusMessage class="pull-request" :message="isAsked ? text('projects.changes.pullRequestAsked') : noPullRequest" />
      <BaseButton
        :label="isAsked ? text('projects.changes.pullRequestAskAgain') : text('projects.changes.pullRequestAsk')"
        :is-busy="isAsking"
        @click="emit('ask')"
      />
    </template>
  </div>
</template>

<style scoped lang="scss">
.pull-request-card {
  position: relative;
  display: flex;
  flex: 1 1 280px;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1-5) var(--space-3);
  min-width: 0;
  // The height of a pull request with its states: nothing below moves when one takes the place of the words.
  min-height: 41px;
}

// Where the button leaves no room for the words, such as in a zoomed window, it goes below them.
.pull-request {
  flex: 1 1 120px;
  min-width: 0;
  margin: 0;
}

.pull-request-title,
.pull-request-place,
.pull-request-states {
  margin: 0;
}

.pull-request-card > .button {
  max-width: 100%;
  white-space: normal;
}

.pull-request-title {
  overflow: hidden;
  color: var(--text-strong);
  font-weight: var(--font-weight-semibold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pull-request-number {
  color: var(--text-muted);
  font-weight: var(--font-weight-regular);
}

.pull-request-states {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-1-5);
  margin-top: var(--space-1);
  font-size: var(--font-size-xs);
}
</style>
