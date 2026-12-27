/**
 * Pure FIFO bounded generator job queue. Each generator yield represents one
 * bounded batch of work; runTick() performs at most maxStepsPerTick generator
 * advances and never loops unboundedly. No Minecraft imports.
 */

export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export type JobGenerator = Generator<unknown, unknown, unknown>;

export interface JobQueueOptions {
  readonly maxStepsPerTick?: number;
}

export interface JobOptions {
  readonly id?: string;
  readonly label?: string;
}

export interface JobError {
  readonly code: "job_failed" | "job_cleanup_failed";
  readonly name: string;
  readonly message: string;
}

export interface JobSnapshot {
  readonly id: string;
  readonly label?: string;
  readonly status: JobStatus;
  readonly steps: number;
  readonly yields: number;
  readonly processed?: number;
  readonly total?: number;
  readonly lastProgress?: unknown;
  readonly result?: unknown;
  readonly error?: JobError;
}

export interface TickResult {
  readonly steps: number;
  readonly advancedJobIds: readonly string[];
  readonly completedJobIds: readonly string[];
  readonly failedJobIds: readonly string[];
  readonly idle: boolean;
}

export interface QueueStats {
  readonly ticks: number;
  readonly steps: number;
  readonly submitted: number;
  readonly completed: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly pending: number;
  readonly running: number;
  readonly queued: number;
  readonly idle: boolean;
}

export interface RunToCompletionOptions {
  readonly maxTicks?: number;
}

export interface CompletionSummary {
  readonly ticks: number;
  readonly steps: number;
  readonly completedJobIds: readonly string[];
  readonly failedJobIds: readonly string[];
  readonly idle: boolean;
}

interface JobRecord {
  readonly id: string;
  readonly label: string | undefined;
  status: JobStatus;
  generator: JobGenerator | undefined;
  steps: number;
  yields: number;
  processed: number | undefined;
  total: number | undefined;
  hasLastProgress: boolean;
  lastProgress: unknown;
  hasResult: boolean;
  result: unknown;
  error: JobError | undefined;
}

function isPlainObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function structuredError(code: JobError["code"], error: unknown): JobError {
  if (error instanceof Error) {
    return Object.freeze({ code, name: error.name, message: error.message });
  }
  if (typeof error === "string") {
    return Object.freeze({ code, name: "Error", message: error });
  }
  return Object.freeze({ code, name: "Error", message: String(error) });
}

function extractMetric(value: unknown, field: "processed" | "total"): number | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const metric = Reflect.get(value, field) as unknown;
  if (typeof metric === "number" && Number.isFinite(metric) && metric >= 0) {
    return metric;
  }
  return undefined;
}

function generatorSnapshot(record: JobRecord): JobSnapshot {
  return Object.freeze({
    id: record.id,
    ...(record.label !== undefined ? { label: record.label } : {}),
    status: record.status,
    steps: record.steps,
    yields: record.yields,
    ...(record.processed !== undefined ? { processed: record.processed } : {}),
    ...(record.total !== undefined ? { total: record.total } : {}),
    ...(record.hasLastProgress ? { lastProgress: record.lastProgress } : {}),
    ...(record.hasResult ? { result: record.result } : {}),
    ...(record.error !== undefined ? { error: record.error } : {}),
  });
}

export class JobQueue {
  private readonly maxStepsPerTick: number;
  private readonly jobs = new Map<string, JobRecord>();
  private readonly order: string[] = [];
  private readonly pending: string[] = [];
  private nextAutoId = 1;
  private ticks = 0;
  private steps = 0;
  private submitted = 0;
  private completed = 0;
  private failed = 0;
  private cancelled = 0;

  constructor(options: JobQueueOptions = {}) {
    if (!isPlainObject(options)) {
      throw new TypeError("JobQueue options must be an object");
    }
    const rawMax = Reflect.get(options, "maxStepsPerTick") as unknown;
    if (rawMax === undefined) {
      this.maxStepsPerTick = 1;
      return;
    }
    if (typeof rawMax !== "number") {
      throw new TypeError("maxStepsPerTick must be a number");
    }
    if (!Number.isInteger(rawMax) || rawMax < 1) {
      throw new RangeError("maxStepsPerTick must be a positive integer >= 1");
    }
    this.maxStepsPerTick = rawMax;
  }

  submitJob(generator: JobGenerator, options: JobOptions = {}): JobSnapshot {
    if (
      typeof generator !== "object" ||
      generator === null ||
      typeof Reflect.get(generator, "next") !== "function"
    ) {
      throw new TypeError("submitJob requires a generator exposing next()");
    }
    if (!isPlainObject(options)) {
      throw new TypeError("Job options must be an object");
    }
    const rawId = Reflect.get(options, "id") as unknown;
    const rawLabel = Reflect.get(options, "label") as unknown;
    if (rawId !== undefined && typeof rawId !== "string") {
      throw new TypeError("Job id must be a string");
    }
    if (typeof rawId === "string" && rawId.trim().length === 0) {
      throw new Error("Job id must be a non-empty string");
    }
    if (rawLabel !== undefined && typeof rawLabel !== "string") {
      throw new TypeError("Job label must be a string");
    }

    let id: string;
    if (typeof rawId === "string") {
      if (this.jobs.has(rawId)) {
        throw new Error(`Job id "${rawId}" already exists (duplicate job id)`);
      }
      id = rawId;
    } else {
      let candidate = `job-${this.nextAutoId}`;
      this.nextAutoId += 1;
      while (this.jobs.has(candidate)) {
        candidate = `job-${this.nextAutoId}`;
        this.nextAutoId += 1;
      }
      id = candidate;
    }

    const label = typeof rawLabel === "string" ? rawLabel : undefined;
    const record: JobRecord = {
      id,
      label,
      status: "queued",
      generator,
      steps: 0,
      yields: 0,
      processed: undefined,
      total: undefined,
      hasLastProgress: false,
      lastProgress: undefined,
      hasResult: false,
      result: undefined,
      error: undefined,
    };
    this.jobs.set(id, record);
    this.order.push(id);
    this.pending.push(id);
    this.submitted += 1;
    return generatorSnapshot(record);
  }

  getJob(id: string): JobSnapshot | undefined {
    if (typeof id !== "string") {
      return undefined;
    }
    const record = this.jobs.get(id);
    return record === undefined ? undefined : generatorSnapshot(record);
  }

  listJobs(): readonly JobSnapshot[] {
    const snapshots: JobSnapshot[] = [];
    for (const id of this.order) {
      const record = this.jobs.get(id);
      if (record !== undefined) {
        snapshots.push(generatorSnapshot(record));
      }
    }
    return Object.freeze(snapshots);
  }

  private removePending(id: string): void {
    const index = this.pending.indexOf(id);
    if (index !== -1) {
      this.pending.splice(index, 1);
    }
  }

  runTick(): TickResult {
    this.ticks += 1;
    const advancedJobIds: string[] = [];
    const completedJobIds: string[] = [];
    const failedJobIds: string[] = [];
    let tickSteps = 0;

    while (tickSteps < this.maxStepsPerTick) {
      while (this.pending.length > 0) {
        const headId = this.pending[0];
        const headRecord = headId === undefined ? undefined : this.jobs.get(headId);
        if (
          headId === undefined ||
          headRecord === undefined ||
          (headRecord.status !== "queued" && headRecord.status !== "running") ||
          headRecord.generator === undefined
        ) {
          this.pending.shift();
          continue;
        }
        break;
      }
      if (this.pending.length === 0) {
        break;
      }
      const id = this.pending[0];
      if (id === undefined) {
        break;
      }
      const record = this.jobs.get(id);
      if (record === undefined || record.generator === undefined) {
        this.pending.shift();
        continue;
      }
      const generator = record.generator;
      if (record.status === "queued") {
        record.status = "running";
      }
      if (!advancedJobIds.includes(id)) {
        advancedJobIds.push(id);
      }
      tickSteps += 1;
      this.steps += 1;
      record.steps += 1;

      try {
        const outcome = generator.next();
        if (record.status === "cancelled") {
          this.removePending(id);
          continue;
        }
        if (outcome.done === true) {
          record.status = "completed";
          record.hasResult = true;
          record.result = outcome.value;
          record.generator = undefined;
          this.completed += 1;
          completedJobIds.push(id);
          this.removePending(id);
        } else {
          record.yields += 1;
          record.hasLastProgress = true;
          record.lastProgress = outcome.value;
          const processed = extractMetric(outcome.value, "processed");
          if (processed !== undefined) {
            record.processed = processed;
          }
          const total = extractMetric(outcome.value, "total");
          if (total !== undefined) {
            record.total = total;
          }
        }
      } catch (error) {
        if (record.status === "cancelled") {
          this.removePending(id);
          continue;
        }
        record.status = "failed";
        record.error = structuredError("job_failed", error);
        record.generator = undefined;
        this.failed += 1;
        failedJobIds.push(id);
        this.removePending(id);
      }
    }

    return Object.freeze({
      steps: tickSteps,
      advancedJobIds: Object.freeze(advancedJobIds),
      completedJobIds: Object.freeze(completedJobIds),
      failedJobIds: Object.freeze(failedJobIds),
      idle: this.isIdle(),
    });
  }

  cancelJob(id: string): boolean {
    if (typeof id !== "string") {
      return false;
    }
    const record = this.jobs.get(id);
    if (
      record === undefined ||
      (record.status !== "queued" && record.status !== "running")
    ) {
      return false;
    }
    const generator = record.generator;
    record.generator = undefined;
    record.status = "cancelled";
    this.removePending(id);
    this.cancelled += 1;

    if (generator !== undefined) {
      const returnMethod = Reflect.get(generator, "return") as unknown;
      if (typeof returnMethod === "function") {
        try {
          Reflect.apply(returnMethod, generator, [undefined]);
        } catch (error) {
          record.error = structuredError("job_cleanup_failed", error);
        }
      }
    }
    return true;
  }

  getStats(): QueueStats {
    let queued = 0;
    let running = 0;
    for (const record of this.jobs.values()) {
      if (record.status === "queued") {
        queued += 1;
      } else if (record.status === "running") {
        running += 1;
      }
    }
    const pending = queued + running;
    return Object.freeze({
      ticks: this.ticks,
      steps: this.steps,
      submitted: this.submitted,
      completed: this.completed,
      failed: this.failed,
      cancelled: this.cancelled,
      pending,
      running,
      queued,
      idle: pending === 0,
    });
  }

  isIdle(): boolean {
    return this.pending.length === 0;
  }

  runToCompletion(options: RunToCompletionOptions = {}): CompletionSummary {
    if (!isPlainObject(options)) {
      throw new TypeError("runToCompletion options must be an object");
    }
    const rawMaxTicks = Reflect.get(options, "maxTicks") as unknown;
    let maxTicks = 1_000_000;
    if (rawMaxTicks !== undefined) {
      if (typeof rawMaxTicks !== "number") {
        throw new TypeError("maxTicks must be a number");
      }
      if (!Number.isInteger(rawMaxTicks) || rawMaxTicks < 1) {
        throw new RangeError("maxTicks must be a positive integer >= 1");
      }
      maxTicks = rawMaxTicks;
    }

    let ticks = 0;
    let steps = 0;
    const completedJobIds: string[] = [];
    const failedJobIds: string[] = [];
    for (let index = 0; index < maxTicks; index += 1) {
      if (this.isIdle()) {
        break;
      }
      const tick = this.runTick();
      ticks += 1;
      steps += tick.steps;
      completedJobIds.push(...tick.completedJobIds);
      failedJobIds.push(...tick.failedJobIds);
    }
    if (!this.isIdle()) {
      throw new Error(`Job queue did not reach completion within maxTicks=${maxTicks}`);
    }
    return Object.freeze({
      ticks,
      steps,
      completedJobIds: Object.freeze(completedJobIds),
      failedJobIds: Object.freeze(failedJobIds),
      idle: true,
    });
  }
}
