import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { Panel } from "./panel";
import { colors, HostProvider, useCatalog } from "./host";
import { Icon, Pressable, Text, View } from "./ui";

const id = "dsh-session-tree";
const kind = "session-tree";
const label = "会话导航";
type Context = {
  connection: Parameters<typeof HostProvider>[0]["connection"];
  sidebarRight: {
    openTab(kind: string): void;
    mounted: { getSnapshot(): string | undefined };
  };
  sidebarRightTabs: {
    register(spec: {
      id: string;
      kind: string;
      title(): string;
      keepMounted: boolean;
      guide: {
        id: string;
        order: number;
        title(): string;
        description(): string;
      }[];
    }): () => void;
  };
  uiWorkspace: { openSession(id: string): void };
  commandUi: {
    register(spec: {
      name: string;
      label(): string;
      description(): string;
      available(): boolean;
      ui: { kind: "action"; run(): void };
    }): () => void;
  };
  slots: {
    inject(name: string, setup: () => () => void): () => void;
    register(
      spec: {
        name: string;
        key?: string;
        id?: string;
        order?: number;
        inject?: (sessionId: string) => unknown;
      },
      component: React.ComponentType<never>,
    ): () => void;
  };
  effect(setup: () => () => void, label: string): void;
};

export const inject = [
  "connection",
  "slots",
  "sidebarRight",
  "sidebarRightTabs",
  "commandUi",
  "uiWorkspace",
];

export function apply(ctx: Context) {
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const open = () => ctx.sidebarRight.openTab(kind);
  function OpenButton() {
    return (
      <Pressable
        accessibilityLabel={label}
        onPress={open}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 6,
        }}
      >
        <Icon name="GitFork" size={15} color={colors.accent} />
        <Text>{label}</Text>
      </Pressable>
    );
  }
  function Content({ sessionId }: { sessionId?: string }) {
    const current = sessionId ?? ctx.sidebarRight.mounted.getSnapshot();
    return (
      <QueryClientProvider client={query}>
        <HostProvider connection={ctx.connection}>
          <Navigator current={current} />
        </HostProvider>
      </QueryClientProvider>
    );
  }
  function Navigator({ current }: { current?: string }) {
    const catalog = useCatalog(true),
      cache = useQueryClient();
    if (catalog.error && !catalog.data)
      return (
        <View style={{ padding: 16, gap: 8 }}>
          <Text>会话列表读取失败：{catalog.error.message}</Text>
          <Pressable onPress={() => void catalog.refetch()}>
            <Text>重试</Text>
          </Pressable>
        </View>
      );
    const active = catalog.data?.sessions.find(
      (session) => session.id === current,
    );
    if (!active)
      return (
        <View style={{ padding: 16 }}>
          <Text>
            {catalog.isPending ? "正在读取会话…" : "当前会话暂不可用。"}
          </Text>
        </View>
      );
    return (
      <Panel
        theme={{ colors }}
        host={{ id: active.hostId }}
        params={{ agentId: active.id }}
        workspaceId={active.workspaceId}
        navigation={{
          openAgent: ({ agentId }) => {
            ctx.uiWorkspace.openSession(agentId);
            void cache.invalidateQueries({ queryKey: ["dsh-catalog"] });
          },
        }}
      />
    );
  }

  const body = "sidebar.right.pane.tab";
  const button = "conversation.input.left";
  ctx.effect(() => () => query.clear(), id + ".cache");
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id,
        kind,
        title: () => label,
        keepMounted: true,
        guide: [
          {
            id,
            order: 55,
            title: () => label,
            description: () => "会话谱系、草稿和对话导出",
          },
        ],
      }),
    id + ".type",
  );
  ctx.effect(
    () =>
      ctx.slots.inject(body, () =>
        ctx.slots.register(
          {
            name: body,
            key: id,
            inject: (sessionId) => ({ sessionId }),
          },
          Content,
        ),
      ),
    id + ".panel",
  );
  ctx.effect(
    () =>
      ctx.slots.inject(button, () =>
        ctx.slots.register({ name: button, id, order: 80 }, OpenButton),
      ),
    id + ".button",
  );
  ctx.effect(
    () =>
      ctx.commandUi.register({
        name: "session-tree",
        label: () => label,
        description: () => "打开会话导航侧边栏",
        available: () => !!ctx.sidebarRight.mounted.getSnapshot(),
        ui: { kind: "action", run: open },
      }),
    id + ".command",
  );
}
