import { App, Modal, Notice, Setting } from "obsidian";
import type { IDatabaseService } from "../../database/DatabaseFactory";
import { applyModelChoice, I18n, trainModels } from "@decks/core";
import type { ModelChoice } from "@decks/core";
import type { Logger } from "../../utils/logging";
import { loadPluginTrainer } from "../../services/fsrs-trainer";
import { makeModalResponsive, type ResponsiveModalHandle } from "../../utils/responsive-modal";

/**
 * Train-then-confirm FSRS optimisation: trains FSRS-7 (FSRS-6 alongside for older devices) on the whole review
 * history, scores it against the weights in use on the same reviews, and applies it only on request.
 */
export class OptimizeFsrsModal extends Modal {
  private aborted = false;
  private responsiveHandle: ResponsiveModalHandle | null = null;

  constructor(
    app: App,
    private readonly db: IDatabaseService,
    private readonly nextDayStartsAt: number,
    private readonly logger?: Logger,
    private readonly onApplied?: () => void,
    private readonly devicesWithoutFsrs7?: () => Promise<number>
  ) {
    super(app);
  }

  onOpen(): void {
    this.responsiveHandle = makeModalResponsive(this, ["decks-fsrs-optimize-modal"]);
    this.titleEl.setText(I18n.t.modals.optimizeFsrs.title);
    this.runTraining().catch((err) => {
      this.logger?.error?.("FSRS optimization failed", err);
      this.renderError(err instanceof Error ? err.message : String(err));
    });
  }

  onClose(): void {
    this.aborted = true;
    this.responsiveHandle?.dispose();
    this.responsiveHandle = null;
    this.contentEl.empty();
  }

  private async runTraining(): Promise<void> {
    this.renderProgress(0, 0, I18n.t.modals.optimizeFsrs.loadingHistory);
    const trainer = await loadPluginTrainer();
    // Let the dialog paint before the compiled trainer holds the thread.
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    const choice = await trainModels(this.db, trainer, {
      nextDayStartsAt: this.nextDayStartsAt,
      logger: this.logger,
      onProgress: (fraction) => {
        if (this.aborted) return;
        const step = Math.round(fraction * 100);
        this.renderProgress(step, 100, I18n.format(I18n.t.modals.optimizeFsrs.trainingStep, { step, total: 100 }));
      },
    });
    if (this.aborted) return;
    if (!choice.fsrs6.result.ok) {
      this.renderInsufficientData(choice);
      return;
    }
    const older = choice.best === "fsrs-7" ? ((await this.devicesWithoutFsrs7?.()) ?? 0) : 0;
    if (!this.aborted) this.renderResult(choice, older);
  }

  private renderProgress(step: number, total: number, label: string): void {
    if (this.aborted) return;
    const c = this.contentEl;
    c.empty();
    c.createEl("p", { text: label });
    if (total > 0) {
      const wrap = c.createDiv({ cls: "decks-fsrs-progress" });
      const bar = wrap.createDiv({ cls: "decks-fsrs-progress-bar" });
      const pct = Math.min(100, Math.round((step / total) * 100));
      bar.setCssProps({ "--decks-fsrs-progress-pct": `${pct}%` });
      bar.addClass("decks-fsrs-progress-bar-fill");
    }
  }

  private renderInsufficientData(choice: ModelChoice): void {
    const c = this.contentEl;
    c.empty();
    c.createEl("p", {
      text: choice.fsrs6.result.reason ?? I18n.t.modals.optimizeFsrs.notEnough,
    });
    c.createEl("p", {
      cls: "decks-fsrs-muted",
      text: I18n.format(I18n.t.modals.optimizeFsrs.reviewsAvailable, {
        count: choice.reviews,
      }),
    });
    new Setting(c).addButton((b) =>
      b.setButtonText(I18n.t.modals.optimizeFsrs.close).onClick(() => this.close())
    );
  }

  private renderResult(choice: ModelChoice, olderDevices: number): void {
    const c = this.contentEl;
    c.empty();

    const trained = choice.fsrs7 ?? choice.fsrs6;
    const before = choice.current.logLoss;
    const after = trained.logLoss;
    const improvedPct = before > 0 ? ((before - after) / before) * 100 : 0;

    c.createEl("p", {
      text: I18n.format(I18n.t.modals.optimizeFsrs.trainedSummary, {
        reviews: choice.reviews.toLocaleString(),
        cards: choice.cards.toLocaleString(),
        seconds: (choice.durationMs / 1000).toFixed(1),
      }),
    });

    const stats = c.createDiv({ cls: "decks-fsrs-stats" });
    this.renderStat(stats, I18n.t.modals.optimizeFsrs.logLossBefore, before.toFixed(4));
    this.renderStat(stats, I18n.t.modals.optimizeFsrs.logLossAfter, after.toFixed(4));
    this.renderStat(stats, I18n.t.modals.optimizeFsrs.improvement, `${improvedPct.toFixed(2)} %`);

    if (choice.best === null) {
      c.createEl("p", { cls: "decks-fsrs-muted", text: I18n.t.modals.optimizeFsrs.noImprovement });
      new Setting(c).addButton((b) =>
        b.setButtonText(I18n.t.modals.optimizeFsrs.close).setCta().onClick(() => this.close())
      );
      return;
    }
    if (olderDevices > 0) {
      c.createEl("p", {
        cls: "decks-fsrs-older",
        text: I18n.format(I18n.t.modals.optimizeFsrs.olderDevices, { count: olderDevices }),
      });
    }

    const buttons = new Setting(c);
    buttons.addButton((b) =>
      b.setButtonText(I18n.t.modals.optimizeFsrs.discard).onClick(() => this.close())
    );
    buttons.addButton((b) =>
      b
        .setButtonText(I18n.t.modals.optimizeFsrs.apply)
        .setCta()
        .onClick(async () => {
          await this.applyChoice(choice);
        })
    );
  }

  private renderStat(parent: HTMLElement, label: string, value: string): void {
    const row = parent.createDiv({ cls: "decks-fsrs-stat-row" });
    row.createSpan({ cls: "decks-fsrs-stat-label", text: label });
    row.createSpan({ cls: "decks-fsrs-stat-value", text: value });
  }

  private renderError(message: string): void {
    const c = this.contentEl;
    c.empty();
    c.createEl("p", { text: I18n.t.modals.optimizeFsrs.failedHeader });
    c.createEl("pre", { text: message, cls: "decks-fsrs-error" });
    new Setting(c).addButton((b) =>
      b.setButtonText(I18n.t.modals.optimizeFsrs.close).onClick(() => this.close())
    );
  }

  private async applyChoice(choice: ModelChoice): Promise<void> {
    await applyModelChoice(this.db, choice);
    new Notice(I18n.t.modals.optimizeFsrs.applied);
    this.onApplied?.();
    this.close();
  }
}
