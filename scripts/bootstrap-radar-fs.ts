import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, "..");
const radarDir = path.join(rootDir, "apps", "radar");
const dataDir = path.resolve(process.env["DATA_DIR"] ?? path.join(rootDir, "data"));
const config = {
  DATA_DIR: dataDir,
  digestsDir: path.join(dataDir, "digests"),
  logsDir: path.join(dataDir, "logs"),
  backupsDir: path.join(dataDir, "backups"),
};

fs.mkdirSync(config.DATA_DIR, { recursive: true });
fs.mkdirSync(config.digestsDir, { recursive: true });
fs.mkdirSync(config.logsDir, { recursive: true });
fs.mkdirSync(config.backupsDir, { recursive: true });

const digestLink = path.join(radarDir, "digests");
if (fs.existsSync(digestLink) && !fs.lstatSync(digestLink).isSymbolicLink()) {
  for (const entry of fs.readdirSync(digestLink)) {
    const source = path.join(digestLink, entry);
    const target = path.join(config.digestsDir, entry);
    if (!fs.existsSync(target)) {
      fs.cpSync(source, target, { recursive: true });
    }
  }
  fs.rmSync(digestLink, { recursive: true, force: true });
}

if (!fs.existsSync(digestLink)) {
  fs.symlinkSync(path.relative(radarDir, config.digestsDir), digestLink, "dir");
}

console.log(`radar digests linked: ${digestLink} -> ${config.digestsDir}`);
