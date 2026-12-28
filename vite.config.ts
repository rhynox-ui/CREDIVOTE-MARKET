import react from "@vitejs/plugin-react";
import {defineConfig} from "vite";
// "vite build --mode fake" is only for testing on this machine: it swaps Coinbase's sign-in for a stand-in.
export default defineConfig(({mode}) => ({plugins: [react()], build: {target: "es2022"}, resolve: {alias: (mode === "fake" ? {"@coinbase/cdp-core": new URL("test/fakeCoinbase.ts", import.meta.url).pathname} : {}) as Record<string, string>}, server: {proxy: {"/api": "http://127.0.0.1:8787"}}}));
