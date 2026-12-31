import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { useDocument } from '#renderer/projects/index.ts';
import { SETTINGS_GATEWAY, settingsQuery } from '#renderer/settings/index.ts';
import type { Conversation, Project } from '#shared/contract';
import { findImplementationRequest } from '#shared/conversation-changes.ts';
import { encodeErrorMessage } from '#shared/errors.ts';
import { FEATURE_PLAN_FILE, featurePlanRevision } from '#shared/feature-plan.ts';
import type { PlanProgress } from '../domain/run.ts';
import { injectConversations } from './inject-conversations.ts';

export function useFeaturePlan(
  projectId: string,
  readProject: () => Project,
  conversation: Readonly<Ref<Conversation | null>>,
  isShown: () => boolean,
) {
  const document = useDocument(projectId, FEATURE_PLAN_FILE, () => isShown() && readProject().type === 'feature');
  const conversations = injectConversations();
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const { data } = useQuery(settingsQuery(settings));
  const markdown = computed(() => (readProject().type === 'feature' && document.markdown.value?.trim() ? document.markdown.value : null));
  const digested = shallowRef<{ markdown: string; revision: string } | null>(null);

  watch(
    markdown,
    async (plan) => {
      if (plan === null) return;
      const revision = await featurePlanRevision(plan);
      if (markdown.value === plan) digested.value = { markdown: plan, revision };
    },
    { immediate: true },
  );

  const currentRevision = computed(() => {
    const snapshot = digested.value;
    return snapshot && snapshot.markdown === markdown.value ? snapshot.revision : null;
  });
  const approval = computed(() => {
    const { planApproval, agentSessionId } = readProject();
    return planApproval?.sessionId === agentSessionId && planApproval.revision === currentRevision.value ? planApproval : undefined;
  });
  const request = computed(() =>
    approval.value && conversation.value ? findImplementationRequest(conversation.value, approval.value.implementationId) : null,
  );
  const progress = computed<PlanProgress | null>(() => {
    if (data.value?.areAgentStepsShown === false || currentRevision.value === null) return null;
    if (!approval.value) return 'awaiting-approval';
    if (request.value === 'interrupted') return 'interrupted';
    return request.value === 'started' || request.value === 'finished' ? 'implementing' : 'approved';
  });
  const canSend = computed(() => {
    if (markdown.value === null) return false;
    const state = request.value;
    return state === null || state === 'interrupted' || (state === 'queued' && !conversation.value?.isWorking);
  });

  return {
    markdown,
    progress,
    canSend,
    isQueued: computed(() => request.value === 'queued'),
    wasApproved: computed(() => approval.value !== undefined),
    readForReview,
    approve: (sessionId: string, reviewedPlan: string) => conversations.approveFeaturePlan(projectId, sessionId, reviewedPlan),
    openLink: document.openLink,
  };

  async function readForReview(): Promise<string | null> {
    await document.readAgain();
    const error = document.error.value;
    if (error) throw error instanceof Error ? error : new Error(encodeErrorMessage(error));
    return markdown.value;
  }
}
