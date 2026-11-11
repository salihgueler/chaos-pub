/**
 * Starts a private AWS Emulator on a free port for one test file and stops it after.
 * Reads the port from the `endpoint_url` (or older `data_addr`) startup log field, waits for /__admin/health
 * with the per-boot CA, and sends SIGINT to the recorded PID (never pkill).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, existsSync, rmdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import https from "node:https";

export interface RunningEmulator {
  readonly port: number;
  readonly home: string;
  stop(): Promise<void>;
}

export async function startEmulator(timeoutMs = 20_000): Promise<RunningEmulator> {
  const child: ChildProcess = spawn("aws-emulator", ["-p", "0", "-t", "off", "--idle-timeout", "300"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise<number>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("aws-emulator did not print endpoint_url or data_addr in time")), timeoutMs);
    const onData = (chunk: Buffer): void => {
      buf += chunk.toString();
      // 1.0.322+ prints "endpoint_url":"https://127.0.0.1:N"; 1.0.265 and older print "data_addr":"127.0.0.1:N".
      const m = /"(?:endpoint_url":"https:\/\/|data_addr":")127\.0\.0\.1:(\d+)"/.exec(buf);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`cannot start aws-emulator: ${e.message}. Is it installed and on PATH?`));
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`aws-emulator exited with ${code} before printing its port`));
    });
  });
  const home = join(homedir(), ".aws", "emulator", String(port));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(join(home, "ca.pem"))) {
      const ca = readFileSync(join(home, "ca.pem"));
      const ok = await new Promise<boolean>((resolve) => {
        https
          .get({ host: "127.0.0.1", port, path: "/__admin/health", ca, timeout: 1000 }, (res) => {
            res.resume();
            resolve(res.statusCode === 200);
          })
          .on("error", () => resolve(false));
      });
      if (ok) break;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return {
    port,
    home,
    async stop() {
      if (child.exitCode === null) {
        const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
        child.kill("SIGINT");
        await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      }
      try {
        rmdirSync(home); // a clean exit leaves it empty
      } catch {
        /* non-empty or already gone */
      }
    },
  };
}
