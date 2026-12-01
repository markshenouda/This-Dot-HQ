import { describe, expect, it } from "vitest";
import { formatClock, isPreset, money } from "../shared/constants";

describe("formatClock", () => {
  it("renders the workday in twelve-hour time", () => {
    expect(formatClock(9 * 60)).toBe("9:00 AM");
    expect(formatClock(9 * 60 + 7)).toBe("9:07 AM");
    expect(formatClock(12 * 60)).toBe("12:00 PM");
    expect(formatClock(17 * 60)).toBe("5:00 PM");
    expect(formatClock(0)).toBe("12:00 AM");
  });
});

describe("money", () => {
  it("formats commissions without cents", () => {
    expect(money(0)).toBe("$0");
    expect(money(120)).toBe("$120");
    expect(money(1200)).toBe("$1,200");
  });
});

describe("presets", () => {
  it("only accepts known roles", () => {
    expect(isPreset("manager")).toBe(true);
    expect(isPreset("assistant")).toBe(true);
    expect(isPreset("ceo")).toBe(false);
    expect(isPreset(42)).toBe(false);
  });
});
