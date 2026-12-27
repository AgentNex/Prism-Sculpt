import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_MAX_HISTORY_ENTRIES,
  TransactionHistory,
  snapshotIdentifiers,
} from "../../build/test/core/undo.js";

function makeEntry(history, index = 1, overrides = {}) {
  const ids = history.reserveIdentifiers();
  return {
    id: ids.transactionId,
    label: `Edit ${index}`,
    dimensionId: "minecraft:overworld",
    bounds: {
      min: { x: index, y: 64, z: index },
      max: { x: index + 1, y: 65, z: index + 1 },
    },
    beforeStructureId: ids.beforeStructureId,
    afterStructureId: ids.afterStructureId,
    partial: false,
    ...overrides,
  };
}

test("snapshot identifiers are deterministic, canonical, and validate their sequence", () => {
  assert.equal(DEFAULT_MAX_HISTORY_ENTRIES, 32);

  const first = snapshotIdentifiers(1);
  assert.deepEqual(first, {
    sequence: 1,
    transactionId: "prismsculpt:ps_tx_1",
    beforeStructureId: "prismsculpt:ps_tx_1_before",
    afterStructureId: "prismsculpt:ps_tx_1_after",
  });
  assert.equal(Object.isFrozen(first), true);

  const fortyTwo = snapshotIdentifiers(42);
  assert.equal(fortyTwo.transactionId, "prismsculpt:ps_tx_42");
  assert.equal(fortyTwo.beforeStructureId, "prismsculpt:ps_tx_42_before");
  assert.equal(fortyTwo.afterStructureId, "prismsculpt:ps_tx_42_after");
  assert.match(fortyTwo.transactionId, /^[a-z0-9_.-]+:[a-z0-9_.-]+$/);
  assert.match(fortyTwo.beforeStructureId, /^[a-z0-9_.-]+:[a-z0-9_.-]+$/);
  assert.match(fortyTwo.afterStructureId, /^[a-z0-9_.-]+:[a-z0-9_.-]+$/);

  for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1", null]) {
    assert.throws(() => snapshotIdentifiers(invalid), /sequence|positive|integer/i);
  }

  const history = new TransactionHistory();
  const firstReserved = history.reserveIdentifiers();
  const secondReserved = history.reserveIdentifiers();
  assert.equal(firstReserved.transactionId, "prismsculpt:ps_tx_1");
  assert.equal(secondReserved.transactionId, "prismsculpt:ps_tx_2");
  assert.equal(Object.isFrozen(firstReserved), true);
  assert.equal(Object.isFrozen(secondReserved), true);
});

test("history records normalized entries and moves undo/redo pointers only on commit", () => {
  const history = new TransactionHistory();
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  assert.equal(history.peekUndo(), undefined);
  assert.equal(history.peekRedo(), undefined);
  assert.equal(history.commitUndo(), undefined);
  assert.equal(history.commitRedo(), undefined);

  const input = makeEntry(history, 1, {
    bounds: { min: { x: 5, y: 10, z: 3 }, max: { x: -1, y: 4, z: 2 } },
    partial: undefined,
  });
  const recorded = history.record(input);
  assert.equal(Object.isFrozen(recorded), true);
  assert.equal(Object.isFrozen(recorded.entry), true);
  assert.equal(Object.isFrozen(recorded.entry.bounds), true);
  assert.equal(recorded.entry.id, "prismsculpt:ps_tx_1");
  assert.equal(recorded.entry.label, "Edit 1");
  assert.equal(recorded.entry.dimensionId, "minecraft:overworld");
  assert.deepEqual(recorded.entry.bounds, {
    min: { x: -1, y: 4, z: 2 },
    max: { x: 5, y: 10, z: 3 },
  });
  assert.equal(recorded.entry.beforeStructureId, "prismsculpt:ps_tx_1_before");
  assert.equal(recorded.entry.afterStructureId, "prismsculpt:ps_tx_1_after");
  assert.equal(recorded.entry.partial, false);
  assert.deepEqual(input.bounds, {
    min: { x: 5, y: 10, z: 3 },
    max: { x: -1, y: 4, z: 2 },
  });
  assert.deepEqual(recorded.removedEntries, []);
  assert.deepEqual(recorded.snapshotIdsToDelete, []);
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), false);
  assert.deepEqual(history.peekUndo(), recorded.entry);
  assert.deepEqual(history.peekRedo(), undefined);

  // Peeking does not move the pointer; only a successful commit does.
  assert.deepEqual(history.peekUndo(), recorded.entry);
  assert.equal(history.canUndo(), true);
  assert.deepEqual(history.commitUndo(), recorded.entry);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), true);
  assert.deepEqual(history.peekRedo(), recorded.entry);
  assert.equal(Object.isFrozen(history.peekRedo()), true);
  assert.equal(history.commitUndo(), undefined);
  assert.equal(history.canRedo(), true);
  assert.deepEqual(history.commitRedo(), recorded.entry);
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), false);
  assert.equal(history.commitRedo(), undefined);

  const entries = history.getEntries();
  assert.equal(Object.isFrozen(entries), true);
  assert.equal(entries.length, 1);
  assert.equal(Object.isFrozen(entries[0]), true);
  const state = history.getState();
  assert.equal(Object.isFrozen(state), true);
  assert.deepEqual(state, {
    cursor: 1,
    size: 1,
    canUndo: true,
    canRedo: false,
    entries,
  });
});

test("undo/redo supports repeated steps across entries and a failed restore leaves pointer unchanged", () => {
  const history = new TransactionHistory();
  const first = history.record(makeEntry(history, 1)).entry;
  const second = history.record(makeEntry(history, 2)).entry;
  const third = history.record(makeEntry(history, 3)).entry;
  assert.equal(history.getState().cursor, 3);

  // Undo twice.
  assert.deepEqual(history.peekUndo(), third);
  assert.deepEqual(history.commitUndo(), third);
  assert.deepEqual(history.peekUndo(), second);
  assert.deepEqual(history.commitUndo(), second);
  assert.deepEqual(history.peekUndo(), first);
  assert.deepEqual(history.peekRedo(), second);
  assert.equal(history.canUndo(), true);
  assert.equal(history.canRedo(), true);

  // Simulated failed restore: peek only, no commit.
  const attempted = history.peekUndo();
  assert.equal(attempted.id, first.id);
  assert.equal(history.getState().cursor, 1);
  assert.deepEqual(history.peekUndo(), first);

  // Retry succeeds and commits.
  assert.deepEqual(history.commitUndo(), first);
  assert.equal(history.canUndo(), false);
  assert.deepEqual(history.peekRedo(), first);

  // Redo all the way forward, again peeking without commit simulates failure.
  assert.deepEqual(history.peekRedo(), first);
  assert.equal(history.getState().cursor, 0);
  assert.deepEqual(history.commitRedo(), first);
  assert.deepEqual(history.peekRedo(), second);
  assert.equal(history.getState().cursor, 1);
  assert.deepEqual(history.commitRedo(), second);
  assert.deepEqual(history.commitRedo(), third);
  assert.equal(history.canRedo(), false);
  assert.deepEqual(history.getEntries().map((entry) => entry.id), [
    "prismsculpt:ps_tx_1",
    "prismsculpt:ps_tx_2",
    "prismsculpt:ps_tx_3",
  ]);
});

test("recording a new edit after undo truncates the redo branch and returns its snapshot IDs", () => {
  const history = new TransactionHistory();
  const first = history.record(makeEntry(history, 1)).entry;
  const second = history.record(makeEntry(history, 2)).entry;
  const third = history.record(makeEntry(history, 3)).entry;
  assert.deepEqual(history.commitUndo(), third);
  assert.deepEqual(history.commitUndo(), second);
  assert.equal(history.canRedo(), true);

  const branchIds = history.reserveIdentifiers();
  const replacement = history.record({
    id: branchIds.transactionId,
    label: "Replacement",
    dimensionId: "minecraft:overworld",
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
    beforeStructureId: branchIds.beforeStructureId,
    afterStructureId: branchIds.afterStructureId,
    partial: false,
  });
  assert.deepEqual(replacement.removedEntries.map((entry) => entry.id), [second.id, third.id]);
  assert.deepEqual(replacement.snapshotIdsToDelete, [
    "prismsculpt:ps_tx_2_before",
    "prismsculpt:ps_tx_2_after",
    "prismsculpt:ps_tx_3_before",
    "prismsculpt:ps_tx_3_after",
  ]);
  assert.equal(Object.isFrozen(replacement.removedEntries), true);
  assert.equal(Object.isFrozen(replacement.snapshotIdsToDelete), true);
  assert.deepEqual(history.getEntries().map((entry) => entry.id), [first.id, "prismsculpt:ps_tx_4"]);
  assert.equal(history.canRedo(), false);
  assert.equal(history.canUndo(), true);
  assert.deepEqual(history.peekUndo().id, "prismsculpt:ps_tx_4");
  assert.deepEqual(history.peekUndo().label, "Replacement");

  const cleared = history.clearHistory();
  assert.deepEqual(cleared, [
    "prismsculpt:ps_tx_1_before",
    "prismsculpt:ps_tx_1_after",
    "prismsculpt:ps_tx_4_before",
    "prismsculpt:ps_tx_4_after",
  ]);
  assert.equal(Object.isFrozen(cleared), true);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
  assert.deepEqual(history.getEntries(), []);
  assert.deepEqual(history.clearHistory(), []);
  assert.equal(history.reserveIdentifiers().transactionId, "prismsculpt:ps_tx_5");
});

test("history is bounded, evicts oldest entries, and returns evicted snapshot IDs", () => {
  const history = new TransactionHistory({ maxEntries: 2 });
  const first = history.record(makeEntry(history, 1)).entry;
  const second = history.record(makeEntry(history, 2)).entry;
  const thirdInput = makeEntry(history, 3);
  const thirdRecord = history.record(thirdInput);

  assert.equal(thirdRecord.entry.id, thirdInput.id);
  assert.deepEqual(thirdRecord.removedEntries.map((entry) => entry.id), [first.id]);
  assert.deepEqual(thirdRecord.snapshotIdsToDelete, [
    first.beforeStructureId,
    first.afterStructureId,
  ]);
  assert.deepEqual(history.getEntries().map((entry) => entry.id), [second.id, thirdInput.id]);
  assert.equal(history.getState().cursor, 2);

  // Eviction while recording after undo also drops both redo entries and old entries correctly.
  assert.deepEqual(history.commitUndo(), thirdRecord.entry);
  assert.deepEqual(history.commitUndo(), second);
  const fourthIds = history.reserveIdentifiers();
  const fourth = history.record({
    id: fourthIds.transactionId,
    label: "Fourth",
    dimensionId: "minecraft:overworld",
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    beforeStructureId: fourthIds.beforeStructureId,
    afterStructureId: fourthIds.afterStructureId,
    partial: true,
  });
  assert.deepEqual(fourth.removedEntries.map((entry) => entry.id), [second.id, thirdInput.id]);
  assert.equal(fourth.entry.partial, true);
  assert.deepEqual(history.getEntries().map((entry) => entry.id), [fourthIds.transactionId]);

  // Default max bound is 32 entries.
  const defaultHistory = new TransactionHistory();
  for (let index = 1; index <= 32; index += 1) {
    const recorded = defaultHistory.record(makeEntry(defaultHistory, index));
    assert.deepEqual(recorded.snapshotIdsToDelete, []);
  }
  assert.equal(defaultHistory.getEntries().length, 32);
  const overflow = defaultHistory.record(makeEntry(defaultHistory, 33));
  assert.equal(defaultHistory.getEntries().length, 32);
  assert.deepEqual(overflow.removedEntries.map((entry) => entry.id), ["prismsculpt:ps_tx_1"]);
});

test("history validates options and recorded entries without mutating state", () => {
  for (const invalidOptions of [null, "options", 5]) {
    assert.throws(() => new TransactionHistory(invalidOptions), TypeError);
  }
  for (const invalidMax of [0, -1, 1.5, Number.NaN, "2"]) {
    assert.throws(() => new TransactionHistory({ maxEntries: invalidMax }), (error) => {
      return error instanceof TypeError || error instanceof RangeError;
    });
  }

  const history = new TransactionHistory();
  const valid = makeEntry(history, 1);
  history.record(valid);

  const invalidEntries = [
    null,
    "entry",
    { ...valid, id: history.reserveIdentifiers().transactionId, label: "" },
    { ...valid, id: history.reserveIdentifiers().transactionId, label: "   " },
    { ...valid, id: history.reserveIdentifiers().transactionId, dimensionId: "" },
    { ...valid, id: history.reserveIdentifiers().transactionId, bounds: null },
    { ...valid, id: history.reserveIdentifiers().transactionId, beforeStructureId: "" },
    { ...valid, id: history.reserveIdentifiers().transactionId, afterStructureId: 4 },
    {
      ...valid,
      id: history.reserveIdentifiers().transactionId,
      beforeStructureId: "prismsculpt:same",
      afterStructureId: "prismsculpt:same",
    },
    { ...valid, id: history.reserveIdentifiers().transactionId, partial: "yes" },
  ];
  for (const entry of invalidEntries) {
    assert.throws(() => history.record(entry));
  }

  // Duplicate active ids are rejected.
  const duplicateIds = history.reserveIdentifiers();
  assert.throws(
    () =>
      history.record({
        ...valid,
        id: valid.id,
        beforeStructureId: duplicateIds.beforeStructureId,
        afterStructureId: duplicateIds.afterStructureId,
      }),
    /duplicate|exists/i,
  );
  assert.equal(history.getEntries().length, 1);
  assert.equal(history.getState().cursor, 1);
});
