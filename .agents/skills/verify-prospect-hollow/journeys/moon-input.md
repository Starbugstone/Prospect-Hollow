# Moon: parcel labels, gestures and return to the valley

**Prerequisites:** fresh runner stack and passing doctor. Fixture creates a
Twin Hollows town with its elevator and Moon lots at level 1. No account.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" moon-input`.
**Implementation:** `testing/browser/moon-input.cjs`.

The fixture route `/moon-input-test` exists only through Playwright interception;
it mounts the production `TownMoonView` component and records its emitted actions.

1. At 1440×900, 900×360 and 375×740, run both mouse and touch contexts.
2. Select Ribbon landing in fixture state so its distant label is visible. Activate
   `[data-moon-lot="ribbonLanding"]` twice: exactly two selection events and no
   camera movement. **Back to the valley** emits one close event.
3. Focus that label and press Enter. Escape and pointer presses reach the document.
   Dragging from the label orbits without selecting. Drag the map itself too: release
   clears the held pointer, and so does cancelling a touch drag.
4. Move the pointer after release: the camera must stay fixed. Reset the view.
5. Hide the building names with the map's `town-labels-hidden` class and tap the
   ground of the Settler Domes parcel. It is selected once and the camera stays put.
6. Show the names again and tap the exposed Earth model; it emits a second close event.

No list, dropdown or dialog appears over the map; there are no browser errors. The fixture's
close event proves the component's navigation contract, not a mounted valley return.
No persistent gameplay data changes: this journey inspects input and camera state.
It taps one parcel with names off and sets the class directly, not through Settings →
**Building labels**. `testing/moon-parcels.test.js` covers picking and the pad shape for
every parcel.

Evidence: `moon-input.log` and six `artifacts/moon-input/*.png` captures.
Cleanup: contexts close automatically, then use the shared stack cleanup.
