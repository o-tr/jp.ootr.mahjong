/**
 * A local view of the current hand, not tile identity. Indices into this list
 * stay canonical; the values describe X positions. An empty list is the
 * original order. Never carry it across a hand snapshot or input request.
 */
export class LocalHandOrder {
  private columns: number[] = [];

  get active(): boolean {
    return this.columns.length > 0;
  }

  reset(): void {
    this.columns = [];
  }

  columnFor(slot: number): number {
    return this.columns[slot] ?? slot;
  }

  slotAt(column: number): number {
    if (!this.active) return column;
    return this.columns.indexOf(column);
  }

  move(slot: number, forward: boolean, size: number): boolean {
    if (slot < 0 || slot >= size) return false;
    if (this.active && this.columns.length !== size) return false;
    const column = this.columnFor(slot);
    const destination = column + (forward ? 1 : -1);
    if (destination < 0 || destination >= size) return false;
    const next: number[] = [];
    let changed = false;
    for (let i = 0; i < size; i++) {
      const previous = this.columnFor(i);
      const current =
        previous === column
          ? destination
          : previous === destination
            ? column
            : previous;
      if (current !== i) changed = true;
      next.push(current);
    }
    this.columns = changed ? next : [];
    return true;
  }
}
