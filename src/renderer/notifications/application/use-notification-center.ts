import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef } from 'vue';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { AppNotification, Project } from '#shared/contract';
import { countUnread } from '../domain/notification-list.ts';
import { NOTIFICATION_GATEWAY } from './ports.ts';
import { deleteNotifications, markNotificationsRead, notificationsQuery } from './queries.ts';

export interface NotificationCenter {
  // The latest notifications first, live. Undefined until read once.
  readonly notifications: Readonly<Ref<readonly AppNotification[] | undefined>>;
  // The projects, live: the notification of a deleted one opens nothing.
  readonly projects: Readonly<Ref<readonly Project[]>>;
  // Why the last change failed, until the next one starts or the list closes, else why the last read failed.
  readonly error: Readonly<Ref<Error | null>>;
  // The last notification that arrived, and how many did, so that a screen reader says each, even in the same words.
  readonly lastAdded: Readonly<Ref<AppNotification | null>>;
  readonly addedCount: Readonly<Ref<number>>;
  readonly isClearing: Readonly<Ref<boolean>>;
  // Deletes every notification, and tells whether that worked.
  readonly clear: () => Promise<boolean>;
  // Marks the notifications as read, as once the user closes the list, and forgets why the last change failed. It does
  // nothing while they are deleted, so that the list can tell why that failed the next time it opens.
  readonly markRead: () => void;
}

// The notifications behind the bell: those the main process keeps, those it adds, marking them as read and deleting
// them. onOpened receives a notification of the system that the user clicked.
export function useNotificationCenter({ onOpened }: { onOpened: (notification: AppNotification) => void }): NotificationCenter {
  const gateway = inject(NOTIFICATION_GATEWAY);
  if (!gateway) throw new Error('The notifications gateway is not provided: createRendererApp() provides it.');
  const projectGateway = inject(PROJECT_GATEWAY);
  if (!projectGateway) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), notifications: gateway };
  const { data: notifications, error: readError, refetch } = useQuery(notificationsQuery(gateway));
  const { data: projects } = useQuery(projectsQuery(projectGateway));
  const lastAdded = shallowRef<AppNotification | null>(null);
  const addedCount = shallowRef(0);
  const {
    mutate: change,
    mutateAsync: changeAsync,
    reset: forgetChange,
    error: changeError,
    isPending: isChanging,
    variables: lastChange,
  } = useMutation<unknown, Error, 'mark-read' | 'clear'>({
    mutationFn: (kind) => (kind === 'clear' ? deleteNotifications(data) : markNotificationsRead(data)),
  });

  onScopeDispose(
    gateway.onNotificationAdded((notification) => {
      lastAdded.value = notification;
      addedCount.value += 1;
      // connectNotifications() writes it among the notifications read. When the first read failed, there are none: they
      // are read again, with this one.
      if (notifications.value === undefined) void refetch();
    }),
  );
  onScopeDispose(gateway.onNotificationOpened(onOpened));

  const isClearing = computed(() => isChanging.value && lastChange.value === 'clear');

  return {
    notifications,
    projects: computed(() => projects.value ?? []),
    error: computed(() => changeError.value ?? readError.value),
    lastAdded,
    addedCount,
    isClearing,
    clear: () =>
      changeAsync('clear').then(
        () => true,
        () => false,
      ),
    markRead: () => {
      if (isClearing.value) return;
      if (countUnread(notifications.value ?? []) > 0) change('mark-read');
      else forgetChange();
    },
  };
}
