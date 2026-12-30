import type { Component } from 'vue';
import agentArc from '#renderer/assets/icons/agent-arc.svg?component';
import agentDot from '#renderer/assets/icons/agent-dot.svg?component';
import agentPrompt from '#renderer/assets/icons/agent-prompt.svg?component';
import agentRing from '#renderer/assets/icons/agent-ring.svg?component';
import at from '#renderer/assets/icons/at.svg?component';
import arrowLeft from '#renderer/assets/icons/arrow-left.svg?component';
import arrowRight from '#renderer/assets/icons/arrow-right.svg?component';
import bell from '#renderer/assets/icons/bell.svg?component';
import branch from '#renderer/assets/icons/branch.svg?component';
import check from '#renderer/assets/icons/check.svg?component';
import chevron from '#renderer/assets/icons/chevron.svg?component';
import chevronDown from '#renderer/assets/icons/chevron-down.svg?component';
import chevronUp from '#renderer/assets/icons/chevron-up.svg?component';
import clock from '#renderer/assets/icons/clock.svg?component';
import close from '#renderer/assets/icons/close.svg?component';
import collapseAll from '#renderer/assets/icons/collapse-all.svg?component';
import comment from '#renderer/assets/icons/comment.svg?component';
import cpu from '#renderer/assets/icons/cpu.svg?component';
import enter from '#renderer/assets/icons/enter.svg?component';
import expandAll from '#renderer/assets/icons/expand-all.svg?component';
import file from '#renderer/assets/icons/file.svg?component';
import folder from '#renderer/assets/icons/folder.svg?component';
import folderMove from '#renderer/assets/icons/folder-move.svg?component';
import folderPlus from '#renderer/assets/icons/folder-plus.svg?component';
import gear from '#renderer/assets/icons/gear.svg?component';
import help from '#renderer/assets/icons/help.svg?component';
import home from '#renderer/assets/icons/home.svg?component';
import image from '#renderer/assets/icons/image.svg?component';
import info from '#renderer/assets/icons/info.svg?component';
import more from '#renderer/assets/icons/more.svg?component';
import newConversation from '#renderer/assets/icons/new-conversation.svg?component';
import palette from '#renderer/assets/icons/palette.svg?component';
import paperclip from '#renderer/assets/icons/paperclip.svg?component';
import plus from '#renderer/assets/icons/plus.svg?component';
import refresh from '#renderer/assets/icons/refresh.svg?component';
import search from '#renderer/assets/icons/search.svg?component';
import send from '#renderer/assets/icons/send.svg?component';
import sparkle from '#renderer/assets/icons/sparkle.svg?component';
import stop from '#renderer/assets/icons/stop.svg?component';
import trash from '#renderer/assets/icons/trash.svg?component';
import user from '#renderer/assets/icons/user.svg?component';
import warning from '#renderer/assets/icons/warning.svg?component';

// The icons of the window, each drawn from its own file of assets/icons/, under the same name. To replace an icon, replace
// its file (docs/window/design-system.md#icons).
export const ICONS = {
  // The mark of the agent: the shapes of the logo, in parts that lie on each other. The arc turns while the agent works.
  'agent-arc': agentArc,
  'agent-dot': agentDot,
  'agent-prompt': agentPrompt,
  'agent-ring': agentRing,
  check,
  chevron,
  'chevron-down': chevronDown,
  'chevron-up': chevronUp,
  'arrow-left': arrowLeft,
  'arrow-right': arrowRight,
  enter,
  close,
  warning,
  branch,
  sparkle,
  folder,
  'folder-plus': folderPlus,
  'folder-move': folderMove,
  trash,
  plus,
  search,
  send,
  stop,
  comment,
  cpu,
  bell,
  home,
  clock,
  gear,
  help,
  info,
  palette,
  refresh,
  more,
  at,
  paperclip,
  file,
  image,
  user,
  'new-conversation': newConversation,
  'collapse-all': collapseAll,
  'expand-all': expandAll,
} as const satisfies Record<string, Component>;

export type IconName = keyof typeof ICONS;
