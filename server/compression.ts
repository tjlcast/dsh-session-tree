import type { Scope, Server, SessionHost } from "./contracts";
import {
  startCompression,
  readCompression,
  cancelCompression,
} from "../shared/compression";
import { checkpointPrompt } from "../shared/checkpoint-prompt";
import { combineSummary } from "../shared/transcript-parts";

type Status = "running" | "stopping" | "cancelled" | "done" | "error";
type Job = {
  status: Status;
  controller: AbortController;
  text?: string;
  error?: string;
  finishedAt?: number;
};

export function registerCompression(server: Server) {
  const jobs = new Map<string, Job>();
  const key = (scope: Scope, request: string) =>
    JSON.stringify([scope.workspaceId, scope.agentId, request]);
  const prune = () => {
    for (const [id, job] of jobs) {
      if (job.finishedAt && Date.now() - job.finishedAt > 60 * 60_000)
        jobs.delete(id);
    }
  };
  async function run(
    host: SessionHost,
    input: Scope & { text: string; recentText: string; keepPairs: number },
    job: Job,
  ) {
    const { signal } = job.controller;
    try {
      const summary = await host.summarize(
        input,
        checkpointPrompt(input.keepPairs) + "\n\n" + input.text,
        AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
      );
      signal.throwIfAborted();
      job.text = combineSummary(summary, input.recentText, input.keepPairs);
      job.status = "done";
    } catch (error) {
      if (signal.aborted) job.status = "cancelled";
      else {
        job.status = "error";
        job.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      job.finishedAt = Date.now();
    }
  }
  server.handle(startCompression, (input, { host }) => {
    prune();
    const id = key(input, input.requestKey);
    if (!jobs.has(id)) {
      if ([...jobs.values()].filter((job) => !job.finishedAt).length >= 8)
        throw new Error("压缩任务过多，请稍后重试");
      const job: Job = { status: "running", controller: new AbortController() };
      jobs.set(id, job);
      void run(host, input, job);
    }
    return { jobId: input.requestKey };
  });
  server.handle(readCompression, (input) => {
    const job = jobs.get(key(input, input.jobId));
    if (!job) throw new Error("压缩任务已失效，请重新开始");
    return { status: job.status, text: job.text, error: job.error };
  });
  server.handle(cancelCompression, (input) => {
    prune();
    const id = key(input, input.requestKey);
    const job = jobs.get(id);
    if (!job) {
      jobs.set(id, {
        status: "cancelled",
        controller: new AbortController(),
        finishedAt: Date.now(),
      });
      return { status: "cancelled" };
    }
    if (job.status === "running" || job.status === "stopping") {
      job.status = "stopping";
      job.controller.abort();
    }
    return { status: job.status };
  });
  return () => {
    for (const job of jobs.values()) job.controller.abort();
    jobs.clear();
  };
}
