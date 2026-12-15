/**
 * Power |X(f)|² of the series at each tabled frequency, from rows of cosine and sine twiddles (row f starts at f × series length).
 *
 * Four frequencies share each pass over the series, so an interpreter such as Hermes pays the loop steps and series reads a
 * quarter as often. Every sum still adds its terms in series order, so the powers are bit-for-bit those of one frequency at a time.
 */
export function dftPowers(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: number, out: Float64Array): void {
  const n = series.length;
  let f = 0;
  for (; f + 3 < bins; f += 4) {
    let re0 = 0;
    let im0 = 0;
    let re1 = 0;
    let im1 = 0;
    let re2 = 0;
    let im2 = 0;
    let re3 = 0;
    let im3 = 0;
    for (let m = 0, j0 = f * n, j1 = j0 + n, j2 = j1 + n, j3 = j2 + n; m < n; m++, j0++, j1++, j2++, j3++) {
      const v = series[m] ?? 0;
      re0 += v * (cos[j0] ?? 0);
      im0 += v * (sin[j0] ?? 0);
      re1 += v * (cos[j1] ?? 0);
      im1 += v * (sin[j1] ?? 0);
      re2 += v * (cos[j2] ?? 0);
      im2 += v * (sin[j2] ?? 0);
      re3 += v * (cos[j3] ?? 0);
      im3 += v * (sin[j3] ?? 0);
    }
    out[f] = re0 * re0 + im0 * im0;
    out[f + 1] = re1 * re1 + im1 * im1;
    out[f + 2] = re2 * re2 + im2 * im2;
    out[f + 3] = re3 * re3 + im3 * im3;
  }
  for (; f < bins; f++) {
    let re = 0;
    let im = 0;
    for (let m = 0, j = f * n; m < n; m++, j++) {
      const v = series[m] ?? 0;
      re += v * (cos[j] ?? 0);
      im += v * (sin[j] ?? 0);
    }
    out[f] = re * re + im * im;
  }
}
