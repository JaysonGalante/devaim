import { randomUUID } from 'node:crypto';
import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import { buildDevaimFilePath } from '#main/projects/domain/devaim-files.ts';
import { buildFirstMessage } from '#main/projects/domain/project-brief.ts';
import type { PlanApproval, Project } from '#shared/contract';
import { DEFAULT_AGENT_ID, findImplementationRequest, isUnstarted } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { FEATURE_PLAN_FILE, featurePlanRevision } from '#shared/feature-plan.ts';
import { findRestedConversation } from './act-on-conversation.ts';
import type { ConversationDependencies } from './open-conversation.ts';
import type { OpenConversation } from './open-conversations.ts';

type Dependencies = Pick<ConversationDependencies, 'notify'> &
  Parameters<typeof findRestedConversation>[0] & {
    devaimFiles: Pick<DevaimFileStore, 'read'>;
    projects: Pick<ConversationDependencies['projects'], 'fetch' | 'update'>;
  };

const sending = new WeakMap<OpenConversation, { revision: string; sessionId: string; done: Promise<void> }>();

export async function approveFeaturePlan(
  dependencies: Dependencies,
  projectId: string,
  sessionId: string,
  reviewedPlan: string,
): Promise<void> {
  const revision = await featurePlanRevision(reviewedPlan);
  const opened = await findRestedConversation(dependencies, projectId);
  const pending = sending.get(opened);
  if (pending) {
    if (pending.sessionId !== sessionId) throw new UserFacingError('errors.agents.planChanged');
    if (pending.revision !== revision) throw new UserFacingError('errors.agents.planApprovalSending');
    return pending.done;
  }
  const done = sendImplementation(dependencies, projectId, opened, { revision, sessionId, reviewedPlan }).finally(() =>
    sending.delete(opened),
  );
  sending.set(opened, { revision, sessionId, done });
  return done;
}

async function sendImplementation(
  { projects, notify, devaimFiles }: Dependencies,
  projectId: string,
  opened: OpenConversation,
  { revision, sessionId, reviewedPlan }: { revision: string; sessionId: string; reviewedPlan: string },
): Promise<void> {
  const validate = () => {
    const project = projects.fetch(projectId);
    if (
      project.type !== 'feature' ||
      project.agentSessionId !== sessionId ||
      !reviewedPlan.trim() ||
      devaimFiles.read(project, FEATURE_PLAN_FILE) !== reviewedPlan
    ) {
      throw new UserFacingError('errors.agents.planChanged');
    }
    if (opened.read().conversation.agentId !== DEFAULT_AGENT_ID) throw new UserFacingError('errors.agents.planNeedsBuild');
    return project;
  };
  let project = validate();
  const { planApproval } = project;
  const previous = planApproval?.sessionId === sessionId ? planApproval : null;
  const prior = previous?.revision === revision ? previous : null;
  if (previous && !prior) {
    await cancelSupersededImplementation(opened, previous.implementationId);
    project = validate();
  }
  const { conversation } = opened.read();
  const request = prior && findImplementationRequest(conversation, prior.implementationId);
  if (request === 'started' || request === 'finished' || request === 'delivered' || (request === 'queued' && conversation.isWorking))
    return;

  // An idle inbox resumes when it receives the same request ID. Only a delivered attempt needs a new message.
  const approval: PlanApproval =
    prior && (request === null || request === 'queued') ? prior : { revision, sessionId, implementationId: randomUUID() };
  const queued = conversation.waitingMessages.find(
    ({ request }) => request?.kind === 'implement-plan' && request.implementationId === approval.implementationId,
  );
  const planPath = JSON.stringify(buildDevaimFilePath(project, FEATURE_PLAN_FILE));
  const implementation = [
    'The user approved the plan below in devaim. Implement this exact revision.',
    `Before editing, compare the plan at ${planPath} with the approved text. If it differs, ask for approval of the new plan.`,
    'Use that same plan file for all revisions, even after moving to another worktree.',
    '',
    reviewedPlan,
  ].join('\n');
  await opened.agent.send(
    {
      text:
        queued?.text ??
        (isUnstarted(conversation)
          ? buildFirstMessage(implementation, JSON.stringify(buildDevaimFilePath(project, 'brief.md')))
          : implementation),
      request: { kind: 'implement-plan', subject: null, implementationId: approval.implementationId },
    },
    () => {
      validate();
      if (approval !== prior) notify('projectUpdated', projects.update(project.id, { planApproval: approval }));
    },
  );
}

async function cancelSupersededImplementation({ agent, read }: OpenConversation, implementationId: string): Promise<void> {
  const { conversation } = read();
  const previous = findImplementationRequest(conversation, implementationId);
  if (previous === 'interrupted' || previous === 'finished') return;
  if (previous === 'started' || previous === 'delivered') throw new UserFacingError('errors.agents.previousPlanRunning');
  // Also check the server if a failed send might have queued a message before returning an error.
  if (!(await agent.cancelImplementation(implementationId))) throw new UserFacingError('errors.agents.previousPlanRunning');
}
