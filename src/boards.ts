export interface BoardSize {
  id: string;
  name: string;
  width: number;
  height: number;
}

// Square boards so cells stay square on the fixed square canvas.
export const BOARD_SIZES: readonly BoardSize[] = [
  { id: "small", name: "Small · 12×12", width: 12, height: 12 },
  { id: "medium", name: "Medium · 20×20", width: 20, height: 20 },
  { id: "large", name: "Large · 30×30", width: 30, height: 30 },
];
export const DEFAULT_SIZE_ID = "medium";
export const INITIAL_SNAKE_LENGTH = 3;
