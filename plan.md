# Meadows Drive — Complete City & Open-World Conversion Plan

This plan replaces the previous Meadows Drive expansion plan. Its goal is to **convert the current prototype map into the full 7-zone open-world city & driving map** defined in the `assets/` blueprints, **first generating clean low-poly visual reference sheets via Nano Banana** (stored under `assets/references/`), and then **building the entire 3D world in small, independently verifiable milestones**.

---

## 1. Master Reference Files (`assets/`)

| File                                | Purpose                                                                                                                                          |
| :---------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets/techinal_details_of_map.md` | World dimensions ($4000\,\text{m} \times 4000\,\text{m}$), $350\text{K–}500\text{K}$ triangle budget, 7 zone coordinates, 3-tier road hierarchy. |
| `assets/map_top_view.png`           | Full-color low-poly isometric illustration defining color palette, architectural style, boats, props, and landmarks.                             |
| `assets/blueprint.png`              | Annotated $0\text{–}1000$ grid master blueprint with W–E elevation cross-section (`0m–2400m`), biome matrix, and road profiles.                  |
| `assets/road_network.png`           | Isolated $0\text{–}1000$ schematic of all 4-lane expressways, 2-lane roads, off-road trails, bridges, tunnels, interchanges, and roundabouts.    |
| `assets/topology_blueprint.png`     | Isolated $0\text{–}1000$ topographic contour map (`50m` minor / `250m` index contours), shorelines, river/lake basins, cliffs, and peaks.        |

---

## 2. World Scale, Aesthetic & Coordinate Mapping

- **World Dimensions**: $4000\,\text{m} \times 4000\,\text{m}$ ($16\,\text{km}^2$ total area), expanding the current `WORLD_SIZE = 720` (`PLAYABLE_RADIUS = 310`) world.
- **Blueprint-to-Three.js Coordinate Transform**:
  - Blueprint coordinates use $X_{\text{bp}}, Y_{\text{bp}} \in [0, 1000]$ (where $1\text{ unit} = 4\,\text{m}$).
  - Mapping to centered Three.js world coordinates $(x, z) \in [-2000, +2000]$:
    - $x = (X_{\text{bp}} - 500) \times 4$ (West `= -2000`, East `= +2000`)
    - $z = (500 - Y_{\text{bp}}) \times 4$ (North `Y_bp = 1000` $\rightarrow z = -2000$; South `Y_bp = 0` $\rightarrow z = +2000$)
  - _Note_: Elevation (`0m–2400m` on the blueprint poster) should be scaled cleanly for fun, driveable grades (e.g., `~0m` sea level, `~12–30m` plateaus/mesas, `~80–160m` alpine summits) while preserving the exact contour silhouettes in `topology_blueprint.png`.
- **Visual Style**: Flat-shaded, faceted low-poly geometry (`flatShading: true`, crisp faceted terrain & water triangles, modular props, no photoreal textures).
- **Performance Budget**: **$350\text{K–}500\text{K}$ total triangles**, instanced foliage/props/vehicles, merged static city blocks, spatial-hash colliders and road lookups.

### Visual Realism & Rendering Fidelity Standards (Matching `map_top_view.png`)

1. **Lighting, Shadows & Vista Scale**:
   - Upgrade `sunLight.shadow.mapSize` to `2048×2048` (with wider shadow coverage or near+far shadow framing) so skyscrapers, bridges, and canyons cast crisp daylight shadows.
   - Strengthen warm-sun vs. cool-sky bounce split (`HemisphereLight` + PMREM `createDaylightEnvMap`) so adjacent polygon faces separate cleanly into warm sunlit and cool shaded tones.
   - Expand `camera.far` (`1800–2400`) and lighten `FogExp2` (`~0.00045`) with warm horizon mist so distant alpine peaks, downtown towers, and castle plateaus stay readable across the `4000 m` vista.
2. **Baked Vertex Ambient Occlusion (0 GPU Cost)**:
   - Darken vertex colors slightly along wall-to-plinth bases, under roof overhangs/eaves, inside bridge arches, and around tunnel portals for a soft Blender/EEVEE contact-shadow look.
3. **Slope-Based Terrain & Shoreline Foam**:
   - Color steep triangle normals (`ny < 0.72`) automatically as faceted alpine granite, desert sandstone strata, or coastal headland cliffs.
   - Paint shallow underwater terrain turquoise-sand and add a bright shoreline foam rim where water depth is `< 0.8 m` (beaches, islets, piers, dam plunge pool).
   - Ground Downtown/Port with crisp concrete block pads and Farmland with alternating geometric crop-field triangles.
4. **Layered Silhouettes & Material Contrast**:
   - Build skyscrapers with ground podiums, protruding concrete/terracotta ribs, recessed reflective glass bays (`roughness: 0.15, metalness: 0.75` vs. matte `roughness: 0.9` concrete), stepped crowns, and rooftop HVAC/spires.
   - Seat urban buildings on raised concrete sidewalks with curbs, crosswalks, planter trees, streetlamps, and instanced micro-props.

---

## 3. Complete Inventory of Everything on the Map

Every element observed across `map_top_view.png`, `blueprint.png`, `road_network.png`, `topology_blueprint.png`, and `techinal_details_of_map.md`:

### A. Natural Terrain & Waterways

1. **Southern Sea / Coastal Bay** (`X: 0–550, Y: 0–220`): Shallow turquoise shoreline, sandy beaches, rocky coastal reefs/islets, western lighthouse headland.
2. **Eastern Cargo Harbor Bay** (`X: 780–1000, Y: 450–700`): Deep-water port basin with concrete quay walls and shipping channel.
3. **Central Meandering River** (`X: 330–450, Y: 120–1000`): Flows south from the northern valley past Downtown into the Central Lake and out to the Southern Sea.
4. **Central Lake & Island** (`X: 380–460, Y: 300–370`): Widened river basin with a small rocky/forested island in the center.
5. **Mountain Dam Reservoir** (`X: 190–260, Y: 550–640`): High-elevation alpine lake held back by a curved dam with a waterfall/spillway feeding the main river.
6. **Alpine Peaks & Cliffs** (`X: 0–350, Y: 500–1000`): Steep snow-capped faceted peaks, rocky escarpments, ski slopes, and foothills.
7. **Desert Canyons, Mesas & Buttes** (`X: 700–1000, Y: 0–450`): Stepped red/ochre sandstone mesas, deep gorge/canyon, flat badland basin.
8. **Castle Plateau / Highlands** (`X: 650–900, Y: 750–1000`): Elevated forested hill/plateau with terraced slopes.

### B. Road, Rail, Bridge & Tunnel Network

1. **4-Lane Divided Expressways / Highways**:
   - North–South Mountain Route (`X: 550–620, Y: 700–1000`)
   - Downtown Loop & Cloverleaf / Stacked Interchanges (`X: 360–640, Y: 380–820`)
   - Port Expressway Spur (`X: 600–800, Y: 540–600`)
   - Coastal–Desert Southern Highway (`X: 100–960, Y: 100–300`)
2. **2-Lane Regional & Scenic Roads**:
   - Downtown urban grid streets & avenues
   - Northern civic ring loop (`X: 440–540, Y: 740–810`)
   - Alpine mountain switchbacks (`X: 60–320, Y: 400–840`)
   - Coastal promenade & marina village streets (`X: 70–440, Y: 100–250`)
   - Rural farmland winding country lanes (`X: 500–740, Y: 150–520`)
   - Castle Highlands winding autumn forest road (`X: 680–880, Y: 700–900`)
   - Desert canyon loop road (`X: 750–960, Y: 120–420`)
3. **Off-Road / Dirt & Gravel Trails**:
   - Alpine pass & foothill trails (`X: 100–320, Y: 320–720`)
   - Castle highland dirt loop (`X: 720–860, Y: 740–900`)
   - Canyon & desert badlands trails (`X: 700–920, Y: 50–360`)
4. **Bridges & Viaducts**:
   - **Twin-Tower Red Suspension Bridge** (`X: 320–400, Y: 680–720`) spanning the northern river gorge
   - **Downtown River Arch & Girder Bridges** (3 crossings along `X: 310–400, Y: 500–760`)
   - **Elevated Highway Flyovers** crossing the Central Lake neck (`Y: 380–450`)
   - **Coastal Harbor / Bay Truss Bridge** (`X: 440–510, Y: 210–250`) & **River-Mouth Bridge** (`X: 500–560, Y: 120–160`)
   - **Desert Canyon Steel Arch Bridge** (`X: 850–900, Y: 350–400`)
   - **Covered Wooden Bridge** in the Rural Valley (`X: 680–740, Y: 140–180`)
5. **Subterranean Tunnels**:
   - 4+ **Arched Stone/Concrete Mountain Tunnels** along the alpine switchbacks and coastal-to-alpine connector (`X: 80–240, Y: 350–840`) with interior lighting and wall colliders.
6. **Rail Infrastructure**:
   - **Port Freight Rail Line** running from the cargo docks (`X: 740–950, Y: 560–700`) northeast along the industrial corridor.

### C. Buildings & Landmarks by Zone

1. **Zone 01 — Central Metropolis / Downtown**:
   - Tall tapered blue-glass centerpiece skyscraper + cluster of modern glass, concrete, and stepped skyscrapers (15–25 distinct modular tower variants)
   - Mid-rise commercial blocks, apartments, and civic buildings (northern downtown loop)
   - **Oval Sports Stadium** (tiered bowl, roof rim, lit green pitch)
   - **Central Urban Park** (trees, walkways, lawns)
   - **Toll Plaza / Highway Gantries** & **Suburban Gas Station / Strip** south of downtown
   - **Central Lake Island Villa / Shrine** (`X: 430, Y: 330`)
2. **Zone 02 — Alpine Peaks & Snow Pass**:
   - **High-Altitude Astronomical Observatory** (white dome + cylindrical base, `X: 290, Y: 800`)
   - **Mountain Concrete Arch Dam** with spillway & waterfall (`X: 250, Y: 590`)
   - **Ski Chalets & Alpine Timber Lodges** (snow-capped pitched roofs)
3. **Zone 03 — Coastal Resort & Marina**:
   - **Red-and-White Striped Lighthouse** with rotating beacon on western rocky headland (`X: 75, Y: 175`)
   - **Marina Finger Docks & Wooden Fishing Pier**
   - **Beachfront Resort Hotels, Shops, Promenade Cafes & Coastal Cottages**
   - Beach umbrellas, palm clusters, boardwalk railings
4. **Zone 04 — Rural Valley & Farmland**:
   - **Traditional Windmills** (rotating sails)
   - **Red Barns, Grain Silos & Farmhouses**
   - **Country Village Church with Steeple** + small cluster of rural cottages
   - **Patchwork Crop Fields & Terraced Vineyards** (wheat, green row crops, plowed plots)
5. **Zone 05 — Canyon & Desert Badlands**:
   - **Roadside Motel, Diner & Gas Station** with neon/roadside signage & highway billboards
   - **Wind Farm** (row of white 3-blade wind turbines along eastern ridge)
   - **Roadside Dinosaur Sculptures** (large green low-poly sauropod & theropod statues)
6. **Zone 06 — Industrial Port & Cargo Harbor**:
   - **Ship-to-Shore Gantry Cranes** (yellow & red rail-mounted harbor cranes)
   - **Stacked Shipping Containers** (modular red, blue, orange, teal containers)
   - **Brick Factories with Smokestacks, Warehouses & Cylindrical Storage Tanks/Silos**
7. **Zone 07 — Castle Highlands**:
   - **Medieval Stone Castle / Fortress Ruins** (crenellated corner towers, stone keep, curtain walls, gatehouse)

### D. Boats, Ships, Trains & Vehicles

1. **Harbor & Sea Ships**:
   - **Large Container Cargo Ships** (hull, deckhouse bridge, stacked containers)
   - **Bulk Carrier / Coastal Freighter**
   - **Harbor Tugboats**
2. **Coastal & Marina Boats**:
   - **Luxury Motor Yacht / Cruiser**
   - **Marina Speedboats / Runabouts** (moored in slips)
   - **Sailboats** (white triangular sails)
   - **Wooden Rowboats / Fishing Skiffs**
3. **Rail & Road Traffic**:
   - **Freight Train** (diesel locomotive + colorful boxcars/flatcars)
   - **Ambient Traffic Vehicles**: Low-poly sedans, hatchbacks, SUVs/trucks, city buses, cargo semi-trucks (complementing the 4 player cars in `createCar.ts`).

### E. Foliage, Rocks & Street Props

- **Trees & Plants**: Snow-laden pines, alpine pines, green meadows oaks, autumn orange/gold/red deciduous trees, coastal palms, desert saguaro cacti, bushes, crop rows.
- **Rocks**: Alpine granite boulders, coastal dark headland rocks, red sandstone mesa boulders/spires.
- **Street & World Props**: Highway green overhead gantry signs, regional directional signs, guardrails, streetlights, traffic lights, billboards, fuel pumps, pier bollards, benches.

---

## 4. Phase 1 — Nano Banana Reference Image Generation Plan

Before writing 3D geometry code, we will use **Nano Banana** (`image-generator`) to generate clean, consistent **flat-shaded low-poly reference sheets** matching `assets/map_top_view.png`.

### Storage Structure

All generated reference images will be saved inside `assets/references/`:

```text
assets/references/
├── buildings/
│   ├── downtown_skyscrapers_sheet.png
│   ├── downtown_midrise_civic_sheet.png
│   ├── coastal_resort_houses_sheet.png
│   ├── rural_farm_village_sheet.png
│   ├── alpine_chalets_sheet.png
│   ├── desert_motel_gas_sheet.png
│   └── port_industrial_warehouses_sheet.png
├── landmarks/
│   ├── stadium_and_observatory_sheet.png
│   ├── castle_fortress_ruins_sheet.png
│   ├── lighthouse_and_windmill_sheet.png
│   ├── mountain_dam_and_tunnels_sheet.png
│   ├── bridges_collection_sheet.png
│   └── desert_dinosaurs_and_wind_turbines_sheet.png
├── boats-and-vehicles/
│   ├── harbor_cargo_ships_and_tugs_sheet.png
│   ├── marina_yachts_sailboats_sheet.png
│   ├── freight_train_and_cranes_sheet.png
│   └── traffic_vehicles_sheet.png
└── props-and-foliage/
    ├── biome_trees_and_cacti_sheet.png
    ├── containers_and_port_props_sheet.png
    └── road_furniture_and_signage_sheet.png
```

### Style Directive for Every Nano Banana Prompt

> _"Flat-shaded low-poly 3D asset reference sheet on a clean light-neutral studio background, isometric 3/4 view, crisp faceted polygons, vibrant stylized daylight colors matching `assets/map_top_view.png`, no text labels, clearly separated modular objects."_

### Generation Batches (20 Reference Sheets)

- **Batch 1 — Core City & Landmarks (6 sheets — `[x]` Complete)**:
  1. `[x]` `downtown_skyscrapers_sheet.png` (centerpiece tapered blue-glass tower, 5–6 modern/stepped skyscrapers)
  2. `[x]` `downtown_midrise_civic_sheet.png` (apartments, shops, toll booth, gas station, island villa)
  3. `[x]` `stadium_and_observatory_sheet.png` (oval sports stadium + domed mountain observatory)
  4. `[x]` `bridges_collection_sheet.png` (red suspension bridge, concrete arch bridge, steel canyon truss bridge, covered wooden bridge)
  5. `[x]` `mountain_dam_and_tunnels_sheet.png` (curved concrete arch dam with spillway + stone tunnel portal)
  6. `[x]` `castle_fortress_ruins_sheet.png` (medieval stone keep, towers, broken & intact walls)
- **Batch 2 — Regional Buildings & Landmarks (6 sheets — 1/6 Complete, Paused on Quota)**:
  7. `coastal_resort_houses_sheet.png` (resort hotels, beach cafes, low-rise pastel houses, wooden pier)
  8. `lighthouse_and_windmill_sheet.png` (red-white striped lighthouse + rural stone/wood windmill)
  9. `rural_farm_village_sheet.png` (red barn, silo, farmhouse, church with steeple, market stall)
  10. `[x]` `alpine_chalets_sheet.png` (3–4 snow-roofed timber ski lodges & cabins)
  11. `desert_motel_gas_sheet.png` (retro desert motel, diner, gas canopy, roadside billboard)
  12. `desert_dinosaurs_and_wind_turbines_sheet.png` (low-poly green sauropod & T-rex statues + 3-blade wind turbine)
- **Batch 3 — Port, Boats & Vehicles (5 sheets)**:
  13. `port_industrial_warehouses_sheet.png` (brick factories with smokestacks, warehouses, silos)
  14. `freight_train_and_cranes_sheet.png` (yellow/red gantry cargo cranes + diesel locomotive & freight cars)
  15. `harbor_cargo_ships_and_tugs_sheet.png` (container ship, bulk carrier, harbor tugboat)
  16. `marina_yachts_sailboats_sheet.png` (motor yacht, speedboats, sailboats, wooden rowboat)
  17. `traffic_vehicles_sheet.png` (sedan, hatchback, pickup/SUV, city bus, semi-truck)
- **Batch 4 — Foliage & Modular Props (3 sheets)**:
  18. `biome_trees_and_cacti_sheet.png` (green pine, snow pine, oak, autumn oak, palm, saguaro cactus, rocks)
  19. `containers_and_port_props_sheet.png` (shipping containers, cargo pallets, port bollards, fuel tanks)
  20. `road_furniture_and_signage_sheet.png` (streetlights, highway gantries, directional signs, guardrails, beach umbrellas)

---

## 5. Phase 2 — Small-Step 3D Build Plan (Converting Current Map $\rightarrow$ Complete City)

Each milestone below is scoped to stay small, keep the app runnable at every step, and pass `pnpm typecheck`, `pnpm check`, and `pnpm build`.

### [x] Step 1: Coordinate System, Expanded $4000\,\text{m}$ Terrain & Biome Coloring

- **Goal**: Replace the old `720m` radial layout in `terrainMath.ts` and `createTerrainAndWater.ts` with the exact $4000\,\text{m} \times 4000\,\text{m}$ (`[-2000, +2000]`) terrain matching `topology_blueprint.png`.
- **Tasks**:
  - Add blueprint coordinate helper `bpToWorld(bpX, bpY)` in `src/world/terrainMath.ts`.
  - Rebuild heightmap elevation functions: alpine northwest peaks, dam reservoir basin, central river channel, central lake & island, southern coast sea shelf, rural valley, eastern harbor bay, desert canyons/mesas, and castle highland plateau.
  - Update `WORLD_SIZE = 4000`, `PLAYABLE_RADIUS` / rectangular bounds `[-1960, 1960]`, and expand `ROAD_GRID` & `ColliderGrid` spatial hashes cleanly.
  - Update `RegionId` in `src/types/world.ts` to the 7 new zones (`downtown`, `alpine`, `coast`, `farmland`, `canyon`, `port`, `castle`, plus `highway`).
  - Update vertex colors in `createTerrainAndWater.ts` to match all 7 biomes (snow, alpine rock, grass, autumn turf, sand, red canyon sandstone, concrete port pad).

### [x] Step 2: Unified Waterways, Dam Reservoir & Water Surfaces

- **Goal**: Render the Southern Sea, Eastern Harbor, Central River, Central Lake, and elevated Mountain Dam Reservoir cleanly.
- **Tasks**:
  - Sea-level faceted low-poly water plane at `WATER_LEVEL` covering sea, harbor, river, and central lake.
  - Separate elevated water mesh for the Mountain Dam Reservoir (`Zone 02`) + animated/faceted waterfall spillway plane down the dam face.

### [x] Step 3: Complete Road, Highway, Bridge & Tunnel Skeleton

- **Goal**: Driveable road network across the entire $4000\,\text{m}$ map matching `road_network.png`.
- **Tasks**:
  - Define splines in a new `src/world/regions/road-network/` module: 4-lane expressways, downtown grid, interchanges/flyovers, 2-lane regional loops, and dirt/gravel off-road trails (`'dirt'` surface).
  - Build all major bridges in `roadBuilder.ts` / landmarks: **Red Suspension Bridge**, Downtown river bridges, elevated highway flyovers, Coastal bay bridges, **Canyon Steel Arch Bridge**, and **Covered Wooden Bridge**.
  - Build the **Mountain Tunnels** with stone portals, interior lights, wall colliders, and tunnel-camera clearance.
  - Place readable **Highway Gantry & Directional Signboards** (`signageBuilder.ts`) at major interchanges.

### [x] Step 4: Zone 01 — Central Metropolis / Downtown

- **Goal**: Populate the heart of the city (`X: 400–650, Y: 450–750`) using the Nano Banana building & stadium sheets.
- **Tasks**:
  - Extend `buildingFactory.ts` with modular flat-shaded skyscrapers, stepped towers, mid-rise blocks, and merged city-block geometry for low draw calls.
  - Build landmarks: centerpiece tapered glass tower, **Sports Stadium**, **Central Park**, northern civic district, toll plaza/gas stop, and **Central Lake Island Villa**.

### [x] Step 5: Zone 02 & Zone 07 — Alpine Snow Pass & Castle Highlands

- **Goal**: Complete the northern mountain and highland regions.
- **Tasks**:
  - **Zone 02 (Alpine)**: Build **Concrete Arch Dam**, **Astronomical Observatory**, **Ski Chalets**, snow pines, and cliff rocks.
  - **Zone 07 (Castle Highlands)**: Build **Medieval Fortress Ruins**, autumn foliage scatter (gold/orange/red/green instanced trees), and forest trail props.

### [x] Step 6: Zone 03 & Zone 04 — Coastal Resort, Marina & Rural Farmland

- **Goal**: Complete the southern coast and central-south valley.
- **Tasks**:
  - **Zone 03 (Coast)**: Build **Lighthouse** (rotating beam), **Marina Finger Docks & Pier**, resort hotels, beachfront cottages, palm trees, and beach umbrellas.
  - **Zone 04 (Farmland)**: Build patchwork crop fields & vineyards, **Windmills** (rotating blades), **Red Barns & Silos**, **Village Church**, and farmhouses.

### Step 7: Zone 05 & Zone 06 — Desert Badlands & Industrial Cargo Port

- **Goal**: Complete the eastern desert and harbor zones.
- **Tasks**:
  - **Zone 05 (Canyon/Desert)**: Build stepped sandstone mesas/buttes, **Roadside Motel & Gas Stop**, **Wind Farm** (rotating turbines), **Dinosaur Statues**, cacti, and billboards.
  - **Zone 06 (Port)**: Build concrete quay piers, **Gantry Cargo Cranes**, **Container Stacks** (instanced), **Factories & Warehouses**, and the **Freight Rail Spur**.

### Step 8: Boats, Ships, Freight Train & Ambient Road Traffic

- **Goal**: Bring the sea, harbor, rails, and highways alive using the Nano Banana vehicle/boat sheets.
- **Tasks**:
  - Create `src/world/shared/vesselFactory.ts` & `vehicleFactory.ts`.
  - Place moored/patrolling **Container Ships, Tugboats, Yachts, Speedboats, Sailboats, and Rowboats**.
  - Add animated **Freight Train** along the port rail line and spline-following **Ambient Road Traffic** with distance culling.

### Step 9: HUD Minimap / Region Tuning, Audio, Performance & Final Polish

- **Goal**: Ensure smooth 60 FPS driving and complete polish across the $16\,\text{km}^2$ map.
- **Tasks**:
  - Update `HudOverlay.tsx` region badges, surface indicators (`'dirt'`, `'port'`, etc.), and fast-travel/teleport spawn selector across the 7 zones (plus optional minimap overlay).
  - Tune `carPhysics.ts` surface grip/drag for `'dirt'` trails and bridge ramps; update `SoundEngine.ts` regional ambience for port, desert wind, city hum, and alpine wind.
  - Audit triangle count ($350\text{K–}500\text{K}$ target), draw calls, spatial-grid memory, and run full `pnpm typecheck`, `pnpm check`, `pnpm build`, and drive-test every zone.

---

## 6. Codebase Migration Notes (Current $\rightarrow$ Target)

| Current (`meadows-drive`)                                       | Target (Complete 7-Zone City)                                                                         |
| :-------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| `WORLD_SIZE = 720`, `PLAYABLE_RADIUS = 310`                     | `WORLD_SIZE = 4000`, `[-1960, 1960]` playable bounds                                                  |
| 7 small radial regions (`meadows`, `pine-forest`, `snow`, etc.) | 7 blueprint zones (`downtown`, `alpine`, `coast`, `farmland`, `canyon`, `port`, `castle`) + `highway` |
| Small cottages & stalls in `buildingFactory.ts`                 | Modular skyscrapers, stadiums, castles, factories, cranes, dams, observatories, barns, motels         |
| Small rowboats in `lake-region`                                 | Container ships, tugboats, yachts, speedboats, sailboats, rowboats + freight train                    |
| Manual `PLAN` single-region driving                             | 7-zone spawn/teleport points + full interconnected expressway, scenic, and off-road network           |
