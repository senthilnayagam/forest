// Leaf tint multipliers may exceed 1 in the live shader. glTF COLOR_0
// requires every channel in [0, 1], so only pass an export copy here.
export function clampExportColors(color) {
  if (!color) return;
  const { array } = color;
  for (let i = 0; i < array.length; i++) {
    array[i] = Math.max(0, Math.min(1, array[i]));
  }
}
