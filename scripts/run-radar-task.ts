import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";

const task = process.argv[2] ?? "start";
const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const radarDir = path.join(rootDir, "apps", "radar");

await execa("pnpm", ["bootstrap:radar"], {
  cwd: rootDir,
  stdio: "inherit",
});

await execa("pnpm", ["run", task], {
  cwd: radarDir,
  stdio: "inherit",
});

await execa("pnpm", ["run", "manifest"], {
  cwd: radarDir,
  stdio: "inherit",
});
