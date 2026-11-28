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
}
