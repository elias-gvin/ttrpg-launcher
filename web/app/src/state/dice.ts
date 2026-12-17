// Dice are rolled with @dice-roller/rpg-dice-roller (MIT): standard notation with
// keep/drop, exploding dice, Fudge dice and arithmetic, and it reports every die
// (PRD §7.7). Why a library: dice notation has many edge cases and this one is widely
// used and maintained.
//
// It is loaded only when the first roll is made, and only on the GM's page, where all
// rolls are made: players' pages never download it.

export interface Rolled { expr: string; detail: string; total: number }

type Lib = typeof import('@dice-roller/rpg-dice-roller');
let lib: Promise<Lib> | null = null;

/** Rolls the expression; throws an Error with a short, readable message when it cannot. */
export async function roll(expr: string): Promise<Rolled> {
  lib ??= import('@dice-roller/rpg-dice-roller');
  const { DiceRoll } = await lib;
  let r: InstanceType<Lib['DiceRoll']>;
  try {
    r = new DiceRoll(expr);
  } catch (e) {
    const range = e instanceof RangeError;
    throw new Error(range
      ? `Could not roll "${expr}": too many dice or sides.`
      : `Could not read "${expr}". Examples: 2d6+1, d20, 4d6kh3, 4dF.`);
  }
  // output is "2d6+1: [3, 6]+1 = 10"
  const out = r.output;
  const detail = out.slice(out.indexOf(': ') + 2, out.lastIndexOf(' = '));
  return { expr: r.notation, detail, total: r.total };
}
