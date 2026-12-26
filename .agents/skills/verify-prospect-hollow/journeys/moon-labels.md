# Moon labels and the Quiet Stone

Start a fresh runner stack and pass doctor. Run
`bash scripts/verify-gameplay.sh run "$RUN" moon-labels`. The runner sets
`PH_MOON_ERA=returning-spring` for `testing/browser/moon-labels.cjs`.

The intercepted `/moon-label-test` mounts the real Moon view with a developed
Returning Spring town. The check first runs in WebGL, then switches the component to
its SVG path.

1. At 1440 × 900, 900 × 360 and 375 × 740, verify that visible labels are on
   screen, show a name and stay attached to their parcels without overlapping, and
   that no list or dialog sits over the map. Tap visible names
   and press Enter on a focused name. Each selects its own parcel.
2. Check that ordinary names disappear with building labels off and the Settler
   Domes finish hammer remains tappable. With labels on, wait for the header to
   show the requested language, then check that English and French name and
   status text stays inside the pill.
3. On the SVG map, also run at 844 × 360 and 430 × 932. With building labels off,
   tap the Quiet Stone. Its name and current story line appear within the map
   bounds and no parcel is selected. Enter on the stone hides its description.

The fixture sets the component's `unavailable` flag, which draws the SVG map while the
3D scene stays alive. The Quiet Stone and keyboard selection use the SVG path; pointer
taps on names still go through the 3D scene's gesture. A device without WebGL, graphics
context-loss recovery, the **Building labels** setting itself and the campaign route to
the Far Rim are outside this fixture. The browser closes automatically. The log is
`moon-labels.log` and screenshots are in `artifacts/moon-labels/`.
