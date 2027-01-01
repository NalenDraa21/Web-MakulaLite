/* localStorage yang aman. Mode privat di beberapa browser melempar error. */
export const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, val) { try { localStorage.setItem(key, val); } catch { /* abaikan */ } },
};
