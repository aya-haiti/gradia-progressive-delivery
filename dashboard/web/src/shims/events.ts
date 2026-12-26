// Remplace node:events dans la version « navigateur » de la démonstration.
type Fn = (...a: any[]) => void
export class EventEmitter {
  private fns = new Map<string, Set<Fn>>()
  setMaxListeners() { return this }
  on(name: string, fn: Fn) { if (!this.fns.has(name)) this.fns.set(name, new Set()); this.fns.get(name)!.add(fn); return this }
  off(name: string, fn: Fn) { this.fns.get(name)?.delete(fn); return this }
  emit(name: string, ...a: any[]) { const s = this.fns.get(name); s?.forEach((f) => f(...a)); return !!s?.size }
}
