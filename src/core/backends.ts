import type { BackendKind } from "./types";

export interface BackendInfo {
  kind: BackendKind;
  label: string;
  /** Where the server listens when installed with default settings. */
  defaultUrl: string;
}

/** The local servers LAISEE knows how to find, in the order auto-detect tries them. */
export const KNOWN_BACKENDS: BackendInfo[] = [
  { kind: "ollama", label: "Ollama", defaultUrl: "http://127.0.0.1:11434/v1" },
  { kind: "lmstudio", label: "LM Studio", defaultUrl: "http://127.0.0.1:1234/v1" },
  { kind: "koboldcpp", label: "KoboldCpp", defaultUrl: "http://127.0.0.1:5001/v1" },
  { kind: "llamacpp", label: "llama.cpp server", defaultUrl: "http://127.0.0.1:8080/v1" },
];

export function backendLabel(kind: BackendKind): string {
  return KNOWN_BACKENDS.find((b) => b.kind === kind)?.label ?? "Custom server";
}

/** Only loopback addresses are allowed: LAISEE never sends a story off the machine. */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      (u.protocol === "http:" || u.protocol === "https:") &&
      ["127.0.0.1", "localhost"].includes(u.hostname)
    );
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}
