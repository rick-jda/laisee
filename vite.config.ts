/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri expects a fixed dev port and a quiet console.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  // Source maps only in debug builds (Tauri sets TAURI_ENV_DEBUG for `tauri dev` and `tauri build --debug`),
  // so installed release builds don't carry the TypeScript sources.
  build: { target: "es2022", sourcemap: !!process.env.TAURI_ENV_DEBUG },
  test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"] },
});
