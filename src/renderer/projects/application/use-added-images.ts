import { type Ref, shallowRef } from 'vue';
import type { ReportImageUpload } from '#shared/contract';

// Stores an image next to a document, and gives the link to it from the document.
export type StoreImage = (image: ReportImageUpload) => Promise<string>;

export interface AddedImages {
  readonly addImage: (file: File) => Promise<string>;
  // Why the last image was not added, null until then and once forgotten, and how many were not so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  readonly forgetError: () => void;
}

// The images that the user adds to a document. Several can be added at once, such as pasted together: each one that fails
// tells why.
export function useAddedImages(storeImage: StoreImage): AddedImages {
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  return {
    async addImage(file) {
      error.value = null;
      try {
        return await storeImage({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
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
