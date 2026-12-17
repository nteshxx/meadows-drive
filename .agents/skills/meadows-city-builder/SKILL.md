---
name: meadows-city-builder
description: >-
  Project-specific guide for converting Meadows Drive into the 4000m x 4000m
  7-zone low-poly open-world city. Use whenever editing terrain, roads, bridges,
  tunnels, buildings, boats, foliage, or rendering settings in this repository.
---

# Meadows City Builder

Follow these project conventions when building or modifying the 3D world in `src/world/`.

## Blueprint-to-World Coordinates

All master blueprints (`assets/blueprint.png`, `assets/road_network.png`, `assets/topology_blueprint.png`, `assets/techinal_details_of_map.md`) use $X_{\text{bp}}, Y_{\text{bp}} \in [0, 1000]$ at $4\,\text{m}$ per unit:

- `worldX = (bpX - 500) * 4` (`-2000` West to `+2000` East)
- `worldZ = (500 - bpY) * 4` (`-2000` North to `+2000` South)

Check `assets/references/` before writing geometry for any building, bridge, boat, vehicle, or landmark so silhouettes and color palettes match `assets/map_top_view.png`.

## Visual & Performance Standards

- **Triangle Budget**: Target `350K–500K` total scene triangles.
- **Instancing & Merging**: Use `THREE.InstancedMesh` for repeated trees, rocks, containers, streetlights, vehicles, and props; use `mergeAndDisposeGeometries` in `src/world/shared/geometryMerge.ts` for static regional structures.
- **Flat-Shaded Realism**: Keep `flatShading: true`, apply baked vertex ambient occlusion on wall-to-plinth bases and roof eaves, use slope-based cliff coloring on steep terrain triangles, and contrast reflective glass (`roughness: 0.15, metalness: 0.75`) against matte stone/concrete (`roughness: 0.9`).
- **Spatial Grids & Camera**: Keep `ROAD_GRID` (`src/world/terrainMath.ts`) and `ColliderGrid` (`src/world/carPhysics.ts`) aligned to `[-2000, 2000]` bounds, and preserve tunnel camera ceiling clearance in `WorldEngine.ts`.

## Verification

After any code change, run:

1. `pnpm typecheck`
2. `pnpm check`
3. `pnpm build`
