import { command } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import {
  CONTENT_ENABLED_KEY,
  LLM_ENABLED_KEY,
  cleanAllFolders,
  cleanAllPinnedSites,
  cycleIconSlot,
  cycleNamingStyle,
  ensureTabEvents,
  renameFolderById,
  renameTabById,
  renameTabsInFolder,
  resetTabTitle,
  runExclusive,
  stripAllBadges,
  styleFolderById,
  toggleAutoStripBadges,
  toggleLanguage,
  togglePanel,
  toggleSetting,
  undoLastRename,
} from "./controller";

ensureTabEvents();

const COMMAND_HANDLERS: Record<string, () => Promise<void>> = {
  "ai-smart-rename.panel": togglePanel,
  "ai-smart-rename.cycle-icon": cycleIconSlot,
  "ai-smart-rename.tab": () => runExclusive(() => renameTabById()),
  "ai-smart-rename.reset-tab": () => runExclusive(() => resetTabTitle()),
  "ai-smart-rename.folder": () => runExclusive(() => renameFolderById()),
  "ai-smart-rename.folder-tabs": () => runExclusive(() => renameTabsInFolder()),
  "ai-smart-rename.style-folder": () => runExclusive(() => styleFolderById()),
  "ai-smart-rename.clean-folders": () => runExclusive(() => cleanAllFolders()),
  "ai-smart-rename.clean-pinned": () => runExclusive(() => cleanAllPinnedSites()),
  "ai-smart-rename.strip-badges": () => runExclusive(() => stripAllBadges()),
  "ai-smart-rename.toggle-badges": () => toggleAutoStripBadges(),
  "ai-smart-rename.cycle-style": () => cycleNamingStyle(),
  "ai-smart-rename.undo": () => runExclusive(() => undoLastRename()),
  "ai-smart-rename.toggle-llm": () =>
    toggleSetting(
      LLM_ENABLED_KEY,
      "Tiny LLM naming enabled.",
      "Tiny LLM naming disabled (heuristic only).",
    ),
  "ai-smart-rename.toggle-content": () =>
    toggleSetting(
      CONTENT_ENABLED_KEY,
      "Page content context enabled.",
      "Page content context disabled (title & URL only).",
    ),
  "ai-smart-rename.toggle-language": () => toggleLanguage(),
};

function handleCommand(id: string): void {
  const handler = COMMAND_HANDLERS[id];
  if (handler) handler().catch((e) => console.error("[ai-smart-rename]", e));
}

command.on((e: { command: string }) => handleCommand(e.command));
fired.on((e: { command: string }) => handleCommand(e.command));
