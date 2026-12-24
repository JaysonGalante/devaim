import { type Ref, inject, shallowRef } from 'vue';
import { PROJECT_GATEWAY } from './ports.ts';

export interface InvestigationImages {
  // Stores an image next to the investigation, and gives the link to it.
  readonly addImage: (file: File) => Promise<string>;
  // Why the last image was not added, null until then and once forgotten, and how many were not so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  readonly forgetError: () => void;
}

// The images that the user adds to the investigation of a project. Several can be added at once, such as pasted together:
// each one that fails tells why.
export function useInvestigationImages(projectId: string): InvestigationImages {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  return {
    async addImage(file) {
      error.value = null;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        return await projects.createInvestigationImage(projectId, { name: file.name, bytes });
      } catch (reason) {
        error.value = reason;
        failures.value += 1;
        throw reason;
      }
    },
    error,
    failures,
    forgetError: () => {
      error.value = null;
    },
  };
}
