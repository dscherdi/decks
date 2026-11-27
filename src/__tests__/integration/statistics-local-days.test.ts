/**
 * @jest-environment ./src/__tests__/integration/time-zone-environment.ts
 */
import { describeLocalDays } from "./statistics-local-days.cases";

describeLocalDays("Europe/Berlin", ["2026-03-29T01:00:00.000Z", "2026-10-25T01:00:00.000Z"]);
