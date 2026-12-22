jest.unmock("sql.js");

import { describeRenameDetection } from "@decks/conformance/rename";
import { describeSyncUpsert } from "@decks/conformance/sync-upsert";
import { describeSuspendDurability } from "@decks/conformance/suspend-durability";
import { describeAnchorInterop } from "@decks/conformance/anchor-interop";
import { describeCardIdentity } from "@decks/conformance/card-identity";
import { describeDeckIdentity } from "@decks/conformance/deck-identity";
import { describeHistoryRecovery } from "@decks/conformance/history-recovery";
import { describeCramUndo } from "@decks/conformance/cram-undo";
import { describeClozeLineGroups } from "@decks/conformance/cloze-line-groups";
import { describeBuryRelated } from "@decks/conformance/bury-related";
import { describeCardTags } from "@decks/conformance/card-tags";
import { describeDeckArchive } from "@decks/conformance/deck-archive";
import { describeDeckReminders } from "@decks/conformance/deck-reminders";
import { describeSessionSetAside } from "@decks/conformance/session-set-aside";
import { describeInlineCards } from "@decks/conformance/inline-cards";
import { describeReverseTag } from "@decks/conformance/reverse-tag";
import { describeUntaggedDecks } from "@decks/conformance/untagged-decks";
import { describeSectionDecks } from "@decks/conformance/section-decks";
import { describeStatisticsPeriod } from "@decks/conformance/statistics-period";
import { describeStudyGoals } from "@decks/conformance/study-goal";
import type { ConformanceHost } from "@decks/conformance/harness";
import { setupTestDatabase, teardownTestDatabase } from "./database-test-utils";

/** The plugin's side of the shared suites; the app runs the same ones. */
const host: ConformanceHost = {
  label: "obsidian plugin",
  open: async () => await setupTestDatabase(),
  close: async () => {
    await teardownTestDatabase();
  },
};

describeRenameDetection(host);
describeSyncUpsert(host);
describeSuspendDurability(host);
describeAnchorInterop(host);
describeCardIdentity(host);
describeDeckIdentity(host);
describeHistoryRecovery(host);
describeCramUndo(host);
describeClozeLineGroups(host);
describeBuryRelated(host);
describeDeckArchive(host);
describeCardTags(host);
describeSessionSetAside(host);
describeInlineCards(host);
describeReverseTag(host);
describeUntaggedDecks(host);
describeSectionDecks(host);
describeStatisticsPeriod(host);
describeStudyGoals(host);
describeDeckReminders(host);
