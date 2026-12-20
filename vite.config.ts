import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
const target = "http://127.0.0.1:8188";
export default defineConfig({
  plugins: [react()],
  build: {
    // The embedded server only permits same-origin images, including CSS backgrounds.
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id))
            return "react";
          if (
            /node_modules\/(recharts|d3-[a-z]+|lodash|victory-vendor)\//.test(
              id,
            )
          )
            return "charts";
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: { "/admin": target, "/api": target, "/healthz": target },
  },
});
