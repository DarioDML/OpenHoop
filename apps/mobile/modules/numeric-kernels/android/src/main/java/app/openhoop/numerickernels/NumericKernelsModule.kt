package app.openhoop.numerickernels

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Float64Array
import expo.modules.kotlin.typedarray.Int32Array
import java.nio.ByteOrder

private const val CLASS_COUNT = 4

private fun Float64Array.copy(): DoubleArray {
  val out = DoubleArray(length)
  toDirectBuffer().order(ByteOrder.nativeOrder()).asDoubleBuffer().get(out)
  return out
}

private fun Float64Array.fill(values: DoubleArray) {
  toDirectBuffer().order(ByteOrder.nativeOrder()).asDoubleBuffer().put(values)
}

private fun Int32Array.copy(): IntArray {
  val out = IntArray(length)
  toDirectBuffer().order(ByteOrder.nativeOrder()).asIntBuffer().get(out)
  return out
}

private fun rectified(value: Double): Double = if (value > 0.0) value else 0.0

// The sums add their terms one by one in the order of packages/analytics/src/hiddenLayer.ts, so every bit is the same.
// Java arithmetic is IEEE 754 double without fused multiply-add. Four rows share a pass over the inputs for speed.
private fun hiddenLayer(weights: DoubleArray, bias: DoubleArray, inputs: DoubleArray, from: Int, inLen: Int, unit: Double, hidden: DoubleArray) {
  val rows = bias.size
  var h = 0
  while (h + 3 < rows) {
    val w0 = h * inLen
    val w1 = w0 + inLen
    val w2 = w1 + inLen
    val w3 = w2 + inLen
    var s0 = bias[h]
    var s1 = bias[h + 1]
    var s2 = bias[h + 2]
    var s3 = bias[h + 3]
    for (i in 0 until inLen) {
      val x = inputs[from + i]
      s0 += weights[w0 + i] * x
      s1 += weights[w1 + i] * x
      s2 += weights[w2 + i] * x
      s3 += weights[w3 + i] * x
    }
    hidden[h] = rectified(s0 * unit)
    hidden[h + 1] = rectified(s1 * unit)
    hidden[h + 2] = rectified(s2 * unit)
    hidden[h + 3] = rectified(s3 * unit)
    h += 4
  }
  while (h < rows) {
    var s = bias[h]
    for (i in 0 until inLen) s += weights[h * inLen + i] * inputs[from + i]
    hidden[h] = rectified(s * unit)
    h++
  }
}

private fun logits(hiddenW: DoubleArray, hiddenBias: DoubleArray, outputW: DoubleArray, outputBias: DoubleArray, unit: Double, inputs: DoubleArray, rows: Int): DoubleArray {
  val inLen = inputs.size / rows
  val hiddenLen = hiddenBias.size
  require(inputs.size == rows * inLen && hiddenW.size == hiddenLen * inLen) { "The hidden layer does not fit its inputs" }
  require(outputBias.size == CLASS_COUNT && outputW.size == CLASS_COUNT * hiddenLen) { "The output layer does not fit the hidden layer" }
  val hidden = DoubleArray(hiddenLen)
  val out = DoubleArray(rows * CLASS_COUNT)
  for (k in 0 until rows) {
    hiddenLayer(hiddenW, hiddenBias, inputs, k * inLen, inLen, unit, hidden)
    for (c in 0 until CLASS_COUNT) {
      var sum = outputBias[c]
      for (i in 0 until hiddenLen) sum += outputW[c * hiddenLen + i] * hidden[i]
      out[k * CLASS_COUNT + c] = sum * unit
    }
  }
  return out
}

// The sums of packages/analytics/src/spectrum.ts, in the same order.
private fun powers(series: DoubleArray, cos: DoubleArray, sin: DoubleArray, bins: IntArray, out: DoubleArray) {
  val rows = bins.size
  val n = series.size / rows
  val stride = out.size / rows
  require(series.size == rows * n && out.size == rows * stride) { "The rows are not equally long" }
  for (r in 0 until rows) {
    val from = r * n
    val count = bins[r]
    require(count in 0..stride && count * n <= cos.size && count * n <= sin.size) { "More frequencies than the tables hold" }
    var f = 0
    while (f + 1 < count) {
      val j0 = f * n
      val j1 = j0 + n
      var re0 = 0.0
      var im0 = 0.0
      var re1 = 0.0
      var im1 = 0.0
      for (m in 0 until n) {
        val v = series[from + m]
        re0 += v * cos[j0 + m]
        im0 += v * sin[j0 + m]
        re1 += v * cos[j1 + m]
        im1 += v * sin[j1 + m]
      }
      out[r * stride + f] = re0 * re0 + im0 * im0
      out[r * stride + f + 1] = re1 * re1 + im1 * im1
      f += 2
    }
    if (f < count) {
      val j = f * n
      var re = 0.0
      var im = 0.0
      for (m in 0 until n) {
        val v = series[from + m]
        re += v * cos[j + m]
        im += v * sin[j + m]
      }
      out[r * stride + f] = re * re + im * im
    }
  }
}

class NumericKernelsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenHoopNumericKernels")

    Function("logits") { hiddenW: Float64Array, hiddenBias: Float64Array, outputW: Float64Array, outputBias: Float64Array, unit: Double, inputs: Float64Array, out: Float64Array ->
      out.fill(logits(hiddenW.copy(), hiddenBias.copy(), outputW.copy(), outputBias.copy(), unit, inputs.copy(), out.length / CLASS_COUNT))
    }

    Function("powers") { series: Float64Array, cos: Float64Array, sin: Float64Array, bins: Int32Array, out: Float64Array ->
      val result = out.copy()
      powers(series.copy(), cos.copy(), sin.copy(), bins.copy(), result)
      out.fill(result)
    }
  }
}
