import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const frontendPort = Number(process.env.MSB_FRONTEND_PORT ?? process.env.FRONTEND_PORT ?? "5173");
const apiPort = Number(process.env.MSB_API_PORT ?? process.env.API_PORT ?? "3000");

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			"@": path.resolve(__dirname, "./src"),
		},
	},
	server: {
		port: frontendPort,
		proxy: {
			"/trpc": {
				target: `http://localhost:${apiPort}`,
				changeOrigin: true,
			},
			"/api/uploads": {
				target: `http://localhost:${apiPort}`,
				changeOrigin: true,
			},
			"/uploads": {
				target: `http://localhost:${apiPort}`,
				changeOrigin: true,
			},
		},
	},
	build: {
		target: "esnext",
		sourcemap: true,
	},
});
