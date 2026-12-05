import { createStore, get, set } from 'idb-keyval';
import { restoreShift, type Shift } from '../session/shift';

const store = createStore('emergency-dispatch', 'saves');
const slot = 'training';
export function saveShift(shift: Shift) {
  return set(slot, shift.save(), store);
}
export async function loadShift() {
  const data = await get<unknown>(slot, store);
  if (data === undefined) throw new Error('No saved shift in this browser.');
  return restoreShift(data);
}
