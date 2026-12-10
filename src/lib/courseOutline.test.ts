import { describe, expect, it } from "vitest";
import { formatMinutes, nextOrder, reorder } from "./courseOutline";

const list = [
  { id: "a", order: 0 },
  { id: "b", order: 2 },
  { id: "c", order: 2 },
];
type Row = (typeof list)[number];
const orderOf = (i: Row) => i.order;

describe("plan de formation", () => {
  it("place un nouvel élément après le dernier", () => {
    expect(nextOrder([])).toBe(0);
    expect(nextOrder([0, 4, 2])).toBe(5);
  });

  it("déplace d'un rang et renumérote les doublons", () => {
    expect(reorder<Row>(list, "c", -1, orderOf)).toEqual([{ id: "c", order: 1 }]);
    expect(reorder<Row>(list, "a", 1, orderOf)).toEqual([{ id: "b", order: 0 }, { id: "a", order: 1 }]);
  });

  it("ne bouge pas au-delà des bords", () => {
    expect(reorder<Row>(list, "a", -1, orderOf)).toEqual([]);
    expect(reorder<Row>(list, "c", 1, orderOf)).toEqual([]);
  });

  it("affiche les durées", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(60)).toBe("1 h");
    expect(formatMinutes(125)).toBe("2 h 05");
  });
});
