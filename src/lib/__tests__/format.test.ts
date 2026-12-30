import { describe, expect, it } from "vitest";
import { formatAgeMinutes, formatSignedGp, parseBudgetInput } from "@/lib/format";

describe("parseBudgetInput", () => {
  it("parses shorthand k/m/b values and raw numbers", () => {
    expect(parseBudgetInput("10m")).toBe(10_000_000);
    expect(parseBudgetInput("2.5M")).toBe(2_500_000);
    expect(parseBudgetInput("500k")).toBe(500_000);
    expect(parseBudgetInput("1.5b")).toBe(1_500_000_000);
    expect(parseBudgetInput("15,000,000")).toBe(15_000_000);
  });

  it("returns null for empty or invalid input", () => {
    expect(parseBudgetInput("")).toBeNull();
    expect(parseBudgetInput("abc")).toBeNull();
    expect(parseBudgetInput("-5m")).toBeNull();
    expect(parseBudgetInput("0")).toBeNull();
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
