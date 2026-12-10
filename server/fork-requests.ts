import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function forkRequests(directory: string) {
  return async (sessionId: string, fingerprint: string) => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, sessionId);
    const candidate = join(directory, sessionId + "-" + randomUUID() + ".tmp");
    try {
      await writeFile(candidate, fingerprint, { flag: "wx", mode: 0o600 });
      try {
        await link(candidate, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if ((await readFile(path, "utf8")) !== fingerprint) {
          throw new Error("分叉请求已用于另一条消息");
        }
      }
    } finally {
      await unlink(candidate).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      });
    }
  };
}
