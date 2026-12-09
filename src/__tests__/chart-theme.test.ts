import { Chart } from "chart.js";

interface ThemeGlobals {
  activeDocument?: { body: object };
  getComputedStyle?: () => { getPropertyValue: () => string };
}

describe("initChartTheme", () => {
  const globals = globalThis as ThemeGlobals;

  beforeAll(() => {
    globals.activeDocument = { body: {} };
    globals.getComputedStyle = () => ({ getPropertyValue: () => "" });
  });

  afterAll(() => {
    delete globals.activeDocument;
    delete globals.getComputedStyle;
  });

  it("themes Chart.js before any chart has registered its plugins", async () => {
    const { initChartTheme } = await import("../components/statistics/chartTheme");
    expect(() => initChartTheme()).not.toThrow();
    expect(Chart.defaults.plugins.tooltip.animation).toBe(false);
  });
});
