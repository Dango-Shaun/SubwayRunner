// Separate the skyline and the low views. Each twelve-beat phrase has six of
// each; pairing them differently avoids a fixed building / gap / building beat.
const skyline = [13, 14, 15, 16, 3, 17, 18, 19, 20, 21, 22, 23];
const valleys = [8, 2, 11, 6, 9, 12, 0, 7, 5, 10, 1, 4];
const phrases = ['SVSVVSVSSVSV', 'VSVSSVSVVSSV', 'SVVSSVSVSVVS', 'VSVSVSSVVSVS'];

// Swap neighbouring pairs on alternate laps without sending an end-of-lap
// landmark straight back to the front. Precompute the cycle outside gameplay.
const sequence = Array.from({ length: 12 }, (_, lap) => {
  const score = phrases[lap % 4] + phrases[(lap + 1) % 4];
  let sites = 0, views = 0;
  return Array.from(score, beat => beat === 'S'
    ? skyline[((sites++ ^ (lap % 2)) + lap) % skyline.length]
    : valleys[(views++ + 3 * lap) % valleys.length]);
}).flat();

export function snowLayout(ordinal) {
  return sequence[ordinal % sequence.length];
}
