# GDOTS

[Open the house tour](https://ghzgod.github.io/gdots/)

[![The front walk in afternoon light with the tour controls and filmstrip](public/social_preview.png)](https://ghzgod.github.io/gdots/)

Choose one of 13 stops along the bottom of the screen. Walk from the front doors to the garden, explore the orchard, or switch to Free look to see the roof and solar arrays from above.

## Getting around

| Action | Desktop | Phone or tablet |
| --- | --- | --- |
| Look around | Drag the view or use arrow keys | Drag the view |
| Move | W, A, S, D | Drag the thumbstick |
| Zoom | Mouse wheel | Pinch |
| Fly | Choose Free look or press F | Tap Free look |
| Rise or descend | Space or C | Hold the up or down arrow |
| Return to a stop | Click its name or press R | Swipe the filmstrip and tap its name |

On mobile, tap **Hide UI** (the crossed-out eye on narrow screens) to fill the view with the scene. Drag to look around or pinch to zoom. Tap once to bring the controls back.

The clock follows the modeled region. At night, **Make it daytime** sets the sun to noon and keeps the weather. Open **Weather** to set time, season, clouds, haze, rain and wind. **Use live weather** restores current conditions from [Open-Meteo](https://open-meteo.com/). The tour uses a fixed regional forecast and never requests your location. If the forecast is unavailable, the tour keeps the last conditions or starts with defaults and uses regional time.

## Development

Use Node.js 22.12 or newer. Run `npm ci` and `npm run dev`. Use `npm test` for the camera and weather tests and `npm run lint` with Oxlint available. Run `npm run build` and serve the contents of `dist` over HTTPS or localhost. The production build uses relative asset paths for static hosting under a subdirectory.

The tour tries WebGPU on phones and desktops. If the detailed scene fails to load, WebGL 2 renders the same house with simpler vegetation, sun shadows and drifting clouds. To test that renderer directly, [open the WebGL 2 tour](https://ghzgod.github.io/gdots/?renderer=webgl2).
