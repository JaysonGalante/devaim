import { useQuery } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef } from 'vue';
import { ISSUE_GATEWAY, assignedIssuesQuery } from '#renderer/issues/index.ts';
import { type AssignedNotice, type WorkRow, describeAssigned, listAssignedWork, listWorkRows } from '../domain/work-choice.ts';

export interface WorkList {
  // An address, a number or a title, as the user types it.
  readonly typed: WritableComputedRef<string>;
  readonly rows: Readonly<Ref<readonly WorkRow[]>>;
  // The row that Enter takes: the first one, until the user moves to another. What they type starts at the first again.
  readonly activeId: WritableComputedRef<string>;
  // What to say of the issues assigned to the user. Null until devaim read them.
  readonly notice: Readonly<Ref<AssignedNotice | null>>;
  readonly readError: Readonly<Ref<unknown>>;
}

// The first step of a new project: what the user types, and the rows that match.
export function useWorkList(initialTitle: string | null = null): WorkList {
  const issues = inject(ISSUE_GATEWAY);
  if (!issues) throw new Error('The issues gateway is not provided: createRendererApp() provides it.');
  // Why a source fails can be any text of devaim: TypeScript gives up on useQuery() of the query options (TS2590), not on the
  // same options written out.
  const { queryKey } = assignedIssuesQuery(issues);
  const { data: assigned, error: readError } = useQuery({
    queryKey,
    queryFn: () => issues.fetchAssignedIssues(),
    enabled: initialTitle === null,
  });
  const text = shallowRef(initialTitle ?? '');
  const movedToId = shallowRef<string | null>(null);
  const work = computed(() => (assigned.value ? listAssignedWork(assigned.value) : []));
  const rows = computed(() => {
    const matches = listWorkRows(text.value, work.value);
    return initialTitle === null ? matches : matches.filter(({ kind }) => kind === 'title');
  });
  return {
    typed: computed({
      get: () => text.value,
      set: (value) => {
        text.value = value;
        movedToId.value = null;
      },
    }),
    rows,
    activeId: computed({
      get: () => rows.value.find(({ id }) => id === movedToId.value)?.id ?? rows.value[0]?.id ?? '',
      set: (id) => {
        movedToId.value = id;
      },
    }),
    notice: computed(() => (assigned.value ? describeAssigned(assigned.value) : null)),
    readError,
  };
}
