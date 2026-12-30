import { describe, expect, it } from "vitest";
import {
  formatAgeMinutes,
  formatAxisGp,
  formatSignedGp,
  parseBudgetInput,
} from "@/lib/format";

describe("parseBudgetInput", () => {
  it("parses shorthand k/m/b values and raw numbers", () => {
    expect(parseBudgetInput("10m")).toBe(10_000_000);
    expect(parseBudgetInput("2.5M")).toBe(2_500_000);
    expect(parseBudgetInput("500k")).toBe(500_000);
    expect(parseBudgetInput("1.5b")).toBe(1_500_000_000);
    expect(parseBudgetInput("15,000,000")).toBe(15_000_000);
  });

  it("returns null for empty, invalid, sub-1, or overflowing input", () => {
    expect(parseBudgetInput("")).toBeNull();
    expect(parseBudgetInput("abc")).toBeNull();
    expect(parseBudgetInput("-5m")).toBeNull();
    expect(parseBudgetInput("0")).toBeNull();
    expect(parseBudgetInput("0.5")).toBeNull();
    expect(parseBudgetInput("1e309")).toBeNull();
  });
});

describe("formatAxisGp", () => {
  it("keeps integer GP for cheap items (<100 gp) without decimals", () => {
    expect(formatAxisGp(12.25, 1)).toBe("12 gp");
    expect(formatAxisGp(12.75, 1)).toBe("13 gp");
    expect(formatAxisGp(13, 1)).toBe("13 gp");
  });

  it("uses dynamic precision on tight billion/million/thousand ranges", () => {
    // Tight 5M span around 2.01B must stay distinct instead of repeating "2B gp"
    expect(formatAxisGp(2_010_000_000, 5_000_000)).toBe("2.01B gp");
    expect(formatAxisGp(2_012_500_000, 5_000_000)).toBe("2.013B gp");
    expect(formatAxisGp(2_015_000_000, 5_000_000)).toBe("2.015B gp");
    // Tight 200K span around 14.2M
    expect(formatAxisGp(14_200_000, 200_000)).toBe("14.2M gp");
    expect(formatAxisGp(14_250_000, 200_000)).toBe("14.25M gp");
    // Thousands
    expect(formatAxisGp(12_300, 400)).toBe("12.3K gp");
    // Sub-1000 values
    expect(formatAxisGp(450, 200)).toBe("450 gp");
  });
});

describe("formatSignedGp & formatAgeMinutes", () => {
  it("formats signed gp values cleanly", () => {
    expect(formatSignedGp(12500)).toBe("+12,500 gp");
    expect(formatSignedGp(-400)).toBe("-400 gp");
    expect(formatSignedGp(0)).toBe("0 gp");
  });

  it("formats trade ages cleanly", () => {
    expect(formatAgeMinutes(0)).toBe("Just now");
    expect(formatAgeMinutes(15)).toBe("15m ago");
    expect(formatAgeMinutes(120)).toBe("2h ago");
    expect(formatAgeMinutes(95)).toBe("1h 35m ago");
  });
});
