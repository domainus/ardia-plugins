import { actions, bindAction, command } from "ardia/chrome";
import { fired } from "ardia/shortcuts";
import {
  ensureTabEvents,
  mergeDuplicateFolders,
  runTopicTidy,
  scheduleAutoCheck,
  toggleAuto,
  toggleContent,
  toggleLanguage,
  toggleLlm,
  undoLastTidy,
} from "./controller";

function handleCommand(id: string): void {
  if (id === "topic-tidy-tabs.run") {
    runTopicTidy({ manual: true }).catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.merge-duplicates") {
    mergeDuplicateFolders().catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.undo") {
    undoLastTidy().catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.toggle-auto") {
    toggleAuto().catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.toggle-llm") {
    toggleLlm().catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.toggle-content") {
    toggleContent().catch((e) => console.error("[topic-tidy-tabs]", e));
  } else if (id === "topic-tidy-tabs.toggle-language") {
    toggleLanguage().catch((e) => console.error("[topic-tidy-tabs]", e));
  }
}

command.on((e: { command: string }) => handleCommand(e.command));
fired.on((e: { command: string }) => handleCommand(e.command));

ensureTabEvents();
scheduleAutoCheck();

// Hook Ardia's native `tidyTabs` button/action so clicking the built-in broom Tidy button
// also runs our AI + page-content Topic Tidy Tabs instead of domain-only grouping.
try {
  const supported = typeof actions === "function" ? actions() : [];
  if (Array.isArray(supported) && supported.includes("tidyTabs")) {
    bindAction("tidyTabs", "topic-tidy-tabs.run", "replace").catch((e: unknown) =>
      console.warn("[topic-tidy-tabs] bindAction(tidyTabs) skipped:", String(e)),
    );
  }
} catch {}
