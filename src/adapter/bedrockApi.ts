/**
 * Thin Bedrock adapter boundary: the only authored module that imports the
 * Minecraft Script API packages. Every engine-facing operation is normalized
 * into plain data so pure domain modules never hold raw engine objects.
 *
 * Pinned-declaration contract (@minecraft/server@2.0.0):
 * - BlockTypes.getAll(): BlockType[] and BlockTypes.get(typeName): BlockType |
 *   undefined exist, but BlockType exposes only the identifier `id`.
 * - There is no capability/metadata API on BlockType (no full-cube,
 *   safe-replace, gravity, state-family or colour probes), so descriptors carry
 *   no invented metadata and stay metadata-unverified.
 * - There is no isOp/operator-level player API in the pinned declarations;
 *   destructive operations use the documented GameMode.Creative gate only.
 * - StructureSaveMode.Memory, StructureManager.createFromWorld, place, delete
 *   and get, and Structure.saveAs(identifier, StructureSaveMode.Memory) exist.
 *   The pinned declarations do not state an exact maximum structure size, so
 *   Phase 2 safety caps edits at 4096 blocks (16x16x16) and at most 64 blocks
 *   per axis. Structure.saveAs can re-save a modified structure; snapshots
 *   created with createFromWorld(..., { saveMode: Memory }) are already saved
 *   under their identifier and do not need a second saveAs call.
 */
import {
  BlockPermutation,
  BlockTypes,
  GameMode,
  StructureSaveMode,
  UnloadedChunksError,
  system,
  world,
  type Dimension,
  type ItemUseAfterEvent,
  type Player,
  type PlayerInteractWithBlockAfterEvent,
  type Vector3,
} from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

export const BOOT_MARKER = "PrismSculpt: initialized phase=3 preview";

export interface BlockPosition {
  x: number;
  y: number;
  z: number;
}

export interface BlockBounds {
  min: BlockPosition;
  max: BlockPosition;
}

export interface DiscoveryError {
  blockId?: string;
  code: string;
  message: string;
  recoverable: boolean;
}

export interface DiscoveredBlockDescriptor {
  id: string;
  source: "stable-api";
}

export interface DiscoveryOutcome {
  descriptors: DiscoveredBlockDescriptor[];
  errors: DiscoveryError[];
}

export type BlockLookupResult =
  | { ok: true; descriptor: DiscoveredBlockDescriptor }
  | { ok: false; error: DiscoveryError };

export interface BlockDiscoveryProvider {
  enumerate(): DiscoveryOutcome;
  lookup(id: string): BlockLookupResult;
}

export type DimensionInfoResult =
  | { ok: true; id: string; heightRange: { min: number; max: number } }
  | { ok: false; code: string; message: string };

export type BlockInspectionResult =
  | { status: "block"; typeId: string; isAir: boolean; isLiquid: boolean }
  | { status: "air" }
  | { status: "outside_height" }
  | { status: "unloaded_or_unknown"; message: string };

export type SetBlockResult =
  | { ok: true; blockId: string }
  | { ok: false; code: string; message: string };

export type ChunkLoadStatus = "loaded" | "unloaded" | "unknown";

export type PlayerGameMode = "creative" | "survival" | "adventure" | "spectator" | "unknown";

export interface PlayerContext {
  id: string;
  name: string;
  dimensionId: string;
  gameMode: PlayerGameMode;
  headLocation: BlockPosition;
  viewDirection: BlockPosition;
  isCreative: boolean;
}

export type RaycastSelectionResult =
  | { ok: true; blockId: string; location: BlockPosition; face?: string }
  | { ok: false; code: string; message: string };

export type StructureSaveResult =
  | { ok: true; identifier: string }
  | { ok: false; code: string; message: string };

export type StructureDeleteResult =
  | { ok: true; deleted: boolean }
  | { ok: false; code: string; message: string };

export type StructureExistsResult =
  | { ok: true; exists: boolean }
  | { ok: false; code: string; message: string };

export interface ActionMenuSpec {
  title: string;
  body: string;
  buttons: readonly string[];
}

export type BlockStateValue = string | number | boolean;

export type ModalFormField =
  | { kind: "text"; label: string; placeholder?: string; defaultValue?: string }
  | {
      kind: "slider";
      label: string;
      min: number;
      max: number;
      step?: number;
      defaultValue?: number;
    }
  | { kind: "toggle"; label: string; defaultValue?: boolean }
  | {
      kind: "dropdown";
      label: string;
      options: readonly string[];
      defaultValueIndex?: number;
    }
  | { kind: "divider" }
  | { kind: "header"; text: string }
  | { kind: "label"; text: string };

export interface ModalFormSpec {
  title: string;
  fields: readonly ModalFormField[];
  submitLabel?: string;
}

export type ModalFormValue = string | number | boolean | undefined;

export type ModalFormResult =
  | { canceled: true }
  | { canceled: false; values: readonly ModalFormValue[] };

export interface BlockStatesResult {
  ok: true;
  blockId: string;
  states: Readonly<Record<string, BlockStateValue>>;
}

export type BlockStatesOutcome =
  | BlockStatesResult
  | { ok: false; code: string; message: string };

export interface NeighborInspection {
  dx: number;
  dy: number;
  dz: number;
  inspection: BlockInspectionResult;
}

export interface PrismSculptMenuTrigger {
  playerId: string;
  itemTypeId: string;
}

export type PrismSculptMenuTriggerCallback = (event: PrismSculptMenuTrigger) => void;

let initialized = false;

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  return "unknown error";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value);
}

function isValidPosition(position: BlockPosition): boolean {
  return (
    typeof position === "object" &&
    position !== null &&
    isFiniteInteger(position.x) &&
    isFiniteInteger(position.y) &&
    isFiniteInteger(position.z)
  );
}

function isValidBounds(bounds: BlockBounds): boolean {
  if (typeof bounds !== "object" || bounds === null) {
    return false;
  }
  if (!isValidPosition(bounds.min) || !isValidPosition(bounds.max)) {
    return false;
  }
  return (
    bounds.min.x <= bounds.max.x &&
    bounds.min.y <= bounds.max.y &&
    bounds.min.z <= bounds.max.z
  );
}

function toVector3(position: BlockPosition): Vector3 {
  return { x: position.x, y: position.y, z: position.z };
}

function readVector3(value: unknown): BlockPosition | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const x: unknown = Reflect.get(value, "x");
  const y: unknown = Reflect.get(value, "y");
  const z: unknown = Reflect.get(value, "z");
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) {
    return undefined;
  }
  return { x, y, z };
}

/**
 * The pinned declarations do not include the runtime `console` global and the
 * compiler lib is ES2022 without DOM. Resolve it through runtime validation
 * rather than adding an ambient declaration.
 */
function writeScriptLog(level: "info" | "warn" | "error", message: string): void {
  try {
    const scriptConsole: unknown = Reflect.get(globalThis, "console");
    if (typeof scriptConsole !== "object" || scriptConsole === null) {
      return;
    }
    const logger: unknown = Reflect.get(scriptConsole, level);
    if (typeof logger !== "function") {
      return;
    }
    Reflect.apply(logger, scriptConsole, [message]);
  } catch {
    // Logging must never crash gameplay; there is no secondary sink available.
  }
}

function writeBootLog(message: string): void {
  writeScriptLog("info", message);
}

function getDimensionOrError(
  dimensionId: string,
): { ok: true; dimension: Dimension } | { ok: false; code: string; message: string } {
  if (typeof dimensionId !== "string" || dimensionId.length === 0) {
    return { ok: false, code: "invalid_dimension_id", message: "Dimension id must be a non-empty string" };
  }
  try {
    return { ok: true, dimension: world.getDimension(dimensionId) };
  } catch (error) {
    return {
      ok: false,
      code: "dimension_unavailable",
      message: `Dimension ${dimensionId} is unavailable: ${toErrorMessage(error)}`,
    };
  }
}

function readHeightRange(dimension: Dimension): { min: number; max: number } | undefined {
  try {
    const range: unknown = dimension.heightRange;
    if (typeof range !== "object" || range === null) {
      return undefined;
    }
    const min: unknown = Reflect.get(range, "min");
    const max: unknown = Reflect.get(range, "max");
    if (!isFiniteNumber(min) || !isFiniteNumber(max) || min > max) {
      return undefined;
    }
    return { min, max };
  } catch {
    return undefined;
  }
}

function findPlayer(playerId: string): Player | undefined {
  if (typeof playerId !== "string" || playerId.length === 0) {
    return undefined;
  }
  try {
    const players = world.getAllPlayers();
    for (const player of players) {
      if (player.id === playerId && player.isValid) {
        return player;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function initializeRuntime(): void {
  if (initialized) {
    return;
  }
  initialized = true;
  system.run(() => {
    writeBootLog("[PrismSculpt] " + BOOT_MARKER);
  });
}

export function createActionForm(): ActionFormData {
  return new ActionFormData();
}

export function createModalForm(): ModalFormData {
  return new ModalFormData();
}

/**
 * Shows a validated modal form and returns its control values in field order.
 * Non-control fields (divider/header/label) do not produce form values.
 * Cancellation, a missing player, or a malformed response returns canceled.
 */
export async function showModalForm(
  playerId: string,
  spec: ModalFormSpec,
): Promise<ModalFormResult> {
  if (
    typeof spec !== "object" ||
    spec === null ||
    typeof spec.title !== "string" ||
    !Array.isArray(spec.fields)
  ) {
    return { canceled: true };
  }
  const player = findPlayer(playerId);
  if (player === undefined) {
    return { canceled: true };
  }
  try {
    const form = new ModalFormData();
    form.title(spec.title);
    const controls: number[] = [];
    for (let index = 0; index < spec.fields.length; index += 1) {
      const field = spec.fields[index];
      if (typeof field !== "object" || field === null) {
        return { canceled: true };
      }
      switch (field.kind) {
        case "divider":
          form.divider();
          break;
        case "header":
          if (typeof field.text !== "string") {
            return { canceled: true };
          }
          form.header(field.text);
          break;
        case "label":
          if (typeof field.text !== "string") {
            return { canceled: true };
          }
          form.label(field.text);
          break;
        case "text":
          if (typeof field.label !== "string") {
            return { canceled: true };
          }
          form.textField(
            field.label,
            field.placeholder ?? "",
            ...(field.defaultValue !== undefined
              ? [{ defaultValue: field.defaultValue }]
              : []),
          );
          controls.push(index);
          break;
        case "slider":
          if (
            typeof field.label !== "string" ||
            !isFiniteNumber(field.min) ||
            !isFiniteNumber(field.max) ||
            field.max < field.min
          ) {
            return { canceled: true };
          }
          form.slider(
            field.label,
            field.min,
            field.max,
            {
              ...(field.step !== undefined ? { valueStep: field.step } : {}),
              ...(field.defaultValue !== undefined
                ? { defaultValue: field.defaultValue }
                : {}),
            },
          );
          controls.push(index);
          break;
        case "toggle":
          if (typeof field.label !== "string") {
            return { canceled: true };
          }
          form.toggle(
            field.label,
            field.defaultValue !== undefined
              ? { defaultValue: field.defaultValue }
              : {},
          );
          controls.push(index);
          break;
        case "dropdown":
          if (
            typeof field.label !== "string" ||
            !Array.isArray(field.options) ||
            field.options.length === 0 ||
            !field.options.every((option: string) => typeof option === "string")
          ) {
            return { canceled: true };
          }
          form.dropdown(
            field.label,
            [...field.options],
            field.defaultValueIndex !== undefined
              ? { defaultValueIndex: field.defaultValueIndex }
              : {},
          );
          controls.push(index);
          break;
        default:
          return { canceled: true };
      }
    }
    if (typeof spec.submitLabel === "string" && spec.submitLabel.length > 0) {
      form.submitButton(spec.submitLabel);
    }
    const response = await form.show(player);
    if (typeof response !== "object" || response === null) {
      return { canceled: true };
    }
    if (Reflect.get(response, "canceled") === true) {
      return { canceled: true };
    }
    const rawValues: unknown = Reflect.get(response, "formValues");
    if (!Array.isArray(rawValues)) {
      return { canceled: false, values: Object.freeze(controls.map(() => undefined)) };
    }
    const values: ModalFormValue[] = controls.map((controlIndex) => {
      const raw: unknown = rawValues[controlIndex];
      if (
        typeof raw === "string" ||
        typeof raw === "boolean" ||
        (typeof raw === "number" && Number.isFinite(raw))
      ) {
        return raw;
      }
      return undefined;
    });
    return { canceled: false, values: Object.freeze(values) };
  } catch {
    return { canceled: true };
  }
}

/**
 * Enumerates block identifiers through the verified stable BlockTypes.getAll()
 * API. BlockType exposes only `id`; no metadata or capabilities are inferred.
 */
export function discoverBlockDescriptors(): DiscoveryOutcome {
  let rawEntries: unknown;
  try {
    rawEntries = BlockTypes.getAll();
  } catch (error) {
    return {
      descriptors: [],
      errors: [
        {
          code: "enumeration_failed",
          message: `BlockTypes.getAll failed: ${toErrorMessage(error)}`,
          recoverable: true,
        },
      ],
    };
  }
  if (!Array.isArray(rawEntries)) {
    return {
      descriptors: [],
      errors: [
        {
          code: "enumeration_failed",
          message: "BlockTypes.getAll did not return an array",
          recoverable: true,
        },
      ],
    };
  }
  const descriptors: DiscoveredBlockDescriptor[] = [];
  const errors: DiscoveryError[] = [];
  for (const entry of rawEntries) {
    if (typeof entry !== "object" || entry === null) {
      errors.push({
        code: "malformed_descriptor",
        message: "BlockTypes.getAll returned a non-object entry",
        recoverable: true,
      });
      continue;
    }
    const rawId: unknown = Reflect.get(entry, "id");
    if (typeof rawId !== "string" || rawId.length === 0) {
      errors.push({
        code: "malformed_descriptor",
        message: "BlockTypes.getAll returned an entry without a non-empty string id",
        recoverable: true,
      });
      continue;
    }
    descriptors.push({ id: rawId, source: "stable-api" });
  }
  return { descriptors, errors };
}

export function lookupBlockDescriptor(id: string): BlockLookupResult {
  if (typeof id !== "string" || id.length === 0) {
    return {
      ok: false,
      error: {
        code: "invalid_id",
        message: "Block identifier must be a non-empty string",
        recoverable: true,
      },
    };
  }
  try {
    const blockType = BlockTypes.get(id);
    if (blockType === undefined) {
      return {
        ok: false,
        error: {
          blockId: id,
          code: "unknown_id",
          message: `Block type ${id} is not available in this world`,
          recoverable: true,
        },
      };
    }
    const rawId: unknown = Reflect.get(blockType, "id");
    if (typeof rawId !== "string" || rawId.length === 0) {
      return {
        ok: false,
        error: {
          blockId: id,
          code: "malformed_descriptor",
          message: `BlockTypes.get returned a malformed descriptor for ${id}`,
          recoverable: true,
        },
      };
    }
    return { ok: true, descriptor: { id: rawId, source: "stable-api" } };
  } catch (error) {
    return {
      ok: false,
      error: {
        blockId: id,
        code: "lookup_failed",
        message: `BlockTypes.get failed for ${id}: ${toErrorMessage(error)}`,
        recoverable: true,
      },
    };
  }
}

export function createBlockDiscoveryProvider(): BlockDiscoveryProvider {
  return {
    enumerate: () => discoverBlockDescriptors(),
    lookup: (id: string) => lookupBlockDescriptor(id),
  };
}

export function getDimensionInfo(dimensionId: string): DimensionInfoResult {
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  const heightRange = readHeightRange(resolved.dimension);
  if (heightRange === undefined) {
    return {
      ok: false,
      code: "invalid_height_range",
      message: `Dimension ${dimensionId} did not expose a valid heightRange`,
    };
  }
  let id = dimensionId;
  try {
    if (typeof resolved.dimension.id === "string" && resolved.dimension.id.length > 0) {
      id = resolved.dimension.id;
    }
  } catch (error) {
    return {
      ok: false,
      code: "dimension_unavailable",
      message: `Dimension ${dimensionId} became unavailable: ${toErrorMessage(error)}`,
    };
  }
  return { ok: true, id, heightRange };
}

/**
 * Inspects a block without mutating or defaulting to air. An undefined block,
 * an invalid block object, or an out-of-height coordinate is never reported as
 * air; callers must treat unloaded/unknown results as non-editable.
 */
export function inspectBlock(dimensionId: string, position: BlockPosition): BlockInspectionResult {
  if (!isValidPosition(position)) {
    return { status: "unloaded_or_unknown", message: "Block position must be finite integers" };
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return { status: "unloaded_or_unknown", message: resolved.message };
  }
  const heightRange = readHeightRange(resolved.dimension);
  if (heightRange === undefined) {
    return { status: "unloaded_or_unknown", message: "Dimension height range is unavailable" };
  }
  if (position.y < heightRange.min || position.y > heightRange.max) {
    return { status: "outside_height" };
  }
  try {
    const block = resolved.dimension.getBlock(toVector3(position));
    if (block === undefined) {
      return {
        status: "unloaded_or_unknown",
        message: "Dimension.getBlock returned undefined; the chunk may be unloaded",
      };
    }
    if (block.isValid === false) {
      return { status: "unloaded_or_unknown", message: "Block reference is not valid" };
    }
    if (typeof block.typeId !== "string" || typeof block.isAir !== "boolean" || typeof block.isLiquid !== "boolean") {
      return { status: "unloaded_or_unknown", message: "Block did not expose valid type flags" };
    }
    if (block.isAir) {
      return { status: "air" };
    }
    return { status: "block", typeId: block.typeId, isAir: false, isLiquid: block.isLiquid };
  } catch (error) {
    return {
      status: "unloaded_or_unknown",
      message: `Block inspection failed: ${toErrorMessage(error)}`,
    };
  }
}

export function setBlockType(dimensionId: string, position: BlockPosition, blockId: string): SetBlockResult {
  if (!isValidPosition(position)) {
    return { ok: false, code: "invalid_position", message: "Block position must be finite integers" };
  }
  if (typeof blockId !== "string" || blockId.length === 0) {
    return { ok: false, code: "invalid_block_id", message: "Block id must be a non-empty string" };
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  const heightRange = readHeightRange(resolved.dimension);
  if (heightRange === undefined) {
    return { ok: false, code: "invalid_height_range", message: "Dimension height range is unavailable" };
  }
  if (position.y < heightRange.min || position.y > heightRange.max) {
    return { ok: false, code: "outside_height", message: `Y=${position.y} is outside the dimension height range` };
  }
  let permutation: BlockPermutation;
  try {
    permutation = BlockPermutation.resolve(blockId);
  } catch (error) {
    return {
      ok: false,
      code: "invalid_block_id",
      message: `BlockPermutation.resolve failed for ${blockId}: ${toErrorMessage(error)}`,
    };
  }
  let block: ReturnType<Dimension["getBlock"]>;
  try {
    block = resolved.dimension.getBlock(toVector3(position));
  } catch (error) {
    return {
      ok: false,
      code: "unloaded_or_missing_block",
      message: `Block at ${position.x},${position.y},${position.z} could not be read: ${toErrorMessage(error)}`,
    };
  }
  if (block === undefined || block.isValid === false) {
    return {
      ok: false,
      code: "unloaded_or_missing_block",
      message: `Block at ${position.x},${position.y},${position.z} is unloaded or missing; refusing to edit`,
    };
  }
  try {
    block.setPermutation(permutation);
  } catch (error) {
    return {
      ok: false,
      code: "set_block_failed",
      message: `Could not set block at ${position.x},${position.y},${position.z}: ${toErrorMessage(error)}`,
    };
  }
  return { ok: true, blockId };
}

/**
 * Reads a block's verified permutation states through the stable
 * BlockPermutation API. Values are plain primitives; nothing is inferred.
 */
export function readBlockStates(
  dimensionId: string,
  position: BlockPosition,
): BlockStatesOutcome {
  if (!isValidPosition(position)) {
    return { ok: false, code: "invalid_position", message: "Block position must be finite integers" };
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  try {
    const block = resolved.dimension.getBlock(toVector3(position));
    if (block === undefined || block.isValid === false || typeof block.typeId !== "string") {
      return {
        ok: false,
        code: "unloaded_or_missing_block",
        message: `Block at ${position.x},${position.y},${position.z} is unloaded or missing`,
      };
    }
    const permutation: unknown = Reflect.get(block, "permutation");
    if (typeof permutation !== "object" || permutation === null) {
      return { ok: false, code: "states_unavailable", message: "Block permutation is unavailable" };
    }
    const getAllStates: unknown = Reflect.get(permutation, "getAllStates");
    if (typeof getAllStates !== "function") {
      return { ok: false, code: "states_unavailable", message: "Block states are unavailable" };
    }
    const rawStates: unknown = Reflect.apply(getAllStates, permutation, []);
    if (typeof rawStates !== "object" || rawStates === null) {
      return { ok: false, code: "states_unavailable", message: "Block states were not an object" };
    }
    const states: Record<string, BlockStateValue> = {};
    for (const key of Object.keys(rawStates).sort()) {
      const value: unknown = Reflect.get(rawStates, key);
      if (
        typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value))
      ) {
        states[key] = value;
      } else {
        return {
          ok: false,
          code: "states_unavailable",
          message: `Block state ${key} has an unsupported value`,
        };
      }
    }
    return { ok: true, blockId: block.typeId, states: Object.freeze(states) };
  } catch (error) {
    return {
      ok: false,
      code: "states_unavailable",
      message: `Could not read block states: ${toErrorMessage(error)}`,
    };
  }
}

/**
 * Applies a block type plus exact permutation states. The state combination is
 * resolved by the engine first; unsupported combinations fail safely.
 */
export function setBlockWithStates(
  dimensionId: string,
  position: BlockPosition,
  blockId: string,
  states: Readonly<Record<string, BlockStateValue>> = {},
): SetBlockResult {
  if (!isValidPosition(position)) {
    return { ok: false, code: "invalid_position", message: "Block position must be finite integers" };
  }
  if (typeof blockId !== "string" || blockId.length === 0) {
    return { ok: false, code: "invalid_block_id", message: "Block id must be a non-empty string" };
  }
  if (typeof states !== "object" || states === null || Array.isArray(states)) {
    return { ok: false, code: "invalid_states", message: "Block states must be an object" };
  }
  for (const [key, value] of Object.entries(states)) {
    if (
      typeof value !== "string" &&
      typeof value !== "boolean" &&
      !(typeof value === "number" && Number.isFinite(value))
    ) {
      return {
        ok: false,
        code: "invalid_states",
        message: `Block state ${key} must be a string, boolean or finite number`,
      };
    }
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  let permutation: BlockPermutation;
  try {
    const resolve = BlockPermutation.resolve as unknown as (
      ...args: unknown[]
    ) => BlockPermutation;
    permutation = resolve(blockId, states);
  } catch (error) {
    return {
      ok: false,
      code: "invalid_block_state",
      message: `BlockPermutation.resolve failed for ${blockId}: ${toErrorMessage(error)}`,
    };
  }
  let block: ReturnType<Dimension["getBlock"]>;
  try {
    block = resolved.dimension.getBlock(toVector3(position));
  } catch (error) {
    return {
      ok: false,
      code: "unloaded_or_missing_block",
      message: `Block at ${position.x},${position.y},${position.z} could not be read: ${toErrorMessage(error)}`,
    };
  }
  if (block === undefined || block.isValid === false) {
    return {
      ok: false,
      code: "unloaded_or_missing_block",
      message: `Block at ${position.x},${position.y},${position.z} is unloaded or missing; refusing to edit`,
    };
  }
  try {
    block.setPermutation(permutation);
  } catch (error) {
    return {
      ok: false,
      code: "set_block_failed",
      message: `Could not set block at ${position.x},${position.y},${position.z}: ${toErrorMessage(error)}`,
    };
  }
  return { ok: true, blockId };
}

/**
 * Inspects the six (or supplied) neighbour offsets around a position. Every
 * unreadable neighbour stays an explicit unknown inspection, never air.
 */
export function sampleNeighborBlocks(
  dimensionId: string,
  center: BlockPosition,
  offsets: readonly { readonly dx: number; readonly dy: number; readonly dz: number }[] = [
    { dx: -1, dy: 0, dz: 0 },
    { dx: 1, dy: 0, dz: 0 },
    { dx: 0, dy: -1, dz: 0 },
    { dx: 0, dy: 1, dz: 0 },
    { dx: 0, dy: 0, dz: -1 },
    { dx: 0, dy: 0, dz: 1 },
  ],
): readonly NeighborInspection[] {
  if (!isValidPosition(center) || !Array.isArray(offsets)) {
    return Object.freeze([]);
  }
  const samples: NeighborInspection[] = [];
  for (const offset of offsets) {
    if (
      typeof offset !== "object" ||
      offset === null ||
      !isFiniteInteger(offset.dx) ||
      !isFiniteInteger(offset.dy) ||
      !isFiniteInteger(offset.dz)
    ) {
      continue;
    }
    const position = {
      x: center.x + offset.dx,
      y: center.y + offset.dy,
      z: center.z + offset.dz,
    };
    if (!isValidPosition(position)) {
      continue;
    }
    samples.push(
      Object.freeze({
        dx: offset.dx,
        dy: offset.dy,
        dz: offset.dz,
        inspection: inspectBlock(dimensionId, position),
      }),
    );
  }
  return Object.freeze(samples);
}

function sampleAxisValues(min: number, max: number, maxCount: number): number[] {
  const size = max - min + 1;
  if (size <= maxCount) {
    const values: number[] = [];
    for (let value = min; value <= max; value += 1) {
      values.push(value);
    }
    return values;
  }
  const values: number[] = [];
  for (let index = 0; index < maxCount; index += 1) {
    const value = min + Math.round((index * (size - 1)) / (maxCount - 1));
    if (values[values.length - 1] !== value) {
      values.push(value);
    }
  }
  return values;
}

/**
 * Verifies blocks in bounds are readable. Volumes up to the Phase 2 edit cap
 * are sampled at every coordinate; larger volumes use a deterministic bounded
 * sample of at most 216 positions including both corners. Undefined/invalid
 * blocks are reported as unloaded, never as air.
 */
export function checkChunksLoaded(dimensionId: string, bounds: BlockBounds): ChunkLoadStatus {
  if (!isValidBounds(bounds)) {
    return "unknown";
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return "unknown";
  }
  const heightRange = readHeightRange(resolved.dimension);
  if (heightRange === undefined) {
    return "unknown";
  }
  if (bounds.min.y < heightRange.min || bounds.max.y > heightRange.max) {
    return "unknown";
  }
  const sizeX = bounds.max.x - bounds.min.x + 1;
  const sizeY = bounds.max.y - bounds.min.y + 1;
  const sizeZ = bounds.max.z - bounds.min.z + 1;
  const volume = sizeX * sizeY * sizeZ;
  const positions: BlockPosition[] = [];
  if (Number.isSafeInteger(volume) && volume <= 4096) {
    for (let x = bounds.min.x; x <= bounds.max.x; x += 1) {
      for (let y = bounds.min.y; y <= bounds.max.y; y += 1) {
        for (let z = bounds.min.z; z <= bounds.max.z; z += 1) {
          positions.push({ x, y, z });
        }
      }
    }
  } else {
    const xs = sampleAxisValues(bounds.min.x, bounds.max.x, 6);
    const ys = sampleAxisValues(bounds.min.y, bounds.max.y, 6);
    const zs = sampleAxisValues(bounds.min.z, bounds.max.z, 6);
    for (const x of xs) {
      for (const y of ys) {
        for (const z of zs) {
          positions.push({ x, y, z });
        }
      }
    }
  }
  for (const position of positions) {
    try {
      const block = resolved.dimension.getBlock(toVector3(position));
      if (block === undefined || block.isValid === false) {
        return "unloaded";
      }
    } catch (error) {
      if (error instanceof UnloadedChunksError) {
        return "unloaded";
      }
      return "unknown";
    }
  }
  return "loaded";
}

function mapGameMode(mode: unknown): PlayerGameMode {
  if (mode === GameMode.Creative) return "creative";
  if (mode === GameMode.Survival) return "survival";
  if (mode === GameMode.Adventure) return "adventure";
  if (mode === GameMode.Spectator) return "spectator";
  return "unknown";
}

export function getPlayerContext(playerId: string): PlayerContext | undefined {
  const player = findPlayer(playerId);
  if (player === undefined) {
    return undefined;
  }
  try {
    if (!player.isValid) {
      return undefined;
    }
    const gameMode = mapGameMode(player.getGameMode());
    const headLocation = readVector3(player.getHeadLocation());
    const viewDirection = readVector3(player.getViewDirection());
    const dimensionId: unknown = Reflect.get(player.dimension, "id");
    if (
      typeof player.id !== "string" ||
      typeof player.name !== "string" ||
      typeof dimensionId !== "string" ||
      headLocation === undefined ||
      viewDirection === undefined
    ) {
      return undefined;
    }
    return {
      id: player.id,
      name: player.name,
      dimensionId,
      gameMode,
      headLocation,
      viewDirection,
      isCreative: gameMode === "creative",
    };
  } catch {
    return undefined;
  }
}

export function raycastForSelection(playerId: string, maxDistance: number): RaycastSelectionResult {
  if (!isFiniteNumber(maxDistance) || maxDistance <= 0) {
    return { ok: false, code: "invalid_distance", message: "Raycast distance must be a positive finite number" };
  }
  const player = findPlayer(playerId);
  if (player === undefined) {
    return { ok: false, code: "player_not_found", message: "Player is not connected or is invalid" };
  }
  try {
    const headLocation = readVector3(player.getHeadLocation());
    const viewDirection = readVector3(player.getViewDirection());
    if (headLocation === undefined || viewDirection === undefined) {
      return { ok: false, code: "raycast_failed", message: "Player view or head location is unavailable" };
    }
    const hit = player.dimension.getBlockFromRay(
      toVector3(headLocation),
      toVector3(viewDirection),
      { maxDistance },
    );
    if (hit === undefined) {
      return { ok: false, code: "no_hit", message: "No block within the selection distance lock" };
    }
    const block = hit.block;
    if (block === undefined || block.isValid === false || typeof block.typeId !== "string") {
      return { ok: false, code: "raycast_failed", message: "Raycast hit did not reference a valid block" };
    }
    const location = readVector3(block.location);
    if (location === undefined) {
      return { ok: false, code: "raycast_failed", message: "Raycast hit block location was unavailable" };
    }
    const face: unknown = Reflect.get(hit, "face");
    if (typeof face === "string") {
      return { ok: true, blockId: block.typeId, location, face };
    }
    return { ok: true, blockId: block.typeId, location };
  } catch (error) {
    if (error instanceof UnloadedChunksError) {
      return { ok: false, code: "unloaded_chunks", message: "Raycast crossed unloaded chunks" };
    }
    return { ok: false, code: "raycast_failed", message: `Raycast failed: ${toErrorMessage(error)}` };
  }
}

/**
 * Schedules one bounded generator job on the Script API job scheduler. The
 * wrapper forwards every yielded value as one scheduled resumption so callers
 * may yield progress payloads without exposing Minecraft types to pure code.
 */
export function submitGeneratorJob(generator: Generator<unknown, void, void>): number {
  const scheduled = (function* (): Generator<void, void, void> {
    let step = generator.next();
    while (step.done !== true) {
      yield;
      step = generator.next();
    }
  })();
  return system.runJob(scheduled);
}

export function cancelGeneratorJob(jobId: number): void {
  try {
    system.clearJob(jobId);
  } catch (error) {
    writeScriptLog("warn", `[PrismSculpt] Could not cancel job ${jobId}: ${toErrorMessage(error)}`);
  }
}

export function scheduleRuntimeTask(task: () => void): void {
  if (typeof task !== "function") {
    return;
  }
  system.run(() => {
    try {
      task();
    } catch (error) {
      writeScriptLog(
        "error",
        `[PrismSculpt] Scheduled runtime task failed: ${toErrorMessage(error)}`,
      );
    }
  });
}

export function logRuntimeMessage(
  level: "info" | "warn" | "error",
  message: string,
): void {
  if (typeof message !== "string" || message.length === 0) {
    return;
  }
  const resolvedLevel = level === "warn" || level === "error" ? level : "info";
  writeScriptLog(resolvedLevel, message);
}

/**
 * Saves an inclusive block bounds snapshot into in-memory structure storage.
 * Phase 2 callers enforce bounds/size caps before calling; the pinned
 * declarations do not expose an exact structure size limit.
 */
export function saveMemoryStructure(
  identifier: string,
  dimensionId: string,
  bounds: BlockBounds,
): StructureSaveResult {
  if (typeof identifier !== "string" || identifier.length === 0) {
    return { ok: false, code: "invalid_identifier", message: "Structure identifier must be a non-empty string" };
  }
  if (!isValidBounds(bounds)) {
    return { ok: false, code: "invalid_bounds", message: "Structure bounds must be normalized finite integers" };
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  try {
    world.structureManager.createFromWorld(
      identifier,
      resolved.dimension,
      toVector3(bounds.min),
      toVector3(bounds.max),
      { includeBlocks: true, includeEntities: false, saveMode: StructureSaveMode.Memory },
    );
    return { ok: true, identifier };
  } catch (error) {
    return {
      ok: false,
      code: "structure_save_failed",
      message: `Could not save memory structure ${identifier}: ${toErrorMessage(error)}`,
    };
  }
}

export function placeMemoryStructure(
  identifier: string,
  dimensionId: string,
  min: BlockPosition,
): StructureSaveResult {
  if (typeof identifier !== "string" || identifier.length === 0) {
    return { ok: false, code: "invalid_identifier", message: "Structure identifier must be a non-empty string" };
  }
  if (!isValidPosition(min)) {
    return { ok: false, code: "invalid_position", message: "Structure placement requires finite integer coordinates" };
  }
  const resolved = getDimensionOrError(dimensionId);
  if (!resolved.ok) {
    return resolved;
  }
  try {
    if (world.structureManager.get(identifier) === undefined) {
      return {
        ok: false,
        code: "structure_not_found",
        message: `Memory structure ${identifier} is not available`,
      };
    }
    world.structureManager.place(identifier, resolved.dimension, toVector3(min), {
      includeBlocks: true,
      includeEntities: false,
      integrity: 1,
    });
    return { ok: true, identifier };
  } catch (error) {
    return {
      ok: false,
      code: "structure_place_failed",
      message: `Could not place memory structure ${identifier}: ${toErrorMessage(error)}`,
    };
  }
}

export function deleteStructure(identifier: string): StructureDeleteResult {
  if (typeof identifier !== "string" || identifier.length === 0) {
    return { ok: false, code: "invalid_identifier", message: "Structure identifier must be a non-empty string" };
  }
  try {
    const deleted = world.structureManager.delete(identifier);
    return { ok: true, deleted: typeof deleted === "boolean" ? deleted : false };
  } catch (error) {
    return {
      ok: false,
      code: "structure_delete_failed",
      message: `Could not delete structure ${identifier}: ${toErrorMessage(error)}`,
    };
  }
}

export function hasStructure(identifier: string): StructureExistsResult {
  if (typeof identifier !== "string" || identifier.length === 0) {
    return { ok: false, code: "invalid_identifier", message: "Structure identifier must be a non-empty string" };
  }
  try {
    return { ok: true, exists: world.structureManager.get(identifier) !== undefined };
  } catch (error) {
    return {
      ok: false,
      code: "structure_lookup_failed",
      message: `Could not inspect structure ${identifier}: ${toErrorMessage(error)}`,
    };
  }
}

export async function showActionMenu(
  playerId: string,
  spec: ActionMenuSpec,
): Promise<number | undefined> {
  if (
    typeof spec !== "object" ||
    spec === null ||
    typeof spec.title !== "string" ||
    typeof spec.body !== "string" ||
    !Array.isArray(spec.buttons)
  ) {
    return undefined;
  }
  const player = findPlayer(playerId);
  if (player === undefined) {
    return undefined;
  }
  try {
    const form = new ActionFormData();
    form.title(spec.title);
    form.body(spec.body);
    for (const button of spec.buttons) {
      if (typeof button === "string") {
        form.button(button);
      }
    }
    const response = await form.show(player);
    if (typeof response !== "object" || response === null) {
      return undefined;
    }
    const selection: unknown = Reflect.get(response, "selection");
    if (
      typeof selection === "number" &&
      Number.isInteger(selection) &&
      selection >= 0 &&
      selection < spec.buttons.length
    ) {
      return selection;
    }
    return undefined;
  } catch {
    // The form can be closed, the player can disconnect, or the client can
    // reject the show() promise; callers treat undefined as cancelled.
    return undefined;
  }
}

export function sendActionBar(playerId: string, text: string): boolean {
  if (typeof text !== "string") {
    return false;
  }
  const player = findPlayer(playerId);
  if (player === undefined) {
    return false;
  }
  try {
    player.onScreenDisplay.setActionBar(text);
    return true;
  } catch {
    return false;
  }
}

export function subscribePrismSculptMenuTrigger(
  callback: PrismSculptMenuTriggerCallback,
): () => void {
  const notify = (playerId: string): void => {
    try {
      callback({ playerId, itemTypeId: "minecraft:stick" });
    } catch (error) {
      writeScriptLog("error", `[PrismSculpt] menu trigger callback failed: ${toErrorMessage(error)}`);
    }
  };

  const onItemUse = (event: ItemUseAfterEvent): void => {
    try {
      const itemStack = event.itemStack;
      if (itemStack === undefined || itemStack.typeId !== "minecraft:stick") {
        return;
      }
      const playerId: unknown = Reflect.get(event.source, "id");
      if (typeof playerId === "string" && playerId.length > 0) {
        notify(playerId);
      }
    } catch (error) {
      writeScriptLog("warn", `[PrismSculpt] itemUse trigger failed: ${toErrorMessage(error)}`);
    }
  };

  const onInteractWithBlock = (event: PlayerInteractWithBlockAfterEvent): void => {
    try {
      if (event.isFirstEvent !== true) {
        return;
      }
      const itemStack = event.itemStack;
      if (itemStack === undefined || itemStack.typeId !== "minecraft:stick") {
        return;
      }
      const playerId: unknown = Reflect.get(event.player, "id");
      if (typeof playerId === "string" && playerId.length > 0) {
        notify(playerId);
      }
    } catch (error) {
      writeScriptLog("warn", `[PrismSculpt] playerInteractWithBlock trigger failed: ${toErrorMessage(error)}`);
    }
  };

  world.afterEvents.itemUse.subscribe(onItemUse);
  world.afterEvents.playerInteractWithBlock.subscribe(onInteractWithBlock);

  let unsubscribed = false;
  return () => {
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;
    try {
      world.afterEvents.itemUse.unsubscribe(onItemUse);
    } catch (error) {
      writeScriptLog("warn", `[PrismSculpt] itemUse unsubscribe failed: ${toErrorMessage(error)}`);
    }
    try {
      world.afterEvents.playerInteractWithBlock.unsubscribe(onInteractWithBlock);
    } catch (error) {
      writeScriptLog("warn", `[PrismSculpt] playerInteractWithBlock unsubscribe failed: ${toErrorMessage(error)}`);
    }
  };
}
