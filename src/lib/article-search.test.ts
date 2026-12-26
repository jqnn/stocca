import { describe, expect, it } from "vitest";
import { matchedDevice, searchWords } from "~/lib/article-search";

const toner = {
  name: "Toner schwarz 59A",
  code: "IT-00011",
  manufacturer: "HP",
  manufacturerNumber: "CF259A",
  compatibleWith:
    "HP LaserJet Pro M304a\nHP LaserJet Pro M404dn, HP LaserJet Pro MFP M428fdw",
};

describe("searchWords", () => {
  it("splits at any white space", () => {
    expect(searchWords("  HP\t M404  ")).toEqual(["HP", "M404"]);
  });

  it("knows no words without a search", () => {
    expect(searchWords(undefined)).toEqual([]);
    expect(searchWords("   ")).toEqual([]);
  });
});

describe("matchedDevice", () => {
  it("names the device that explains the hit", () => {
    expect(matchedDevice(toner, "hp m404")).toBe("HP LaserJet Pro M404dn");
    expect(matchedDevice(toner, "MFP m428")).toBe(
      "HP LaserJet Pro MFP M428fdw",
    );
  });

  it("stays silent if the article shows every word itself", () => {
    expect(matchedDevice(toner, "toner hp")).toBeNull();
    expect(matchedDevice(toner, "cf259a")).toBeNull();
  });

  it("stays silent if another field matched or nothing is known", () => {
    expect(matchedDevice(toner, "Bechtle")).toBeNull();
    expect(
      matchedDevice({ ...toner, compatibleWith: null }, "M404"),
    ).toBeNull();
    expect(matchedDevice(toner, "")).toBeNull();
  });
});
