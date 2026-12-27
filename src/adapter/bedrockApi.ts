/**
 * Thin Bedrock adapter boundary: the only authored module that imports the
 * Minecraft Script API packages. Phase 1 exposes only a boot marker and
 * typed form factories so both pinned API packages are type-checked.
 */
import { system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

export const BOOT_MARKER = "PrismSculpt: initialized phase=1 preview";

let initialized = false;

/**
 * The pinned @minecraft/server@2.0.0 declarations do not declare the Bedrock
 * runtime `console` global, and the compiler lib is ES2022 without DOM. Look it
 * up with runtime validation instead of adding an ambient declaration or cast.
 */
function writeBootLog(message: string): void {
  const scriptConsole: unknown = Reflect.get(globalThis, "console");
  if (typeof scriptConsole !== "object" || scriptConsole === null) {
    throw new Error("Bedrock scripting console global is unavailable");
  }
  const info: unknown = Reflect.get(scriptConsole, "info");
  if (typeof info !== "function") {
    throw new Error("Bedrock scripting console.info is unavailable");
  }
  Reflect.apply(info, scriptConsole, [message]);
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
