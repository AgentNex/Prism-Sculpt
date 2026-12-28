/**
 * PrismSculpt Phase 2 runtime entry point.
 *
 * Wiring only: Minecraft access stays behind the adapter; discovery, engine
 * ticks and menu handling are bounded and scheduled rather than run at module
 * load. The startup marker is emitted by initializeRuntime() on the first
 * scheduled tick.
 */
import {
  checkChunksLoaded,
  createBlockDiscoveryProvider,
  deleteStructure as deleteMemoryStructure,
  getDimensionInfo,
  getPlayerContext,
  initializeRuntime,
  logRuntimeMessage,
  lookupBlockDescriptor,
  placeMemoryStructure,
  raycastForSelection,
  sampleNeighborBlocks,
  saveMemoryStructure,
  scheduleRuntimeTask,
  sendActionBar,
  setBlockType,
  showActionMenu,
  showModalForm,
  submitGeneratorJob,
  subscribePrismSculptMenuTrigger,
  type BlockBounds,
  type BlockPosition,
} from "./adapter/bedrockApi.js";
import { BlockLibrary } from "./blocks/library.js";
import { createPaletteColorSource } from "./color/palette.js";
import { buildShapeLockReport } from "./ui/colorWorkflows.js";
import {
  TransactionEngine,
  type EngineFailure,
  type EngineTickResult,
  type FillOutcome,
  type HistoryJobTick,
  type HistoryResult,
} from "./core/engine.js";
import { PrismSculptController } from "./ui/controllers.js";
import {
  formatDiscoverySummary,
  toMenuFormSpec,
  type MenuModel,
} from "./ui/menus.js";

const MAX_DISCOVERY_STEPS = 4096;

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "unknown error";
}

function createEngine(): TransactionEngine {
  return new TransactionEngine({
    getHeightRange: (dimensionId: string) => getDimensionInfo(dimensionId),
    checkChunks: (dimensionId: string, bounds: BlockBounds) =>
      checkChunksLoaded(dimensionId, bounds),
    isBlockAvailable: (blockId: string) => lookupBlockDescriptor(blockId).ok,
    setBlock: (
      dimensionId: string,
      position: BlockPosition,
      blockId: string,
    ) => setBlockType(dimensionId, position, blockId),
    saveStructure: (
      identifier: string,
      dimensionId: string,
      bounds: BlockBounds,
    ) => saveMemoryStructure(identifier, dimensionId, bounds),
    placeStructure: (
      identifier: string,
      dimensionId: string,
      min: BlockPosition,
    ) => placeMemoryStructure(identifier, dimensionId, min),
    deleteStructure: (identifier: string) =>
      deleteMemoryStructure(identifier),
  });
}

function logFillOutcome(outcome: FillOutcome | EngineFailure): void {
  if (outcome.ok) {
    const warning =
      outcome.warning !== undefined ? ` Warning: ${outcome.warning}` : "";
    logRuntimeMessage(
      "info",
      `[PrismSculpt] Fill ${outcome.transactionId} completed: ${outcome.applied}/${outcome.volume} ${outcome.blockId} blocks.${warning}`,
    );
    if (outcome.cleanupErrors.length > 0) {
      logRuntimeMessage(
        "warn",
        `[PrismSculpt] Fill ${outcome.transactionId} finished with ${outcome.cleanupErrors.length} snapshot cleanup error(s)`,
      );
    }
    return;
  }
  if ("status" in outcome && outcome.status === "partial") {
    logRuntimeMessage(
      "error",
      `[PrismSculpt] Fill ${outcome.transactionId} partially applied (${outcome.applied}/${outcome.volume}); recovery snapshot ${outcome.recoverySnapshotId}. ${outcome.message}`,
    );
    return;
  }
  if ("status" in outcome) {
    logRuntimeMessage(
      "warn",
      `[PrismSculpt] Fill ${outcome.transactionId} rolled back (${outcome.applied}/${outcome.volume}): ${outcome.message}`,
    );
    return;
  }
  logRuntimeMessage(
    "error",
    `[PrismSculpt] Fill failed (${outcome.code}): ${outcome.message}`,
  );
}

function* driveFillJob(
  engine: TransactionEngine,
): Generator<EngineTickResult, void, void> {
  const generator = engine.createFillJobGenerator();
  let step = generator.next();
  while (step.done !== true) {
    const tick = step.value;
    if (tick.outcome !== undefined) {
      logFillOutcome(tick.outcome);
    }
    yield tick;
    step = generator.next();
  }
}

function launchFillJob(engine: TransactionEngine): void {
  if (!engine.hasActiveFill()) {
    return;
  }
  try {
    const jobId = submitGeneratorJob(driveFillJob(engine));
    logRuntimeMessage("info", `[PrismSculpt] Fill job ${jobId} scheduled`);
  } catch (error) {
    const outcome = engine.cancelActiveFill();
    logRuntimeMessage(
      "error",
      `[PrismSculpt] Fill job could not start: ${describeError(error)}`,
    );
    logFillOutcome(outcome);
  }
}

function startFillAndSchedule(
  engine: TransactionEngine,
  request: unknown,
): unknown {
  const result = engine.startFill(request);
  if (result.ok) {
    scheduleRuntimeTask(() => launchFillJob(engine));
  }
  return result;
}

function logHistoryResult(
  direction: "undo" | "redo",
  result: HistoryResult,
): void {
  const verb = direction === "undo" ? "Undo" : "Redo";
  if (result.ok) {
    logRuntimeMessage(
      "info",
      `[PrismSculpt] ${verb} completed: ${result.entry.label} (${result.restoredSnapshotId})`,
    );
    return;
  }
  logRuntimeMessage(
    "warn",
    `[PrismSculpt] ${verb} failed (${result.code}): ${result.message}`,
  );
}

function* driveHistoryJob(
  engine: TransactionEngine,
  direction: "undo" | "redo",
  request: unknown,
): Generator<HistoryJobTick, void, void> {
  const generator = engine.createHistoryJobGenerator(direction, request);
  let step = generator.next();
  while (step.done !== true) {
    const tick = step.value;
    if (tick.result !== undefined) {
      logHistoryResult(direction, tick.result);
    }
    yield tick;
    step = generator.next();
  }
}

function scheduleHistoryAction(
  engine: TransactionEngine,
  direction: "undo" | "redo",
  request: unknown,
): unknown {
  const preview = engine.previewHistory(direction, request);
  if (!preview.ok) {
    return preview;
  }
  scheduleRuntimeTask(() => {
    try {
      const jobId = submitGeneratorJob(
        driveHistoryJob(engine, direction, request),
      );
      logRuntimeMessage(
        "info",
        `[PrismSculpt] ${direction === "undo" ? "Undo" : "Redo"} job ${jobId} scheduled`,
      );
    } catch (error) {
      logRuntimeMessage(
        "error",
        `[PrismSculpt] ${direction === "undo" ? "Undo" : "Redo"} job could not start: ${describeError(error)}`,
      );
    }
  });
  return Object.freeze({
    ok: true as const,
    status: "started" as const,
    direction,
    entry: preview.entry,
  });
}

async function showMenu(
  playerId: string,
  menu: MenuModel,
): Promise<{ canceled: boolean; selection?: number }> {
  const spec = toMenuFormSpec(menu);
  const selection = await showActionMenu(playerId, spec);
  if (selection === undefined) {
    return { canceled: true };
  }
  return { canceled: false, selection };
}

function createController(
  library: BlockLibrary,
  engine: TransactionEngine,
): PrismSculptController {
  return new PrismSculptController({
    getPlayerContext: (playerId: string) => getPlayerContext(playerId),
    raycast: (playerId: string, maxDistance: number) =>
      raycastForSelection(playerId, maxDistance),
    showMenu: (playerId: string, menu: MenuModel) => showMenu(playerId, menu),
    sendMessage: (playerId: string, message: string) =>
      sendActionBar(playerId, message),
    startFill: (request: unknown) => startFillAndSchedule(engine, request),
    undo: (request: unknown) =>
      scheduleHistoryAction(engine, "undo", request),
    redo: (request: unknown) =>
      scheduleHistoryAction(engine, "redo", request),
    getDiscoveryStatus: () => library.getDiscoveryStatus(),
    showModal: (playerId: string, spec: Parameters<typeof showModalForm>[1]) =>
      showModalForm(playerId, spec),
    getCatalogue: (filter: Record<string, unknown>) =>
      library.getCatalogue(filter),
    getColorCandidates: () => library.getColorCandidates(),
    sampleNeighbors: (dimensionId: string, position: BlockPosition) =>
      sampleNeighborBlocks(dimensionId, position),
    shapeLockReport: (fromId: string) => buildShapeLockReport(library, fromId),
  });
}

function logDiscoverySummary(library: BlockLibrary): void {
  try {
    const status = library.getDiscoveryStatus();
    logRuntimeMessage("info", `[PrismSculpt] ${formatDiscoverySummary(status)}`);
  } catch (error) {
    logRuntimeMessage(
      "warn",
      `[PrismSculpt] Discovery summary unavailable: ${describeError(error)}`,
    );
  }
}

function* createDiscoveryJobGenerator(
  library: BlockLibrary,
): Generator<void, void, void> {
  const started = library.startDiscovery();
  if (!started) {
    logRuntimeMessage("warn", "[PrismSculpt] Block discovery could not start");
    return;
  }
  let result = library.stepDiscovery();
  let steps = 0;
  while (!result.done) {
    if (steps >= MAX_DISCOVERY_STEPS) {
      logRuntimeMessage(
        "warn",
        `[PrismSculpt] Block discovery stopped after ${steps} bounded steps`,
      );
      return;
    }
    yield;
    result = library.stepDiscovery();
    steps += 1;
  }
  logDiscoverySummary(library);
}

function scheduleDiscovery(library: BlockLibrary): void {
  scheduleRuntimeTask(() => {
    try {
      const jobId = submitGeneratorJob(createDiscoveryJobGenerator(library));
      logRuntimeMessage(
        "info",
        `[PrismSculpt] Block discovery job ${jobId} scheduled`,
      );
    } catch (error) {
      logRuntimeMessage(
        "warn",
        `[PrismSculpt] Block discovery could not start: ${describeError(error)}`,
      );
    }
  });
}

function wireMenuTrigger(controller: PrismSculptController): void {
  subscribePrismSculptMenuTrigger((event) => {
    controller.openMenu(event.playerId).catch((error: unknown) => {
      logRuntimeMessage(
        "error",
        `[PrismSculpt] Menu trigger failed: ${describeError(error)}`,
      );
    });
  });
}

function bootstrapPrismSculptRuntime(): void {
  try {
    initializeRuntime();
    const library = new BlockLibrary({
      provider: createBlockDiscoveryProvider(),
      colorSource: createPaletteColorSource(),
    });
    const engine = createEngine();
    const controller = createController(library, engine);
    wireMenuTrigger(controller);
    scheduleDiscovery(library);
  } catch (error) {
    logRuntimeMessage(
      "error",
      `[PrismSculpt] Runtime initialization failed: ${describeError(error)}`,
    );
  }
}

bootstrapPrismSculptRuntime();
