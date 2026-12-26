// Single-server production mode: build frontend (if missing or --rebuild) and serve UI + API
// from FastAPI on http://localhost:8000 (override port with PORT env var).
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePython } from "./dev.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(root, "backend");
const frontendDir = path.join(root, "frontend");
const py = resolvePython();
const port = process.env.PORT || "8000";

if (!existsSync(path.join(frontendDir, "dist", "index.html")) || process.argv.includes("--rebuild")) {
  console.log("[start] Building frontend...");
  const r = spawnSync("npm", ["--prefix", "frontend", "run", "build"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log(`[start] Serving app + API at http://localhost:${port}`);
const server = spawn(py, ["-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", port], {
  cwd: backendDir,
  stdio: "inherit",
  env: process.env,
});
server.on("exit", (code) => process.exit(code ?? 0));
process.on("SIGINT", () => server.kill("SIGINT"));
process.on("SIGTERM", () => server.kill("SIGTERM"));
