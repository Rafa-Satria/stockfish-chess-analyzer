import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePython } from "./dev.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  resolvePython(),
  ["-m", "unittest", "discover", "-s", "tests", "-v"],
  { cwd: path.join(root, "backend"), stdio: "inherit", env: { ...process.env, PYTHONPATH: "." } }
);
process.exit(r.status ?? 1);
