import type { Locator } from 'playwright';

export async function readAccessibleDescription(target: Locator): Promise<string | undefined> {
  const page = target.page();
  const handle = await target.elementHandle();
  try {
    const session = await page.context().newCDPSession(page);
    try {
      await handle.evaluate((element) => {
        (window as unknown as { __devaimAxTarget?: Element }).__devaimAxTarget = element;
      });
      const { result } = await session.send('Runtime.evaluate', { expression: 'window.__devaimAxTarget' });
      if (!result.objectId) return undefined;
      const { node } = await session.send('DOM.describeNode', { objectId: result.objectId });
      const { nodes } = await session.send('Accessibility.getPartialAXTree', {
        backendNodeId: node.backendNodeId,
        fetchRelatives: false,
      });
      return nodes[0]?.description?.value;
    } finally {
      await page.evaluate(() => {
        delete (window as unknown as { __devaimAxTarget?: Element }).__devaimAxTarget;
      });
      await session.detach();
    }
  } finally {
    await handle.dispose();
  }
}
