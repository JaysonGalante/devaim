import type { DevaimApi } from '../../shared/contract/devaim-api.ts';

declare global {
  interface Window {
    devaim: DevaimApi;
  }
}

export const devaim = window.devaim;
