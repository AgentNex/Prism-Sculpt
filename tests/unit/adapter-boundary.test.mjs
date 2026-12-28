import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC_ROOT = path.join(REPO_ROOT, "src");
const ADAPTER_PATH = path.join(SRC_ROOT, "adapter", "bedrockApi.ts");
const SERVER_DTS = path.join(REPO_ROOT, "node_modules", "@minecraft", "server", "index.d.ts");
const SERVER_UI_DTS = path.join(REPO_ROOT, "node_modules", "@minecraft", "server-ui", "index.d.ts");
const COMMON_DTS = path.join(REPO_ROOT, "node_modules", "@minecraft", "common", "index.d.ts");

const adapterSource = readFileSync(ADAPTER_PATH, "utf8");
const serverDts = readFileSync(SERVER_DTS, "utf8").replace(/\r\n/g, "\n");
const serverUiDts = readFileSync(SERVER_UI_DTS, "utf8").replace(/\r\n/g, "\n");
const commonDts = readFileSync(COMMON_DTS, "utf8").replace(/\r\n/g, "\n");

function listTypeScriptFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      files.push(...listTypeScriptFiles(full));
    } else if (full.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

test("pinned @minecraft/server declarations expose the Phase 3 verified APIs", () => {
  assert.match(serverDts, /export class BlockTypes\s*\{[\s\S]*?static get\(typeName: string\): BlockType \| undefined;/);
  assert.match(serverDts, /export class BlockTypes\s*\{[\s\S]*?static getAll\(\): BlockType\[\];/);
  assert.match(serverDts, /export class BlockType\s*\{[\s\S]*?readonly id: string;/);
  assert.match(serverDts, /export enum StructureSaveMode\s*\{[\s\S]*?Memory = 'Memory',/);
  assert.match(serverDts, /export class StructureManager\s*\{[\s\S]*?createFromWorld\(/);
  assert.match(serverDts, /export class StructureManager\s*\{[\s\S]*?place\(/);
  assert.match(serverDts, /export class StructureManager\s*\{[\s\S]*?delete\(structure: string \| Structure\): boolean;/);
  assert.match(serverDts, /export class StructureManager\s*\{[\s\S]*?get\(identifier: string\): Structure \| undefined;/);
  assert.match(serverDts, /export class Structure\s*\{[\s\S]*?saveAs\(identifier: string, saveMode\?: StructureSaveMode\): Structure;/);
  assert.match(serverDts, /export class System\s*\{[\s\S]*?runJob\(generator: Generator<void, void, void>\): number;/);
  assert.match(serverDts, /export class System\s*\{[\s\S]*?clearJob\(jobId: number\): void;/);
  assert.match(serverDts, /readonly heightRange: minecraftcommon\.NumberRange;/);
  assert.match(serverDts, /getBlockFromRay\(location: Vector3, direction: Vector3, options\?: BlockRaycastOptions\): BlockRaycastHit \| undefined;/);
  assert.match(serverDts, /getGameMode\(\): GameMode;/);
  assert.match(serverDts, /export enum GameMode\s*\{[\s\S]*?Creative = 'Creative',/);
  assert.match(commonDts, /export interface NumberRange\s*\{[\s\S]*?max: number;[\s\S]*?min: number;/);
  assert.match(serverUiDts, /export class ActionFormData\s*\{[\s\S]*?show\(player: minecraftserver\.Player\): Promise<ActionFormResponse>;/);
  assert.match(serverUiDts, /export class ModalFormData\s*\{[\s\S]*?show\(player: minecraftserver\.Player\): Promise<ModalFormResponse>;/);
  assert.match(serverDts, /export class BlockPermutation\s*\{[\s\S]*?getAllStates\(\): Record<string, boolean \| number \| string>;/);
  assert.match(serverDts, /setPermutation\(permutation: BlockPermutation\): void;/);
});

test("pinned BlockType exposes only the identifier (no invented capability metadata)", () => {
  const blockTypeMatch = serverDts.match(/export class BlockType\s*\{([\s\S]*?)\n\}/);
  assert.ok(blockTypeMatch, "BlockType declaration must exist");
  const body = stripComments(blockTypeMatch[1]);
  const members = body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  assert.deepEqual(members, ["private constructor();", "readonly id: string;"]);
  assert.doesNotMatch(serverDts, /\bisOp\b/);
  assert.doesNotMatch(serverDts, /structureMaxSize|maxStructureSize|StructureMaxSize/);
});

test("only the adapter imports Minecraft Script API packages", () => {
  const files = listTypeScriptFiles(SRC_ROOT);
  const offenders = [];
  const minecraftImport = /from\s+["']@minecraft\/[^"']+["']|import\s*\(\s*["']@minecraft\/[^"']+["']/;
  for (const file of files) {
    const source = stripComments(readFileSync(file, "utf8"));
    if (file === ADAPTER_PATH) continue;
    if (minecraftImport.test(source)) {
      offenders.push(path.relative(REPO_ROOT, file));
    }
  }
  assert.deepEqual(offenders, []);
  assert.match(adapterSource, /from\s+["']@minecraft\/server["']/);
  assert.match(adapterSource, /from\s+["']@minecraft\/server-ui["']/);
});

test("source uses stable APIs only, with no forbidden or network patterns", () => {
  const files = listTypeScriptFiles(SRC_ROOT);
  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    const source = stripComments(raw);
    const fail = (message) => assert.fail(`${path.relative(REPO_ROOT, file)}: ${message}`);
    if (/@minecraft\/[^"']*(beta|preview|rc|debug-utilities|experimental)/i.test(source)) {
      fail("forbidden Minecraft API import");
    }
    if (/from\s+["'][^"']*-(beta|preview|rc)["']/i.test(source) || /experimental/i.test(source)) {
      fail("forbidden experimental/preview reference");
    }
    if (/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bhttps?:\/\//.test(source)) {
      fail("runtime network access is forbidden");
    }
    if (/\bany\b/.test(source)) fail("explicit any is forbidden");
    if (/@ts-ignore|@ts-expect-error|@ts-nocheck/.test(source)) fail("TypeScript suppression is forbidden");
    if (/^\s*declare\s+/m.test(source)) fail("fake ambient declarations are forbidden");
  }
});

test("adapter defines Phase 2 boot marker and all required stable wrappers", () => {
  assert.match(adapterSource, /"PrismSculpt: initialized phase=3 preview"/);
  const requiredTokens = [
    "initializeRuntime",
    "createActionForm",
    "createModalForm",
    "discoverBlockDescriptors",
    "lookupBlockDescriptor",
    "createBlockDiscoveryProvider",
    "BlockTypes.getAll()",
    "BlockTypes.get(",
    "getDimensionInfo",
    "heightRange",
    "inspectBlock",
    "getBlock(",
    "isAir",
    "isLiquid",
    "setBlockType",
    "BlockPermutation.resolve",
    "setPermutation",
    "checkChunksLoaded",
    "getPlayerContext",
    "getGameMode()",
    "GameMode.Creative",
    "raycastForSelection",
    "getBlockFromRay",
    "getHeadLocation()",
    "getViewDirection()",
    "submitGeneratorJob",
    "runJob",
    "cancelGeneratorJob",
    "clearJob",
    "saveMemoryStructure",
    "createFromWorld",
    "StructureSaveMode.Memory",
    "placeMemoryStructure",
    "place(",
    "deleteStructure",
    "delete(",
    "hasStructure",
    "Structure",
    "saveAs",
    "showActionMenu",
    "ActionFormData",
    "show(",
    "showModalForm",
    "ModalFormData",
    "formValues",
    "readBlockStates",
    "getAllStates",
    "setBlockWithStates",
    "sampleNeighborBlocks",
    "sendActionBar",
    "onScreenDisplay",
    "setActionBar",
    "subscribePrismSculptMenuTrigger",
    "world.afterEvents.itemUse",
    "world.afterEvents.playerInteractWithBlock",
    "minecraft:stick",
  ];
  const missing = requiredTokens.filter((token) => !adapterSource.includes(token));
  assert.deepEqual(missing, []);
});

test("adapter documents pinned-declaration limitations", () => {
  assert.match(adapterSource, /BlockType[\s\S]{0,300}only[^\n]*id|only[^\n]*id[\s\S]{0,300}BlockType/i);
  assert.match(adapterSource, /isOp|operator/i);
  assert.match(adapterSource, /maximum structure size|structure size limit|size limits/i);
});

test("initializeRuntime only logs the boot marker and does not start discovery", () => {
  const start = adapterSource.indexOf("export function initializeRuntime");
  assert.ok(start >= 0);
  const nextExport = adapterSource.indexOf("\nexport ", start + 1);
  const body = adapterSource.slice(start, nextExport === -1 ? undefined : nextExport);
  assert.match(body, /BOOT_MARKER/);
  assert.doesNotMatch(body, /discoverBlockDescriptors|BlockTypes|createBlockDiscoveryProvider/);
});
