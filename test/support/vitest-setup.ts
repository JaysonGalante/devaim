import { cleanup } from '@testing-library/vue';
import { afterEach } from 'vitest';

// Browsers define nodeName once, on Node.prototype. happy-dom answers '' there and overrides it in each kind of node.
// DOMPurify reads the getter of Node.prototype, to resist clobbering: under happy-dom it read no tag name, so it
// unwrapped allowed elements and skipped others. This getter answers as a browser's does, from the node's own kind.
Object.defineProperty(Node.prototype, 'nodeName', {
  configurable: true,
  get(this: Node): string {
    for (let prototype: object | null = Object.getPrototypeOf(this); prototype && prototype !== Node.prototype; ) {
      const getter = Object.getOwnPropertyDescriptor(prototype, 'nodeName')?.get;
      if (getter) return getter.call(this) as string;
      prototype = Object.getPrototypeOf(prototype) as object | null;
    }
    return '';
  },
});

afterEach(() => {
  cleanup();
});
