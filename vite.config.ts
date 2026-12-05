import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { teardownApi } from "./server/teardown";
import { meshApi } from "./server/mesh";

// `npm run dev:phone` serves over HTTPS on your Wi-Fi so a phone can use its camera.
// GEMINI_API_KEY (no VITE_ prefix) is read here on the server only and never bundled.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode === "phone" ? "development" : mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss(), teardownApi(env), meshApi(env), ...(mode === "phone" ? [basicSsl()] : [])],
  };
});
