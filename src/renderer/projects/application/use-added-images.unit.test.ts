import { describe, expect, it, vi } from 'vitest';
import { type StoreImage, useAddedImages } from './use-added-images.ts';

const SHOT = new File([Uint8Array.from([1, 2, 3])], 'shot.png', { type: 'image/png' });
const NOTES = new File(['# Notes'], 'notes.png', { type: 'image/png' });

function setUpImages() {
  const storeImage = vi.fn<StoreImage>(({ name }) =>
    name === 'notes.png' ? Promise.reject(new Error('Not an image')) : Promise.resolve(`investigation/${name}`),
  );
  return { storeImage, images: useAddedImages(storeImage) };
}

describe('useAddedImages', () => {
  it('stores the image, and gives the link to it', async () => {
    const { storeImage, images } = setUpImages();

    const link = await images.addImage(SHOT);

    expect({ link, stored: storeImage.mock.calls, error: images.error.value }).toEqual({
      link: 'investigation/shot.png',
      stored: [[{ name: 'shot.png', bytes: Uint8Array.from([1, 2, 3]) }]],
      error: null,
    });
  });

  it('tells why an image was not added, even when another one added with it was, until the next one or forgotten', async () => {
    const { images } = setUpImages();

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
