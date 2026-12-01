import { defineConfig } from "vite";
export default defineConfig({
  server: {
    port: 5173,
    allowedHosts: ["shine-backup-spray.ngrok-free.dev"],
    proxy: { "/api": "http://127.0.0.1:3001" },
  },
  build: { outDir: "dist" },
});
