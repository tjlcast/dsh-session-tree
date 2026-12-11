import type { SessionSummary, Workspace } from "../shared/catalog";
import type { Rpc } from "../shared/rpc";
import type { TranscriptHistory } from "./transcript";

export type Scope = { workspaceId: string; agentId: string };
export type Model = {
  provider: string;
  model: string;
  reasoningEffort?: string;
};
export interface SessionHost {
  catalog(): Promise<{ sessions: SessionSummary[]; workspaces: Workspace[] }>;
  session(scope: Scope): Promise<SessionSummary>;
  history(scope: Scope): Promise<TranscriptHistory>;
  details(scope: Scope): Promise<{ parentId?: string; forkAtSeq?: number }>;
  send(scope: Scope, text: string): Promise<void>;
  persistedIds(): Promise<Set<string>>;
  fork(input: Scope & { text: string; requestKey: string }): Promise<string>;
  summarize(scope: Scope, prompt: string, signal: AbortSignal): Promise<string>;
  proposeTitle(
    scope: Scope,
    prompt: string,
    signal: AbortSignal,
  ): Promise<string>;
  rename(scope: Scope, title: string): Promise<void>;
}
export interface HandlerContext {
  host: SessionHost;
}
export interface Server {
  dataPath(name: string): string;
  handle<I, O>(
    rpc: Rpc<I, O>,
    handler: (input: I, context: HandlerContext) => O | Promise<O>,
  ): void;
}
