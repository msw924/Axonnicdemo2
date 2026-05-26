import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/** Proxy /api to app-ts when running `vite` dev server; port matches AXONNIC_WEB_PORT in project root .env */
export default defineConfig(({ mode }) => {
  const projectRoot = path.resolve(__dirname, "../..");
  const env = loadEnv(mode, projectRoot, "");
  const webPort = (env.AXONNIC_WEB_PORT || "5000").trim() || "5000";
  const target = `http://127.0.0.1:${webPort}`;

  return {
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    base: "/",
    build: {
      outDir: path.resolve(__dirname, "dist"),
      emptyOutDir: true,
    },
    server: {
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
        },
      },
    },
  };
});
