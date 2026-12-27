import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAIN_PATH = path.join(REPO_ROOT, "src", "main.ts");
const ADAPTER_PATH = path.join(REPO_ROOT, "src", "adapter", "bedrockApi.ts");

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const mainSource = stripComments(readFileSync(MAIN_PATH, "utf8"));
const adapterSource = stripComments(readFileSync(ADAPTER_PATH, "utf8"));

test("main wires runtime initialization, library, engine, controller, and deferred discovery", () => {
  assert.match(mainSource, /import\s*\{[\s\S]*?\binitializeRuntime\b[\s\S]*?\}\s*from\s*["']\.\/adapter\/bedrockApi\.js["']/);
  assert.match(mainSource, /import\s*\{[\s\S]*?\bcreateBlockDiscoveryProvider\b[\s\S]*?\}\s*from\s*["']\.\/adapter\/bedrockApi\.js["']/);
  assert.match(mainSource, /from\s*["']\.\/blocks\/library\.js["']/);
  assert.match(mainSource, /from\s*["']\.\/core\/engine\.js["']/);
  assert.match(mainSource, /from\s*["']\.\/ui\/controllers\.js["']/);
  assert.match(mainSource, /from\s*["']\.\/ui\/menus\.js["']/);

  assert.match(mainSource, /initializeRuntime\s*\(\s*\)/);
  assert.match(mainSource, /new\s+BlockLibrary\s*\(\s*\{[\s\S]*?provider\s*:\s*createBlockDiscoveryProvider\s*\(\s*\)/);
  assert.match(mainSource, /new\s+TransactionEngine\s*\(/);
  assert.match(mainSource, /new\s+PrismSculptController\s*\(/);

  // Discovery is scheduled after the startup tick through the bounded job
  // runner; enumeration is never triggered synchronously at module load.
  assert.match(mainSource, /scheduleRuntimeTask\s*\(\s*\(\)\s*=>\s*\{/);
  assert.match(mainSource, /submitGeneratorJob\s*\(\s*createDiscoveryJobGenerator\s*\(\s*library\s*\)\s*\)/);
  assert.doesNotMatch(mainSource, /discoverBlockDescriptors\s*\(/);
  assert.doesNotMatch(mainSource, /runToCompletion\s*\(/);
  assert.doesNotMatch(mainSource, /\.enumerate\s*\(/);

  const startDiscoveryIndex = mainSource.indexOf("library.startDiscovery()");
  const discoveryGeneratorIndex = mainSource.indexOf("function* createDiscoveryJobGenerator");
  assert.ok(discoveryGeneratorIndex >= 0, "createDiscoveryJobGenerator must exist");
  assert.ok(
    startDiscoveryIndex > discoveryGeneratorIndex,
    "startDiscovery() must be called inside the background generator, not at module load",
  );

  assert.match(mainSource, /function\s+scheduleDiscovery\s*\(/);
  assert.ok(mainSource.includes("scheduleDiscovery(library)"));

  // Only the bootstrap call runs at module top level (unindented lines).
  const topLevelCalls = mainSource
    .split("\n")
    .filter((line) => /^[A-Za-z_$][\w$]*\(\);$/.test(line));
  assert.deepEqual(topLevelCalls, ["bootstrapPrismSculptRuntime();"]);
});

test("main provides adapter-backed engine and controller ports plus the stick trigger", () => {
  const enginePortTokens = [
    "getHeightRange",
    "getDimensionInfo",
    "checkChunks",
    "checkChunksLoaded",
    "isBlockAvailable",
    "lookupBlockDescriptor",
    "setBlock",
    "setBlockType",
    "saveStructure",
    "saveMemoryStructure",
    "placeStructure",
    "placeMemoryStructure",
    "deleteStructure",
    "deleteMemoryStructure",
  ];
  for (const token of enginePortTokens) {
    assert.ok(mainSource.includes(token), `main.ts must wire engine port token ${token}`);
  }

  const controllerPortTokens = [
    "getPlayerContext",
    "raycast",
    "raycastForSelection",
    "showMenu",
    "showActionMenu",
    "toMenuFormSpec",
    "sendMessage",
    "sendActionBar",
    "startFill",
    "engine.startFill",
    "scheduleHistoryAction",
    "engine.previewHistory",
    "engine.createHistoryJobGenerator",
    "getDiscoveryStatus",
    "library.getDiscoveryStatus",
  ];
  for (const token of controllerPortTokens) {
    assert.ok(mainSource.includes(token), `main.ts must wire controller port token ${token}`);
  }

  assert.match(mainSource, /subscribePrismSculptMenuTrigger\s*\(\s*\([^)]*\)\s*=>\s*\{/);
  assert.match(mainSource, /controller\.openMenu\s*\(/);
  assert.match(mainSource, /toMenuFormSpec\s*\(\s*menu\s*\)/);

  // Undo/redo must go through scheduled generator jobs, not direct engine calls.
  assert.doesNotMatch(mainSource, /engine\.undo\s*\(/);
  assert.doesNotMatch(mainSource, /engine\.redo\s*\(/);
  assert.match(mainSource, /undo\s*:\s*\(request[^)]*\)\s*=>\s*scheduleHistoryAction\s*\(\s*engine\s*,\s*"undo"/);
  assert.match(mainSource, /redo\s*:\s*\(request[^)]*\)\s*=>\s*scheduleHistoryAction\s*\(\s*engine\s*,\s*"redo"/);
  assert.match(mainSource, /submitGeneratorJob\s*\(\s*driveHistoryJob\s*\(/);
});

test("main drives fill generator jobs in bounded ticks and reports outcomes safely", () => {
  assert.match(mainSource, /engine\.createFillJobGenerator\s*\(\s*\)/);
  assert.match(mainSource, /submitGeneratorJob\s*\(/);
  assert.doesNotMatch(mainSource, /engine\.runTick\s*\(/);
  assert.match(mainSource, /engine\.hasActiveFill\s*\(/);
  assert.match(mainSource, /engine\.cancelActiveFill\s*\(/);
  assert.match(mainSource, /logRuntimeMessage\s*\(/);
  assert.match(mainSource, /logDiscoverySummary\s*\(/);
  assert.doesNotMatch(mainSource, /while\s*\(\s*true\s*\)/);
  assert.doesNotMatch(mainSource, /\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b|\bhttps?:\/\//);
});

test("adapter exposes safe logging and next-tick scheduling wrappers", () => {
  assert.match(adapterSource, /export function scheduleRuntimeTask\s*\(/);
  const scheduleStart = adapterSource.indexOf("export function scheduleRuntimeTask");
  const scheduleEnd = adapterSource.indexOf("\nexport ", scheduleStart + 1);
  const scheduleBody = adapterSource.slice(scheduleStart, scheduleEnd === -1 ? undefined : scheduleEnd);
  assert.match(scheduleBody, /system\.run\s*\(/);

  assert.match(adapterSource, /export function logRuntimeMessage\s*\(/);
  const logStart = adapterSource.indexOf("export function logRuntimeMessage");
  const logEnd = adapterSource.indexOf("\nexport ", logStart + 1);
  const logBody = adapterSource.slice(logStart, logEnd === -1 ? undefined : logEnd);
  assert.match(logBody, /writeScriptLog\s*\(/);
});
