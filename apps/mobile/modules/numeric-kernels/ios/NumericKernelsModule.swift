import ExpoModulesCore

private let classCount = 4

internal final class KernelShapeException: Exception, @unchecked Sendable {
  override var code: String { "ERR_KERNEL_SHAPE" }
  override var reason: String { "The arrays of a numeric kernel do not fit together" }
}

private typealias Doubles = UnsafeBufferPointer<Double>

private func doubles(_ array: Float64Array) -> Doubles {
  Doubles(start: array.rawPointer.assumingMemoryBound(to: Double.self), count: array.length)
}

private func writable(_ array: Float64Array) -> UnsafeMutableBufferPointer<Double> {
  UnsafeMutableBufferPointer(start: array.rawPointer.assumingMemoryBound(to: Double.self), count: array.length)
}

private func rectified(_ value: Double) -> Double { value > 0 ? value : 0 }

// The sums add their terms one by one in the order of packages/analytics/src/hiddenLayer.ts, so every bit is the same.
// Swift never contracts a * b + c into a fused multiply-add by itself. Four rows share a pass over the inputs for speed.
private func hiddenLayer(_ weights: Doubles, _ bias: Doubles, _ inputs: Doubles, _ from: Int, _ inLen: Int, _ unit: Double, _ hidden: inout [Double]) {
  let rows = bias.count
  var h = 0
  while h + 3 < rows {
    let w0 = h * inLen
    let w1 = w0 + inLen
    let w2 = w1 + inLen
    let w3 = w2 + inLen
    var s0 = bias[h]
    var s1 = bias[h + 1]
    var s2 = bias[h + 2]
    var s3 = bias[h + 3]
    for i in 0..<inLen {
      let x = inputs[from + i]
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
  while h < rows {
    var s = bias[h]
    for i in 0..<inLen { s += weights[h * inLen + i] * inputs[from + i] }
    hidden[h] = rectified(s * unit)
    h += 1
  }
}

private func logits(_ hiddenW: Doubles, _ hiddenBias: Doubles, _ outputW: Doubles, _ outputBias: Doubles, _ unit: Double, _ inputs: Doubles, _ out: UnsafeMutableBufferPointer<Double>) throws {
  let rows = out.count / classCount
  guard rows > 0 else { throw KernelShapeException() }
  let inLen = inputs.count / rows
  let hiddenLen = hiddenBias.count
  guard out.count == rows * classCount, inputs.count == rows * inLen, hiddenW.count == hiddenLen * inLen,
        outputBias.count == classCount, outputW.count == classCount * hiddenLen else { throw KernelShapeException() }
  var hidden = [Double](repeating: 0, count: hiddenLen)
  for k in 0..<rows {
    hiddenLayer(hiddenW, hiddenBias, inputs, k * inLen, inLen, unit, &hidden)
    for c in 0..<classCount {
      var sum = outputBias[c]
      for i in 0..<hiddenLen { sum += outputW[c * hiddenLen + i] * hidden[i] }
      out[k * classCount + c] = sum * unit
    }
  }
}

// The sums of packages/analytics/src/spectrum.ts, in the same order.
private func powers(_ series: Doubles, _ cos: Doubles, _ sin: Doubles, _ bins: UnsafeBufferPointer<Int32>, _ out: UnsafeMutableBufferPointer<Double>) throws {
  let rows = bins.count
  guard rows > 0 else { throw KernelShapeException() }
  let n = series.count / rows
  let stride = out.count / rows
  guard series.count == rows * n, out.count == rows * stride else { throw KernelShapeException() }
  for r in 0..<rows {
    let from = r * n
    let count = Int(bins[r])
    guard count >= 0, count <= stride, count * n <= cos.count, count * n <= sin.count else { throw KernelShapeException() }
    var f = 0
    while f + 1 < count {
      let j0 = f * n
      let j1 = j0 + n
      var re0 = 0.0
      var im0 = 0.0
      var re1 = 0.0
      var im1 = 0.0
      for m in 0..<n {
        let v = series[from + m]
        re0 += v * cos[j0 + m]
        im0 += v * sin[j0 + m]
        re1 += v * cos[j1 + m]
        im1 += v * sin[j1 + m]
      }
      out[r * stride + f] = re0 * re0 + im0 * im0
      out[r * stride + f + 1] = re1 * re1 + im1 * im1
      f += 2
    }
    if f < count {
      let j = f * n
      var re = 0.0
      var im = 0.0
      for m in 0..<n {
        let v = series[from + m]
        re += v * cos[j + m]
        im += v * sin[j + m]
      }
      out[r * stride + f] = re * re + im * im
    }
  }
}

public final class NumericKernelsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenHoopNumericKernels")

    Function("logits") { (hiddenW: Float64Array, hiddenBias: Float64Array, outputW: Float64Array, outputBias: Float64Array, unit: Double, inputs: Float64Array, out: Float64Array) throws in
      try logits(doubles(hiddenW), doubles(hiddenBias), doubles(outputW), doubles(outputBias), unit, doubles(inputs), writable(out))
    }

    Function("powers") { (series: Float64Array, cos: Float64Array, sin: Float64Array, bins: Int32Array, out: Float64Array) throws in
      let counts = UnsafeBufferPointer(start: bins.rawPointer.assumingMemoryBound(to: Int32.self), count: bins.length)
      try powers(doubles(series), doubles(cos), doubles(sin), counts, writable(out))
    }
  }
}
