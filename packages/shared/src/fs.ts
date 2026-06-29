import fs from "node:fs";

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJsonFile<T>(filepath: string): T | undefined {
  if (!fs.existsSync(filepath)) return undefined;
  return JSON.parse(fs.readFileSync(filepath, "utf8")) as T;
}
