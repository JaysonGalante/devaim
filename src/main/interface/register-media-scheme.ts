import { protocol } from 'electron';
import type { MediaAddress } from '#shared/media-address.ts';
import { MEDIA_SCHEME } from '#shared/media-address.ts';
import { answerMediaRequest } from './answer-media-request.ts';

// Electron takes it before the app is ready only. The policy of the window says what it can load from there.
export function allowMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true } }]);
}

export function registerMediaScheme(openMedia: (address: MediaAddress) => ReturnType<Parameters<typeof answerMediaRequest>[1]>): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    try {
      return await answerMediaRequest(request, openMedia);
    } catch (error) {
      console.warn('Could not give a picture, a video or a sound to the window:', error);
      return new Response(null, { status: 500 });
    }
  });
}
