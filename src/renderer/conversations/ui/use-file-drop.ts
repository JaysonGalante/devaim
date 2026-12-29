import { type Ref, readonly, shallowRef } from 'vue';

export interface FileDrop {
  // Whether the user holds files over the element.
  readonly isOver: Readonly<Ref<boolean>>;
  readonly onDragover: (event: DragEvent) => void;
  readonly onDragleave: (event: DragEvent) => void;
  readonly onDrop: (event: DragEvent) => void;
}

// Takes the files of the computer that the user drops on an element, and nothing else, such as a text or a row of the window.
export function useFileDrop(take: (files: File[]) => void): FileDrop {
  const isOver = shallowRef(false);
  return {
    isOver: readonly(isOver),
    onDragover: (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      // Otherwise the browser refuses the drop.
      event.preventDefault();
      isOver.value = true;
    },
    // The pointer also leaves the element for what is inside it.
    onDragleave: ({ currentTarget, relatedTarget }) => {
      if (currentTarget instanceof Node && relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return;
      isOver.value = false;
    },
    onDrop: (event) => {
      isOver.value = false;
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      take(files);
    },
  };
}
