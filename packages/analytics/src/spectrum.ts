/**
 * Power |X(f)|² of the series at each tabled frequency, from rows of cosine and sine twiddles (row f starts at f × series length).
 *
 * Eight frequencies share each pass over the series, so an interpreter such as Hermes pays the loop steps and series reads
 * far less often. Every sum still adds its terms in series order, so the powers are bit-for-bit those of one frequency at a time.
 */
export function dftPowers(series: Float64Array, cos: Float64Array, sin: Float64Array, bins: number, out: Float64Array): void {
  const n = series.length;
  const inBounds = bins * n <= cos.length && bins * n <= sin.length;
  if (!inBounds) {
    for (let f = 0; f < bins; f++) {
      let re = 0;
      let im = 0;
      for (let m = 0, j = f * n; m < n; m++, j++) {
        const v = series[m] ?? 0;
        re += v * (cos[j] ?? 0);
        im += v * (sin[j] ?? 0);
      }
      out[f] = re * re + im * im;
    }
    return;
  }
  const n2 = n + n;
  const n3 = n2 + n;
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
    const base = f * n;
    for (let m = 0, j0 = base, j1 = base + n, j2 = base + n2, j3 = base + n3; m < n; m++, j0++, j1++, j2++, j3++) {
      const v = series[m] as number;
      re0 += v * (cos[j0] as number);
      im0 += v * (sin[j0] as number);
      re1 += v * (cos[j1] as number);
      im1 += v * (sin[j1] as number);
      re2 += v * (cos[j2] as number);
      im2 += v * (sin[j2] as number);
      re3 += v * (cos[j3] as number);
      im3 += v * (sin[j3] as number);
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
      const v = series[m] as number;
      re += v * (cos[j] as number);
      im += v * (sin[j] as number);
    }
    out[f] = re * re + im * im;
  }
}
