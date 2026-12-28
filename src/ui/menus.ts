/**
 * Pure touch menu model and stable action identifiers.
 *
 * The quick fill remains the Phase 2 test edit (`minecraft:stone`, 512-block
 * cap). Phase 3 adds the registry-backed catalogue and verified-colour tools;
 * `color_unverified` blocks stay visible in the catalogue but never enter
 * colour math silently.
 */
import type { BlockBounds, BlockPosition } from "../geometry/bounds.js";

export const PHASE_2_TEST_BLOCK_ID = "minecraft:stone";
export const PHASE_2_TEST_EDIT_MAX_BLOCKS = 512;
export const PHASE_3_COLOR_EDIT_MAX_BLOCKS = 4096;

export type MenuModalField =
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

export interface MenuModalSpec {
  readonly title: string;
  readonly fields: readonly MenuModalField[];
  readonly submitLabel?: string;
}

export type MenuModalValue = string | number | boolean | undefined;

export interface MenuModalResult {
  readonly canceled: boolean;
  readonly values: readonly MenuModalValue[];
}

export const MENU_ACTION_IDS = Object.freeze([
  "set_pos1",
  "set_pos2",
  "fill_selection",
  "undo",
  "redo",
  "discovery_status",
  "block_catalogue",
  "color_tools",
  "close",
] as const);

export type MenuActionId = (typeof MENU_ACTION_IDS)[number];

export interface MenuAction {
  readonly id: MenuActionId;
  readonly label: string;
}

export interface MenuButton {
  readonly id: MenuActionId;
  readonly label: string;
}

const ACTION_LABELS: Readonly<Record<MenuActionId, string>> = Object.freeze({
  set_pos1: "Set Pos1 (raycast target)",
  set_pos2: "Set Pos2 (raycast target)",
  fill_selection: "Quick fill selection with minecraft:stone (max 512)",
  undo: "Undo",
  redo: "Redo",
  discovery_status: "Discovery status",
  block_catalogue: "Block catalogue (search / filter)",
  color_tools: "Colour tools (gradient, HSV, similar, dither, AO, Shape Lock)",
  close: "Close",
});

export const MENU_ACTIONS: readonly MenuAction[] = Object.freeze(
  MENU_ACTION_IDS.map((id) =>
    Object.freeze({
      id,
      label: ACTION_LABELS[id],
    }),
  ),
);

export function isMenuActionId(value: unknown): value is MenuActionId {
  return (
    typeof value === "string" &&
    (MENU_ACTION_IDS as readonly string[]).includes(value)
  );
}

/**
 * Maps a form response selection index to its stable action id. Out-of-range,
 * negative, fractional, and non-numeric indexes safely return undefined.
 */
export function resolveMenuAction(index: unknown): MenuActionId | undefined {
  if (typeof index !== "number" || !Number.isInteger(index) || index < 0) {
    return undefined;
  }
  if (index >= MENU_ACTION_IDS.length) {
    return undefined;
  }
  return MENU_ACTION_IDS[index];
}

export interface MenuDiscoveryError {
  readonly blockId?: string;
  readonly code: string;
  readonly message: string;
  readonly recoverable?: boolean;
}

export interface MenuDiscoveryInfo {
  readonly active: boolean;
  readonly done: boolean;
  readonly total: number;
  readonly processed: number;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly unavailable: number;
  readonly errors: readonly MenuDiscoveryError[];
  readonly providerCalls: number;
  readonly registryTotal: number;
  readonly registryAvailable: number;
  readonly colorVerified: number;
  readonly colorUnverified: number;
}

export const EMPTY_DISCOVERY_INFO: MenuDiscoveryInfo = Object.freeze({
  active: false,
  done: false,
  total: 0,
  processed: 0,
  added: 0,
  updated: 0,
  unchanged: 0,
  unavailable: 0,
  errors: Object.freeze([]),
  providerCalls: 0,
  registryTotal: 0,
  registryAvailable: 0,
  colorVerified: 0,
  colorUnverified: 0,
});

export interface MenuSelectionSize {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MenuSelectionInfo {
  readonly complete: boolean;
  readonly dimensionId?: string;
  readonly pos1?: BlockPosition;
  readonly pos2?: BlockPosition;
  readonly bounds?: BlockBounds;
  readonly size?: MenuSelectionSize;
  readonly volume?: number;
  readonly missing?: readonly string[];
}

export interface MenuModelInput {
  readonly dimensionId?: string;
  readonly gameMode?: string;
  readonly selection?: MenuSelectionInfo;
  readonly discovery?: MenuDiscoveryInfo;
  readonly discoveryError?: string;
  readonly maxEditBlocks?: number;
  readonly paletteEntries?: number;
  readonly colorCandidates?: number;
}

export interface MenuModel {
  readonly title: string;
  readonly body: string;
  readonly buttons: readonly MenuButton[];
}

export interface MenuFormSpec {
  readonly title: string;
  readonly body: string;
  readonly buttons: readonly string[];
}

function formatPosition(position: BlockPosition): string {
  return `${position.x}, ${position.y}, ${position.z}`;
}

/**
 * Formats discovery counts and errors into deterministic lines without
 * blocking or triggering discovery work. Only the first three errors are
 * shown, with a count of any remaining errors.
 */
export function formatDiscoverySummary(info: MenuDiscoveryInfo): string {
  const phase = info.active ? "in progress" : info.done ? "done" : "not started";
  const lines = [
    `Discovery: ${phase} (${info.processed}/${info.total} processed) | added ${info.added}, updated ${info.updated}, unchanged ${info.unchanged}, unavailable ${info.unavailable}, errors ${info.errors.length}`,
    `Registry: ${info.registryTotal} total, ${info.registryAvailable} available, ${info.colorVerified} colour verified, ${info.colorUnverified} color_unverified`,
  ];
  const shownErrors = info.errors.slice(0, 3);
  for (const error of shownErrors) {
    lines.push(`Discovery error ${error.code}: ${error.message}`);
  }
  if (info.errors.length > shownErrors.length) {
    lines.push(`(+${info.errors.length - shownErrors.length} more discovery errors)`);
  }
  return lines.join("\n");
}

function buildSelectionLines(input: MenuModelInput): string[] {
  const lines: string[] = ["Selection:"];
  const selection = input.selection;
  const dimensionId = input.dimensionId ?? "unknown";
  if (selection === undefined) {
    lines.push("  No selection corners are set.");
    lines.push("  Selection incomplete: set Pos1 and Pos2.");
    return lines;
  }
  const pos1 = selection.pos1;
  const pos2 = selection.pos2;
  lines.push(`  Pos1: ${pos1 !== undefined ? formatPosition(pos1) : "not set"}`);
  lines.push(`  Pos2: ${pos2 !== undefined ? formatPosition(pos2) : "not set"}`);
  if (selection.complete) {
    if (selection.bounds !== undefined) {
      lines.push(
        `  Bounds: ${formatPosition(selection.bounds.min)} to ${formatPosition(selection.bounds.max)}`,
      );
    }
    if (selection.size !== undefined) {
      lines.push(
        `  Dimensions: ${selection.size.x} × ${selection.size.y} × ${selection.size.z}`,
      );
    }
    lines.push(`  Volume: ${selection.volume ?? 0} blocks`);
  } else if (pos1 === undefined && pos2 === undefined) {
    lines.push("  No selection corners are set.");
    lines.push("  Selection incomplete: set Pos1 and Pos2.");
  } else {
    const missing = selection.missing ?? [];
    lines.push(
      missing.length > 0
        ? `  Selection incomplete: missing ${missing.join(", ")}.`
        : "  Selection incomplete: set both Pos1 and Pos2.",
    );
  }
  if (selection.dimensionId !== undefined && selection.dimensionId !== dimensionId) {
    lines.push(
      `  Notice: selection belongs to ${selection.dimensionId} and will be cleared in ${dimensionId}.`,
    );
  }
  return lines;
}

export function buildMenuModel(input: MenuModelInput = {}): MenuModel {
  const dimensionId = input.dimensionId ?? "unknown";
  const maxEditBlocks = input.maxEditBlocks ?? PHASE_2_TEST_EDIT_MAX_BLOCKS;
  const discovery = input.discovery ?? EMPTY_DISCOVERY_INFO;
  const lines: string[] = [
    "PrismSculpt Phase 3 preview — registry-backed touch controls",
    `Dimension: ${dimensionId}`,
  ];
  if (input.gameMode !== undefined) {
    lines.push(`Game mode: ${input.gameMode}`);
  }
  lines.push(...buildSelectionLines(input));
  lines.push(formatDiscoverySummary(discovery));
  if (input.discoveryError !== undefined) {
    lines.push(`Discovery status unavailable: ${input.discoveryError}`);
  }
  if (input.paletteEntries !== undefined) {
    lines.push(
      `Verified palette: ${input.paletteEntries} immutable colour entries; runtime registry remains the block source.`,
    );
  }
  if (input.colorCandidates !== undefined) {
    lines.push(`Colour-eligible candidates now: ${input.colorCandidates}.`);
  }
  lines.push(
    `Quick fill test edit: fills the selection with ${PHASE_2_TEST_BLOCK_ID} (max ${maxEditBlocks} blocks).`,
  );
  lines.push(
    "Catalogue shows every registered block with color_verified/color_unverified/unknown indicators; colour tools exclude color_unverified blocks by default.",
  );
  return Object.freeze({
    title: "PrismSculpt (Phase 3 Preview)",
    body: lines.join("\n"),
    buttons: Object.freeze(
      MENU_ACTIONS.map((action) =>
        Object.freeze({ id: action.id, label: action.label }),
      ),
    ),
  });
}

export function toMenuFormSpec(model: MenuModel): MenuFormSpec {
  return Object.freeze({
    title: model.title,
    body: model.body,
    buttons: Object.freeze(model.buttons.map((button) => button.label)),
  });
}
