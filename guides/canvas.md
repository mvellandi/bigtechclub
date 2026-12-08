# Canvas

The canvas (`/canvas/`) shows every named preview on one surface: one frame per app, one row per variant, and one tile per preview. It is a development tool to browse and find previews. It does not edit anything. To change a preview, open it on the [review board](review-board.md).

## Use the canvas

1. Start the development server with `npm run dev`. Open the launcher and choose **Canvas**.
2. Drag or scroll to pan. Pinch, or hold Cmd or Ctrl and scroll, to zoom. Choose an app name to zoom to its frame. Keys: `+`, `-`, `0` (100%), and `1` (fit all).
3. Choose a tile to open the live page. The arrow keys move between tiles, and Enter opens the tile. In the viewer, the left and right arrow keys step through the previews, and Escape closes it.
4. Choose **Review on the board** in the viewer to open the same variant, route, and scenario on the board.

The URL keeps the page width, the open preview, and the camera.

## Screenshots

The tiles show the local visual baseline (`.visual-baseline/`). The toolbar shows its commit and date, and the checkout's commit when it differs. To update the screenshots, run `npm run test:visual:baseline -- main` and reload the page. This also replaces the baseline of the visual comparison. A preview without a screenshot still opens its live page.

A new preview in an app's manifest appears on the canvas after a reload.

## Known limits

- A tile shows the top of the page, not the full page.
- After you click in the live page, the page has the keyboard. Use the viewer's buttons, or click outside the page first.
- A touch screen pans with one finger. Use the buttons to zoom.
