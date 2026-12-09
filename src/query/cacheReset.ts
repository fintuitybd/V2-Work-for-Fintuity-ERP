const listeners = new Set<() => void>();

export function registerQueryCacheReset(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetQueryCaches(): void {
  for (const listener of listeners) {
    listener();
  }
}
