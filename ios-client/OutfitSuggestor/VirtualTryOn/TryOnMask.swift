//
//  TryOnMask.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — alpha masks and conservative heuristic matting.
//  Mirrors `frontend/src/virtualTryOn/mask.ts`. Pure Swift only: no UIKit,
//  no Vision, no network. Everything here is deterministic for a given input.
//

import Foundation

struct TryOnMaskRect: Equatable {
    var x: Int
    var y: Int
    var width: Int
    var height: Int
}

/// Row-major alpha plane, 0 (transparent) … 255 (opaque).
struct TryOnAlphaMask: Equatable {
    let width: Int
    let height: Int
    var data: [UInt8]

    func alphaAt(x: Int, y: Int) -> UInt8 {
        guard x >= 0, y >= 0, x < width, y < height else { return 0 }
        return data[y * width + x]
    }
}

enum TryOnMaskError: Error, Equatable {
    case invalidDimensions
    case lengthMismatch
    case sizeMismatch
    case invalidPixelBuffer
}

enum TryOnMask {
    static func create(width: Int, height: Int, fill: UInt8 = 0) throws -> TryOnAlphaMask {
        guard width > 0, height > 0 else { throw TryOnMaskError.invalidDimensions }
        return TryOnAlphaMask(width: width, height: height, data: [UInt8](repeating: fill, count: width * height))
    }

    static func assertValid(_ mask: TryOnAlphaMask) throws {
        guard mask.width > 0, mask.height > 0 else { throw TryOnMaskError.invalidDimensions }
        guard mask.data.count == mask.width * mask.height else { throw TryOnMaskError.lengthMismatch }
    }

    /// Mean alpha in [0,1]. A fully opaque mask has coverage 1.
    static func coverage(_ mask: TryOnAlphaMask, threshold: UInt8 = 0) throws -> Double {
        try assertValid(mask)
        if threshold == 0 {
            let sum = mask.data.reduce(0) { $0 + Int($1) }
            return Double(sum) / (Double(mask.data.count) * 255.0)
        }
        let count = mask.data.reduce(0) { $0 + ($1 >= threshold ? 1 : 0) }
        return Double(count) / Double(mask.data.count)
    }

    /// Tight bounding box of pixels with alpha >= threshold, or `nil` if empty.
    static func boundingBox(_ mask: TryOnAlphaMask, threshold: UInt8 = 8) throws -> TryOnMaskRect? {
        try assertValid(mask)
        var minX = mask.width
        var minY = mask.height
        var maxX = -1
        var maxY = -1
        for y in 0..<mask.height {
            for x in 0..<mask.width where mask.data[y * mask.width + x] >= threshold {
                if x < minX { minX = x }
                if y < minY { minY = y }
                if x > maxX { maxX = x }
                if y > maxY { maxY = y }
            }
        }
        guard maxX >= 0 else { return nil }
        return TryOnMaskRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
    }

    static func crop(_ mask: TryOnAlphaMask, rect: TryOnMaskRect) throws -> TryOnAlphaMask {
        try assertValid(mask)
        let x0 = max(0, min(mask.width - 1, rect.x))
        let y0 = max(0, min(mask.height - 1, rect.y))
        let x1 = max(x0 + 1, min(mask.width, rect.x + rect.width))
        let y1 = max(y0 + 1, min(mask.height, rect.y + rect.height))
        let width = x1 - x0
        let height = y1 - y0
        var data = [UInt8](repeating: 0, count: width * height)
        for y in 0..<height {
            let srcStart = (y0 + y) * mask.width + x0
            for x in 0..<width {
                data[y * width + x] = mask.data[srcStart + x]
            }
        }
        return TryOnAlphaMask(width: width, height: height, data: data)
    }

    /// Keep only the 4-connected component containing `seed` (default: first opaque pixel).
    static func keepConnectedComponent(
        _ mask: TryOnAlphaMask,
        seed: (x: Int, y: Int)? = nil,
        threshold: UInt8 = 128
    ) throws -> TryOnAlphaMask {
        try assertValid(mask)
        let width = mask.width
        let height = mask.height
        var visited = [Bool](repeating: false, count: width * height)
        var start = seed
        if start == nil {
            if let index = mask.data.firstIndex(where: { $0 >= threshold }) {
                start = (x: index % width, y: index / width)
            }
        }
        var output = [UInt8](repeating: 0, count: width * height)
        guard let startPoint = start else {
            return TryOnAlphaMask(width: width, height: height, data: output)
        }
        let seedIndex = startPoint.y * width + startPoint.x
        guard seedIndex >= 0, seedIndex < mask.data.count, mask.data[seedIndex] >= threshold else {
            return TryOnAlphaMask(width: width, height: height, data: output)
        }
        var stack = [seedIndex]
        visited[seedIndex] = true
        while let index = stack.popLast() {
            output[index] = mask.data[index]
            let x = index % width
            let y = index / width
            let neighbours = [
                x > 0 ? index - 1 : -1,
                x < width - 1 ? index + 1 : -1,
                y > 0 ? index - width : -1,
                y < height - 1 ? index + width : -1
            ]
            for next in neighbours where next >= 0 && !visited[next] && mask.data[next] >= threshold {
                visited[next] = true
                stack.append(next)
            }
        }
        return TryOnAlphaMask(width: width, height: height, data: output)
    }

    /// Count 4-connected opaque components.
    static func countComponents(_ mask: TryOnAlphaMask, threshold: UInt8 = 128) throws -> Int {
        try assertValid(mask)
        let width = mask.width
        let height = mask.height
        var visited = [Bool](repeating: false, count: width * height)
        var components = 0
        for start in 0..<mask.data.count where mask.data[start] >= threshold && !visited[start] {
            components += 1
            var stack = [start]
            visited[start] = true
            while let index = stack.popLast() {
                let x = index % width
                let y = index / width
                let neighbours = [
                    x > 0 ? index - 1 : -1,
                    x < width - 1 ? index + 1 : -1,
                    y > 0 ? index - width : -1,
                    y < height - 1 ? index + width : -1
                ]
                for next in neighbours where next >= 0 && !visited[next] && mask.data[next] >= threshold {
                    visited[next] = true
                    stack.append(next)
                }
            }
        }
        return components
    }

    /// Conservative box-blur feathering; `radius` 0 returns an identical copy.
    static func feather(_ mask: TryOnAlphaMask, radius: Int = 1) throws -> TryOnAlphaMask {
        try assertValid(mask)
        guard radius > 0 else {
            return TryOnAlphaMask(width: mask.width, height: mask.height, data: mask.data)
        }
        let width = mask.width
        let height = mask.height
        var output = [UInt8](repeating: 0, count: width * height)
        for y in 0..<height {
            for x in 0..<width {
                var sum = 0
                var count = 0
                for dy in -radius...radius {
                    let ny = y + dy
                    if ny < 0 || ny >= height { continue }
                    for dx in -radius...radius {
                        let nx = x + dx
                        if nx < 0 || nx >= width { continue }
                        sum += Int(mask.data[ny * width + nx])
                        count += 1
                    }
                }
                output[y * width + x] = UInt8((Double(sum) / Double(count)).rounded())
            }
        }
        return TryOnAlphaMask(width: width, height: height, data: output)
    }

    /// Fraction of `inner`'s opaque pixels outside `outer`.
    static func uncoveredFraction(
        inner: TryOnAlphaMask,
        outer: TryOnAlphaMask,
        threshold: UInt8 = 128
    ) throws -> Double {
        try assertValid(inner)
        try assertValid(outer)
        guard inner.width == outer.width, inner.height == outer.height else {
            throw TryOnMaskError.sizeMismatch
        }
        var innerCount = 0
        var uncovered = 0
        for i in 0..<inner.data.count where inner.data[i] >= threshold {
            innerCount += 1
            if outer.data[i] < threshold { uncovered += 1 }
        }
        return innerCount == 0 ? 0 : Double(uncovered) / Double(innerCount)
    }

    /// Union of several masks sharing dimensions.
    static func union(_ masks: [TryOnAlphaMask]) throws -> TryOnAlphaMask {
        guard let first = masks.first else { throw TryOnMaskError.invalidDimensions }
        var data = [UInt8](repeating: 0, count: first.width * first.height)
        for mask in masks {
            guard mask.width == first.width, mask.height == first.height else {
                throw TryOnMaskError.sizeMismatch
            }
            for i in 0..<data.count where mask.data[i] > data[i] {
                data[i] = mask.data[i]
            }
        }
        return TryOnAlphaMask(width: first.width, height: first.height, data: data)
    }

    enum MaskRejection: String, Equatable {
        case empty
        case tiny
        case fullBackground = "full_background"
        case notSingleComponent = "not_single_component"
    }

    struct MaskQuality: Equatable {
        let ok: Bool
        let reason: MaskRejection?
        let coverage: Double
        let componentCount: Int
    }

    /// Bounded quality heuristics. Rejects without inventing pixels.
    static func assessQuality(
        _ mask: TryOnAlphaMask,
        minCoverage: Double = 0.01,
        maxCoverage: Double = 0.98,
        allowDisconnected: Bool = false
    ) throws -> MaskQuality {
        let opaque = try coverage(mask, threshold: 128)
        let components = try countComponents(mask)
        if opaque == 0 {
            return MaskQuality(ok: false, reason: .empty, coverage: 0, componentCount: 0)
        }
        if opaque < minCoverage {
            return MaskQuality(ok: false, reason: .tiny, coverage: opaque, componentCount: components)
        }
        if opaque > maxCoverage {
            return MaskQuality(ok: false, reason: .fullBackground, coverage: opaque, componentCount: components)
        }
        if !allowDisconnected && components > 1 {
            return MaskQuality(ok: false, reason: .notSingleComponent, coverage: opaque, componentCount: components)
        }
        return MaskQuality(ok: true, reason: nil, coverage: opaque, componentCount: components)
    }

    /// Deterministic heuristic matte for flat-background product photos.
    ///
    /// This is *not* learned segmentation. It samples the border colour, removes
    /// only background connected to the border within `tolerance`, then keeps the
    /// component containing the seed. Callers must run `assessQuality` and reject
    /// rather than render when the result is implausible. Complex backgrounds are
    /// expected to fail; that limitation is documented in `DECISIONS.md`.
    static func chromaMatte(
        rgba: [UInt8],
        width: Int,
        height: Int,
        tolerance: Double = 30,
        featherRadius: Int = 1,
        seed: (x: Int, y: Int)? = nil
    ) throws -> TryOnAlphaMask {
        guard width > 0, height > 0, rgba.count == width * height * 4 else {
            throw TryOnMaskError.invalidPixelBuffer
        }
        var sumR = 0.0
        var sumG = 0.0
        var sumB = 0.0
        var borderCount = 0
        func sample(_ x: Int, _ y: Int) {
            let index = (y * width + x) * 4
            guard rgba[index + 3] >= 8 else { return }
            sumR += Double(rgba[index])
            sumG += Double(rgba[index + 1])
            sumB += Double(rgba[index + 2])
            borderCount += 1
        }
        for x in 0..<width {
            sample(x, 0)
            sample(x, height - 1)
        }
        for y in 0..<height {
            sample(0, y)
            sample(width - 1, y)
        }
        guard borderCount > 0 else { throw TryOnMaskError.invalidPixelBuffer }
        let bgR = sumR / Double(borderCount)
        let bgG = sumG / Double(borderCount)
        let bgB = sumB / Double(borderCount)

        var isBackground = [Bool](repeating: false, count: width * height)
        var visited = [Bool](repeating: false, count: width * height)
        var stack: [Int] = []

        func isClose(_ index: Int) -> Bool {
            let pixel = index * 4
            let dr = Double(rgba[pixel]) - bgR
            let dg = Double(rgba[pixel + 1]) - bgG
            let db = Double(rgba[pixel + 2]) - bgB
            return (dr * dr + dg * dg + db * db).squareRoot() <= tolerance
        }

        func push(_ index: Int) {
            guard !visited[index], isClose(index) else { return }
            visited[index] = true
            isBackground[index] = true
            stack.append(index)
        }

        for x in 0..<width {
            push(x)
            push((height - 1) * width + x)
        }
        for y in 0..<height {
            push(y * width)
            push(y * width + width - 1)
        }
        while let index = stack.popLast() {
            let x = index % width
            let y = index / width
            if x > 0 { push(index - 1) }
            if x < width - 1 { push(index + 1) }
            if y > 0 { push(index - width) }
            if y < height - 1 { push(index + width) }
        }

        var data = [UInt8](repeating: 0, count: width * height)
        for i in 0..<data.count where !isBackground[i] {
            data[i] = 255
        }
        var mask = TryOnAlphaMask(width: width, height: height, data: data)
        if let seedPoint = seed {
            mask = try keepConnectedComponent(mask, seed: seedPoint, threshold: 128)
        }
        if featherRadius > 0 {
            mask = try feather(mask, radius: featherRadius)
        }
        return mask
    }

    /// Keep only the largest 4-connected opaque region.
    static func keepLargestComponent(_ mask: TryOnAlphaMask, threshold: UInt8 = 128) throws -> TryOnAlphaMask {
        try assertValid(mask)
        let width = mask.width
        let height = mask.height
        var visited = [Bool](repeating: false, count: width * height)
        var best: [Int] = []
        for start in 0..<mask.data.count where mask.data[start] >= threshold && !visited[start] {
            var component: [Int] = []
            var stack = [start]
            visited[start] = true
            while let index = stack.popLast() {
                component.append(index)
                let x = index % width
                let y = index / width
                let neighbours = [
                    x > 0 ? index - 1 : -1,
                    x < width - 1 ? index + 1 : -1,
                    y > 0 ? index - width : -1,
                    y < height - 1 ? index + width : -1
                ]
                for next in neighbours where next >= 0 && !visited[next] && mask.data[next] >= threshold {
                    visited[next] = true
                    stack.append(next)
                }
            }
            if component.count > best.count { best = component }
        }
        var data = [UInt8](repeating: 0, count: width * height)
        for index in best { data[index] = mask.data[index] }
        return TryOnAlphaMask(width: width, height: height, data: data)
    }

    /// Deterministic k-means over evenly spaced samples (no RNG).
    private static func clusterCentres(
        _ samples: [(Int, Int, Int)],
        k: Int,
        iterations: Int
    ) -> [(Double, Double, Double)] {
        var centres: [(Double, Double, Double)] = []
        for index in 0..<k {
            let sample = samples[(index * samples.count) / k % samples.count]
            centres.append((Double(sample.0), Double(sample.1), Double(sample.2)))
        }
        for _ in 0..<iterations {
            var sums = [(Double, Double, Double, Double)](repeating: (0, 0, 0, 0), count: k)
            for sample in samples {
                var bestIndex = 0
                var bestDistance = Double.infinity
                for (index, centre) in centres.enumerated() {
                    let dr = Double(sample.0) - centre.0
                    let dg = Double(sample.1) - centre.1
                    let db = Double(sample.2) - centre.2
                    let distance = dr * dr + dg * dg + db * db
                    if distance < bestDistance {
                        bestDistance = distance
                        bestIndex = index
                    }
                }
                sums[bestIndex].0 += Double(sample.0)
                sums[bestIndex].1 += Double(sample.1)
                sums[bestIndex].2 += Double(sample.2)
                sums[bestIndex].3 += 1
            }
            var moved = false
            for index in 0..<k where sums[index].3 > 0 {
                let next = (
                    sums[index].0 / sums[index].3,
                    sums[index].1 / sums[index].3,
                    sums[index].2 / sums[index].3
                )
                if next != centres[index] {
                    centres[index] = next
                    moved = true
                }
            }
            if !moved { break }
        }
        return centres
    }

    private static func nearestCluster(
        _ r: Int,
        _ g: Int,
        _ b: Int,
        centres: [(Double, Double, Double)]
    ) -> Int {
        var bestIndex = 0
        var bestDistance = Double.infinity
        for (index, centre) in centres.enumerated() {
            let dr = Double(r) - centre.0
            let dg = Double(g) - centre.1
            let db = Double(b) - centre.2
            let distance = dr * dr + dg * dg + db * db
            if distance < bestDistance {
                bestDistance = distance
                bestIndex = index
            }
        }
        return bestIndex
    }

    /// Colour-cluster background matte for real wardrobe photos.
    ///
    /// Mirrors `clusterMatte` in `frontend/src/virtualTryOn/mask.ts`. Studio and
    /// retailer images rarely have one flat background colour — the repo's own
    /// wardrobe photos use two-tone backdrops and often touch an image edge,
    /// which defeats border-colour flood fill. Clusters that dominate the border
    /// ring while staying rare in the central core become background; the largest
    /// remaining component is the garment. Still a heuristic: it throws
    /// `.invalidPixelBuffer` when no background cluster exists so callers can
    /// reject rather than render something implausible.
    static func clusterMatte(
        rgba: [UInt8],
        width: Int,
        height: Int,
        clusters: Int = 5,
        scoreMin: Double = 0.25,
        iterations: Int = 10,
        featherRadius: Int = 1,
        seed: (x: Int, y: Int)? = nil
    ) throws -> TryOnAlphaMask {
        guard width > 0, height > 0, rgba.count == width * height * 4 else {
            throw TryOnMaskError.invalidPixelBuffer
        }
        let k = max(2, min(8, clusters))
        let total = width * height
        let stride = max(1, Int(Double(total / 20000).squareRoot()))

        var samples: [(Int, Int, Int)] = []
        samples.reserveCapacity(total / (stride * stride))
        var y = 0
        while y < height {
            var x = 0
            while x < width {
                let index = (y * width + x) * 4
                if rgba[index + 3] >= 8 {
                    samples.append((Int(rgba[index]), Int(rgba[index + 1]), Int(rgba[index + 2])))
                }
                x += stride
            }
            y += stride
        }
        guard samples.count >= k else { throw TryOnMaskError.invalidPixelBuffer }

        let centres = clusterCentres(samples, k: k, iterations: iterations)

        let bandX = max(1, Int((Double(width) * 0.08).rounded()))
        let bandY = max(1, Int((Double(height) * 0.08).rounded()))
        let coreX0 = Int((Double(width) * 0.3).rounded())
        let coreX1 = Int((Double(width) * 0.7).rounded())
        let coreY0 = Int((Double(height) * 0.3).rounded())
        let coreY1 = Int((Double(height) * 0.7).rounded())

        var borderCount = [Int](repeating: 0, count: k)
        var coreCount = [Int](repeating: 0, count: k)
        var borderTotal = 0
        var coreTotal = 0
        var row = 0
        while row < height {
            var column = 0
            while column < width {
                let index = (row * width + column) * 4
                let label = nearestCluster(
                    Int(rgba[index]),
                    Int(rgba[index + 1]),
                    Int(rgba[index + 2]),
                    centres: centres
                )
                let onBorder = column < bandX || column >= width - bandX || row < bandY || row >= height - bandY
                if onBorder {
                    borderCount[label] += 1
                    borderTotal += 1
                }
                if column >= coreX0, column < coreX1, row >= coreY0, row < coreY1 {
                    coreCount[label] += 1
                    coreTotal += 1
                }
                column += 2
            }
            row += 2
        }
        guard borderTotal > 0, coreTotal > 0 else { throw TryOnMaskError.invalidPixelBuffer }

        var isBackgroundCluster = [Bool](repeating: false, count: k)
        var backgroundClusters = 0
        for index in 0..<k {
            let score = Double(borderCount[index]) / Double(borderTotal)
                - Double(coreCount[index]) / Double(coreTotal)
            if score >= scoreMin {
                isBackgroundCluster[index] = true
                backgroundClusters += 1
            }
        }
        guard backgroundClusters > 0 else { throw TryOnMaskError.invalidPixelBuffer }

        var data = [UInt8](repeating: 0, count: total)
        for index in 0..<total {
            let pixel = index * 4
            guard rgba[pixel + 3] >= 8 else { continue }
            let label = nearestCluster(
                Int(rgba[pixel]),
                Int(rgba[pixel + 1]),
                Int(rgba[pixel + 2]),
                centres: centres
            )
            data[index] = isBackgroundCluster[label] ? 0 : 255
        }

        var mask = try keepLargestComponent(TryOnAlphaMask(width: width, height: height, data: data))
        if let seedPoint = seed {
            mask = try keepConnectedComponent(mask, seed: seedPoint, threshold: 128)
        }
        if featherRadius > 0 {
            mask = try feather(mask, radius: featherRadius)
        }
        return mask
    }
}
