// Schlanker In-Memory TTL-Cache mit Groessenbegrenzung (verhindert unbegrenztes RAM-Wachstum).

export class TtlCache {
  constructor(maxEntries = 300) {
    /** @type {Map<string, { value: any, expiresAt: number }>} */
    this.store = new Map();
    this.maxEntries = maxEntries;
  }

  get(key, now = Date.now()) {
    const entry = this.store.get(key);
    if (!entry) return { hit: false, stale: false, value: undefined };
    const stale = now >= entry.expiresAt;
    return { hit: true, stale, value: entry.value };
  }

  set(key, value, ttlMs, now = Date.now()) {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });

    if (this.store.size > this.maxEntries) {
      // Zuerst abgelaufene Eintraege entfernen
      for (const [k, v] of this.store) {
        if (now >= v.expiresAt) this.store.delete(k);
        if (this.store.size <= this.maxEntries) return;
      }
      // Falls immer noch zu gross: aelteste Eintraege (FIFO) entfernen
      while (this.store.size > this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        this.store.delete(oldestKey);
      }
    }
  }

  delete(key) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }

  size() {
    return this.store.size;
  }
}
