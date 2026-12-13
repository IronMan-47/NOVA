# Crimson Compass Star — 3D Model Asset

Ready-to-use 3D asset modeled after the Crimson Compass Star & Blue Orbital Energy Rings concept.

## Included Files

| File | Format | Notes |
| --- | --- | --- |
| `crimson_compass_star.glb` | glTF 2.0 Binary | **Recommended.** Includes PBR materials, `KHR_materials_emissive_strength`, hierarchy, and `OrbitalMotionLoop` (6s seamless animation). |
| `crimson_compass_star.gltf` + `crimson_compass_star.bin` | glTF 2.0 JSON + Binary | Editable text-based glTF + binary buffer. |
| `crimson_compass_star.obj` + `crimson_compass_star.mtl` | Wavefront OBJ / MTL | Static rest-pose mesh (`t = 0`) with named object groups (`o`) for legacy DCC tools. |
| `preview_sheet.png` | PNG | 4-angle validation render (Front, 3/4, Side, Top). |
| `viewer.html` | HTML / WebGL2 | Standalone offline interactive 3D viewer (double-click to open in any browser). |

## Asset Specifications

- **Vertices**: 9,208
- **Triangles**: 15,928
- **Coordinate System**: Right-handed Y-up (glTF standard), centered at `(0, 0, 0)`, bounding radius `~1.35` units.
- **Animations**: `OrbitalMotionLoop` (`12.0s` seamless loop with 7 independent rotation channels):
  - `RedStarCore`: 2 turns around tilted Y axis `[0.06, 1.0, 0.04]`
  - `InnerBlueHaloRing`: 1 gimbal turn around `[0.85, 0.45, 0.25]`
  - `InnerBlueHaloRing_Secondary`: -2 gimbal turns around `[-0.45, 0.88, 0.15]`
  - `OuterFramingRing`: 1 gimbal turn around `[0.65, -0.75, 0.10]`
  - `HUDTechArcs`: -1 turn around `[0.15, 0.10, 0.98]`
  - `TiltedEnergyOrbit_Precess`: 1 precession turn around Y axis
  - `TiltedOrbit_Spinner`: 3 orbital turns around local Z axis (with `CometEnergyWake` + `EnergyOrb`)

### Scene Hierarchy

- `CrimsonCompassAsset`
  - `RedStarCore` — 8-pointed faceted crimson compass star (split-vertex crisp normals, metallic ruby PBR)
  - `InnerBlueHaloRing_Frame` → `InnerBlueHaloRing` — primary bright cyan gyroscopic ring
  - `InnerBlueHaloRing_Secondary_Frame` → `InnerBlueHaloRing_Secondary` — counter-gimbaling electric blue halo ring
  - `OuterFramingRing_Frame` → `OuterFramingRing` — outer gimbal framing ring
  - `HUDTechArcs_Frame` → `HUDTechArcs` — segmented outer sci-fi arcs and radial tick notches
  - `TiltedEnergyOrbit_Precess` → `TiltedEnergyOrbit_Frame` — precessing angled orbital plane
    - `TiltedOrbit_BaseLoop` — full thin orbital track
    - `TiltedOrbit_Spinner` — animated orbital carriage
      - `CometEnergyWake` — tapered 220° energy trail
      - `EnergyOrb_Core` — glowing white-hot core sphere
      - `EnergyOrb_Aura` — translucent cyan outer glow shell
