import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  catalog,
  type SessionSummary,
  type Workspace,
} from "../shared/catalog";
import { RPC_PREFIX, type Rpc } from "../shared/rpc";

type Connection = {
  rpc: {
    call(
      channel: "/api",
      endpoint: string,
      input: unknown,
    ): Promise<
      { ok: true; value: unknown } | { ok: false; error: { message: string } }
    >;
  };
};
const ConnectionContext = createContext<Connection | null>(null);
export const HostProvider = ({
  connection,
  children,
}: {
  connection: Connection;
  children: ReactNode;
}) => (
  <ConnectionContext.Provider value={connection}>
    {children}
  </ConnectionContext.Provider>
);

export const colors = {
  surface0: "var(--background, Canvas)",
  surface1: "var(--muted, Canvas)",
  surface2: "var(--secondary, ButtonFace)",
  foreground: "var(--foreground, CanvasText)",
  foregroundMuted: "var(--muted-foreground, GrayText)",
  border: "var(--border, color-mix(in srgb, CanvasText 22%, transparent))",
  accent: "var(--primary, LinkText)",
  accentForeground: "var(--primary-foreground, HighlightText)",
  statusSuccess: "#258560",
  statusWarning: "#ad7107",
  statusDanger: "#cc495c",
};
export type PluginAgentPanelProps = {
  params: { agentId: string };
  host: { id: string };
  workspaceId: string;
  theme: { colors: typeof colors };
  navigation?: {
    openAgent(input: { agentId: string; serverId: string }): void;
  };
};
export type PluginAgentSnapshot = SessionSummary;
type AgentRef = { kind: "agent"; id: string; key: string };
type WorkspaceRow = Workspace & {
  hostId: string;
  archivingAt?: number;
  projectDisplayName?: string;
};
type WorkspaceRef = { kind: "workspace"; id: string; key: string };

export function useRpc<I, O>(rpc: Rpc<I, O>) {
  const connection = useContext(ConnectionContext);
  return useCallback(
    async (input: I): Promise<O> => {
      if (!connection) throw new Error("DSH 连接不可用");
      const result = await connection.rpc.call("/api", "session-tree.rpc", {
        endpoint: RPC_PREFIX + rpc.name,
        input,
      });
      if (!result.ok) throw new Error(result.error.message);
      return rpc.output.parse(result.value);
    },
    [connection, rpc],
  );
}
export function useCatalog(poll = false) {
  const load = useRpc(catalog);
  return useQuery({
    queryKey: ["dsh-catalog"],
    queryFn: () => load({}),
    staleTime: 2_000,
    refetchInterval: poll ? 5_000 : false,
    retry: false,
  });
}
export function useAgent<T>(
  ref: string | AgentRef,
  select: (session: SessionSummary) => T,
) {
  const id = typeof ref === "string" ? ref : ref.id;
  const row = useCatalog().data?.sessions.find((session) => session.id === id);
  return row && select(row);
}
export function useAgents({
  where,
}: {
  where(a: SessionSummary): boolean;
  orderBy?: [string, string];
}): AgentRef[] {
  return (useCatalog().data?.sessions ?? [])
    .filter(where)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    .map((session) => ({ kind: "agent", id: session.id, key: session.id }));
}
export function useWorkspace(ref: string | WorkspaceRef) {
  const id = typeof ref === "string" ? ref : ref.id;
  const workspace = useCatalog().data?.workspaces.find(
    (workspace) => workspace.id === id,
  );
  return (
    workspace && { ...workspace, projectDisplayName: workspace.projectName }
  );
}
export function useWorkspaces({
  where,
}: {
  where(w: WorkspaceRow): boolean;
  orderBy?: [string, string];
}): WorkspaceRef[] {
  return (useCatalog().data?.workspaces ?? [])
    .filter((workspace) => where({ ...workspace, hostId: "dsh" }))
    .map((workspace) => ({
      kind: "workspace",
      id: workspace.id,
      key: workspace.id,
    }));
}
