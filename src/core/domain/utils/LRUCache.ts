/**
 * LRU (Least Recently Used) Cache implementation
 * Provides O(1) get and set operations with automatic eviction of least recently used entries
 */
export class LRUCache<T> {
  private cache: Map<string, T>;
  private readonly maxSize: number;

  /** Keep capacity exact and finite; do not coerce or preallocate entries. */
  constructor(maxSize: number = 1000) {
    if (!Number.isSafeInteger(maxSize) || maxSize <= 0) {
      throw new Error("LRUCache maxSize must be a positive safe integer");
    }
    this.maxSize = maxSize;
    this.cache = new Map<string, T>();
  }

  /**
   * Get a value from the cache
   * Marks the entry as recently used
   */
  get(key: string): T | undefined {
    const value = this.cache.get(key);
    if (value !== undefined) {
      // Move to end (most recently used) by deleting and re-inserting
      this.cache.delete(key);
      this.cache.set(key, value);
    }
    return value;
  }

  /**
   * Set a value in the cache
   * If cache is full, evicts the least recently used entry
   */
  set(key: string, value: T): void {
    // If key exists, delete it first so we can re-insert at end
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // Add new entry
    this.cache.set(key, value);

    // Evict oldest entry if cache exceeds max size
    if (this.cache.size > this.maxSize) {
      // First key in Map is the oldest (least recently used)
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
  }

  /**
   * Clear all entries from the cache
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Get the current number of entries in the cache
   */
  size(): number {
    return this.cache.size;
  }

  /**
   * Check if a key exists in the cache
   */
  has(key: string): boolean {
    return this.cache.has(key);
  }
}
