/**
 * Configura el cálculo de puntero usando getBoundingClientRect() + clientX/clientY
 * para mantener precisión exacta del raycaster aunque exista `zoom` CSS en :root.
 */
export function bindZoomSafePointerEvents(state) {
  state.setEvents({
    compute: (event, rootState) => {
      const canvas = rootState.gl?.domElement;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const clientX = event.clientX ?? event.touches?.[0]?.clientX ?? 0;
      const clientY = event.clientY ?? event.touches?.[0]?.clientY ?? 0;

      const x = ((clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((clientY - rect.top) / rect.height) * 2 + 1;
      rootState.pointer.set(x, y);
      rootState.raycaster.setFromCamera(rootState.pointer, rootState.camera);
    }
  });
}
