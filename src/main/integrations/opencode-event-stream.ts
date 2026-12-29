// The end of an event in the stream.
const SEPARATOR = '\n\n';
const DATA_LINE = /^data: ?/;
// Few events are this long without the content of a file.
const LARGE_EVENT_CHARS = 1024 * 1024;
// What the agent gives to a tool. A permission card shows it from there, so it stays whole, even when it looks like a file.
const KEPT_TYPE = 'session.tool.called';

// OpenCode sends the content of each file in its events, in base64, such as a video that the agent reads. Its client refuses an event
// over 16 MB, and devaim could not follow the agent any more. devaim uses only the name and the type of a file, so the content goes as
// the events come. Each event goes on as soon as it is whole.
export function dropFileContents(events: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  let parts: string[] = [];
  // A line break at the end of a chunk can be the first half of a separator.
  let lineBreak = '';
  const lighten = new TransformStream<string, string>({
    transform(chunk, controller) {
      let text = lineBreak + chunk;
      for (let end = text.indexOf(SEPARATOR); end >= 0; end = text.indexOf(SEPARATOR)) {
        controller.enqueue(lightenEvent([...parts, text.slice(0, end)].join('')) + SEPARATOR);
        parts = [];
        text = text.slice(end + SEPARATOR.length);
      }
      lineBreak = text.endsWith('\n') ? '\n' : '';
      parts.push(text.slice(0, text.length - lineBreak.length));
    },
    flush(controller) {
      controller.enqueue(parts.join('') + lineBreak);
    },
  });
  return events
    .pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)
    .pipeThrough(lighten)
    .pipeThrough(new TextEncoderStream());
}

function lightenEvent(event: string): string {
  if (event.length < LARGE_EVENT_CHARS || !DATA_LINE.test(event)) return event;
  try {
    const content = JSON.parse(event.replace(DATA_LINE, '')) as { type?: string };
    return content.type === KEPT_TYPE ? event : `data: ${JSON.stringify(content, dropContent)}`;
  } catch {
    // The client says what is wrong with it.
    return event;
  }
}

// A file that the user attached has its content in data, and one that a tool gives has it in its address.
function dropContent(_name: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || !('mime' in value)) return value;
  const file = value as { mime: string; data?: unknown; uri?: unknown };
  return {
    ...file,
    ...(typeof file.data === 'string' && { data: '' }),
    ...(typeof file.uri === 'string' && file.uri.startsWith('data:') && { uri: `data:${file.mime},` }),
  };
}
