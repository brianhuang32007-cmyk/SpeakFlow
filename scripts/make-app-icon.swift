// Turns the logo artwork into the app icon and the README logo (macOS only).
// Usage: swift scripts/make-app-icon.swift path/to/logo.jpeg
// Writes assets/icon.png (1024, rounded tile with margin, the macOS icon
// shape) and assets/logo.png (512, plain square crop).
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count > 1,
      let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    print("Usage: swift scripts/make-app-icon.swift path/to/logo.jpeg")
    exit(1)
}

// Square crop centered on the mark. The S sits slightly right of center in
// the source artwork, so the horizontal center is given as a fraction.
let side = CGFloat(min(image.width, image.height))
let centerX = CGFloat(image.width) * 0.508
let cropX = max(0, min(CGFloat(image.width) - side, centerX - side / 2))
let cropY = (CGFloat(image.height) - side) / 2
guard let square = image.cropping(to: CGRect(x: cropX, y: cropY, width: side, height: side)) else {
    print("Could not crop the image")
    exit(1)
}

func render(size: Int, inset: CGFloat, radius: CGFloat) -> CGImage {
    let ctx = CGContext(
        data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    let tile = CGRect(x: 0, y: 0, width: size, height: size).insetBy(dx: inset, dy: inset)
    if radius > 0 {
        ctx.addPath(CGPath(roundedRect: tile, cornerWidth: radius, cornerHeight: radius, transform: nil))
        ctx.clip()
    }
    ctx.draw(square, in: tile)
    return ctx.makeImage()!
}

func write(_ image: CGImage, to path: String) {
    let dest = CGImageDestinationCreateWithURL(
        URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, image, nil)
    CGImageDestinationFinalize(dest)
    print("Wrote", path)
}

// Apple's icon grid: an 824 px rounded tile inside a 1024 px canvas.
write(render(size: 1024, inset: 100, radius: 185), to: "assets/icon.png")
write(render(size: 512, inset: 0, radius: 0), to: "assets/logo.png")
