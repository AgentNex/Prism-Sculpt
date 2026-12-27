/**
 * Pure minimal touch UI controller with injected ports. Owns per-player
 * selection state, validates player context and creative permission, resolves
 * distance-locked raycast corners, and delegates fill/undo/redo operations to
 * the transaction engine without importing Minecraft or UI APIs.
 */
import {
  DEFAULT_DISTANCE_LOCK,
  SelectionState,
  resolveCornerTargetFromHit,
  type SelectionCorner,
  type SelectionSnapshot,
} from "../core/selection.js";
import { checkCreativePermission } from "../core/safety.js";
import type { BlockBounds, BlockPosition } from "../geometry/bounds.js";
import {
  PHASE_2_TEST_BLOCK_ID,
  PHASE_2_TEST_EDIT_MAX_BLOCKS,
  buildMenuModel,
  formatDiscoverySummary,
  isMenuActionId,
  resolveMenuAction,
  type MenuActionId,
  type MenuDiscoveryError,
  type MenuDiscoveryInfo,
  type MenuModel,
  type MenuSelectionInfo,
} from "./menus.js";

export interface ControllerPorts {
  getPlayerContext(playerId: string): unknown;
  raycast(playerId: string, maxDistance: number): unknown;
  showMenu(playerId: string, menu: MenuModel): unknown;
  sendMessage(playerId: string, message: string): unknown;
  startFill(request: unknown): unknown;
  undo(request: unknown): unknown;
  redo(request: unknown): unknown;
  getDiscoveryStatus(): unknown;
}

export interface PlayerContext {
  readonly id: string;
  readonly dimensionId: string;
  readonly gameMode: string;
}

export interface ControllerFailure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly action?: MenuActionId;
}

export interface ControllerSuccess {
  readonly ok: true;
  readonly action: MenuActionId;
  readonly status: "closed" | "completed" | "started";
  readonly message?: string;
  readonly blockId?: string;
  readonly position?: BlockPosition;
  readonly state?: SelectionSnapshot;
  readonly transactionId?: string;
  readonly jobId?: string;
  readonly engineResult?: unknown;
  readonly discoveryStatus?: unknown;
}

export type ControllerResult = ControllerSuccess | ControllerFailure;

const REQUIRED_PORT_METHODS = [
  "getPlayerContext",
  "raycast",
  "showMenu",
  "sendMessage",
  "startFill",
  "undo",
  "redo",
  "getDiscoveryStatus",
] as const;

function isRecord(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === "string" ? error : String(error);
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function failure(
  code: string,
  message: string,
  action?: MenuActionId,
): ControllerFailure {
  return Object.freeze({
    ok: false,
    code,
    message,
    ...(action !== undefined ? { action } : {}),
  });
}

function closedResult(): ControllerSuccess {
  return Object.freeze({ ok: true, action: "close", status: "closed" });
}

function isDiscoveryInfo(value: unknown): value is MenuDiscoveryInfo {
  if (!isRecord(value)) {
    return false;
  }
  if (Reflect.get(value, "active") !== true && Reflect.get(value, "active") !== false) {
    return false;
  }
  if (Reflect.get(value, "done") !== true && Reflect.get(value, "done") !== false) {
    return false;
  }
  const numericFields = [
    "total",
    "processed",
    "added",
    "updated",
    "unchanged",
    "unavailable",
    "providerCalls",
    "registryTotal",
    "registryAvailable",
    "colorVerified",
    "colorUnverified",
  ];
  for (const field of numericFields) {
    const raw: unknown = Reflect.get(value, field);
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      return false;
    }
  }
  const errors: unknown = Reflect.get(value, "errors");
  if (!Array.isArray(errors)) {
    return false;
  }
  for (const entry of errors) {
    if (!isRecord(entry)) {
      return false;
    }
    const code = Reflect.get(entry, "code");
    const message = Reflect.get(entry, "message");
    if (typeof code !== "string" || typeof message !== "string") {
      return false;
    }
    const blockId: unknown = Reflect.get(entry, "blockId");
    if (blockId !== undefined && typeof blockId !== "string") {
      return false;
    }
    const recoverable: unknown = Reflect.get(entry, "recoverable");
    if (recoverable !== undefined && typeof recoverable !== "boolean") {
      return false;
    }
  }
  return true;
}

export class PrismSculptController {
  private readonly ports: ControllerPorts;
  private readonly selections = new Map<string, SelectionState>();
  private readonly openMenus = new Set<string>();

  constructor(ports: ControllerPorts) {
    if (!isRecord(ports)) {
      throw new TypeError("PrismSculptController ports must be an object");
    }
    for (const method of REQUIRED_PORT_METHODS) {
      const candidate: unknown = Reflect.get(ports, method);
      if (typeof candidate !== "function") {
        throw new TypeError(
          `PrismSculptController ports must provide ${method}()`,
        );
      }
    }
    this.ports = ports;
  }

  private notify(playerId: string, message: string): void {
    try {
      const result = this.ports.sendMessage(playerId, message);
      if (
        isRecord(result) &&
        typeof Reflect.get(result, "then") === "function"
      ) {
        const thenable = result as { then?: (ok: () => void, fail: () => void) => unknown };
        if (typeof thenable.then === "function") {
          try {
            thenable.then(
              () => undefined,
              () => undefined,
            );
          } catch {
            // Message delivery is best-effort and must not break actions.
          }
        }
      }
    } catch {
      // A disconnected or failing message port must never abort an action.
    }
  }

  private resolveContext(
    rawPlayerId: unknown,
  ):
    | { readonly ok: true; readonly playerId: string; readonly context: PlayerContext }
    | {
        readonly ok: false;
        readonly playerId: string | undefined;
        readonly result: ControllerFailure;
      } {
    const playerId = nonEmptyString(rawPlayerId);
    if (playerId === undefined) {
      return {
        ok: false,
        playerId: undefined,
        result: failure("invalid_player", "Player identifier must be a non-empty string"),
      };
    }
    let rawContext: unknown;
    try {
      rawContext = this.ports.getPlayerContext(playerId);
    } catch (error) {
      return {
        ok: false,
        playerId,
        result: failure(
          "player_unavailable",
          `Player ${playerId} is not connected or available: ${errorMessage(error)}`,
        ),
      };
    }
    if (rawContext === undefined || rawContext === null) {
      return {
        ok: false,
        playerId,
        result: failure(
          "player_unavailable",
          `Player ${playerId} is not connected or available`,
        ),
      };
    }
    if (!isRecord(rawContext)) {
      return {
        ok: false,
        playerId,
        result: failure(
          "invalid_player_context",
          `Player ${playerId} context must be an object`,
        ),
      };
    }
    const id = nonEmptyString(Reflect.get(rawContext, "id"));
    const dimensionId = nonEmptyString(Reflect.get(rawContext, "dimensionId"));
    const gameMode = nonEmptyString(Reflect.get(rawContext, "gameMode"));
    if (id === undefined || dimensionId === undefined || gameMode === undefined) {
      return {
        ok: false,
        playerId,
        result: failure(
          "invalid_player_context",
          `Player ${playerId} context is missing a valid id, dimensionId, or gameMode`,
        ),
      };
    }
    if (id !== playerId) {
      return {
        ok: false,
        playerId,
        result: failure(
          "invalid_player_context",
          `Player ${playerId} context id ${id} does not match the requested player`,
        ),
      };
    }
    return {
      ok: true,
      playerId,
      context: Object.freeze({ id, dimensionId, gameMode }),
    };
  }

  /**
   * Returns the player's selection state bound to the current dimension. A
   * dimension change clears previous corners and returns a user-facing notice
   * that the caller sends once before the next menu or action.
   */
  private syncSelection(
    playerId: string,
    dimensionId: string,
  ): { readonly state: SelectionState; readonly notice?: string } {
    const existing = this.selections.get(playerId);
    if (existing === undefined) {
      const state = new SelectionState(dimensionId);
      this.selections.set(playerId, state);
      return { state };
    }
    const snapshot = existing.getState();
    if (
      snapshot.dimensionId !== undefined &&
      snapshot.dimensionId !== dimensionId
    ) {
      const previous = snapshot.dimensionId;
      existing.clear();
      const state = new SelectionState(dimensionId);
      this.selections.set(playerId, state);
      return {
        state,
        notice: `Dimension changed from ${previous} to ${dimensionId}; selection cleared.`,
      };
    }
    return { state: existing };
  }

  private buildModelFor(
    context: PlayerContext,
    state: SelectionState,
  ): MenuModel {
    const snapshot = state.getState();
    const selection = state.getSelection();
    let menuSelection: MenuSelectionInfo;
    if (selection.ok) {
      menuSelection = {
        complete: true,
        ...(snapshot.dimensionId !== undefined
          ? { dimensionId: snapshot.dimensionId }
          : {}),
        pos1: selection.pos1,
        pos2: selection.pos2,
        bounds: selection.bounds,
        size: selection.size,
        volume: selection.volume,
      };
    } else {
      menuSelection = {
        complete: false,
        ...(snapshot.dimensionId !== undefined
          ? { dimensionId: snapshot.dimensionId }
          : {}),
        ...(snapshot.pos1 !== undefined ? { pos1: snapshot.pos1 } : {}),
        ...(snapshot.pos2 !== undefined ? { pos2: snapshot.pos2 } : {}),
        missing: selection.missing,
      };
    }

    let discovery: MenuDiscoveryInfo | undefined;
    let discoveryError: string | undefined;
    try {
      const raw = this.ports.getDiscoveryStatus();
      if (isDiscoveryInfo(raw)) {
        discovery = raw;
      } else {
        discoveryError = "malformed discovery status";
      }
    } catch (error) {
      discoveryError = errorMessage(error);
    }

    return buildMenuModel({
      dimensionId: context.dimensionId,
      gameMode: context.gameMode,
      selection: menuSelection,
      ...(discovery !== undefined ? { discovery } : {}),
      ...(discoveryError !== undefined ? { discoveryError } : {}),
    });
  }

  async openMenu(rawPlayerId: unknown): Promise<ControllerResult> {
    const resolved = this.resolveContext(rawPlayerId);
    if (!resolved.ok) {
      if (resolved.playerId !== undefined) {
        this.notify(resolved.playerId, resolved.result.message);
      }
      return resolved.result;
    }
    const { playerId, context } = resolved;
    if (this.openMenus.has(playerId)) {
      return failure(
        "menu_already_open",
        "The PrismSculpt menu is already open for this player",
      );
    }
    this.openMenus.add(playerId);
    try {
      const { state, notice } = this.syncSelection(playerId, context.dimensionId);
      if (notice !== undefined) {
        this.notify(playerId, notice);
      }
      const model = this.buildModelFor(context, state);
      let response: unknown;
      try {
        response = await this.ports.showMenu(playerId, model);
      } catch (error) {
        const message = `Could not show PrismSculpt menu: ${errorMessage(error)}`;
        this.notify(playerId, message);
        return failure("menu_display_failed", message);
      }
      if (response === undefined || response === null) {
        return closedResult();
      }
      if (!isRecord(response)) {
        const message =
          "Menu response must be an object with canceled and selection fields";
        this.notify(playerId, message);
        return failure("invalid_menu_response", message);
      }
      const canceled: unknown = Reflect.get(response, "canceled");
      if (canceled === true) {
        return closedResult();
      }
      if (canceled !== false) {
        const message =
          "Menu response must declare canceled as true or false";
        this.notify(playerId, message);
        return failure("invalid_menu_response", message);
      }
      const actionId = resolveMenuAction(Reflect.get(response, "selection"));
      if (actionId === undefined) {
        const message =
          "Invalid menu selection; choose one of the listed menu options";
        this.notify(playerId, message);
        return failure("invalid_menu_selection", message);
      }
      if (actionId === "close") {
        return closedResult();
      }
      // Re-read the player after the async form closes so game mode and
      // dimension changes made while the menu was open cannot be bypassed.
      const fresh = this.resolveContext(playerId);
      if (!fresh.ok) {
        this.notify(playerId, fresh.result.message);
        return failure(fresh.result.code, fresh.result.message, actionId);
      }
      const freshContext = fresh.context;
      if (freshContext.dimensionId !== context.dimensionId) {
        const { notice } = this.syncSelection(
          playerId,
          freshContext.dimensionId,
        );
        if (notice !== undefined) {
          this.notify(playerId, notice);
        }
        const message = `Player dimension changed from ${context.dimensionId} to ${freshContext.dimensionId} while the menu was open; selection cleared. Reopen the menu to continue.`;
        this.notify(playerId, message);
        return failure("player_context_changed", message, actionId);
      }
      return await this.performAction(playerId, freshContext, actionId);
    } finally {
      this.openMenus.delete(playerId);
    }
  }

  async handleAction(
    rawPlayerId: unknown,
    rawActionId: unknown,
  ): Promise<ControllerResult> {
    if (!isMenuActionId(rawActionId)) {
      return failure(
        "invalid_menu_action",
        "Unknown PrismSculpt menu action",
      );
    }
    const resolved = this.resolveContext(rawPlayerId);
    if (!resolved.ok) {
      if (resolved.playerId !== undefined) {
        this.notify(resolved.playerId, resolved.result.message);
      }
      return resolved.result;
    }
    const { playerId, context } = resolved;
    if (rawActionId === "close") {
      return closedResult();
    }
    const { state, notice } = this.syncSelection(playerId, context.dimensionId);
    if (notice !== undefined) {
      this.notify(playerId, notice);
    }
    return this.performAction(playerId, context, rawActionId, state);
  }

  private performAction(
    playerId: string,
    context: PlayerContext,
    actionId: MenuActionId,
    existingState?: SelectionState,
  ): ControllerResult {
    switch (actionId) {
      case "close":
        return closedResult();
      case "set_pos1":
        return this.setCorner(playerId, context, "set_pos1", "pos1", existingState);
      case "set_pos2":
        return this.setCorner(playerId, context, "set_pos2", "pos2", existingState);
      case "fill_selection":
        return this.startFill(playerId, context, existingState);
      case "undo":
        return this.applyHistory(playerId, context, "undo");
      case "redo":
        return this.applyHistory(playerId, context, "redo");
      case "discovery_status":
        return this.reportDiscoveryStatus(playerId);
    }
  }

  private ensureState(
    playerId: string,
    dimensionId: string,
    existingState?: SelectionState,
  ): SelectionState {
    if (existingState !== undefined) {
      return existingState;
    }
    const existing = this.selections.get(playerId);
    if (existing !== undefined) {
      return existing;
    }
    const state = new SelectionState(dimensionId);
    this.selections.set(playerId, state);
    return state;
  }

  private setCorner(
    playerId: string,
    context: PlayerContext,
    actionId: "set_pos1" | "set_pos2",
    corner: SelectionCorner,
    existingState?: SelectionState,
  ): ControllerResult {
    const permission = checkCreativePermission(context.gameMode);
    if (!permission.ok) {
      this.notify(playerId, permission.message);
      return failure(permission.code, permission.message, actionId);
    }

    let rawHit: unknown;
    try {
      rawHit = this.ports.raycast(playerId, DEFAULT_DISTANCE_LOCK);
    } catch (error) {
      const message = `Selection raycast failed: ${errorMessage(error)}`;
      this.notify(playerId, message);
      return failure("raycast_failed", message, actionId);
    }

    const target = resolveCornerTargetFromHit(rawHit, {
      maxDistance: DEFAULT_DISTANCE_LOCK,
    });
    if (!target.ok) {
      this.notify(playerId, target.message);
      return failure(target.code, target.message, actionId);
    }

    const state = this.ensureState(playerId, context.dimensionId, existingState);
    const setResult = state.setCorner(
      corner,
      target.target.location,
      context.dimensionId,
    );
    if (!setResult.ok) {
      this.notify(playerId, setResult.message);
      return failure(setResult.code, setResult.message, actionId);
    }
    const cornerLabel = corner === "pos1" ? "Pos1" : "Pos2";
    const position = setResult.position;
    const message = `${cornerLabel} set to ${position.x}, ${position.y}, ${position.z} (${target.target.blockId})`;
    this.notify(playerId, message);
    return Object.freeze({
      ok: true,
      action: actionId,
      status: "completed",
      message,
      blockId: target.target.blockId,
      position,
      state: setResult.state,
    });
  }

  private startFill(
    playerId: string,
    context: PlayerContext,
    existingState?: SelectionState,
  ): ControllerResult {
    const permission = checkCreativePermission(context.gameMode);
    if (!permission.ok) {
      this.notify(playerId, permission.message);
      return failure(permission.code, permission.message, "fill_selection");
    }

    const state = this.ensureState(playerId, context.dimensionId, existingState);
    const selection = state.getSelection();
    if (!selection.ok) {
      this.notify(playerId, selection.message);
      return failure(selection.code, selection.message, "fill_selection");
    }
    if (selection.volume > PHASE_2_TEST_EDIT_MAX_BLOCKS) {
      const message = `Selection volume ${selection.volume} exceeds the Phase 2 test edit limit of ${PHASE_2_TEST_EDIT_MAX_BLOCKS} blocks`;
      this.notify(playerId, message);
      return failure("edit_limit_exceeded", message, "fill_selection");
    }

    const request = {
      gameMode: context.gameMode,
      dimensionId: context.dimensionId,
      blockId: PHASE_2_TEST_BLOCK_ID,
      bounds: selection.bounds,
      selection,
      label: `Fill ${selection.volume} blocks with ${PHASE_2_TEST_BLOCK_ID}`,
      limits: Object.freeze({
        maxBlocks: PHASE_2_TEST_EDIT_MAX_BLOCKS,
      }) satisfies { readonly maxBlocks: number },
    };

    let rawOutcome: unknown;
    try {
      rawOutcome = this.ports.startFill(request);
    } catch (error) {
      const message = `Fill could not start: ${errorMessage(error)}`;
      this.notify(playerId, message);
      return failure("fill_failed", message, "fill_selection");
    }
    if (!isRecord(rawOutcome) || Reflect.get(rawOutcome, "ok") !== true) {
      const code =
        (isRecord(rawOutcome)
          ? nonEmptyString(Reflect.get(rawOutcome, "code"))
          : undefined) ?? "fill_failed";
      const message =
        (isRecord(rawOutcome)
          ? nonEmptyString(Reflect.get(rawOutcome, "message"))
          : undefined) ?? `Fill could not start (${code})`;
      this.notify(playerId, message);
      return failure(code, message, "fill_selection");
    }
    const transactionId =
      nonEmptyString(Reflect.get(rawOutcome, "transactionId")) ?? "unknown";
    const jobId = nonEmptyString(Reflect.get(rawOutcome, "jobId")) ?? "unknown";
    const message = `Started fill ${transactionId} (${jobId}) with ${PHASE_2_TEST_BLOCK_ID}`;
    this.notify(playerId, message);
    return Object.freeze({
      ok: true,
      action: "fill_selection",
      status: "started",
      message,
      transactionId,
      jobId,
      engineResult: rawOutcome,
    });
  }

  private applyHistory(
    playerId: string,
    context: PlayerContext,
    direction: "undo" | "redo",
  ): ControllerResult {
    const permission = checkCreativePermission(context.gameMode);
    if (!permission.ok) {
      this.notify(playerId, permission.message);
      return failure(permission.code, permission.message, direction);
    }
    const request = Object.freeze({
      gameMode: context.gameMode,
      dimensionId: context.dimensionId,
    });
    let rawOutcome: unknown;
    try {
      rawOutcome =
        direction === "undo"
          ? this.ports.undo(request)
          : this.ports.redo(request);
    } catch (error) {
      const message = `${direction === "undo" ? "Undo" : "Redo"} failed: ${errorMessage(error)}`;
      this.notify(playerId, message);
      return failure(`${direction}_failed`, message, direction);
    }
    if (!isRecord(rawOutcome) || Reflect.get(rawOutcome, "ok") !== true) {
      const code =
        (isRecord(rawOutcome)
          ? nonEmptyString(Reflect.get(rawOutcome, "code"))
          : undefined) ?? `${direction}_failed`;
      const message =
        (isRecord(rawOutcome)
          ? nonEmptyString(Reflect.get(rawOutcome, "message"))
          : undefined) ?? `${direction === "undo" ? "Undo" : "Redo"} failed (${code})`;
      this.notify(playerId, message);
      return failure(code, message, direction);
    }
    const entry: unknown = Reflect.get(rawOutcome, "entry");
    let entryLabel: string | undefined;
    if (isRecord(entry)) {
      entryLabel =
        nonEmptyString(Reflect.get(entry, "label")) ??
        nonEmptyString(Reflect.get(entry, "id"));
    }
    const started = Reflect.get(rawOutcome, "status") === "started";
    if (started) {
      const verb = direction === "undo" ? "Undo" : "Redo";
      const message =
        entryLabel !== undefined
          ? `${verb} scheduled for ${entryLabel}`
          : `${verb} scheduled`;
      this.notify(playerId, message);
      return Object.freeze({
        ok: true,
        action: direction,
        status: "started",
        message,
        engineResult: rawOutcome,
      });
    }
    const verb = direction === "undo" ? "Undid" : "Redid";
    const message =
      entryLabel !== undefined
        ? `${verb} ${entryLabel}`
        : `${verb} the last sculpt edit`;
    this.notify(playerId, message);
    return Object.freeze({
      ok: true,
      action: direction,
      status: "completed",
      message,
      engineResult: rawOutcome,
    });
  }

  private reportDiscoveryStatus(playerId: string): ControllerResult {
    let raw: unknown;
    try {
      raw = this.ports.getDiscoveryStatus();
    } catch (error) {
      const message = `Discovery status unavailable: ${errorMessage(error)}`;
      this.notify(playerId, message);
      return failure("discovery_status_unavailable", message, "discovery_status");
    }
    if (!isDiscoveryInfo(raw)) {
      const message = "Discovery status unavailable: malformed discovery status";
      this.notify(playerId, message);
      return failure("discovery_status_unavailable", message, "discovery_status");
    }
    const summary = formatDiscoverySummary(raw);
    this.notify(playerId, summary);
    return Object.freeze({
      ok: true,
      action: "discovery_status",
      status: "completed",
      message: summary,
      discoveryStatus: raw,
    });
  }
}

export type { BlockBounds, MenuActionId, MenuDiscoveryError };
