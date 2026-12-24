/**
 * Draws the presentation of one settlement's map. After a failure, in its setup or in any
 * later frame, the map and its camera are the player's again and the captions play on
 * without the scene, which is not tried again.
 * `scene`, `definition` and `reducedMotion` are getters; `scene` may answer nothing yet.
 */
export function useMapPresentation({ scene, definition, reducedMotion, emit }) {
  let time = 0,
    failed = false;
  // The presentation to draw now, if any.
  const drawn = () => (failed ? null : definition());
  function attempt(draw) {
    try {
      draw();
    } catch (error) {
      console.warn('Presentation unavailable.', error);
      failed = true;
      emit('presentation-unavailable');
      scene().setPresentation(null);
    }
  }
  return {
    drawn,
    /** Another presentation, or none, is due. */
    restart() {
      time = 0;
      failed = false;
    },
    /** Shows the current presentation on the map, or takes the last one off it. */
    show() {
      attempt(() => {
        scene()?.setPresentation(drawn());
        if (drawn()) scene()?.presentationFrame(time, reducedMotion());
      });
    },
    frame(at) {
      time = at;
      if (drawn()) attempt(() => scene()?.presentationFrame(at, reducedMotion()));
    },
  };
}
