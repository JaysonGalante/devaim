import { type InjectionKey, type Ref, inject, provide, shallowRef } from 'vue';
import type { TreeItem } from '../../domain/project-tree.ts';

// A row that the user drags to a folder. Each place that takes a drop, a row or the whole list, has a key, and the folder
// that a drop on it goes to, null being outside every folder.
export interface TreeDrag {
  // The place under the pointer, when the item can go there.
  readonly target: Readonly<Ref<string | null>>;
  start(event: DragEvent, item: TreeItem): void;
  over(event: DragEvent, place: DropPlace): void;
  leave(event: DragEvent, place: DropPlace): void;
  drop(event: DragEvent, place: DropPlace): void;
  end(): void;
}

export interface DropPlace {
  readonly key: string;
  readonly folderId: string | null;
}

const TREE_DRAG: InjectionKey<TreeDrag> = Symbol('TreeDrag');

// Gives the drag to every row under the component that calls it. A row takes its events for itself, even when the item
// cannot go in its folder: the list around it would otherwise take the drop.
export function provideTreeDrag({
  listDestinationIds,
  onDrop,
}: {
  listDestinationIds: (item: TreeItem) => ReadonlySet<string | null>;
  onDrop: (item: TreeItem, folderId: string | null) => void;
}): TreeDrag {
  const target = shallowRef<string | null>(null);
  let dragged: TreeItem | null = null;

  const drag: TreeDrag = {
    target,
    start(event, item) {
      event.stopPropagation();
      dragged = item;
      if (!event.dataTransfer) return;
      event.dataTransfer.setData('text/plain', item.id);
      event.dataTransfer.effectAllowed = 'move';
    },
    over(event, { key, folderId }) {
      if (!acceptDrop(event, folderId)) return;
      target.value = key;
    },
    leave({ currentTarget, relatedTarget }, { key }) {
      const isInside = currentTarget instanceof Node && relatedTarget instanceof Node && currentTarget.contains(relatedTarget);
      if (!isInside && target.value === key) target.value = null;
    },
    drop(event, { folderId }) {
      const item = dragged;
      const isAccepted = acceptDrop(event, folderId);
      drag.end();
      if (item && isAccepted) onDrop(item, folderId);
    },
    end() {
      dragged = null;
      target.value = null;
    },
  };
  provide(TREE_DRAG, drag);
  return drag;

  // The browser refuses the drop unless the event is prevented.
  function acceptDrop(event: DragEvent, folderId: string | null): boolean {
    if (!dragged) return false;
    event.stopPropagation();
    if (!listDestinationIds(dragged).has(folderId)) return false;
    event.preventDefault();
    return true;
  }
}

export function useTreeDrag(): TreeDrag {
  const drag = inject(TREE_DRAG);
  if (!drag) throw new Error('The drag of the sidebar is not provided: ProjectTree provides it.');
  return drag;
}
