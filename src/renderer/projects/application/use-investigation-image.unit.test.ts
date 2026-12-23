import { describe, expect, it } from 'vitest';
import type { InvokeApi } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useInvestigationImages } from './use-investigation-image.ts';

const SHOT = new File([Uint8Array.from([1, 2, 3])], 'shot.png', { type: 'image/png' });
const NOTES = new File(['# Notes'], 'notes.png', { type: 'image/png' });

async function setUpImages() {
  const createInvestigationImage: InvokeApi['createInvestigationImage'] = (_projectId, { name }) =>
    name === 'notes.png' ? Promise.reject(new Error('Not an image')) : Promise.resolve(`investigation/${name}`);
  const devaim = createFakeDevaim({ createInvestigationImage });
  const images = await createScreenApp({ devaim }).mountComposable(() => useInvestigationImages('project-1'));
  return { devaim, images };
}

describe('useInvestigationImages', () => {
  it('stores the image, and gives the link to it', async () => {
    const { devaim, images } = await setUpImages();

    const link = await images.addImage(SHOT);

    expect({ link, stored: devaim.createInvestigationImage.mock.calls, error: images.error.value }).toEqual({
      link: 'investigation/shot.png',
      stored: [['project-1', { name: 'shot.png', bytes: Uint8Array.from([1, 2, 3]) }]],
      error: null,
    });
  });

  it('tells why an image was not added, even when another one added with it was, until the next one or forgotten', async () => {
    const { images } = await setUpImages();

    const answers = await Promise.allSettled([images.addImage(NOTES), images.addImage(SHOT)]);
    const onceFailed = { error: String(images.error.value), failures: images.failures.value };
    images.forgetError();
    const onceForgotten = images.error.value;
    await images.addImage(NOTES).catch(() => {});
    await images.addImage(SHOT);

    expect({
      answers: answers.map(({ status }) => status),
      onceFailed,
      onceForgotten,
      error: images.error.value,
      failures: images.failures.value,
    }).toEqual({
      answers: ['rejected', 'fulfilled'],
      onceFailed: { error: 'Error: Not an image', failures: 1 },
      onceForgotten: null,
      error: null,
      failures: 2,
    });
  });
});
