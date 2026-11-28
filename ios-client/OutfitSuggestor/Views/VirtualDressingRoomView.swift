//
//  VirtualDressingRoomView.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — flag-gated entry point and dressing-room shell.
//
//  This view deliberately never shows a fabricated preview. On-device garment
//  preparation and storage are implemented (`TryOnMask`, `TryOnStore`), but a
//  pose model is not bundled in this build (see `docs/virtual-try-on/DECISIONS.md`
//  D11 and the L2/L6 blockers). Until it is, the screen explains the limitation
//  and still offers privacy controls.
//

import PhotosUI
import SwiftUI
import UIKit

@MainActor
final class VirtualDressingRoomModel: ObservableObject {
    enum Gate: Equatable {
        case checking
        case disabled
        case signIn
        case ready
    }

    @Published private(set) var gate: Gate = .checking
    @Published var adjustment: TryOnAdjustment = .neutral
    @Published private(set) var photo: UIImage?
    @Published private(set) var message: String?
    @Published private(set) var didDeleteData = false

    let shirtID: Int?
    let trouserID: Int?

    private let flagService: FeatureFlagService
    private let isAuthenticated: Bool
    private let accountID: Int?

    init(
        shirtID: Int? = nil,
        trouserID: Int? = nil,
        isAuthenticated: Bool,
        accountID: Int?,
        flagService: FeatureFlagService = .shared
    ) {
        self.shirtID = shirtID
        self.trouserID = trouserID
        self.isAuthenticated = isAuthenticated
        self.accountID = accountID
        self.flagService = flagService
    }

    /// Parse `tryon://?shirt=…&trouser=…` (or a universal link) into wardrobe ids.
    static func itemIDs(from url: URL?) -> (shirt: Int?, trouser: Int?) {
        guard let url,
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return (nil, nil)
        }
        let items = components.queryItems ?? []
        let shirt = items.first(where: { $0.name == "shirt" }).flatMap { Int($0.value ?? "") }
        let trouser = items.first(where: { $0.name == "trouser" }).flatMap { Int($0.value ?? "") }
        return (shirt, trouser)
    }

    func load() async {
        if gate == .checking {
            let enabled = await flagService.ensureFresh()
            guard enabled else {
                gate = .disabled
                return
            }
            guard isAuthenticated, accountID != nil else {
                gate = .signIn
                return
            }
            gate = .ready
        }
    }

    /// Validates and keeps the selected photo in memory only.
    func attachPhoto(data: Data) {
        guard let image = UIImage(data: data) else {
            photo = nil
            message = "That photo could not be opened. Choose a JPEG or PNG image."
            return
        }
        photo = image
        message = "Pose detection and garment rendering are not bundled in this build, so nothing is drawn. A realistic preview is never faked."
    }

    func deleteOnDeviceData() {
        guard let accountID else {
            didDeleteData = false
            message = "No local try-on data is available to delete."
            return
        }
        TryOnStore(accountID: accountID).deleteAll()
        didDeleteData = true
        photo = nil
        message = nil
    }

    func resetFit() {
        adjustment = .neutral
    }
}

/// Entry button. Renders nothing until the authenticated capability endpoint
/// reports the feature as enabled, matching the web behaviour.
struct TryOnEntryButtonView: View {
    let action: () -> Void
    @State private var enabled = FeatureFlagService.shared.isVirtualTryOnEnabled

    var body: some View {
        Group {
            if enabled {
                Button(action: action) {
                    Text("Try on")
                        .font(.subheadline.weight(.semibold))
                        .padding(.horizontal, 16)
                        .padding(.vertical, 8)
                        .overlay(
                            Capsule().stroke(AppTheme.accent.opacity(0.6), lineWidth: 1)
                        )
                }
                .accessibilityIdentifier("tryOn.entry")
            } else {
                // A zero-size placeholder instead of EmptyView: SwiftUI does not run
                // `.task` on empty content, which would leave the flag unfetched and
                // the button permanently hidden.
                Color.clear
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true)
            }
        }
        .task {
            enabled = await FeatureFlagService.shared.ensureFresh()
        }
    }
}

struct VirtualDressingRoomView: View {
    @StateObject private var model: VirtualDressingRoomModel
    @Environment(\.dismiss) private var dismiss
    @State private var pickerItem: PhotosPickerItem?

    init(
        suggestion: OutfitSuggestion,
        isAuthenticated: Bool = AuthService.shared.isAuthenticated,
        accountID: Int? = AuthService.shared.currentUser?.id,
        flagService: FeatureFlagService = .shared
    ) {
        _model = StateObject(
            wrappedValue: VirtualDressingRoomModel(
                shirtID: TryOnEntryTargets.resolve(suggestion).shirtID,
                trouserID: TryOnEntryTargets.resolve(suggestion).trouserID,
                isAuthenticated: isAuthenticated,
                accountID: accountID,
                flagService: flagService
            )
        )
    }

    var body: some View {
        NavigationStack {
            content
                .padding()
                .background(AppTheme.bgPrimary.ignoresSafeArea())
                .navigationTitle("Dressing room")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { dismiss() }
                    }
                }
        }
        .task { await model.load() }
    }

    @ViewBuilder
    private var content: some View {
        switch model.gate {
        case .checking:
            ProgressView("Checking availability…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityIdentifier("tryOn.checking")
        case .disabled:
            notice(
                title: "Virtual try-on is not available",
                body: "This feature is turned off. Nothing was downloaded or opened on your device.",
                identifier: "tryOn.disabled"
            )
        case .signIn:
            notice(
                title: "Sign in to try on your wardrobe",
                body: "Try-on uses the items already saved to your account. Your photo never leaves this device.",
                identifier: "tryOn.signIn"
            )
        case .ready:
            readyContent
        }
    }

    private func notice(title: String, body: String, identifier: String) -> some View {
        VStack(spacing: 12) {
            Text(title).font(.title3.weight(.semibold))
            Text(body).font(.subheadline).multilineTextAlignment(.center)
            Button("Back") { dismiss() }
                .buttonStyle(.borderedProminent)
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityIdentifier(identifier)
    }

    private var readyContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Label(
                    "Your body photo and previews stay on this device. They are never uploaded or logged.",
                    systemImage: "lock.shield"
                )
                .font(.footnote)
                .padding()
                .background(AppTheme.accent.opacity(0.12))
                .clipShape(RoundedRectangle(cornerRadius: 12))

                if model.shirtID == nil && model.trouserID == nil {
                    Text("Open this screen from an outfit with a saved shirt or trousers.")
                        .font(.footnote)
                        .foregroundColor(.orange)
                }

                PhotosPicker(selection: $pickerItem, matching: .images) {
                    Label("Add a full-body photo", systemImage: "photo.on.rectangle")
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("tryOn.photoPicker")
                .onChange(of: pickerItem) { item in
                    guard let item else { return }
                    Task {
                        if let data = try? await item.loadTransferable(type: Data.self) {
                            model.attachPhoto(data: data)
                        } else {
                            model.attachPhoto(data: Data())
                        }
                    }
                }

                if let photo = model.photo {
                    Image(uiImage: photo)
                        .resizable()
                        .scaledToFit()
                        .frame(maxHeight: 280)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .accessibilityIdentifier("tryOn.photoPreview")
                }

                if let message = model.message {
                    Text(message)
                        .font(.footnote)
                        .foregroundColor(.orange)
                        .accessibilityIdentifier("tryOn.unsupported")
                }

                adjustmentSection

                Divider()

                VStack(alignment: .leading, spacing: 8) {
                    Text("Delete every try-on photo, mask and preview stored on this device.")
                        .font(.footnote)
                    Button(role: .destructive) {
                        model.deleteOnDeviceData()
                    } label: {
                        Text("Delete on-device try-on data")
                    }
                    .accessibilityIdentifier("tryOn.delete")
                    if model.didDeleteData {
                        Text("On-device try-on data was deleted.")
                            .font(.footnote)
                            .foregroundColor(AppTheme.accent)
                    }
                }
            }
        }
    }

    private var adjustmentSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Fit").font(.headline)
            slider("Move left / right", value: $model.adjustment.offsetX, range: -0.25...0.25)
            slider("Move up / down", value: $model.adjustment.offsetY, range: -0.25...0.25)
            slider("Size", value: $model.adjustment.scale, range: 0.6...1.6)
            slider("Rotation", value: $model.adjustment.rotation, range: -15...15)
            slider("Length", value: $model.adjustment.lengthScale, range: 0.7...1.4)
            Button("Reset fit") { model.resetFit() }
                .font(.footnote)
        }
        .disabled(model.photo == nil)
        .opacity(model.photo == nil ? 0.5 : 1)
    }

    private func slider(
        _ label: String,
        value: Binding<Double>,
        range: ClosedRange<Double>
    ) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption)
            Slider(value: value, in: range)
                .accessibilityLabel(label)
        }
    }
}
