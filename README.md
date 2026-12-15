# GDOTS

A browser tour of the house exterior, front walk, garden, orchard and roof. Choose any of 13 stops in the filmstrip, explore on foot or switch to Free look.

## Getting around

| Action | Desktop | Phone or tablet |
| --- | --- | --- |
| Look around | Drag the view or use arrow keys | Drag the view |
| Move | W, A, S, D | Drag the thumbstick |
| Zoom | Mouse wheel | Pinch |
| Fly | Choose Free look or press F | Tap Free look |
| Rise or descend | Space or C | Hold the up or down arrow |
| Return to a stop | Click its name or press R | Swipe the filmstrip and tap its name |

The clock follows the modeled region. At night, **Make it daytime** sets the sun to noon and keeps the weather. Open **Weather** to set time, season, clouds, haze, rain and wind. **Use live weather** restores current conditions from [Open-Meteo](https://open-meteo.com/). When the forecast is unavailable the tour uses regional time and the last available conditions.

## Development

Use Node.js 22.12 or newer. Run `npm ci` and `npm run dev`. Use `npm test` for the camera and weather tests and `npm run lint` with Oxlint available. Run `npm run build` and serve the contents of `dist` over HTTPS or localhost. The production build uses relative asset paths for static hosting under a subdirectory.

The detailed renderer uses WebGPU. Touch devices and browsers without a compatible adapter use WebGL 2 with simplified lighting and vegetation.
