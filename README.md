# Passable Home 3D Card

Interactive **Material 3 Expressive** Three.js 3D home model card for Home Assistant, built directly from CubiCasa `PropertyData_0.json` floor plan data, exterior & interior photography, and live Home Assistant entities.

## Features
- **Exact 4-floor architectural model** (Basement `89"`, 1st Floor `99"`, 2nd Floor `93"`, Attic `84"` peak) with true wall thicknesses, punched door/window openings, continuous staircases on every level, recessed arrival stairwells, brick fireplace, extruded L-shaped kitchen countertops, butcher-block island, bathrooms, and laundry.
- **Faithful Dutch Colonial exterior** with full brick siding, 5-sided slate gambrel roof, sealed soffits & fascia, 19-panel solar array (5 landscape + 2×7 portrait), upright half-moon attic windows, white pedimented front porch vestibule, playroom wing, taupe clapboard mudroom, level front lawn flush to a solid concrete foundation, elevated shed on four 6"×6" posts aligned to the back of the house, attached wrap-around back deck, outdoor shower, two Lennox AC/heat pump units, firepit patio, and completed sloped wood + black aluminum backyard fence.
- **Photo-matched interior rooms & furniture** across all 4 floors, including accurate wall paint colors, flooring materials, beds, sofas, dining set, vanity, dressers, and smart devices.
- **Lazy-mounted `passable-*` / custom card popups:** Configure `popups:` to open your existing Lovelace cards (room, HVAC, appliance, vacuum, lock manager, solar flow, SPAN panel, vehicle, camera) on click with zero overhead when closed.
- **Live Home Assistant integration:**
  - Room lighting with color & brightness glow and interactive M3 popup dimmer controls
  - Exact permanent outdoor light string runs (`light.light_string_left_side`, `light.light_string_right_side`) tracing the eaves, cornices, and 5-sided gable rakes
  - Interactive 3D smart devices (solar array, TVs, Roborock Q Revo, SPAN Smart Panel, Tesla Powerwall, SPAN Drive EV Charger, LG Washer/Dryer, Café Fridge/Range, Ecobee Thermostats)
  - Window open sensors, door locks/contacts, temperature heatmap overlay, motion dots, HVAC heat pump status, and clickable camera pins
- **Multiple views:** Exterior, Backyard View, Attic (3rd), 2nd Floor, 1st Floor, Basement, and Exploded (Dollhouse).
- **Zero CDN dependencies & on-demand rendering** (`0%` idle CPU/GPU when the camera is settled).

## HACS Installation
1. Open **HACS** → **Frontend** → menu (⋮) → **Custom repositories**.
2. Add `https://github.com/GBear09/passable-home-3D-card` as a **Dashboard** repository.
3. Download **Passable Home 3D Card** and reload your browser.

## Lovelace YAML Example
```yaml
type: custom:passable-home-3d-card
title: ""
default_view: exterior
height: 540
show_labels: true
show_heatmap: false
lighting_mode: auto
enable_shadows: true
popups:
  room_template:
    type: custom:passable-room-card
    layout: expanded
    show_header: true
  rooms: {}
  devices:
    solar:
      type: custom:passable-solar-flow-card
    roborock:
      type: custom:passable-vacuum-card
      entity: vacuum.roborock_q_revo
      display_mode: full
```

## Development Scripts
```bash
npm run generate-house   # Re-parse CubiCasa PropertyData_0.json -> src/house-data.json
npm run build            # Bundle passable-home-3d-card.js + preview-bundle.js
npm run all              # Run both
```

Edit `src/interior-overrides.json` to tweak room wall colors or floor materials and run `npm run build`.
