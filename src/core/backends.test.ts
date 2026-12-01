import { describe, expect, it } from "vitest";
import { isLocalUrl, normalizeBaseUrl } from "./backends";

describe("isLocalUrl", () => {
  it.each([
    ["http://127.0.0.1:11434/v1", true],
    ["http://localhost:5001/v1", true],
    ["http://[::1]:8080/v1", false],
    ["http://192.168.1.20:11434/v1", false],
    ["https://api.example.com/v1", false],
    ["file:///etc/passwd", false],
    ["not a url", false],
  ])("%s → %s", (url, expected) => {
    expect(isLocalUrl(url)).toBe(expected);
  });
});

it("normalizeBaseUrl trims spaces and trailing slashes", () => {
  expect(normalizeBaseUrl(" http://127.0.0.1:1234/v1// ")).toBe("http://127.0.0.1:1234/v1");
});
