import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Values the browser is allowed to see. The URL and the publishable key are
 * public by design (they identify the project, they grant nothing); the service
 * role key is never exposed here.
 *
 * Vercel only gives the build the project's environment variables, which use the
 * server names and possibly the NEXT_PUBLIC_ names from a Supabase/Next setup, so
 * all of them are mapped onto VITE_* at build time.
 */
const publicEnv = (names: string[]) => {
    for (const name of names) {
        const value = process.env[name]?.trim();
        if (value) return value;
    }
    return "";
};

const SUPABASE_URL = publicEnv(["VITE_SUPABASE_URL", "SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"]);
const SUPABASE_PUBLISHABLE_KEY = publicEnv([
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_ANON_KEY",
]);
const APP_URL = publicEnv(["VITE_APP_URL", "APP_URL", "NEXT_PUBLIC_APP_URL"]);

export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            "@": fileURLToPath(new URL("./src", import.meta.url)),
        },
    },
    server: {
        host: "0.0.0.0",
        port: 5173,
        strictPort: true,
        // The preview environment serves the app through a proxied host, so every
        // origin/host must be accepted by the Vite dev server.
        allowedHosts: true,
        proxy: {
            "/api": {
                target: "http://127.0.0.1:4000",
                changeOrigin: true,
            },
        },
    },
    define: {
        __SUPABASE_URL__: JSON.stringify(SUPABASE_URL),
        __SUPABASE_PUBLISHABLE_KEY__: JSON.stringify(SUPABASE_PUBLISHABLE_KEY),
        __APP_URL__: JSON.stringify(APP_URL),
    },
    build: {
        target: "esnext",
        outDir: "dist",
        chunkSizeWarningLimit: 900,
        rollupOptions: {
            output: {
                manualChunks: {
                    react: ["react", "react-dom", "react-router-dom"],
                    charts: ["recharts"],
                    aria: ["react-aria", "react-aria-components"],
                },
            },
        },
    },
});
