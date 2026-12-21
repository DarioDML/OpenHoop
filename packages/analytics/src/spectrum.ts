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
  const n4 = n2 + n2;
  const n5 = n4 + n;
  const n6 = n4 + n2;
  const n7 = n4 + n3;
  let f = 0;
  for (; f + 7 < bins; f += 8) {
    let re0 = 0, im0 = 0;
    let re1 = 0, im1 = 0;
    let re2 = 0, im2 = 0;
    let re3 = 0, im3 = 0;
    let re4 = 0, im4 = 0;
    let re5 = 0, im5 = 0;
    let re6 = 0, im6 = 0;
    let re7 = 0, im7 = 0;
    const base = f * n;
    for (
      let m = 0, j0 = base, j1 = base + n, j2 = base + n2, j3 = base + n3, j4 = base + n4, j5 = base + n5, j6 = base + n6, j7 = base + n7;
      m < n;
      m++, j0++, j1++, j2++, j3++, j4++, j5++, j6++, j7++
    ) {
      const v = series[m] as number;
      re0 += v * (cos[j0] as number);
      im0 += v * (sin[j0] as number);
      re1 += v * (cos[j1] as number);
      im1 += v * (sin[j1] as number);
      re2 += v * (cos[j2] as number);
      im2 += v * (sin[j2] as number);
      re3 += v * (cos[j3] as number);
      im3 += v * (sin[j3] as number);
      re4 += v * (cos[j4] as number);
      im4 += v * (sin[j4] as number);
      re5 += v * (cos[j5] as number);
      im5 += v * (sin[j5] as number);
      re6 += v * (cos[j6] as number);
      im6 += v * (sin[j6] as number);
      re7 += v * (cos[j7] as number);
      im7 += v * (sin[j7] as number);
    }
    out[f] = re0 * re0 + im0 * im0;
    out[f + 1] = re1 * re1 + im1 * im1;
    out[f + 2] = re2 * re2 + im2 * im2;
    out[f + 3] = re3 * re3 + im3 * im3;
    out[f + 4] = re4 * re4 + im4 * im4;
    out[f + 5] = re5 * re5 + im5 * im5;
    out[f + 6] = re6 * re6 + im6 * im6;
    out[f + 7] = re7 * re7 + im7 * im7;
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
