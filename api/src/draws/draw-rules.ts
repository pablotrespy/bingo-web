export type CardGrid = (number | null)[][];

export type SoldCard = {
  cardNumber: number;
  grid: CardGrid;
};

const numbersOf = (grid: CardGrid) =>
  grid
    .flat()
    .filter((value): value is number => value !== null && value !== undefined)
    .map(Number);

export const normalizeGrid = (grid: unknown): CardGrid | null => {
  if (Array.isArray(grid)) return grid as CardGrid;
  if (typeof grid === 'string') {
    try {
      const parsed = JSON.parse(grid);
      return Array.isArray(parsed) ? (parsed as CardGrid) : null;
    } catch {
      return null;
    }
  }
  return null;
};

export const hasLine = (grid: CardGrid, called: Set<number>) =>
  grid.some((row) => {
    const numbers = row
      .filter((value): value is number => value !== null && value !== undefined)
      .map(Number);
    return numbers.length > 0 && numbers.every((number) => called.has(number));
  });

export const hasBingo = (grid: CardGrid, called: Set<number>) => {
  const numbers = numbersOf(grid);
  return numbers.length === 15 && numbers.every((number) => called.has(number));
};

export const pickBall = (
  called: number[],
  random: () => number = Math.random,
): number | null => {
  const used = new Set(called);
  const available: number[] = [];
  for (let number = 1; number <= 90; number += 1) {
    if (!used.has(number)) available.push(number);
  }
  if (!available.length) return null;
  const index = Math.floor(random() * available.length);
  return available[Math.min(available.length - 1, Math.max(0, index))];
};
