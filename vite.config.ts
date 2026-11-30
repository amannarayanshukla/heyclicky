// The tutor's API routes live in a Vite plugin, so one process serves both the page and the API.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { teachPlugin } from "./server/teach.mjs";

export default defineConfig({
  plugins: [react(), teachPlugin()],
  // Reachable from outside a container and behind any hostname (Docker, a hosted demo).
  server: { host: true, allowedHosts: true },
  preview: { host: true, port: 3000, strictPort: true, allowedHosts: true },
});
