import { randomUUID } from "node:crypto";
import type { Scope, Server, SessionHost } from "./contracts";
import { formatTranscript } from "./transcript";
import { namingPrompt } from "../shared/naming-prompt";
import {
  startNaming,
  readNaming,
  resumeNaming,
  applyNaming,
  cancelNaming,
  validateSessionTitle,
} from "../shared/naming";

type Job = Scope & {
  id: string;
  instructions: string;
  requestKey: string;
  status: "running" | "done" | "error" | "cancelled";
  controller: AbortController;
  title?: string;
  originalTitle?: string;
  error?: string;
  finishedAt?: number;
  applied?: boolean;
  renameAttempted?: boolean;
  applying?: Promise<{ title: string }>;
};
export function registerNaming(server: Server) {
  const jobs = new Map<string, Job>();
  let stopped = false;
  const matches = (job: Scope, scope: Scope) =>
    job.workspaceId === scope.workspaceId && job.agentId === scope.agentId;
  const check = (job: Job) => {
    job.controller.signal.throwIfAborted();
    if (stopped) throw new Error("插件已停止");
  };
  const prune = () => {
    for (const [id, job] of jobs)
      if (job.finishedAt && Date.now() - job.finishedAt > 3_600_000)
        jobs.delete(id);
  };
  async function execute(job: Job, host: SessionHost) {
    try {
      check(job);
      const session = await host.session(job);
      if (session.archivedAt) throw new Error("会话已归档");
      job.originalTitle = session.title || session.id;
      const history = await host.history(job);
      check(job);
      const transcript = formatTranscript(history.items, {
        activeTurnId: history.activeTurnId,
      });
      const result = await host.proposeTitle(
        job,
        namingPrompt(job.originalTitle, job.instructions) +
          "\n\nConversation for title suggestion:\n" +
          transcript.text,
        AbortSignal.any([job.controller.signal, AbortSignal.timeout(180_000)]),
      );
      check(job);
      job.title = validateSessionTitle(result);
      job.status = "done";
    } catch (error) {
      if (job.controller.signal.aborted || stopped) job.status = "cancelled";
      else {
        job.status = "error";
        job.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      job.finishedAt = Date.now();
    }
  }
  function find(input: Scope & { jobId: string }) {
    const job = jobs.get(input.jobId);
    if (!job || !matches(job, input))
      throw new Error("命名建议已过期，请重新生成");
    return job;
  }
  server.handle(startNaming, (input, { host }) => {
    prune();
    const previous = [...jobs.values()].find(
      (job) => matches(job, input) && job.requestKey === input.requestKey,
    );
    if (previous) {
      if (
        previous.instructions !== input.instructions &&
        previous.status !== "cancelled"
      )
        throw new Error("命名要求已改变，请重新生成");
      return { jobId: previous.id };
    }
    if (stopped) throw new Error("插件已停止");
    if (
      [...jobs.values()].filter((job) => job.status === "running").length >= 8
    )
      throw new Error("命名任务过多，请稍后重试");
    const job: Job = {
      ...input,
      id: randomUUID(),
      status: "running",
      controller: new AbortController(),
    };
    jobs.set(job.id, job);
    void execute(job, host);
    return { jobId: job.id };
  });
  server.handle(readNaming, (input) => {
    const job = find(input);
    return {
      status: job.status,
      title: job.title,
      originalTitle: job.originalTitle,
      error: job.error,
    };
  });
  server.handle(resumeNaming, (input) => {
    prune();
    const job = [...jobs.values()].reverse().find((job) => matches(job, input));
    if (!job || job.applied || job.status === "cancelled") return { job: null };
    return {
      job: {
        jobId: job.id,
        requestKey: job.requestKey,
        instructions: job.instructions,
        status: job.status,
        title: job.title,
        error: job.error,
      },
    };
  });
  server.handle(applyNaming, async (input, { host }) => {
    const job = find(input);
    if (job.applied) return { title: job.title! };
    if (job.status !== "done" || !job.title)
      throw new Error("尚无可确认的命名建议");
    if (job.applying) return job.applying;
    job.applying = (async () => {
      const session = await host.session(job);
      check(job);
      if (session.archivedAt) throw new Error("会话已不可用");
      if (
        (session.title || session.id) !== job.originalTitle &&
        !(job.renameAttempted && session.title === job.title)
      )
        throw new Error("会话名称已在其他地方修改，请重新生成建议");
      const title = validateSessionTitle(job.title!);
      job.renameAttempted = true;
      await host.rename(job, title);
      job.applied = true;
      return { title };
    })();
    try {
      return await job.applying;
    } catch (error) {
      job.applying = undefined;
      throw error;
    }
  });
  server.handle(cancelNaming, async (input) => {
    prune();
    let job = [...jobs.values()].find(
      (job) => matches(job, input) && job.requestKey === input.requestKey,
    );
    if (!job) {
      job = {
        ...input,
        id: randomUUID(),
        instructions: "",
        status: "cancelled",
        controller: new AbortController(),
        finishedAt: Date.now(),
      };
      jobs.set(job.id, job);
    }
    if (job.applying) await job.applying;
    if (!job.applied) {
      job.controller.abort();
      job.status = "cancelled";
      job.title = undefined;
      job.finishedAt = Date.now();
    }
    return { ok: true };
  });
  return () => {
    stopped = true;
    for (const job of jobs.values()) {
      job.controller.abort();
      if (job.status === "running") job.status = "cancelled";
    }
    jobs.clear();
  };
}
