import CoreImage.CIFilterBuiltins
import DeliciousKit
import SwiftUI
import UIKit

/// The video pass: 30 days of videos on this iPhone, paid in USDC on Solana (Solana Pay).
/// Shows a QR code and an "Open wallet" button, then checks every few seconds until the
/// transfer lands. Same flow as the web app.
struct PaywallView: View {
    @Environment(GeneratedModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var payment: Payment?
    @State private var errorMessage: String?
    @State private var paid = false
    @State private var expired = false
    @State private var attempt = 0

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Close")
                }
                .padding(.horizontal, 8)
                .padding(.top, 8)

                if paid {
                    done
                } else {
                    offer
                }
            }
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .background(SettingsView.sheetBackground.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .task(id: attempt) { await run() }
    }

    private var price: String {
        let p = payment?.amount ?? model.access.price
        return String(format: "%.2f", p)
    }

    private var offer: some View {
        VStack(spacing: 18) {
            Image(systemName: "play.rectangle.fill")
                .font(.system(size: 34))
                .foregroundStyle(.white)
            Text("Unlock videos")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(.white)
            Text("Every post plays as a video for 30 days on this iPhone. \(price) USDC on Solana, paid once — it doesn't renew.")
                .font(.system(size: 15))
                .foregroundStyle(Theme.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)

            qrBox
                .padding(.top, 6)

            if let payment, !expired {
                Button {
                    if let url = URL(string: payment.url) { openURL(url) }
                } label: {
                    Text("Open wallet")
                }
                .buttonStyle(PrimaryPillStyle(height: 52))
                .frame(maxWidth: 280)

                HStack(spacing: 8) {
                    ProgressView().tint(Theme.secondary).controlSize(.small)
                    Text("Waiting for payment…")
                        .font(.system(size: 14))
                        .foregroundStyle(Theme.secondary)
                }
            }

            if expired {
                Text("This payment request expired.")
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.secondary)
                Button("New request") { retry() }
                    .buttonStyle(PrimaryPillStyle(height: 50))
                    .frame(maxWidth: 240)
            } else if let errorMessage {
                Text(errorMessage)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
                Button("Try again") { retry() }
                    .buttonStyle(PrimaryPillStyle(height: 50))
                    .frame(maxWidth: 240)
            }

            Text("Scan with a Solana wallet such as Phantom or Solflare, or tap Open wallet on this iPhone. Pay from this screen: a plain transfer to the address isn't recognised.")
                .font(.system(size: 12))
                .foregroundStyle(Theme.tertiary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)
                .padding(.top, 4)
                .padding(.bottom, 32)
        }
    }

    @ViewBuilder
    private var qrBox: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 20, style: .continuous).fill(.white)
            if let payment, !expired, let image = Self.qrImage(payment.url) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .padding(14)
                    .accessibilityLabel("Payment QR code")
            } else if errorMessage == nil, !expired {
                ProgressView().tint(.black)
            } else {
                Image(systemName: "qrcode")
                    .font(.system(size: 60))
                    .foregroundStyle(.black.opacity(0.2))
            }
        }
        .frame(width: 220, height: 220)
    }

    private var done: some View {
        VStack(spacing: 18) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 54))
                .foregroundStyle(.white)
                .padding(.top, 40)
            Text("Videos unlocked")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(.white)
            Text(untilText)
                .font(.system(size: 15))
                .foregroundStyle(Theme.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)
            Button("Start watching") { dismiss() }
                .buttonStyle(PrimaryPillStyle(height: 52))
                .frame(maxWidth: 280)
                .padding(.top, 8)
        }
        .padding(.bottom, 40)
    }

    private var untilText: String {
        guard let raw = model.access.expiresAt, let date = Self.parseDate(raw) else { return "Enjoy every post as a video." }
        return "Every post plays as a video until \(date.formatted(date: .abbreviated, time: .omitted))."
    }

    private func retry() {
        payment = nil
        errorMessage = nil
        expired = false
        attempt += 1
    }

    /// Opens a payment request, then checks it every 3 seconds until it's paid or expires.
    private func run() async {
        do {
            let p = try await model.startPayment()
            payment = p
            while !Task.isCancelled {
                try await Task.sleep(nanoseconds: 3_000_000_000)
                guard let current = payment else { return }
                // A failed check (no signal for a moment) just tries again next time.
                guard let checked = try? await model.checkPayment(current) else { continue }
                if checked.isPaid {
                    withAnimation(.easeOut(duration: 0.25)) { paid = true }
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    return
                }
                if checked.isExpired {
                    expired = true
                    return
                }
            }
        } catch is CancellationError {
            return
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    static func parseDate(_ raw: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: raw) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: raw)
    }

    /// A crisp QR code for the Solana Pay link (scaled up so it isn't blurry).
    static func qrImage(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 10, y: 10)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
