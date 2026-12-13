import type { DevaimApi } from '#shared/contract';

declare global {
  interface Window {
    devaim: DevaimApi;
  }
}

export const devaim = window.devaim;
