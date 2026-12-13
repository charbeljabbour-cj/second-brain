import { Hono } from "hono";
import { type UploadEnv, createChunkedUploadRoutes } from "../chunked-uploads.ts";

export function createUploadHarness(uploadDir: string) {
	const app = new Hono<UploadEnv>();
	app.use("*", async (c, next) => {
		if (c.req.header("Authorization") !== "Bearer alice") return c.body(null, 401);
		c.set("auth", { authenticated: true, source: "bearer", userId: "alice" });
		return next();
	});
	app.route(
		"/api/uploads",
		createChunkedUploadRoutes({ uploadDir, publicBaseUrl: "https://mybrain.example" }),
	);
	return app;
}
