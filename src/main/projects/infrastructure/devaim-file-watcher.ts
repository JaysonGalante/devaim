import fs from 'node:fs';
import path from 'node:path';
import { parsePageImagePath } from '#main/confluence/domain/page-image.ts';
import type { DevaimFileChange, Project } from '#shared/contract';
import type { DevaimFileStore, DevaimFileWatcher } from '../application/ports.ts';
import { WATCHED_FILES, isWatchedDevaimFile } from '../domain/devaim-files.ts';

// One write of a file can send several events: a file is looked at once it has been quiet for this long.
const QUIET_TIME_MS = 150;
const IMAGES = 'images';

type ReadableFiles = Pick<DevaimFileStore, 'buildPath' | 'read'>;

interface ContentChange {
  content: string | null;
  previousContent: string | null;
}

// Tells what changes in the .devaim folder of the projects it is asked to watch. The images of the Confluence pages are
// told together, and without their content: a sync can write hundreds.
export function createDevaimFileWatcher(
  files: ReadableFiles,
  onChange: (change: DevaimFileChange, { previousContent }: { previousContent: string | null }) => void,
  onConfluenceImagesChange: (projectId: string) => void,
): DevaimFileWatcher {
  const watchers = new Map<string, fs.FSWatcher>();

  function watch(project: Project): void {
    const directory = files.buildPath(project, '');
    if (watchers.has(project.id) || !fs.existsSync(directory)) return;
    const findChange = trackContents(files, project);
    const reportChange = (fileName: string) => {
      const change = findChange(fileName);
      if (change) onChange({ projectId: project.id, fileName, content: change.content }, { previousContent: change.previousContent });
    };
    const onFileEvent = waitForQuiet(reportChange);
    const onImageEvent = waitForQuiet(() => onConfluenceImagesChange(project.id));
    const watcher = watchFolder(directory, (fileName) => {
      if (isWatchedDevaimFile(fileName)) onFileEvent(fileName);
      else if (parsePageImagePath(fileName)) onImageEvent(IMAGES);
    });
    watcher.on('error', () => unwatch(project.id));
    watchers.set(project.id, watcher);
  }

  function unwatch(projectId: string): void {
    watchers.get(projectId)?.close();
    watchers.delete(projectId);
  }

  function unwatchAll(): void {
    for (const projectId of [...watchers.keys()]) unwatch(projectId);
  }

  return { watch, unwatch, unwatchAll };
}

// Calls onEvent with the name of each file that something happens to, with / between its folders on any system.
function watchFolder(directory: string, onEvent: (fileName: string) => void): fs.FSWatcher {
  return fs.watch(directory, { recursive: true }, (_eventType, systemFileName) => {
    const fileName = systemFileName?.split(path.sep).join('/');
    if (fileName) onEvent(fileName);
  });
}

// Calls run for a file once nothing happened to it for a moment, each file on its own. The images wait as one.
function waitForQuiet(run: (fileName: string) => void): (fileName: string) => void {
  const timers = new Map<string, NodeJS.Timeout>();
  return (fileName) => {
    clearTimeout(timers.get(fileName));
    timers.set(
      fileName,
      setTimeout(() => run(fileName), QUIET_TIME_MS),
    );
  };
}

// Remembers what each file of a project holds, from now on. The function it returns tells what changed in a file since it
// was last asked, or null when nothing did. A file it knows nothing of, such as a new review, has changed.
function trackContents(files: ReadableFiles, project: Project): (fileName: string) => ContentChange | null {
  const lastContents = new Map(WATCHED_FILES.map((fileName) => [fileName, files.read(project, fileName)]));
  return (fileName) => {
    const content = files.read(project, fileName);
    const previousContent = lastContents.get(fileName) ?? null;
    const isKnown = lastContents.has(fileName);
    lastContents.set(fileName, content);
    return isKnown && content === previousContent ? null : { content, previousContent };
  };
}
