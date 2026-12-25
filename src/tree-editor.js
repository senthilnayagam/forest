// A mesh edit can use the latest material/leaf settings when growth finishes.
// Only a newer growth request can invalidate a skeleton in flight.
export function createTreeUpdates({ grow, apply, invalidate, hasSkeleton }) {
  let timer, pending, running;

  function schedule(kind) {
    if (kind === 'mesh' && (pending === 'growth' || running)) return;
    invalidate();
    clearTimeout(timer);
    pending = kind;
    running = null; // ignore any older growth result, even during the debounce
    timer = setTimeout(() => regenerate({ remeshOnly: kind === 'mesh' }), kind === 'mesh' ? 60 : 90);
  }

  async function regenerate({ remeshOnly = false, frame = false } = {}) {
    clearTimeout(timer);
    invalidate();
    const reuse = remeshOnly && pending !== 'growth';
    pending = null;
    if (reuse) {
      if (running) return running;
      if (hasSkeleton()) return apply(null, frame);
    }
    const job = grow().then((sk) => {
      if (running !== job) return;
      running = null;
      apply(sk, frame);
    }).finally(() => {
      if (running === job) running = null;
    });
    running = job;
    return job;
  }

  async function flush() {
    while (pending || running) {
      if (pending) await regenerate({ remeshOnly: pending === 'mesh' });
      else await running;
    }
  }

  return {
    regenerate, flush,
    regrow: () => schedule('growth'),
    remesh: () => schedule('mesh'),
    get busy() { return !!(pending || running); },
  };
}

// Preserve the index used for geometry selection in the exported node metadata.
// Billboards have a separate exporter, so fall back to full detail for them.
export function exportLevels(lods, all, view, autoLevel = 0) {
  if (all) return lods.map((lod, i) => [lod, i]);
  const selected = view === 'Auto LOD' ? autoLevel : ['LOD 0', 'LOD 1', 'LOD 2', 'LOD 3'].indexOf(view);
  const i = lods[selected] ? selected : 0;
  return [[lods[i], i]];
}
