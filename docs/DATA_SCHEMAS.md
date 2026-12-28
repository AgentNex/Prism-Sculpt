# PrismSculpt Data Schemas

Status note (updated at Phase 3 implementation, 2026-12-28): Phase 3 implements the reproducible verified colour database `src/color/palette_db.js` (221 entries; target 500; shortfall 279 reported) and pure colour intelligence, with registry-backed catalogue and colour tools. Runtime registration remains separate from the immutable colour database, and `color_unverified` blocks remain excluded from colour math by default. Builder/complete UI schemas remain Phase 4+ work.

## 1. Core separation

PrismSculpt keeps two independent data systems:

1. **Compiled verified colour database (`palette_db.js`)** — immutable, reproducible build-time data (Phase 3). It is the sole authoritative source of verified colour measurements and derived colour properties, keyed by canonical block identifier. It is **not** a list of all available blocks, must not be mutated at runtime, and must never contain fabricated entries.
2. **Runtime block registry** — a runtime-populated catalogue of block types exposed by the current Minecraft world through verified stable APIs. It records existence/registration, orthogonal verification status, supported metadata/capabilities, and conservative classification. It looks up verified colour records by canonical ID without writing to them.

A block being discovered or registered says nothing about its visual colour. Registration never implies `color_verified`.

## 2. Adapter discovery descriptors (implemented Phase 2)

`src/adapter/bedrockApi.ts` remains the only module that calls Bedrock APIs. It normalizes discovery output into plain data for pure `src/blocks/*` modules.

Verified pinned evidence (`@minecraft/server@2.0.0`):

- `BlockTypes.getAll(): BlockType[]`
- `BlockTypes.get(typeName: string): BlockType | undefined`
- `BlockType.id: string`

The pinned `BlockType` exposes only the identifier for PrismSculpt's purposes; it does not provide broad full-cube/safe-replace/state-family/gravity/interactivity capability metadata. Any additional field (for example `localizationKey`, which appears in current official docs) must be verified in the exact pinned declarations before use and is never capability/colour proof.

Normalized descriptor shape (implemented in `src/adapter/bedrockApi.ts` and pure `src/blocks/types.ts`; structurally compatible plain types keep the adapter and pure modules decoupled):

```text
DiscoveredBlockDescriptor
  id: string                    # canonical namespace:id; required; malformed IDs rejected/reported
  # Optional probe results only when verified stable APIs actually expose them:
  metadata?: VerifiedBlockMetadata   # never guessed from id/display name
  source: "stable-api"
```

Normalized discovery result/error:

```text
DiscoveryOutcome
  descriptors: DiscoveredBlockDescriptor[]
  errors: Array<{ blockId?: string; code: string; message: string; recoverable: boolean }>

BlockLookupResult =
  | { ok: true; block: RegisteredBlock }
  | { ok: false; code: "unknown_id" | "unavailable" | "unsupported_capability" | "invalid_id"; message: string }
```

Adapter errors, failed lookups, malformed identifiers, and individual discovery failures must be handled gracefully without crashing the add-on or treating uncertain/unavailable blocks as suitable for destructive operations.

## 3. Runtime block record and orthogonal status states

Status dimensions are stored and queried separately; they may coexist for one block. Phase 2 implements these exact state tokens in the runtime registry; Phase 3 supplies immutable verified colour records for 221 palette entries, while every other registered block remains `color_unverified`:

`discovered`, `registered`, `metadata_verified`, `color_verified`, `color_unverified`, `unsupported`, `unavailable`.

A record must not collapse these into a single mutually exclusive enum. Implemented conceptual shape (see `src/blocks/types.ts` for exact fields):

```text
BlockCategory =
  | "full_solid"
  | "partial"
  | "stairs_slabs"
  | "walls_fences"
  | "decorative"
  | "transparent"
  | "plants_vegetation"
  | "gravity_affected"
  | "interactive"
  | "liquid_related"
  | "unknown"            # explicit unknown/unclassified; never guessed from ID/name

CapabilityStatus = "verified" | "unsupported" | "unknown"

VerifiedBlockMetadata
  # Populated only from verified stable API probes or trusted bundled metadata.
  # Fields are optional and absent fields mean unverified/unknown, never false/true by assumption.
  category?: BlockCategory
  familyKey?: string
  stateKeys?: readonly string[]
  solidity?: "full_cube" | "partial" | "non_solid"
  safeToReplace?: boolean
  gravityAffected?: boolean
  interactive?: boolean
  liquidRelated?: boolean
  source: "stable_api_probe" | "trusted_bundled_metadata"
  verifiedAtApiVersion?: string

RegisteredBlockRecord
  id: string                              # canonical namespace:id, unique
  firstDiscoveredAtOrder: number          # deterministic ordering input; no random values
  discovered: boolean                     # state token: discovered
  registered: boolean                     # state token: registered
  available: boolean                      # false => state token: unavailable (previously registered but absent now)
  metadataVerified: boolean               # true => state token: metadata_verified; false => metadata absent/unknown
  metadata?: VerifiedBlockMetadata        # only if metadataVerified is true
  colorStatus: "color_verified" | "color_unverified"  # exact state token; never both
  classification: BlockCategory           # "unknown" until verified; conservative
  capabilities: Record<string, CapabilityStatus>      # e.g. shape_lock, safe_replace, full_cube; "unsupported" only for a feature/operation whose required capability cannot be verified; unknown stays "unknown"
  revalidationNeeded: boolean             # refreshed at verified lifecycle points / explicit refresh
```

`BlockStateTag` (a read/query view, not the storage model) is the union of `discovered | registered | metadata_verified | color_verified | color_unverified | unsupported | unavailable`. `unsupported` is feature/operation-relative (a block may be supported for catalogue browsing but `unsupported` for Shape Lock); expose the reason with it.

### Required invariants

- Canonical IDs are unique; duplicate registration is a no-op/rejected, never a second record.
- Ordering is deterministic (for example discovery order from a deterministic normalized source plus a stable tie-breaker), reproducible in tests.
- Newly discovered block without verified metadata/colour: `discovered` + `registered` + `available` + `color_unverified`; `metadata_verified` only when a verified metadata source exists; classification `unknown` unless verified; capabilities `unknown` unless actually verified/unsupported for a requested operation.
- Previously registered block absent from current enumeration: `available: false` / `unavailable`, removed from colour/selection candidate results unless explicitly inspected as unavailable; any operation requiring it fails safely with a reason; unknown never becomes air.
- `color_verified` only when a valid immutable record exists in the compiled verified colour database (or a future independently validated colour-data bundle with provenance) and passes record validation; no other code path may set it.
- Registration/discovery never mutates the verified colour database and never synthesizes RGB/HSV/Oklab/variance/roughness/emission values.
- Unknown metadata/category remains explicitly `unknown`/unclassified. Never infer full-cube, non-interactive, unaffected-by-gravity, safe-to-replace, or Shape Lock compatibility from identifier or display name.
- Missing/stale/invalid optional cached registry state must be recoverable by re-running enumeration through the adapter; cache is never authoritative.

## 4. Verified colour record (immutable, Phase 3 implemented)

Compiled `palette_db.js` records are keyed by canonical ID and are read-only at runtime. The generated `PaletteEntry` schema is:

```text
PaletteEntry
  id: string                       # canonical block identifier
  lab: [L, a, b]                   # Oklab [0..1, chroma]
  hsv: [h, s, v]                   # h in [0,360), s/v in [0,1]
  v: number                       # verified texture luminance variance in [0,1]
  flags: number                   # PaletteFlags bitmask
  familyKey?: string              # verified only
  stateKeys?: readonly string[]   # verified only; Shape Lock requires matching state compatibility
```

`createPaletteColorSource()` validates these into `VerifiedColorRecord`s (adding reconstructed sRGB bytes from verified HSV, Oklab, variance and provenance). `PALETTE_METADATA` records schema version, entry count, target/shortfall, source URL/version/date, license, measurement method, transformation parameters and flags; `PALETTE_OUTPUT_SHA256` is the entries hash. Provenance in Phase 3 is `MCBlockColors`, MIT, version `e8b3f57cdd012ada1344d20efce4c157602ecb83`.

- Runtime registry reads these records by canonical ID; it never writes them or derives new records at runtime.
- A block absent from this database remains registered in the runtime registry as `color_unverified`; it is shown in selector/catalogue with a clear indicator.
- Colour-critical features (Oklab gradient, HSV/brightness/contrast remapping, dithering, similarity ranking, AO colour shading, colour-based replacement) consume only registered, `color_verified` records satisfying required flags/metadata and exclude `color_unverified` by default.
- Any explicit fallback mode must be off by default, clearly labelled as unverified/non-colour-measurement behaviour, and must not fabricate measurements. Neutral UI placeholder swatches must never be passed into colour math.

## 5. Versioned colour-data format (future extension only)

The offline bundled database remains the default. A versioned, independently validated colour-data bundle may be architected for future extension:

```text
ColorDataBundle (design only; no remote delivery implemented or claimed)
  schemaVersion: string           # explicit compatible version, validated
  createdBy?: string
  records: VerifiedColorRecord[]  # each with provenance/license/measurementMethod
  checksum: string                # deterministic integrity/validation value
  validation: schema/range/duplicate/rounding/ordering/provenance checks
```

- Independent validation must verify schema/version, ranges, duplicate IDs, rounding, ordering/checksum, provenance, licensing, and measurement method before any record can produce `color_verified`.
- Build-time validation may compile/verify a bundled versioned dataset when configured; this still never generates a fixed runtime block list.
- No remote connectivity, companion server, account requirement, unsupported networking API, or automatic remote colour updates are implemented or claimed. A remote delivery mechanism may be considered only if a genuinely supported, secure client-side mechanism is identified and explicitly approved by the developer.

## 6. Ownership by phase

| Phase | Schema scope |
| --- | --- |
| Phase 1 | Complete: scaffold/compiler/tests/CI only; no palette data, no registry code, no colour records. |
| Phase 2 (complete) | Adapter discovery provider/probes and pure `src/blocks/*` typed registry/discovery/metadata/classification/compatibility/library implemented with injected fakes and tests; registry is populated at runtime by a deferred bounded discovery job; no palette data/colour records/colour UI yet. |
| Phase 3 (complete, pending Checkpoint 2) | Verified colour compiler + immutable `palette_db.js` (221 entries, shortfall 279), pure colour math, registry-backed catalogue, default `color_unverified` exclusion, dynamic-block/no-rebuild acceptance tests, per-position `blockMap` fills. |
| Phase 4 | Wire all selectors/catalogues/filters/favourites/tool pickers/brushes through registry capability checks; keep catalogues responsive. |
| Phase 5 | Large synthetic registry/discovery/offline/recovery/performance evidence and hardening. |
| Phase 6 | Final acceptance audit: discover/register an unbundled block at runtime, expose searchable/filterable without rebuild, keep it `color_unverified`, exclude from colour math, and document limitations. |
