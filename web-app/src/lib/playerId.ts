export function validPlayerId(value: string, isEmail: boolean) {
  const id = value.trim()
  return isEmail ? /^\S+@\S+\.\S{2,}$/.test(id) : /^[0-9 ()-]+$/.test(id) && id.replace(/\D/g, '').length >= 5
}
