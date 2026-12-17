// localStorage wrapper (all keys prefixed nm_).
export const LS = {
  get: (k, d = '') => {
    try {
      return localStorage.getItem('nm_' + k) ?? d
    } catch {
      return d
    }
  },
  set: (k, v) => {
    try {
      v ? localStorage.setItem('nm_' + k, v) : localStorage.removeItem('nm_' + k)
    } catch {
      /* silent on purpose: storage full or blocked (private mode); the value just isn't kept */
    }
  },
}
