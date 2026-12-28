export function candidate(id, lab, variance, extra = {}) {
  const color = {
    id,
    srgb: [128, 128, 128],
    hsv: { h: 0, s: 0, v: 0.5 },
    oklab: lab,
    variance,
    flags: 1,
    ...extra.color,
  };
  const record = {
    id,
    firstDiscoveredAtOrder: 0,
    discovered: true,
    registered: true,
    available: true,
    metadataVerified: true,
    colorStatus: "color_verified",
    classification: "unknown",
    capabilities: {},
    revalidationNeeded: false,
    ...extra.record,
  };
  return { id, record, color };
}

export function colorRecord(id, overrides = {}) {
  const srgb = overrides.srgb ?? [128, 128, 128];
  const lab = overrides.oklab ?? [0.5, 0, 0];
  return {
    id,
    srgb,
    hsv: overrides.hsv ?? { h: 0, s: 0, v: 0.5 },
    oklab: lab,
    variance: overrides.variance ?? 0.1,
    flags: overrides.flags ?? 1,
    ...(overrides.familyKey !== undefined ? { familyKey: overrides.familyKey } : {}),
    ...(overrides.stateKeys !== undefined ? { stateKeys: overrides.stateKeys } : {}),
  };
}

export function descriptor(id, metadata) {
  return metadata === undefined
    ? { id, source: "stable-api" }
    : { id, source: "stable-api", metadata };
}

export function providerFor(descriptors) {
  return {
    calls: 0,
    enumerate() {
      this.calls += 1;
      return { descriptors, errors: [] };
    },
  };
}

export function assertClose(actual, expected, tolerance, label = "value") {
  if (!(Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`${label}: expected ${expected} +/- ${tolerance}, got ${actual}`);
  }
}
