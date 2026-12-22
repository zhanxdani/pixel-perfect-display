import SwiftUI

/// «Обрежьте фото»: the picked photo under a round window. A finger moves it,
/// two enlarge it; the picture is a square of 512 px, as on the site
/// (AvatarCropDialog).
struct PhotoCropSheet: View {
    let photo: UIImage
    var onDone: (Data) -> Void

    static let output: CGFloat = 512

    @Environment(\.dismiss) private var dismiss
    @State private var crop: PhotoCrop?
    /// The crop when the fingers came down: gestures count from it.
    @State private var start: PhotoCrop?

    var body: some View {
        NavigationStack {
            VStack(spacing: Theme.Space.l) {
                GeometryReader { frame in
                    let side = min(frame.size.width, frame.size.height)
                    window(side: side)
                        .frame(width: frame.size.width, height: frame.size.height)
                        .onAppear { if crop == nil { crop = PhotoCrop(photo: photo.size, side: side) } }
                }
                .frame(maxHeight: 420)
                Text(verbatim: AccountText.s("photo.cropHint"))
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Spacer(minLength: 0)
            }
            .padding(Theme.Space.l)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(Text(verbatim: AccountText.s("photo.cropTitle")))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(AccountText.s("cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(AccountText.s("photo.save"), action: done).disabled(crop == nil)
                }
            }
        }
        // Dragging the photo down must not close the sheet.
        .interactiveDismissDisabled()
    }

    private func window(side: CGFloat) -> some View {
        let crop = crop ?? PhotoCrop(photo: photo.size, side: side)
        return ZStack {
            Image(uiImage: photo)
                .resizable()
                .frame(width: crop.size.width, height: crop.size.height)
                .offset(crop.offset)
            // Outside the circle the photo is dimmed: it will not be seen there.
            Rectangle()
                .fill(.black.opacity(0.55))
                .overlay { Circle().blendMode(.destinationOut) }
                .compositingGroup()
            Circle().strokeBorder(.white.opacity(0.9), lineWidth: 2)
        }
        .frame(width: side, height: side)
        .clipShape(RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous))
        .contentShape(Rectangle())
        .gesture(drag.simultaneously(with: pinch))
        .onTapGesture(count: 2) {
            withAnimation(.easeInOut(duration: 0.2)) { self.crop?.enlarge(to: crop.zoom > 1.01 ? 1 : 2) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: AccountText.s("photo.zoom")))
        .accessibilityValue(Text(verbatim: "\(Int((crop.zoom * 100).rounded()))%"))
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: self.crop?.enlarge(to: crop.zoom + 0.25)
            case .decrement: self.crop?.enlarge(to: crop.zoom - 0.25)
            @unknown default: break
            }
        }
    }

    private var drag: some Gesture {
        DragGesture()
            .onChanged { value in
                if start == nil { start = crop }
                guard let from = start, var next = crop else { return }
                // While two fingers also enlarge it, the move adds to where the zoom put it.
                let ratio = next.zoom / from.zoom
                next.move(to: CGSize(
                    width: from.offset.width * ratio + value.translation.width,
                    height: from.offset.height * ratio + value.translation.height
                ))
                crop = next
            }
            .onEnded { _ in start = nil }
    }

    private var pinch: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                if start == nil { start = crop }
                guard let from = start else { return }
                crop?.enlarge(to: from.zoom * value.magnification)
            }
            .onEnded { _ in start = nil }
    }

    private func done() {
        guard let crop, let jpeg = Self.picture(of: photo, crop: crop) else { return }
        onDone(jpeg)
        dismiss()
    }

    static func picture(of photo: UIImage, crop: PhotoCrop) -> Data? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let square = CGSize(width: output, height: output)
        return UIGraphicsImageRenderer(size: square, format: format)
            .image { context in
                UIColor.white.setFill()
                context.fill(CGRect(origin: .zero, size: square))
                context.cgContext.interpolationQuality = .high
                photo.draw(in: crop.frame(output: output))
            }
            .jpegData(compressionQuality: 0.88)
    }
}
