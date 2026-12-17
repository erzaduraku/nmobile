import { fromLocalInput, earliest } from './schedule.js'

export const WD = ['e diel', 'e hënë', 'e martë', 'e mërkurë', 'e enjte', 'e premte', 'e shtunë']
export const WD_SHORT = ['Die', 'Hën', 'Mar', 'Mër', 'Enj', 'Pre', 'Sht']
export const MONTHS = ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor']
export const cap = (s) => s[0].toUpperCase() + s.slice(1)
export const QUICK_TIMES = ['09:00', '12:00', '15:00', '18:00', '20:00', '21:00']
export const pad = (n) => String(n).padStart(2, '0')

// Calendar days are "YYYY-MM-DD" strings in the shop's time zone (see schedule.js)
export const parts = (d) => {
  const [y, m, dd] = d.split('-').map(Number)
  return { y, m: m - 1, d: dd, wd: new Date(Date.UTC(y, m - 1, dd)).getUTCDay() }
}
export const addDays = (d, n) => {
  const p = parts(d)
  return new Date(Date.UTC(p.y, p.m, p.d + n)).toISOString().slice(0, 10)
}
export const isoAt = (day, h, m) => fromLocalInput(`${day}T${pad(h)}:${pad(m)}`)
export const okAt = (day, h, m) => Date.parse(isoAt(day, h, m)) >= earliest()
export const dayOk = (day) => okAt(day, 23, 55)
