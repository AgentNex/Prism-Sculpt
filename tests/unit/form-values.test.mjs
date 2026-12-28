import test from "node:test";
import assert from "node:assert/strict";

import { mapModalFormValues } from "../../build/test/core/formValues.js";

test("modal form values map by control ordinal and stay aligned to field positions", () => {
  const fields = ["display", "control", "display", "control"];
  assert.deepEqual(mapModalFormValues(fields, ["hello", 7]), [undefined, "hello", undefined, 7]);
  assert.deepEqual(mapModalFormValues(["control", "control"], [true, 0.5]), [true, 0.5]);
  assert.deepEqual(mapModalFormValues(fields, []), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(mapModalFormValues(fields, ["hello", Number.NaN, "extra"]), [
    undefined,
    "hello",
    undefined,
    undefined,
  ]);
  assert.deepEqual(mapModalFormValues([], ["ignored"]), []);
  assert.equal(Object.isFrozen(mapModalFormValues(fields, ["hello", 7])), true);
  assert.throws(() => mapModalFormValues(["bogus"], []), RangeError);
  assert.throws(() => mapModalFormValues("control", []), RangeError);
  assert.throws(() => mapModalFormValues(["control"], "not-an-array"), RangeError);
});
