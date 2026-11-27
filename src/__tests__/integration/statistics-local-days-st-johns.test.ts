/**
 * @jest-environment ./src/__tests__/integration/time-zone-environment.ts
 * @jest-environment-options {"timezone": "America/St_Johns"}
 */
import { describeLocalDays } from "./statistics-local-days.cases";

// Half an hour off the hour, and behind UTC: local days start at 03:30 or 02:30 UTC.
describeLocalDays("America/St_Johns", ["2026-03-08T05:30:00.000Z", "2026-11-01T04:30:00.000Z"]);
