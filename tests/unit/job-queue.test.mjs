import test from "node:test";
import assert from "node:assert/strict";

import { JobQueue } from "../../build/test/core/jobQueue.js";

test("JobQueue defaults to one bounded step per tick and reports idle ticks", () => {
  const queue = new JobQueue();
  assert.equal(queue.isIdle(), true);
  assert.deepEqual(queue.getStats(), {
    ticks: 0,
    steps: 0,
    submitted: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    pending: 0,
    running: 0,
    queued: 0,
    idle: true,
  });

  const idleTick = queue.runTick();
  assert.deepEqual(idleTick, {
    steps: 0,
    advancedJobIds: [],
    completedJobIds: [],
    failedJobIds: [],
    idle: true,
  });
  assert.equal(Object.isFrozen(idleTick), true);
  assert.equal(Object.isFrozen(idleTick.advancedJobIds), true);
  assert.equal(queue.getStats().ticks, 1);
  assert.equal(queue.getStats().idle, true);

  const operations = [];
  function* smallJob() {
    operations.push("batch-1");
    yield { processed: 1, total: 3, phase: "first" };
    operations.push("batch-2");
    yield { processed: 2, total: 3 };
    operations.push("batch-3");
    return { finished: true };
  }
  const submitted = queue.submitJob(smallJob(), { id: "fill:1", label: "Fill" });
  assert.equal(submitted.id, "fill:1");
  assert.equal(submitted.label, "Fill");
  assert.equal(submitted.status, "queued");
  assert.equal(Object.isFrozen(submitted), true);
  assert.equal(queue.isIdle(), false);

  const first = queue.runTick();
  assert.equal(first.steps, 1);
  assert.deepEqual(first.advancedJobIds, ["fill:1"]);
  assert.deepEqual(first.completedJobIds, []);
  assert.deepEqual(first.failedJobIds, []);
  assert.equal(first.idle, false);
  assert.deepEqual(operations, ["batch-1"]);
  let job = queue.getJob("fill:1");
  assert.equal(job.status, "running");
  assert.equal(job.steps, 1);
  assert.equal(job.yields, 1);
  assert.equal(job.processed, 1);
  assert.equal(job.total, 3);
  assert.deepEqual(job.lastProgress, { processed: 1, total: 3, phase: "first" });
  assert.equal(Object.isFrozen(job), true);

  const second = queue.runTick();
  assert.equal(second.steps, 1);
  assert.deepEqual(operations, ["batch-1", "batch-2"]);
  job = queue.getJob("fill:1");
  assert.equal(job.status, "running");
  assert.equal(job.processed, 2);
  assert.equal(job.total, 3);

  const third = queue.runTick();
  assert.equal(third.steps, 1);
  assert.deepEqual(third.completedJobIds, ["fill:1"]);
  assert.equal(third.idle, true);
  assert.deepEqual(operations, ["batch-1", "batch-2", "batch-3"]);
  job = queue.getJob("fill:1");
  assert.equal(job.status, "completed");
  assert.equal(job.steps, 3);
  assert.equal(job.yields, 2);
  assert.equal(job.processed, 2);
  assert.equal(job.total, 3);
  assert.deepEqual(job.result, { finished: true });
  assert.equal(Object.isFrozen(job), true);
  assert.equal(queue.isIdle(), true);
  assert.deepEqual(queue.getStats(), {
    ticks: 4,
    steps: 3,
    submitted: 1,
    completed: 1,
    failed: 0,
    cancelled: 0,
    pending: 0,
    running: 0,
    queued: 0,
    idle: true,
  });
});

test("runTick honors maxStepsPerTick and resumes generators without duplicate work", () => {
  const queue = new JobQueue({ maxStepsPerTick: 2 });
  const seen = [];
  function* batches() {
    for (let index = 0; index < 5; index += 1) {
      seen.push(index);
      yield { processed: index + 1, total: 5 };
    }
    return "done";
  }
  queue.submitJob(batches(), { id: "job-a" });

  const tick1 = queue.runTick();
  assert.equal(tick1.steps, 2);
  assert.equal(tick1.idle, false);
  assert.deepEqual(seen, [0, 1]);
  assert.equal(queue.getJob("job-a").yields, 2);
  assert.equal(queue.getJob("job-a").status, "running");

  const tick2 = queue.runTick();
  assert.equal(tick2.steps, 2);
  assert.deepEqual(seen, [0, 1, 2, 3]);
  assert.equal(queue.getJob("job-a").processed, 4);

  const tick3 = queue.runTick();
  assert.equal(tick3.steps, 2);
  assert.deepEqual(tick3.completedJobIds, ["job-a"]);
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.equal(queue.getJob("job-a").yields, 5);
  assert.equal(queue.getJob("job-a").status, "completed");
  assert.equal(queue.getJob("job-a").result, "done");
  assert.equal(queue.getJob("job-a").steps, 6);
  assert.equal(queue.isIdle(), true);
});

test("JobQueue is FIFO and uses leftover tick budget after a job completes", () => {
  const queue = new JobQueue({ maxStepsPerTick: 3 });
  const log = [];
  function* first() {
    log.push("a1");
    yield 1;
    log.push("a2");
    return "A";
  }
  function* second() {
    log.push("b1");
    yield 1;
    log.push("b2");
    yield 2;
    log.push("b3");
    return "B";
  }
  queue.submitJob(first(), { id: "a" });
  queue.submitJob(second(), { id: "b" });
  assert.deepEqual(queue.listJobs().map((job) => job.id), ["a", "b"]);
  assert.equal(Object.isFrozen(queue.listJobs()), true);
  assert.equal(queue.getStats().queued, 2);

  const tick1 = queue.runTick();
  assert.equal(tick1.steps, 3);
  assert.deepEqual(log, ["a1", "a2", "b1"]);
  assert.deepEqual(tick1.advancedJobIds, ["a", "b"]);
  assert.deepEqual(tick1.completedJobIds, ["a"]);
  assert.equal(queue.getJob("a").status, "completed");
  assert.equal(queue.getJob("b").status, "running");
  assert.equal(queue.getStats().running, 1);
  assert.equal(queue.getStats().queued, 0);

  const tick2 = queue.runTick();
  assert.equal(tick2.steps, 2);
  assert.deepEqual(log, ["a1", "a2", "b1", "b2", "b3"]);
  assert.deepEqual(tick2.completedJobIds, ["b"]);
  assert.equal(queue.isIdle(), true);
});

test("a thrown error fails only that job with a structured error and the queue continues", () => {
  const queue = new JobQueue({ maxStepsPerTick: 1 });
  function* failing() {
    yield { processed: 1, total: 2 };
    throw new RangeError("boom");
  }
  function* healthy() {
    yield { processed: 1, total: 1 };
    return "ok";
  }
  queue.submitJob(failing(), { id: "bad" });
  queue.submitJob(healthy(), { id: "good" });

  const tick1 = queue.runTick();
  assert.equal(tick1.steps, 1);
  assert.equal(queue.getJob("bad").status, "running");

  let tick2;
  assert.doesNotThrow(() => {
    tick2 = queue.runTick();
  });
  assert.equal(tick2.steps, 1);
  assert.deepEqual(tick2.failedJobIds, ["bad"]);
  assert.deepEqual(tick2.completedJobIds, []);
  const failed = queue.getJob("bad");
  assert.equal(failed.status, "failed");
  assert.equal(failed.steps, 2);
  assert.equal(failed.yields, 1);
  assert.deepEqual(failed.error, {
    code: "job_failed",
    name: "RangeError",
    message: "boom",
  });
  assert.equal(Object.isFrozen(failed.error), true);
  assert.equal(queue.getJob("good").status, "queued");

  const summary = queue.runToCompletion();
  assert.equal(summary.completedJobIds.includes("good"), true);
  assert.deepEqual(summary.failedJobIds, []);
  assert.equal(queue.getJob("good").result, "ok");
  assert.equal(queue.getJob("good").status, "completed");
  assert.equal(queue.isIdle(), true);
  assert.equal(queue.getStats().failed, 1);
  assert.equal(queue.getStats().completed, 1);
});

test("non-Error throws are wrapped as structured failures", () => {
  const queue = new JobQueue();
  function* failingString() {
    throw "plain failure";
  }
  queue.submitJob(failingString(), { id: "bad-string" });
  const tick = queue.runTick();
  assert.deepEqual(tick.failedJobIds, ["bad-string"]);
  assert.deepEqual(queue.getJob("bad-string").error, {
    code: "job_failed",
    name: "Error",
    message: "plain failure",
  });
});

test("cancelling a running job stops further steps and runs generator cleanup", () => {
  const queue = new JobQueue({ maxStepsPerTick: 1 });
  let finalized = false;
  let resumed = false;
  function* cancellable() {
    try {
      yield { processed: 1, total: 3 };
      resumed = true;
      yield { processed: 2, total: 3 };
      return "should-not-complete";
    } finally {
      finalized = true;
    }
  }
  queue.submitJob(cancellable(), { id: "cancel-me" });
  const tick1 = queue.runTick();
  assert.equal(tick1.steps, 1);
  assert.equal(queue.getJob("cancel-me").status, "running");
  assert.equal(finalized, false);

  assert.equal(queue.cancelJob("cancel-me"), true);
  assert.equal(finalized, true);
  assert.equal(queue.getJob("cancel-me").status, "cancelled");
  assert.equal(queue.getJob("cancel-me").steps, 1);
  assert.equal(queue.getJob("cancel-me").yields, 1);
  assert.equal(queue.cancelJob("cancel-me"), false);
  assert.equal(queue.cancelJob("missing"), false);
  assert.equal(queue.isIdle(), true);

  const idleTick = queue.runTick();
  assert.equal(idleTick.steps, 0);
  assert.equal(resumed, false);
  assert.equal(finalized, true);
  assert.equal(queue.getJob("cancel-me").status, "cancelled");
  assert.equal(queue.getStats().cancelled, 1);
  assert.equal(queue.getStats().completed, 0);
});

test("cancelling a queued job prevents it from running and reports cancellation", () => {
  const queue = new JobQueue({ maxStepsPerTick: 1 });
  const started = [];
  function* blocker() {
    started.push("blocker-1");
    yield 1;
    started.push("blocker-2");
  }
  function* victim() {
    started.push("victim-1");
    yield 1;
  }
  queue.submitJob(blocker(), { id: "blocker" });
  queue.submitJob(victim(), { id: "victim" });
  assert.equal(queue.cancelJob("victim"), true);
  assert.equal(queue.getJob("victim").status, "cancelled");
  assert.equal(queue.getJob("victim").steps, 0);

  queue.runToCompletion();
  assert.deepEqual(started, ["blocker-1", "blocker-2"]);
  assert.equal(queue.getJob("blocker").status, "completed");
  assert.equal(queue.getJob("victim").status, "cancelled");
  assert.equal(queue.getStats().cancelled, 1);
});

test("cancelling a completed job returns false and leaves its result intact", () => {
  const queue = new JobQueue();
  let finalised = false;
  function* quick() {
    try {
      return "done";
    } finally {
      finalised = true;
    }
  }
  queue.submitJob(quick(), { id: "quick" });
  queue.runToCompletion();
  assert.equal(finalised, true);
  assert.equal(queue.cancelJob("quick"), false);
  assert.equal(queue.getJob("quick").status, "completed");
  assert.equal(queue.getJob("quick").result, "done");
});

test("runToCompletion reports totals and enforces its maxTicks safety bound", () => {
  const queue = new JobQueue({ maxStepsPerTick: 2 });
  function* twoBatches() {
    yield 1;
    yield 2;
    return "ok";
  }
  queue.submitJob(twoBatches(), { id: "one" });
  queue.submitJob(twoBatches(), { id: "two" });
  const summary = queue.runToCompletion();
  assert.equal(summary.idle, true);
  assert.equal(summary.steps, 6);
  assert.equal(summary.ticks, 3);
  assert.deepEqual(summary.completedJobIds, ["one", "two"]);
  assert.deepEqual(summary.failedJobIds, []);
  assert.equal(Object.isFrozen(summary), true);
  assert.equal(Object.isFrozen(summary.completedJobIds), true);

  const infiniteQueue = new JobQueue({ maxStepsPerTick: 1 });
  function* infinite() {
    while (true) {
      yield { processed: 1 };
    }
  }
  infiniteQueue.submitJob(infinite(), { id: "infinite" });
  assert.throws(
    () => infiniteQueue.runToCompletion({ maxTicks: 3 }),
    /maxTicks|completion/i,
  );
  assert.equal(infiniteQueue.getJob("infinite").status, "running");
  assert.equal(infiniteQueue.getStats().ticks, 3);
  assert.equal(infiniteQueue.cancelJob("infinite"), true);
  assert.equal(infiniteQueue.isIdle(), true);
});

test("JobQueue validates configuration, generators, and job identifiers", () => {
  assert.throws(() => new JobQueue(null), TypeError);
  assert.throws(() => new JobQueue("bad"), TypeError);
  for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => new JobQueue({ maxStepsPerTick: invalid }), RangeError);
  }
  assert.throws(() => new JobQueue({ maxStepsPerTick: "2" }), TypeError);

  const queue = new JobQueue({ maxStepsPerTick: 1 });
  assert.throws(() => queue.submitJob(null), TypeError);
  assert.throws(() => queue.submitJob({}), TypeError);
  assert.throws(() => queue.submitJob([], {}), TypeError);
  function* noop() {}
  assert.throws(() => queue.submitJob(noop(), null), TypeError);
  assert.throws(() => queue.submitJob(noop(), { id: "" }), Error);
  assert.throws(() => queue.submitJob(noop(), { id: 12 }), TypeError);
  assert.throws(() => queue.submitJob(noop(), { label: 12 }), TypeError);

  const automatic = queue.submitJob(noop());
  assert.equal(automatic.id, "job-1");
  const automatic2 = queue.submitJob(noop());
  assert.equal(automatic2.id, "job-2");
  function* generator2() {}
  assert.throws(() => queue.submitJob(generator2(), { id: "job-1" }), /exists|duplicate|job-1/i);
  const explicit = queue.submitJob(noop(), { id: "named" });
  assert.equal(explicit.id, "named");
  const automatic3 = queue.submitJob(noop());
  assert.equal(automatic3.id, "job-3");
  assert.throws(() => queue.runToCompletion({ maxTicks: 0 }), RangeError);
  assert.throws(() => queue.runToCompletion({ maxTicks: 1.5 }), RangeError);
  assert.equal(queue.getJob("missing"), undefined);
});
