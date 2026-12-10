import type { Server } from "./contracts";
import { forkMessage } from "../shared/fork";
export function registerFork(server: Server) {
  server.handle(forkMessage, async (input, { host }) => ({
    agentId: await host.fork(input),
  }));
}
