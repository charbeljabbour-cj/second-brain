import { defineConfig } from "drizzle-kit";

export default defineConfig({
	schema: "./packages/clients/src/postgres/schema.ts",
	out: "./infra/migrations",
	dialect: "postgresql",
	dbCredentials: {
		url:
			process.env["POSTGRES_URL"] ??
			"postgresql://postgres:postgres@localhost:5432/my_second_brain",
	},
	verbose: true,
	strict: true,
});
