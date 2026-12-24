import type { FigmaFrame, FigmaLink } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateFigmaLink(overrides: Partial<FigmaLink> = {}): FigmaLink {
  const fileKey = overrides.fileKey ?? `File${generateNumber()}`;
  return { fileKey, nodeId: null, url: `https://www.figma.com/design/${fileKey}`, ...overrides };
}

export function generateFigmaFrame(overrides: Partial<FigmaFrame> = {}): FigmaFrame {
  const number = generateNumber();
  const id = overrides.id ?? `1:${number}`;
  return {
    id,
    name: `Frame ${number}`,
    pageName: 'Page 1',
    width: 1440,
    height: 900,
    imageUrl: `https://figma.example.com/${id}.png`,
    url: `https://www.figma.com/design/File${number}?node-id=${id}`,
    ...overrides,
  };
}
