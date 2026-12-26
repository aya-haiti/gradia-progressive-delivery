// Remplace node:crypto dans la version « navigateur ». Sert seulement à former des noms de pods fictifs, pas à la sécurité.
export const createHash = (_algo: string) => {
  let text = ''
  const h = {
    update(s: string) { text += s; return h },
    digest(_enc: string) {
      let a = 0x811c9dc5, b = 0x1000193
      for (const c of text) { a = Math.imul(a ^ c.charCodeAt(0), 0x1000193); b = Math.imul(b + c.charCodeAt(0), 0x85ebca6b) ^ (b >>> 13) }
      return ((a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'))
    },
  }
  return h
}
