# Meadows Drive — World Expansion Plan

This document outlines the architecture, modular folder structure, world coordinates, performance strategy, and step-by-step milestones to expand **Meadows Drive** into a multi-region open-world driving experience. Each milestone is designed to be implemented, type-checked, built, and manually verified independently.

---

## 1. Target Folder Structure

Separating shared core systems, reusable prop/mesh factories, and region-specific modules keeps the codebase maintainable as the world grows:

```text
src/
├── audio/
│   └── SoundEngine.ts                # Howler.js audio manager (engine, surface loops, ambience, SFX)
├── components/
│   ├── HudOverlay.tsx                # HUD: speed, region/surface badge, audio mute, camera/reset
│   ├── LoadingScreen.tsx
│   └── WorldCanvas.tsx
├── types/
│   └── world.ts                      # RegionId, SurfaceType, RoadSpec, SignSpec, TelemetrySnapshot
└── world/
    ├── WorldEngine.ts                # Main Three.js loop, camera/mouse-look, input, orchestration
    ├── carPhysics.ts                 # Driving physics, spatial-grid colliders, surface grip/drag
    ├── terrainMath.ts                # World bounds, region queries, elevation, road/surface queries
    ├── builders/
    │   ├── createCar.ts              # Player vehicle rig
    │   ├── createEnvironment.ts      # Sun/sky/fog/drifting fog wisps + dynamic shadow frustum
    │   └── createTerrainAndWater.ts  # Biome-colored terrain mesh & world water rig
    ├── shared/
    │   ├── geometryMerge.ts          # Geometry normalization, merge & disposal helpers
    │   ├── foliageFactory.ts         # Reusable instanced trees (pine, oak, palm, snow-pine) & rocks
    │   ├── buildingFactory.ts        # Reusable low-poly houses, cottages, cabins, stalls
    │   ├── roadBuilder.ts            # Reusable spline road/curb/lane/guardrail/cobblestone/tunnel meshes
    │   ├── signageBuilder.ts         # Canvas-textured highway & wooden directional signboards
    │   └── particles.ts              # Pre-allocated pooled surface & skid particle system
    └── regions/
        ├── types.ts                  # RegionDefinition, RegionBuildResult, ExclusionZone
        ├── index.ts                  # Registry aggregating all regions, colliders, and update hooks
        ├── meadows-region/
        │   ├── index.ts              # Central starting meadows
        │   ├── createMeadowsRoads.ts # Inner meadows loops & arch bridge
        │   ├── createMeadowsHouses.ts# Meadows cottages
        │   ├── createMeadowsFoliage.ts# Meadows trees & rocks
        │   └── landmarks.ts          # Covered bridge spanning the north meadows creek/river
        ├── highway-network/
        │   ├── index.ts              # Inter-region 4-lane highway ring, bridges & 2-lane connectors
        │   └── signs.ts              # Junction signboards pointing to all regions & highways
        ├── coast-region/
        │   ├── index.ts              # Southern coastal loop road + sandy beach + coastal palms/rocks
        │   └── landmarks.ts          # Lighthouse with rotating beam on rocky headland
        ├── mountain-region/
        │   ├── index.ts              # Northern mountain switchbacks + drive-through hill tunnel
        │   └── landmarks.ts          # Tunnel portals, interior lighting & mountain overlook
        ├── lake-region/
        │   ├── index.ts              # Eastern lakeside village + cobblestone plaza + shoreline
        │   └── landmarks.ts          # Driveable wooden pier/dock, boats & rotating-blade windmill
        ├── pine-forest-region/
        │   └── index.ts              # Northern/NE/NW dense instanced pine forest & winding forest trails
        └── snow-region/
            ├── index.ts              # Western elevated snow plateau, frost pines & snowbanks
            └── landmarks.ts          # Snowman cluster & alpine cabin
```

---

## 2. World Map, Coordinates & Road Layout

Expanding from `WORLD_SIZE = 280` (`PLAYABLE_RADIUS = 92`) to **`WORLD_SIZE = 720`** (`PLAYABLE_RADIUS = 310`):

### Region Footprints & Elevation

- **Center `(0, 0)` — Sunny Meadows (`meadows`)**: Radius `~100`. Existing starting valley (`x = 18, z = 24`), meandering river along `x ≈ -1.5`, east/west meadows loops, arch bridge (`z = 0`), and a **covered bridge** spanning the river near `z = -58` (or north creek branch).
- **Connecting Highway Ring (`highway`)**: A smooth **4-lane** main highway ring around radius `~135–155` (`HIGHWAY_HALF_WIDTH = 8.4`, 2 lanes per direction with double-yellow center line, dashed white lane dividers, and outer guardrails), crossing the river via **highway bridges** at North (`z ≈ -135`) and South (`z ≈ +145`). **2-lane** regional connector roads (`ROAD_HALF_WIDTH = 4.2`) branch off from the highway at four main interchanges with **directional signboards**.
- **South `(0, +160..+305)` — Coastal Loop & Sandy Beach (`coast`)**: Terrain slopes smoothly into the **Southern Sea** (`z > 245` below `WATER_LEVEL`). Includes a **sandy beach** (`'sand'`), scenic **coastal loop** road (`z ≈ 180..240`), coastal rocks/palms, and a **lighthouse** on a rocky headland (`x ≈ 72, z ≈ 252`) with a rotating beacon.
- **North `(0, -145..-300)` — Pine Forest & Mountain Switchbacks (`pine-forest`, `mountains`)**:
  - **Pine Forest (`pine-forest`)**: Dense instanced pine woods (`z ≈ -125..-220`, flanking east and west of the central mountain ridge) with a winding 2-lane forest trail.
  - **Mountain Switchbacks & Hill Tunnel (`mountains`)**: Rises smoothly up a northern peak (`z ≈ -200..-295`, peak `y ≈ 22`). A 2-lane **mountain switchback** road climbs the slope to a scenic overlook, while a **drive-through hill tunnel** cuts straight through the mountain base (`y ≈ 4..5`) with arched stone portals, interior lights, and wall colliders.
- **East `(+150..+300, 0)` — Lakeside Village, Cobblestone & Windmill (`lake`)**: Basin carved around `(225, 0)` forming a wide eastern lake (`WATER_LEVEL`). West shore (`x ≈ 165..195`) hosts a **cobblestone** village plaza & 2-lane cobblestone loop (`'cobblestone'`), lakeside cottages, a driveable **wooden pier & dock** extending onto the water, moored boats, and a **windmill with rotating blades** on a grassy knoll (`x ≈ 188, z ≈ -48`).
- **West `(-150..-300, 0)` — Frost Peak / Snow Region (`snow`)**: Elevated snowy highland (`x < -150`, rising to `y ≈ 6..12`) with `'snow'` terrain & snow-dusted 2-lane roads, snow-laden instanced pines, snowbanks, localized falling snow, an alpine cabin, and **snowmen** landmarks.

### River & Water Continuity

- The central meandering river originates in the northern foothills (`z ≈ -155`) and flows south through Sunny Meadows into the Southern Sea (`z > 235`), while the Eastern Lake occupies its own carved basin at `(+225, 0)`.
- Updating `createTerrainAndWater.ts` to use a world-spanning GPU-animated water plane (since all dry terrain in `getTerrainHeight` stays `>= 0.02`, above `WATER_LEVEL = -0.65`) renders the river, Southern Sea, and Eastern Lake in a single draw call.

---

## 3. Core Architecture, Performance & Reusability Rules

1. **Multi-Width & Elevated Road Registry (`terrainMath.ts`)**:
   - Generalize road proximity queries to support variable `halfWidth` (`8.4` for 4-lane highway, `4.2` for 2-lane roads/tunnels/bridges), variable per-sample elevation `y` (for mountain switchbacks, bridges, and ramps), `surface: SurfaceType`, and `isTunnel` flags.
   - Terrain flattening under land roads blends toward the **matched road sample's `y`** (instead of `0.0`), except inside tunnel segments (`isTunnel = true`) where the mountain hill rises _over_ the tunnel roof.
2. **Tunnel Camera Clearance (`WorldEngine.ts`)**:
   - When `carState.surface === 'tunnel'`, `computeDesiredCamera()` caps chase camera elevation below the tunnel ceiling and skips terrain-height push-up so the camera never snaps onto the top of the hill above the tunnel.
3. **Instancing & Geometry Merging**:
   - Use `THREE.InstancedMesh` for repeated trees (oak, pine, palm, snow-pine), boulders, snowbanks, guardrail posts, and sign posts.
   - Use `mergeAndDisposeGeometries` for static regional structures (houses, piers, tunnel liners, cobblestone plazas, road ribbons).
4. **Spatial Hash Grids**:
   - Both `ColliderGrid` (`carPhysics.ts`) and `ROAD_GRID` (`terrainMath.ts`) cover `[-360, 360]` for $O(1)$ per-step lookups regardless of total world prop/road count.
5. **Pooled Particles & Clean Disposal**:
   - Pre-allocate a fixed-size `THREE.InstancedMesh` (or `THREE.Points` with `disposeObjectTree` support) for surface dust/splash/snow/smoke particles with zero per-frame allocations.
   - Update ambient life only within active range of the car/camera.
6. **Howler.js Procedural Audio Buffers**:
   - Generate seamless looping WAV Blob URLs in memory for engine hum, surface tire loops, and regional ambience played via `howler` (`Howl`), avoiding external asset dependencies and ensuring clean unlock on first user interaction + full cleanup on `dispose()`.

---

## 4. Implementation Milestones

### [x] Milestone 1: Core Refactor, Expanded World Bounds & Region Architecture

**Goal**: Prepare the engine and folder structure for a multi-region world without breaking existing gameplay.

- **Completed Tasks**:
  - Expanded `WORLD_SIZE` (`720`) and `PLAYABLE_RADIUS` (`310`) in `src/world/terrainMath.ts`; generalized `ROAD_GRID` and `ColliderGrid` (`src/world/carPhysics.ts`) to cover `[-360, 360]`.
  - Added `RegionId`, expanded `SurfaceType`, and added `region` to `TelemetrySnapshot` in `src/types/world.ts`.
  - Created `src/world/regions/types.ts`, `src/world/regions/index.ts`, and `src/world/shared/geometryMerge.ts`; migrated meadows builders into `src/world/regions/meadows-region/`.
  - Added region badge display to `HudOverlay.tsx` and surface dot styles to `index.css`.
- **Verification**: `pnpm typecheck`, `pnpm check`, and `pnpm build` passed.

---

### [x] Milestone 2: Road Registry, 4-Lane Highway Network, 2-Lane Connectors & Signboards

**Goal**: Build the multi-width road system, inter-region 4-lane highway ring, 2-lane connectors, and readable directional signboards.

- **Tasks**:
  - Upgrade `terrainMath.ts` road segments to carry `{ halfWidth, surface, isBridge, isTunnel }` and support smooth per-sample elevation `y` + terrain flattening to road `y`.
  - Extract reusable spline mesh builder into `src/world/shared/roadBuilder.ts` supporting:
    - **4-lane highway** (`HIGHWAY_HALF_WIDTH = 8.4`): double-yellow center line, 2 dashed lane dividers, outer shoulders/curbs, and guardrails.
    - **2-lane regional roads** (`ROAD_HALF_WIDTH = 4.2`): dashed center line and curbs.
    - **Highway bridges** spanning the river crossings at the north and south highway intersections.
  - Implement `src/world/regions/highway-network/index.ts` linking central Meadows to North, East, South, and West region connectors.
  - Create `src/world/shared/signageBuilder.ts` (crisp canvas-textured highway green signs & wooden region signs with post colliders) and place junction signs in `src/world/regions/highway-network/signs.ts`.
  - Expand water mesh in `createTerrainAndWater.ts` to cover the world water level cleanly.
- **Manual Verification**:
  - Drive from Sunny Meadows onto the 4-lane highway loop; verify 4-lane markings, double-yellow center line, smooth bridge transitions over the river, and 2-lane connectors.
  - Read directional signboards at each interchange and verify signpost pole collisions.

---

### [x] Milestone 3: Coastal Loop, Sandy Beach & Lighthouse Landmark

**Goal**: Build the Southern coastal region.

- **Tasks**:
  - Shape southern terrain in `terrainMath.ts` (`z > 145`) with a sandy shoreline sloping smoothly into the Southern Sea (`z > 245` below `WATER_LEVEL`).
  - Update `createTerrainAndWater.ts` vertex coloring using biome/region helpers so the southern beach renders warm golden sand (`'sand'` surface).
  - Create reusable coastal palms/shrubs in `src/world/shared/foliageFactory.ts`.
  - Implement `src/world/regions/coast-region/index.ts` with a 2-lane **coastal loop** road, driftwood/rocks, and palm trees.
  - Implement `src/world/regions/coast-region/landmarks.ts` featuring a **lighthouse** on a rocky headland with a rotating light beam.
  - Tune `'sand'` surface drag and steering response in `carPhysics.ts`.
- **Manual Verification**:
  - Follow highway signs south to the Coast; drive the 2-lane coastal loop, drive onto the sandy beach (verify `'sand'` HUD badge and sand drag), and watch the lighthouse beacon rotate.

---

### [x] Milestone 4: Pine Forest, Mountain Switchbacks & Hill Tunnel

**Goal**: Build the Northern pine forest and alpine mountain region with elevated switchbacks and a drive-through tunnel.

- **Tasks**:
  - Add reusable instanced pine tree builders to `src/world/shared/foliageFactory.ts`.
  - Implement `src/world/regions/pine-forest-region/index.ts` with dense instanced pine woods and winding 2-lane forest trails.
  - Shape northern mountain terrain in `terrainMath.ts` with an elevated ridge, climbing 2-lane **mountain switchbacks** to an overlook, and a **tunnel through a hill** (skipping terrain flattening above tunnel segments and returning `'tunnel'` surface with tunnel floor `y`).
  - Implement `src/world/regions/mountain-region/index.ts` and `landmarks.ts` (stone tunnel portals, arched tunnel interior mesh, interior warm lights, and wall colliders along the tunnel bore).
  - Update `computeDesiredCamera()` in `WorldEngine.ts` to handle tunnel ceiling clearance without snapping above the hill.
- **Manual Verification**:
  - Drive north through the Pine Forest, climb the mountain switchbacks to the overlook, and drive through the hill tunnel in both directions.
  - Verify chase camera and mouse-look stay cleanly inside the tunnel.

---

### [ ] Milestone 5: Lakeside Village, Cobblestone Plaza, Wooden Pier, Windmill & Covered Bridge

**Goal**: Build the Eastern lake region and architectural landmarks.

- **Tasks**:
  - Carve the Eastern Lake basin around `(225, 0)` in `terrainMath.ts` and add `'cobblestone'` road/plaza support.
  - Create reusable village cottages/market stalls in `src/world/shared/buildingFactory.ts`.
  - Implement `src/world/regions/lake-region/index.ts` with a **cobblestone** village plaza and 2-lane lakeside roads, clustered cottages, and shoreline trees.
  - Implement `src/world/regions/lake-region/landmarks.ts` with a driveable **wooden pier & dock** over the lake, moored rowboats, and a **windmill with rotating blades**.
  - Add a **covered bridge** landmark in `src/world/regions/meadows-region/landmarks.ts` spanning the northern meadows river/creek.
- **Manual Verification**:
  - Drive east to Lakeside Village; drive across the cobblestone plaza and out onto the wooden pier, verify windmill blades rotate smoothly, and drive through the covered bridge in Sunny Meadows.

---

### [ ] Milestone 6: Snow Region & Snowmen

**Goal**: Build the Western snow region.

- **Tasks**:
  - Shape western highland elevation and snow biome blending (`x < -150`) in `terrainMath.ts` and `createTerrainAndWater.ts` (`'snow'` surface).
  - Add snow-laden instanced pines and snowbank mounds via `src/world/shared/foliageFactory.ts`.
  - Implement `src/world/regions/snow-region/index.ts` with snow-dusted 2-lane roads and localized falling snow particles.
  - Implement `src/world/regions/snow-region/landmarks.ts` with **snowmen** (stacked spheres, carrot nose, hat, scarf, stick arms, colliders) and an alpine cabin.
  - Tune `'snow'` surface physics (slightly reduced lateral grip / gentle drift feel) in `carPhysics.ts`.
- **Manual Verification**:
  - Drive west into Frost Peak; verify snow biome transition, snow handling/grip, localized snowfall, snow-covered pines, and snowman landmarks.

---

### [ ] Milestone 7: Ambient Life & Surface Feedback Particles

**Goal**: Make every region feel alive and give tactile visual feedback while driving.

- **Tasks**:
  - Build a pre-allocated pooled particle system (`src/world/shared/particles.ts`) integrated into `WorldEngine.ts` (and `disposeObjectTree`), emitting from rear wheels:
    - Dust/gravel puffs on `'road'`, `'highway'`, `'cobblestone'`, `'tunnel'`
    - Grass/petal flecks on `'meadow'`
    - Sand spray on `'sand'`
    - Snow spray on `'snow'`
    - Water splashes on `'shore'`
    - Tire smoke when braking hard (`isBraking` at speed)
  - Add distance-culled **ambient life** per region:
    - Circling gulls near Coast & Lake, fluttering butterflies/songbirds in Meadows & Pine Forest, and gentle lake surface ripples/fireflies near dusk/shade.
- **Manual Verification**:
  - Drive across all surface types and test hard braking to verify distinct particle effects and smooth frame rates.
  - Spot ambient gulls, birds, and butterflies across regions.

---

### [ ] Milestone 8: Howler.js Audio Soundscape & Final Polish

**Goal**: Add dynamic audio using `howler` and perform final performance and UX polish.

- **Tasks**:
  - Install `howler` and `@types/howler`.
  - Implement `src/audio/SoundEngine.ts` using procedural WAV buffers loaded into `Howl` instances (unlocked on first user input, cleanly disposed on unmount):
    - Speed- and throttle-reactive engine loop (pitch & volume modulation).
    - Crossfaded tire/surface loops (`road`/`highway`, `cobblestone`, `meadow`, `sand`, `snow`, `shore` splash).
    - Regional ambient soundscapes (coastal surf, pine/mountain wind, meadow/lake birdsong).
    - Collision thud and handbrake skid SFX.
  - Add an accessible Mute / Audio toggle button in `HudOverlay.tsx` (e.g., `M` shortcut + button).
  - Run `pnpm typecheck`, `pnpm check`, `pnpm build` and audit draw calls / performance across all regions.
- **Manual Verification**:
  - Verify audio unlocks cleanly on first key/pointer interaction, test engine pitch response, surface audio transitions, regional ambience, mute toggle (`M`), and complete a full loop across all 7 regions.
