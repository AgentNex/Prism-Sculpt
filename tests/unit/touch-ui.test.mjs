import test from "node:test";
import assert from "node:assert/strict";

import {
  MENU_ACTION_IDS,
  PHASE_2_TEST_BLOCK_ID,
  PHASE_2_TEST_EDIT_MAX_BLOCKS,
  buildMenuModel,
  formatDiscoverySummary,
  isMenuActionId,
  resolveMenuAction,
  toMenuFormSpec,
} from "../../build/test/ui/menus.js";
import { PrismSculptController } from "../../build/test/ui/controllers.js";
import { DEFAULT_DISTANCE_LOCK } from "../../build/test/core/selection.js";
import { candidate } from "./color-test-helpers.mjs";

const OVERWORLD = "minecraft:overworld";
const NETHER = "minecraft:nether";

function discoveryInfo(overrides = {}) {
  return {
    active: false,
    done: true,
    total: 12,
    processed: 12,
    added: 10,
    updated: 1,
    unchanged: 1,
    unavailable: 2,
    errors: [{ code: "enumeration_failed", message: "Some descriptors were malformed" }],
    providerCalls: 1,
    registryTotal: 11,
    registryAvailable: 9,
    colorVerified: 0,
    colorUnverified: 11,
    ...overrides,
  };
}

function creativeContext(overrides = {}) {
  return {
    id: "player-1",
    name: "Alex",
    dimensionId: OVERWORLD,
    gameMode: "creative",
    headLocation: { x: 0, y: 65, z: 0 },
    viewDirection: { x: 0, y: 0, z: 1 },
    isCreative: true,
    ...overrides,
  };
}

function createHarness(options = {}) {
  const messages = [];
  const forms = [];
  const raycasts = [];
  const fills = [];
  const undos = [];
  const redos = [];
  let context = options.context ?? creativeContext();
  let showMenuQueue = Array.isArray(options.showMenuResponses)
    ? [...options.showMenuResponses]
    : undefined;

  const ports = {
    getPlayerContext(playerId) {
      if (options.getPlayerContext) {
        return options.getPlayerContext(playerId, context);
      }
      return playerId === context.id ? { ...context } : undefined;
    },
    raycast(playerId, maxDistance) {
      raycasts.push({ playerId, maxDistance });
      if (options.raycast) {
        return options.raycast(playerId, maxDistance);
      }
      return { ok: true, blockId: "minecraft:dirt", location: { x: 1, y: 65, z: 2 } };
    },
    showMenu(playerId, menu) {
      forms.push({ playerId, menu });
      if (showMenuQueue !== undefined && showMenuQueue.length > 0) {
        return showMenuQueue.shift();
      }
      if (options.showMenu) {
        return options.showMenu(playerId, menu, forms);
      }
      return { canceled: true };
    },
    sendMessage(playerId, message) {
      messages.push({ playerId, message });
      if (options.sendMessage) {
        return options.sendMessage(playerId, message);
      }
      return undefined;
    },
    startFill(request) {
      fills.push(request);
      if (options.startFill) {
        return options.startFill(request);
      }
      return {
        ok: true,
        transactionId: "prismsculpt:ps_tx_1",
        jobId: "job-1",
        blockId: "minecraft:stone",
        bounds: request.bounds,
        volume: request.selection.volume,
        heightClamped: false,
      };
    },
    undo(request) {
      undos.push(request);
      if (options.undo) {
        return options.undo(request);
      }
      return {
        ok: true,
        direction: "undo",
        entry: { id: "prismsculpt:ps_tx_1", label: "First fill" },
        restoredSnapshotId: "prismsculpt:ps_tx_1_before",
        canUndo: false,
        canRedo: true,
      };
    },
    redo(request) {
      redos.push(request);
      if (options.redo) {
        return options.redo(request);
      }
      return {
        ok: true,
        direction: "redo",
        entry: { id: "prismsculpt:ps_tx_1", label: "First fill" },
        restoredSnapshotId: "prismsculpt:ps_tx_1_after",
        canUndo: true,
        canRedo: false,
      };
    },
    getDiscoveryStatus() {
      if (options.getDiscoveryStatus) {
        return options.getDiscoveryStatus();
      }
      return discoveryInfo();
    },
  };
  if (options.showModal) {
    ports.showModal = options.showModal;
  }
  if (options.getCatalogue) {
    ports.getCatalogue = options.getCatalogue;
  }
  if (options.getColorCandidates) {
    ports.getColorCandidates = options.getColorCandidates;
  }
  if (options.sampleNeighbors) {
    ports.sampleNeighbors = options.sampleNeighbors;
  }
  if (options.shapeLockReport) {
    ports.shapeLockReport = options.shapeLockReport;
  }

  return {
    controller: new PrismSculptController(ports),
    ports,
    messages,
    forms,
    raycasts,
    fills,
    undos,
    redos,
    setContext(next) {
      context = next;
    },
    setShowMenuResponses(responses) {
      showMenuQueue = [...responses];
    },
  };
}

test("menu model exposes stable action ids, selection and discovery text, and explicit non-colour notes", () => {
  assert.deepEqual([...MENU_ACTION_IDS], [
    "set_pos1",
    "set_pos2",
    "fill_selection",
    "undo",
    "redo",
    "discovery_status",
    "block_catalogue",
    "color_tools",
    "close",
  ]);
  assert.equal(PHASE_2_TEST_BLOCK_ID, "minecraft:stone");
  assert.equal(PHASE_2_TEST_EDIT_MAX_BLOCKS, 512);

  const mapped = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => resolveMenuAction(index));
  assert.deepEqual(mapped, [...MENU_ACTION_IDS]);
  for (const invalid of [-1, 9, 1.5, Number.NaN, "0", null, undefined, {}]) {
    assert.equal(resolveMenuAction(invalid), undefined);
  }
  assert.equal(isMenuActionId("block_catalogue"), true);
  assert.equal(isMenuActionId("colour_picker"), false);
  assert.equal(isMenuActionId(0), false);

  const model = buildMenuModel({
    dimensionId: OVERWORLD,
    gameMode: "creative",
    selection: {
      complete: true,
      pos1: { x: -1, y: 64, z: 2 },
      pos2: { x: 3, y: 70, z: 8 },
      bounds: {
        min: { x: -1, y: 64, z: 2 },
        max: { x: 3, y: 70, z: 8 },
      },
      size: { x: 5, y: 7, z: 7 },
      volume: 245,
    },
    discovery: discoveryInfo(),
  });
  assert.equal(Object.isFrozen(model), true);
  assert.equal(Object.isFrozen(model.buttons), true);
  assert.match(model.title, /PrismSculpt/i);
  assert.match(model.title, /Phase 3/i);
  assert.match(model.body, /minecraft:overworld/);
  assert.match(model.body, /creative/);
  assert.match(model.body, /Pos1:\s*-1,\s*64,\s*2/);
  assert.match(model.body, /Pos2:\s*3,\s*70,\s*8/);
  assert.match(model.body, /5\s*[x×]\s*7\s*[x×]\s*7/);
  assert.match(model.body, /245\s*blocks?/);
  assert.match(model.body, /Discovery:/);
  assert.match(model.body, /12\/12/);
  assert.match(model.body, /added 10/i);
  assert.match(model.body, /enumeration_failed/);
  assert.match(model.body, /Some descriptors were malformed/);
  assert.match(model.body, /color_unverified/);
  assert.match(model.body, /catalogue/i);
  assert.match(model.body, /minecraft:stone/);
  assert.match(model.body, /512/);

  assert.equal(model.buttons.length, MENU_ACTION_IDS.length);
  assert.deepEqual(
    model.buttons.map((button) => button.id),
    [...MENU_ACTION_IDS],
  );
  for (const button of model.buttons) {
    assert.equal(Object.isFrozen(button), true);
    assert.equal(typeof button.label, "string");
    assert.ok(button.label.length > 0);
  }
  assert.match(model.buttons[0].label, /Pos1/i);
  assert.match(model.buttons[1].label, /Pos2/i);
  assert.match(model.buttons[2].label, /minecraft:stone/);
  assert.match(model.buttons[3].label, /Undo/i);
  assert.match(model.buttons[4].label, /Redo/i);
  assert.match(model.buttons[5].label, /Discovery/i);
  assert.match(model.buttons[6].label, /catalogue/i);
  assert.match(model.buttons[7].label, /Colour tools/i);
  assert.match(model.buttons[8].label, /Close/i);
  for (const button of model.buttons.slice(0, 6)) {
    assert.doesNotMatch(button.label, /palette|colour picker|color picker|gradient/i);
  }

  const spec = toMenuFormSpec(model);
  assert.equal(Object.isFrozen(spec), true);
  assert.equal(Object.isFrozen(spec.buttons), true);
  assert.deepEqual(spec.buttons, model.buttons.map((button) => button.label));
  assert.equal(spec.title, model.title);
  assert.equal(spec.body, model.body);

  const incomplete = buildMenuModel({
    dimensionId: OVERWORLD,
    selection: {
      complete: false,
      pos1: { x: 1, y: 2, z: 3 },
      missing: ["pos2"],
    },
  });
  assert.match(incomplete.body, /Pos1:\s*1,\s*2,\s*3/);
  assert.match(incomplete.body, /Pos2:\s*not set/i);
  assert.match(incomplete.body, /incomplete/i);
  assert.match(incomplete.body, /missing pos2/i);
  assert.match(incomplete.body, /Next discovery: not started|Discovery: not started/i);

  const empty = buildMenuModel({ dimensionId: OVERWORLD });
  assert.match(empty.body, /No selection corners are set/i);
  assert.match(empty.body, /color_unverified/);

  const summary = formatDiscoverySummary(discoveryInfo({
    errors: [
      { code: "one", message: "First problem" },
      { code: "two", message: "Second problem" },
      { code: "three", message: "Third problem" },
      { code: "four", message: "Fourth problem" },
    ],
  }));
  assert.match(summary, /Discovery:/);
  assert.match(summary, /errors 4/);
  assert.match(summary, /one/);
  assert.match(summary, /three/);
  assert.match(summary, /4th|more discovery errors/i);
  assert.match(formatDiscoverySummary(discoveryInfo()), /color_unverified/);
});

test("controller opens menus with current state, handles cancelled and closed forms, and guards re-entrancy", async () => {
  let resolveShowMenu;
  let showCalls = 0;
  const harness = createHarness({
    showMenu() {
      showCalls += 1;
      return new Promise((resolve) => {
        resolveShowMenu = resolve;
      });
    },
  });

  const first = harness.controller.openMenu("player-1");
  const duplicate = await harness.controller.openMenu("player-1");
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.code, "menu_already_open");
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(showCalls, 1);
  assert.equal(harness.forms.length, 1);
  assert.match(harness.forms[0].menu.body, /color_unverified/);
  assert.match(harness.forms[0].menu.body, /Discovery:/);
  assert.equal(Object.isFrozen(harness.forms[0].menu.buttons), true);

  resolveShowMenu({ canceled: true, selection: undefined });
  const firstResult = await first;
  assert.equal(firstResult.ok, true);
  assert.equal(firstResult.action, "close");
  assert.equal(firstResult.status, "closed");
  assert.equal(harness.messages.length, 0);

  // Guard is released after close; cancelled false selection of Close is also safe.
  harness.setShowMenuResponses([{ canceled: false, selection: 8 }]);
  const closed = await harness.controller.openMenu("player-1");
  assert.equal(closed.ok, true);
  assert.equal(closed.action, "close");
  assert.equal(closed.status, "closed");
  assert.equal(harness.forms.length, 2);

  // Out-of-range / malformed form selections are rejected safely without mutations.
  harness.setShowMenuResponses([{ canceled: false, selection: 99 }]);
  const outOfRange = await harness.controller.openMenu("player-1");
  assert.equal(outOfRange.ok, false);
  assert.equal(outOfRange.code, "invalid_menu_selection");
  assert.match(outOfRange.message, /menu|selection|option/i);
  assert.equal(harness.fills.length, 0);
  assert.equal(harness.undos.length, 0);
  assert.equal(harness.messages.at(-1).message, outOfRange.message);

  harness.setShowMenuResponses([{ canceled: false, selection: "2" }]);
  const malformedSelection = await harness.controller.openMenu("player-1");
  assert.equal(malformedSelection.ok, false);
  assert.equal(malformedSelection.code, "invalid_menu_selection");

  harness.setShowMenuResponses([null]);
  const closedNull = await harness.controller.openMenu("player-1");
  assert.equal(closedNull.ok, true);
  assert.equal(closedNull.status, "closed");

  harness.setShowMenuResponses(["not-a-form-response"]);
  const malformedResponse = await harness.controller.openMenu("player-1");
  assert.equal(malformedResponse.ok, false);
  assert.equal(malformedResponse.code, "invalid_menu_response");
  assert.equal(harness.messages.at(-1).message, malformedResponse.message);
});

test("controller Pos1/Pos2 actions use distance-locked raycast hits and reset selection with a notice on dimension change", async () => {
  const harness = createHarness({
    raycast(_playerId, _maxDistance) {
      const callIndex = harness.raycasts.length;
      if (callIndex === 1) {
        return { ok: true, blockId: "minecraft:dirt", location: { x: 1, y: 65, z: 2 } };
      }
      return { ok: true, blockId: "minecraft:stone", location: { x: 4, y: 70, z: 7 } };
    },
    showMenuResponses: [
      { canceled: false, selection: 0 },
      { canceled: false, selection: 1 },
      { canceled: true },
    ],
  });

  const setPos1 = await harness.controller.openMenu("player-1");
  assert.equal(setPos1.ok, true);
  assert.equal(setPos1.action, "set_pos1");
  assert.equal(setPos1.status, "completed");
  assert.equal(setPos1.blockId, "minecraft:dirt");
  assert.deepEqual(setPos1.position, { x: 1, y: 65, z: 2 });
  assert.equal(harness.raycasts.length, 1);
  assert.equal(harness.raycasts[0].maxDistance, DEFAULT_DISTANCE_LOCK);
  assert.deepEqual(setPos1.state.pos1, { x: 1, y: 65, z: 2 });
  assert.equal(setPos1.state.pos2, undefined);
  assert.match(harness.messages.at(-1).message, /Pos1 set to 1, 65, 2 \(minecraft:dirt\)/);

  const setPos2 = await harness.controller.openMenu("player-1");
  assert.equal(setPos2.ok, true);
  assert.equal(setPos2.action, "set_pos2");
  assert.equal(setPos2.blockId, "minecraft:stone");
  assert.deepEqual(setPos2.state.pos2, { x: 4, y: 70, z: 7 });
  assert.equal(harness.raycasts.length, 2);
  assert.equal(harness.raycasts[1].maxDistance, DEFAULT_DISTANCE_LOCK);
  assert.match(harness.messages.at(-1).message, /Pos2 set to 4, 70, 7 \(minecraft:stone\)/);

  // Opening a cancelled form shows the completed selection in the body.
  const closed = await harness.controller.openMenu("player-1");
  assert.equal(closed.status, "closed");
  const completedBody = harness.forms.at(-1).menu.body;
  assert.match(completedBody, /Pos1:\s*1,\s*65,\s*2/);
  assert.match(completedBody, /Pos2:\s*4,\s*70,\s*7/);
  assert.match(completedBody, /4\s*[x×]\s*6\s*[x×]\s*6/);
  assert.match(completedBody, /144\s*blocks?/);

  // Dimension change resets old corners with a clear notice before showing the menu.
  harness.setContext(creativeContext({ dimensionId: NETHER }));
  harness.setShowMenuResponses([{ canceled: false, selection: 0 }]);
  const beforeCount = harness.messages.length;
  const netherPos1 = await harness.controller.openMenu("player-1");
  assert.equal(netherPos1.ok, true);
  assert.equal(netherPos1.action, "set_pos1");
  const netherMessages = harness.messages.slice(beforeCount).map((entry) => entry.message);
  assert.ok(netherMessages.some((message) => /Dimension changed from minecraft:overworld to minecraft:nether/i.test(message)));
  assert.ok(netherMessages.some((message) => /cleared/i.test(message)));
  assert.deepEqual(netherPos1.state.pos1, { x: 4, y: 70, z: 7 });
  assert.equal(netherPos1.state.pos2, undefined);
  assert.equal(netherPos1.state.dimensionId, NETHER);
  const netherBody = harness.forms.at(-1).menu.body;
  assert.doesNotMatch(netherBody, /Pos2:\s*4,\s*70,\s*7/);
});

test("controller surfaces raycast misses, beyond-lock hits, disconnected players, and non-creative permission failures", async () => {
  {
    const harness = createHarness({
      raycast: () => ({
        ok: false,
        code: "no_hit",
        message: "No block within the selection distance lock",
      }),
      showMenuResponses: [{ canceled: false, selection: 0 }],
    });
    const miss = await harness.controller.openMenu("player-1");
    assert.equal(miss.ok, false);
    assert.equal(miss.code, "no_hit");
    assert.match(miss.message, /No block within the selection distance lock/i);
    assert.match(harness.messages.at(-1).message, /No block within/i);
    assert.equal(harness.raycasts[0].maxDistance, DEFAULT_DISTANCE_LOCK);
  }

  {
    const harness = createHarness({
      raycast: () => ({
        ok: true,
        blockId: "minecraft:dirt",
        location: { x: 1, y: 65, z: 2 },
        distance: DEFAULT_DISTANCE_LOCK + 1,
      }),
      showMenuResponses: [{ canceled: false, selection: 0 }],
    });
    const beyond = await harness.controller.openMenu("player-1");
    assert.equal(beyond.ok, false);
    assert.equal(beyond.code, "beyond_distance_lock");
    assert.match(beyond.message, /distance/i);
    // No corner was set; opening the menu again reports no selection.
    harness.setShowMenuResponses([{ canceled: true }]);
    await harness.controller.openMenu("player-1");
    assert.match(harness.forms.at(-1).menu.body, /No selection corners are set/i);
  }

  {
    const harness = createHarness({
      getPlayerContext: () => undefined,
      showMenuResponses: [{ canceled: false, selection: 0 }],
    });
    const disconnected = await harness.controller.openMenu("player-1");
    assert.equal(disconnected.ok, false);
    assert.equal(disconnected.code, "player_unavailable");
    assert.match(disconnected.message, /connected|available/i);
    assert.equal(harness.forms.length, 0);
    assert.equal(harness.messages.at(-1).message, disconnected.message);

    const action = await harness.controller.handleAction("player-1", "discovery_status");
    assert.equal(action.ok, false);
    assert.equal(action.code, "player_unavailable");

    harness.setContext(creativeContext());
    const malformed = createHarness({
      getPlayerContext: () => ({ id: "player-1" }),
    });
    const invalidContext = await malformed.controller.openMenu("player-1");
    assert.equal(invalidContext.ok, false);
    assert.equal(invalidContext.code, "invalid_player_context");
    assert.equal(malformed.forms.length, 0);
  }

  {
    const harness = createHarness({
      context: creativeContext({
        gameMode: "survival",
        isCreative: false,
      }),
      showMenuResponses: [
        { canceled: false, selection: 0 },
        { canceled: false, selection: 2 },
        { canceled: false, selection: 3 },
        { canceled: false, selection: 4 },
      ],
    });
    const pos1 = await harness.controller.openMenu("player-1");
    assert.equal(pos1.ok, false);
    assert.equal(pos1.code, "permission_denied");
    assert.match(pos1.message, /creative/i);
    assert.equal(harness.raycasts.length, 0);

    const fill = await harness.controller.openMenu("player-1");
    assert.equal(fill.ok, false);
    assert.equal(fill.code, "permission_denied");
    assert.equal(harness.fills.length, 0);

    const undo = await harness.controller.openMenu("player-1");
    assert.equal(undo.ok, false);
    assert.equal(undo.code, "permission_denied");
    assert.equal(harness.undos.length, 0);

    const redo = await harness.controller.openMenu("player-1");
    assert.equal(redo.ok, false);
    assert.equal(redo.code, "permission_denied");
    assert.equal(harness.redos.length, 0);

    assert.ok(harness.messages.length >= 4);
    assert.ok(harness.messages.every((entry) => /creative/i.test(entry.message)));
  }
});

test("controller fill action uses minecraft:stone with the 512-block cap and surfaces failures without fallback", async () => {
  async function preparedHarness(options = {}) {
    const harness = createHarness({
      ...options,
      raycast(_playerId, _maxDistance) {
        if (harness.raycasts.length === 1) {
          return { ok: true, blockId: "minecraft:dirt", location: { x: 0, y: 0, z: 0 } };
        }
        return { ok: true, blockId: "minecraft:stone", location: { x: 1, y: 1, z: 1 } };
      },
    });
    await harness.controller.handleAction("player-1", "set_pos1");
    await harness.controller.handleAction("player-1", "set_pos2");
    return harness;
  }

  {
    const harness = await preparedHarness();
    harness.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, true);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.status, "started");
    assert.equal(result.transactionId, "prismsculpt:ps_tx_1");
    assert.equal(result.jobId, "job-1");
    assert.equal(harness.fills.length, 1);
    const request = harness.fills[0];
    assert.equal(request.gameMode, "creative");
    assert.equal(request.dimensionId, OVERWORLD);
    assert.equal(request.blockId, "minecraft:stone");
    assert.deepEqual(request.bounds, {
      min: { x: 0, y: 0, z: 0 },
      max: { x: 1, y: 1, z: 1 },
    });
    assert.equal(request.limits.maxBlocks, PHASE_2_TEST_EDIT_MAX_BLOCKS);
    assert.equal(request.limits.maxBlocks, 512);
    assert.equal(typeof request.label, "string");
    assert.ok(request.label.length > 0);
    assert.equal(request.selection.ok, true);
    assert.equal(request.selection.volume, 8);
    assert.match(result.message, /Started fill/i);
    assert.match(result.message, /minecraft:stone/);
    assert.equal(harness.messages.at(-1).message, result.message);
  }

  {
    const harness = await preparedHarness({
      startFill: () => ({
        ok: false,
        code: "color_unverified",
        message: "Block minecraft:stone has unverified colour data and is excluded from colour-critical features",
      }),
    });
    harness.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.code, "color_unverified");
    assert.match(result.message, /color_unverified|unverified colour/i);
    assert.equal(harness.fills.length, 1);
    assert.equal(harness.fills[0].blockId, "minecraft:stone");
    assert.match(harness.messages.at(-1).message, /unverified colour/i);
  }

  for (const failure of [
    { code: "chunks_unloaded", message: "Chunk is unloaded; wait before editing" },
    { code: "outside_height", message: "Selection is outside the dimension height range" },
    { code: "unavailable_block", message: "Block minecraft:stone is unavailable" },
    { code: "unsupported_capability", message: "Block does not support full_cube" },
    { code: "metadata_unverified", message: "Block metadata is not verified" },
  ]) {
    const harness = await preparedHarness({
      startFill: () => ({ ok: false, ...failure }),
    });
    harness.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.code, failure.code);
    assert.match(result.message, new RegExp(failure.message.split(";")[0], "i"));
    assert.equal(harness.fills.length, 1);
    assert.equal(harness.fills[0].blockId, "minecraft:stone");
  }

  {
    const harness = createHarness();
    harness.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const missing = await harness.controller.openMenu("player-1");
    assert.equal(missing.ok, false);
    assert.equal(missing.action, "fill_selection");
    assert.equal(missing.code, "missing_selection");
    assert.match(missing.message, /selection|Pos1|Pos2/i);
    assert.equal(harness.fills.length, 0);
  }

  {
    const harness = createHarness();
    await harness.controller.handleAction("player-1", "set_pos1");
    harness.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const incomplete = await harness.controller.openMenu("player-1");
    assert.equal(incomplete.ok, false);
    assert.equal(incomplete.code, "incomplete_selection");
    assert.match(incomplete.message, /incomplete|pos2/i);
    assert.equal(harness.fills.length, 0);
  }

  {
    const harness = await preparedHarness();
    // Extend the selection well beyond the 512-block test edit limit.
    const oversized = createHarness({
      raycast(_playerId, _maxDistance) {
        if (oversized.raycasts.length === 1) {
          return { ok: true, blockId: "minecraft:dirt", location: { x: 0, y: 0, z: 0 } };
        }
        return { ok: true, blockId: "minecraft:dirt", location: { x: 8, y: 8, z: 8 } };
      },
    });
    await oversized.controller.handleAction("player-1", "set_pos1");
    await oversized.controller.handleAction("player-1", "set_pos2");
    oversized.setShowMenuResponses([{ canceled: false, selection: 2 }]);
    const tooLarge = await oversized.controller.openMenu("player-1");
    assert.equal(tooLarge.ok, false);
    assert.equal(tooLarge.code, "edit_limit_exceeded");
    assert.match(tooLarge.message, /512|limit/i);
    assert.equal(oversized.fills.length, 0);
    assert.equal(harness.fills.length, 0);
  }
});

test("controller reports scheduled Undo/Redo jobs without claiming completion", async () => {
  const harness = createHarness({
    undo() {
      return {
        ok: true,
        status: "started",
        direction: "undo",
        entry: { id: "prismsculpt:ps_tx_1", label: "First fill" },
      };
    },
    redo() {
      return {
        ok: true,
        status: "started",
        direction: "redo",
        entry: { id: "prismsculpt:ps_tx_1", label: "First fill" },
      };
    },
  });
  const undo = await harness.controller.handleAction("player-1", "undo");
  assert.equal(undo.ok, true);
  assert.equal(undo.action, "undo");
  assert.equal(undo.status, "started");
  assert.match(undo.message, /Undo scheduled.*First fill/i);
  assert.doesNotMatch(undo.message, /Undid/i);
  assert.equal(harness.messages.at(-1).message, undo.message);

  const redo = await harness.controller.handleAction("player-1", "redo");
  assert.equal(redo.ok, true);
  assert.equal(redo.action, "redo");
  assert.equal(redo.status, "started");
  assert.match(redo.message, /Redo scheduled.*First fill/i);
  assert.doesNotMatch(redo.message, /Redid/i);
});

test("controller revalidates player context after the menu resolves and rejects stale actions", async () => {
  {
    const harness = createHarness({
      showMenu() {
        harness.setContext(creativeContext({ gameMode: "survival", isCreative: false }));
        return { canceled: false, selection: 2 };
      },
    });
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.code, "permission_denied");
    assert.match(result.message, /creative/i);
    assert.equal(harness.fills.length, 0);
  }

  {
    const harness = createHarness({
      showMenu() {
        harness.setContext(creativeContext({ dimensionId: NETHER }));
        return { canceled: false, selection: 2 };
      },
    });
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.code, "player_context_changed");
    assert.match(result.message, /dimension changed|reopen/i);
    assert.equal(harness.fills.length, 0);
    assert.ok(harness.messages.some((entry) => /selection cleared/i.test(entry.message)));
  }

  {
    let contextCalls = 0;
    const harness = createHarness({
      getPlayerContext() {
        contextCalls += 1;
        return contextCalls === 1 ? creativeContext() : undefined;
      },
      showMenuResponses: [{ canceled: false, selection: 2 }],
    });
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.action, "fill_selection");
    assert.equal(result.code, "player_unavailable");
    assert.equal(harness.fills.length, 0);
  }

  {
    const harness = createHarness({
      getPlayerContext: () => creativeContext({ id: "different-player" }),
      showMenuResponses: [{ canceled: false, selection: 2 }],
    });
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_player_context");
    assert.match(result.message, /player-1/);
    assert.equal(harness.forms.length, 0);
    assert.equal(harness.fills.length, 0);
  }
});

test("controller Undo/Redo invoke the engine and surface failures, and discovery status reports counts and errors without blocking", async () => {
  {
    const harness = createHarness();
    const undo = await harness.controller.handleAction("player-1", "undo");
    assert.equal(undo.ok, true);
    assert.equal(undo.action, "undo");
    assert.equal(undo.status, "completed");
    assert.match(undo.message, /Undid.*First fill/i);
    assert.deepEqual(harness.undos, [{ gameMode: "creative", dimensionId: OVERWORLD }]);
    assert.deepEqual(undo.engineResult.entry.id, "prismsculpt:ps_tx_1");

    const redo = await harness.controller.handleAction("player-1", "redo");
    assert.equal(redo.ok, true);
    assert.equal(redo.action, "redo");
    assert.equal(redo.status, "completed");
    assert.match(redo.message, /Redid.*First fill/i);
    assert.deepEqual(harness.redos, [{ gameMode: "creative", dimensionId: OVERWORLD }]);
  }

  for (const direction of ["undo", "redo"]) {
    const harness = createHarness({
      [direction]: () => ({
        ok: false,
        code: direction === "undo" ? "nothing_to_undo" : "chunks_unloaded",
        message: direction === "undo" ? "There is no edit to undo" : "Chunk is unloaded",
      }),
    });
    const result = await harness.controller.handleAction("player-1", direction);
    assert.equal(result.ok, false);
    assert.equal(result.action, direction);
    assert.equal(result.code, direction === "undo" ? "nothing_to_undo" : "chunks_unloaded");
    assert.match(harness.messages.at(-1).message, new RegExp(result.code === "chunks_unloaded" ? "unloaded" : "no edit", "i"));
  }

  {
    const harness = createHarness({
      showMenuResponses: [{ canceled: false, selection: 5 }],
    });
    const result = await harness.controller.openMenu("player-1");
    assert.equal(result.ok, true);
    assert.equal(result.action, "discovery_status");
    assert.equal(result.status, "completed");
    assert.match(result.message, /Discovery:/);
    assert.match(result.message, /12\/12/);
    assert.match(result.message, /added 10/i);
    assert.match(result.message, /errors 1/i);
    assert.match(result.message, /enumeration_failed/);
    assert.match(result.message, /Some descriptors were malformed/);
    assert.match(result.message, /color_unverified/);
    assert.equal(result.discoveryStatus.registryTotal, 11);
    assert.equal(harness.fills.length, 0);
    assert.equal(harness.undos.length, 0);
  }

  {
    const harness = createHarness({
      getDiscoveryStatus: () => {
        throw new Error("Discovery status unavailable");
      },
      showMenuResponses: [{ canceled: false, selection: 5 }, { canceled: true }],
    });
    // Opening the menu still works even when discovery status lookup fails.
    const statusResult = await harness.controller.openMenu("player-1");
    assert.equal(statusResult.ok, false);
    assert.equal(statusResult.action, "discovery_status");
    assert.equal(statusResult.code, "discovery_status_unavailable");
    assert.match(statusResult.message, /Discovery status unavailable/i);
    assert.equal(harness.forms.length, 1);
    assert.match(harness.forms[0].menu.body, /Discovery status unavailable/i);

    const closed = await harness.controller.openMenu("player-1");
    assert.equal(closed.ok, true);
    assert.equal(closed.status, "closed");
    assert.equal(harness.forms.length, 2);
  }
});

test("controller validates ports, rejects invalid actions, and isolates message-port failures", async () => {
  assert.throws(() => new PrismSculptController(null), /ports|object/i);
  assert.throws(
    () =>
      new PrismSculptController({
        getPlayerContext() {},
      }),
    /getPlayerContext|raycast|showMenu|sendMessage/i,
  );

  const harness = createHarness({
    sendMessage() {
      throw new Error("Player disconnected");
    },
  });
  const invalidAction = await harness.controller.handleAction("player-1", "open_colour_palette");
  assert.equal(invalidAction.ok, false);
  assert.equal(invalidAction.code, "invalid_menu_action");

  const invalidPlayer = await harness.controller.openMenu("");
  assert.equal(invalidPlayer.ok, false);
  assert.equal(invalidPlayer.code, "invalid_player");

  const close = await harness.controller.handleAction("player-1", "close");
  assert.equal(close.ok, true);
  assert.equal(close.status, "closed");

  // Message failures are swallowed; the action result still succeeds.
  const undo = await harness.controller.handleAction("player-1", "undo");
  assert.equal(undo.ok, true);
  assert.equal(undo.action, "undo");

  let resolveShow;
  const pendingHarness = createHarness({
    showMenu: () =>
      new Promise((resolve) => {
        resolveShow = resolve;
      }),
  });
  const pending = pendingHarness.controller.openMenu("player-1");
  await Promise.resolve();
  await Promise.resolve();
  resolveShow({ canceled: true });
  const done = await pending;
  assert.equal(done.ok, true);
  assert.equal(done.status, "closed");

  const missingShow = createHarness({
    showMenu: () => undefined,
  });
  const treatedAsClosed = await missingShow.controller.openMenu("player-1");
  assert.equal(treatedAsClosed.ok, true);
  assert.equal(treatedAsClosed.status, "closed");
});

test("catalogue action searches by identifier, applies filters, and marks verified/unverified entries", async () => {
  const filters = [];
  let modalResponse = { canceled: false, values: ["stone", "all", "all", 10] };
  const harness = createHarness({
    showModal: () => modalResponse,
    getCatalogue(filter) {
      filters.push(filter);
      return [
        {
          id: "minecraft:stone",
          colorStatus: "color_verified",
          metadataVerified: true,
          category: "full_solid",
          available: true,
        },
        {
          id: "custom:new_block",
          colorStatus: "color_unverified",
          metadataVerified: false,
          category: "unknown",
          available: true,
        },
      ];
    },
  });

  const result = await harness.controller.handleAction("player-1", "block_catalogue");
  assert.equal(result.ok, true);
  assert.equal(result.action, "block_catalogue");
  assert.equal(result.status, "completed");
  assert.deepEqual(filters, [{ includeUnavailable: true, limit: 10, search: "stone" }]);
  assert.equal(result.catalogue.length, 2);
  assert.match(result.message, /minecraft:stone \[color_verified/);
  assert.match(result.message, /custom:new_block \[color_unverified/);
  assert.match(result.message, /metadata_unknown/);

  modalResponse = { canceled: true, values: [] };
  const closed = await harness.controller.handleAction("player-1", "block_catalogue");
  assert.equal(closed.ok, true);
  assert.equal(closed.status, "closed");

  modalResponse = { canceled: false, values: ["", "all", "all", 5] };
  const unavailable = createHarness({
    showModal: () => modalResponse,
  });
  const missing = await unavailable.controller.handleAction("player-1", "block_catalogue");
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "catalogue_unavailable");
});

test("colour tools generate bounded per-position fill plans for gradient, HSV, dithering, AO, similar, and Shape Lock", async () => {
  const candidates = [
    candidate("minecraft:a", [0.2, 0, 0], 0.1),
    candidate("minecraft:b", [0.5, 0, 0], 0.15),
    candidate("minecraft:c", [0.8, 0, 0], 0.2),
  ];
  const modals = [
    { canceled: false, values: ["Gradient", "minecraft:a", "minecraft:c", 3, 0, 1, 0, 1, 0.35, "linear", true] },
    { canceled: false, values: ["HSV shift", "minecraft:a", "minecraft:a", 5, 120, 1, 0, 1, 0.35, "linear", true] },
    { canceled: false, values: ["Dithered gradient", "minecraft:a", "minecraft:c", 5, 0, 1, 0, 1, 0.5, "3d", true] },
    { canceled: false, values: ["AO shading", "minecraft:a", "minecraft:b", 5, 0, 1, 0, 1, 0.35, "linear", true] },
    { canceled: false, values: ["Similar blocks", "minecraft:a", "minecraft:b", 2, 0, 1, 0, 1, 0.35, "linear", true] },
    { canceled: false, values: ["Shape Lock", "minecraft:a", "minecraft:b", 2, 0, 1, 0, 1, 0.35, "linear", true] },
  ];
  let raycastCalls = 0;
  const harness = createHarness({
    raycast() {
      raycastCalls += 1;
      return raycastCalls === 1
        ? { ok: true, blockId: "minecraft:a", location: { x: 0, y: 0, z: 0 } }
        : { ok: true, blockId: "minecraft:c", location: { x: 1, y: 0, z: 0 } };
    },
    showModal: () => modals.shift(),
    getColorCandidates: () => candidates,
    sampleNeighbors: () => [
      { status: "air" },
      { status: "air" },
      { status: "air" },
      { status: "air" },
      { status: "air" },
      { status: "air" },
    ],
    shapeLockReport: () => ({
      ok: true,
      message: "Shape Lock stairs: minecraft:c",
      familyKey: "stairs",
      stateKeys: ["facing", "half"],
    }),
  });
  await harness.controller.handleAction("player-1", "set_pos1");
  await harness.controller.handleAction("player-1", "set_pos2");

  const gradient = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(gradient.ok, true);
  assert.equal(gradient.status, "started");
  assert.deepEqual(gradient.palette, ["minecraft:a", "minecraft:b", "minecraft:c"]);
  assert.equal(harness.fills.length, 1);
  assert.equal(harness.fills[0].blockId, "minecraft:a");
  assert.deepEqual(Object.keys(harness.fills[0].blockMap).sort(), ["0,0,0", "1,0,0"]);
  assert.equal(harness.fills[0].blockMap["0,0,0"], "minecraft:a");
  assert.equal(harness.fills[0].blockMap["1,0,0"], "minecraft:c");
  assert.equal(harness.fills[0].limits.maxBlocks, 4096);

  const hsv = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(hsv.ok, true);
  assert.equal(harness.fills.length, 2);
  assert.equal(
    new Set(Object.values(harness.fills[1].blockMap)).size,
    1,
    "HSV remap fills one selected candidate uniformly",
  );

  const dithered = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(dithered.ok, true);
  assert.equal(harness.fills.length, 3);
  assert.equal(Object.keys(harness.fills[2].blockMap).length, 2);

  const ao = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(ao.ok, true, ao.message);
  assert.equal(harness.fills.length, 4);
  assert.equal(Object.keys(harness.fills[3].blockMap).length, 2);

  const similar = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(similar.ok, true);
  assert.match(similar.message, /Similar to minecraft:a/);
  assert.equal(harness.fills.length, 4, "report-only tools never start a fill");

  const shape = await harness.controller.handleAction("player-1", "color_tools");
  assert.equal(shape.ok, true);
  assert.match(shape.message, /Shape Lock stairs/);
  assert.equal(harness.fills.length, 4);

  // Empty verified candidate pool refuses colour tools instead of inventing colour.
  const empty = createHarness({
    showModal: () => ({ canceled: false, values: [] }),
    getColorCandidates: () => [],
  });
  const refused = await empty.controller.handleAction("player-1", "color_tools");
  assert.equal(refused.ok, false);
  assert.equal(refused.code, "no_color_candidates");
  assert.match(refused.message, /verified colour candidates/i);
});

test("colour tools revalidate player context after the nested modal resolves", async () => {
  const candidates = [candidate("minecraft:a", [0.2, 0, 0], 0.1), candidate("minecraft:b", [0.8, 0, 0], 0.2)];
  const values = ["Gradient", "minecraft:a", "minecraft:b", 3, 0, 1, 0, 1, 0.35, "linear", true];

  async function pendingHarness() {
    let resolveModal;
    let raycasts = 0;
    const harness = createHarness({
      raycast() {
        raycasts += 1;
        return raycasts === 1
          ? { ok: true, blockId: "minecraft:a", location: { x: 0, y: 0, z: 0 } }
          : { ok: true, blockId: "minecraft:b", location: { x: 1, y: 0, z: 0 } };
      },
      getColorCandidates: () => candidates,
      showModal: () =>
        new Promise((resolve) => {
          resolveModal = resolve;
        }),
    });
    await harness.controller.handleAction("player-1", "set_pos1");
    await harness.controller.handleAction("player-1", "set_pos2");
    const pending = harness.controller.handleAction("player-1", "color_tools");
    assert.equal(typeof resolveModal, "function");
    return { harness, pending, resolveModal: (value) => resolveModal(value) };
  }

  {
    const { harness, pending, resolveModal } = await pendingHarness();
    harness.setContext(creativeContext({ dimensionId: NETHER }));
    resolveModal({ canceled: false, values });
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.code, "player_context_changed");
    assert.match(result.message, /dimension changed/i);
  }

  {
    const { harness, pending, resolveModal } = await pendingHarness();
    harness.setContext(creativeContext({ gameMode: "survival", isCreative: false }));
    resolveModal({ canceled: false, values });
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.code, "permission_denied");
    assert.match(result.message, /creative/i);
    assert.equal(harness.fills.length, 0);
  }
});
