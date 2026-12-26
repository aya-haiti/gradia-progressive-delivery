export async function until(cond: () => boolean, label: string, ms = 12_000) {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Délai dépassé : ${label}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}
