import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Keep the existing DSH data location independent of the plugin installation. */
export function createDraftStorage(path: string) {
  return {
    async read(): Promise<string> {
      try {
        return await readFile(path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return "{}";
      }
    },
    async write(data: string) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path + ".tmp", data, { mode: 0o600 });
      await rename(path + ".tmp", path);
    },
  };
}
