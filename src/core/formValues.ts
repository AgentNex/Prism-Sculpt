/**
 * Pure mapping between `ModalFormData` field positions and
 * `ModalFormResponse.formValues`.
 *
 * Bedrock returns form values in control order only: headers, dividers and
 * labels consume a field position but produce no value. This helper keeps the
 * caller's field-indexed array contract by inserting `undefined` for display
 * fields and consuming one raw value for each control field.
 */
export type ModalFieldKind = "control" | "display";
export type ModalFieldValue = string | number | boolean | undefined;

export function mapModalFormValues(
  fieldKinds: unknown,
  rawValues: unknown,
): readonly ModalFieldValue[] {
  if (!Array.isArray(fieldKinds)) {
    throw new RangeError("Modal field kinds must be an array");
  }
  if (!Array.isArray(rawValues)) {
    throw new RangeError("Modal raw form values must be an array");
  }
  const mapped: ModalFieldValue[] = [];
  let controlIndex = 0;
  for (const kind of fieldKinds) {
    if (kind === "display") {
      mapped.push(undefined);
      continue;
    }
    if (kind !== "control") {
      throw new RangeError("Modal field kind must be control or display");
    }
    const raw = rawValues[controlIndex];
    controlIndex += 1;
    if (
      typeof raw === "string" ||
      typeof raw === "boolean" ||
      (typeof raw === "number" && Number.isFinite(raw))
    ) {
      mapped.push(raw);
    } else {
      mapped.push(undefined);
    }
  }
  return Object.freeze(mapped);
}
