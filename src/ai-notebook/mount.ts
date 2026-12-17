import { Component, MarkdownRenderer, type App } from "obsidian";
import { mount, unmount } from "svelte";
import type { IDatabaseService } from "../database/DatabaseFactory";
import type { AiGeneratorOptions } from "../components/ai-generator-types";
import type {
  AiWorkbenchData,
  AiWorkbenchOptions,
} from "../components/ai-workbench-types";
import NotebookScreen from "./NotebookScreen.svelte";
import NotebookHome from "./NotebookHome.svelte";
import type { NotebookSeed } from "./seed";

/** What a notebook needs from the plugin. */
export interface NotebookScreenOptions {
  app: App;
  db: IDatabaseService;
  svc: AiGeneratorOptions;
  sessionId: string | null;
  seed: NotebookSeed | null;
  onBack: () => void;
  onStored: (id: string) => void;
}

export interface MountedScreen {
  close(): void;
  refresh?(): void;
}

type Mounted = ReturnType<typeof mount>;

function unmountQuietly(component: Mounted | null): void {
  if (!component) return;
  try {
    void unmount(component);
  } catch (error) {
    console.warn("Error unmounting a notebook screen:", error);
  }
}

/** A notebook drawn into the Decks tab, with a markdown renderer that lives as long as it does. */
export function notebookScreen(
  target: HTMLElement,
  o: NotebookScreenOptions
): MountedScreen {
  const renderer = new Component();
  renderer.load();
  target.addClass("decks-nb-container");
  const component = mount(NotebookScreen, {
    target,
    props: {
      app: o.app,
      db: o.db,
      svc: o.svc,
      sessionId: o.sessionId,
      seed: o.seed,
      onBack: o.onBack,
      onStored: o.onStored,
      renderMarkdown: (source: string, el: HTMLElement) => {
        void MarkdownRenderer.render(o.app, source, el, "", renderer).catch(
          () => el.setText(source)
        );
      },
    },
  });
  return {
    close() {
      unmountQuietly(component);
      renderer.unload();
      target.removeClass("decks-nb-container");
    },
  };
}

/** The AI home: notebooks and how to start one, re-read whenever the tab comes back. */
export function notebookHomeScreen(
  target: HTMLElement,
  options: AiWorkbenchOptions
): MountedScreen {
  let component: (Mounted & { setData?(data: AiWorkbenchData): void }) | null =
    null;
  let closed = false;
  target.addClass("decks-nb-container");
  const draw = (next: AiWorkbenchData): void => {
    if (component?.setData) {
      component.setData(next);
      return;
    }
    component = mount(NotebookHome, {
      target,
      props: {
        data: next,
        onOpen: options.onOpenSession,
        onNew: options.onNewNotebook,
        onSetArchived: (id: string, archived: boolean) =>
          void options
            .setArchived(id, archived)
            .then(refresh)
            .catch(console.error),
        onSetModel: (id: string) =>
          void options.setModel(id).then(refresh).catch(console.error),
      },
    });
  };
  const refresh = async (): Promise<void> => {
    const next = await options.load();
    if (!closed) draw(next);
  };
  refresh().catch(console.error);
  return {
    refresh: () => void refresh().catch(console.error),
    close() {
      closed = true;
      unmountQuietly(component);
      component = null;
      target.removeClass("decks-nb-container");
    },
  };
}
