// Cross-platform dev runner: starts FastAPI (port 8000) + Vite dev server (port 5173).
// Uses backend/.venv python if present, otherwise system python/python3.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(root, "backend");
const frontendDir = path.join(root, "frontend");

export function resolvePython() {
  const win = process.platform === "win32";
  const venvPy = win
    ? path.join(backendDir, ".venv", "Scripts", "python.exe")
    : path.join(backendDir, ".venv", "bin", "python");
  if (existsSync(venvPy)) return venvPy;
  return process.env.PYTHON || (win ? "python" : "python3");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const py = resolvePython();
  const procs = [];

  function run(cmd, args, cwd, label) {
    const command = process.platform === "win32" && cmd.includes(" ") ? `"${cmd}"` : cmd;
    const p = spawn(command, args, { cwd, stdio: "inherit", env: process.env, shell: process.platform === "win32" });
    p.on("exit", (code) => {
      if (!shuttingDown) {
        console.error(`[${label}] exited with code ${code}. Shutting down the other server.`);
        shutdown(code ?? 1);
      }
    });
    procs.push(p);
    return p;
  }

  let shuttingDown = false;
  function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const p of procs) {
      try {
        if (process.platform === "win32") {
          spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"]);
        } else {
          p.kill("SIGTERM");
        }
      } catch {
        // ignore
      }
    }
    setTimeout(() => process.exit(code), 500);
  }

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));

  console.log("[dev] Starting FastAPI backend on http://127.0.0.1:8000 ...");
  run(py, ["-m", "uvicorn", "main:app", "--reload", "--host", "0.0.0.0", "--port", "8000"], backendDir, "backend");

  console.log("[dev] Starting Vite frontend on http://localhost:5173 ...");
  run("npm", ["run", "dev", "--", "--host", "0.0.0.0"], frontendDir, "frontend");
}
