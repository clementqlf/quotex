import UIKit
import UniformTypeIdentifiers

@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let appGroupIdentifier = "group.com.quotex.mobile"
    private let statusLabel = UILabel()
    private let spinner = UIActivityIndicatorView(style: .large)
    private var didStartProcessing = false

    private struct SharedPayload: Encodable {
        let version: Int
        let id: String
        let kind: String
        let text: String?
        let imageName: String?
    }

    private typealias PayloadCompletion = (Result<SharedPayload, Error>) -> Void
    private typealias DataCompletion = (Result<Data, Error>) -> Void

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        statusLabel.text = "Ouverture de Quotex..."
        statusLabel.textAlignment = .center
        statusLabel.numberOfLines = 0
        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.startAnimating()

        let stackView = UIStackView(arrangedSubviews: [spinner, statusLabel])
        stackView.axis = .vertical
        stackView.spacing = 16
        stackView.alignment = .center
        stackView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stackView)

        NSLayoutConstraint.activate([
            stackView.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stackView.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stackView.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            stackView.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -24),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !didStartProcessing else { return }
        didStartProcessing = true
        loadPayload { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let payload):
                self.openQuotex(with: payload)
            case .failure(let error):
                self.showError(error)
            }
        }
    }

    private func loadPayload(completion: @escaping PayloadCompletion) {
        guard let item = extensionContext?.inputItems.first as? NSExtensionItem,
              let providers = item.attachments,
              !providers.isEmpty else {
            completion(.failure(shareError("Aucun contenu à partager.")))
            return
        }

        let textProvider = providers.first { textType(for: $0) != nil }
        if let imageProvider = providers.first(where: { imageType(for: $0) != nil }),
           let imageType = imageType(for: imageProvider) {
            loadImageData(from: imageProvider, type: imageType) { [weak self] result in
                guard let self else { return }
                switch result {
                case .success(let data):
                    do {
                        completion(.success(try self.makeImagePayload(data: data, type: imageType, identifier: UUID().uuidString)))
                    } catch {
                        if let textProvider, let textType = textType(for: textProvider) {
                            self.loadText(from: textProvider, type: textType, completion: completion)
                        } else {
                            completion(.failure(error))
                        }
                    }
                case .failure(let imageError):
                    if let textProvider, let textType = textType(for: textProvider) {
                        self.loadText(from: textProvider, type: textType, completion: completion)
                    } else {
                        completion(.failure(imageError))
                    }
                }
            }
        } else if let textProvider, let textType = textType(for: textProvider) {
            loadText(from: textProvider, type: textType, completion: completion)
        } else {
            completion(.failure(shareError("Quotex accepte les images et le texte.")))
        }
    }

    private func imageType(for provider: NSItemProvider) -> String? {
        let identifiers = provider.registeredTypeIdentifiers
        let preferredTypes = [
            UTType.image.identifier,
            UTType.jpeg.identifier,
            UTType.png.identifier,
            UTType.heic.identifier,
            UTType.tiff.identifier,
        ]

        if let type = preferredTypes.first(where: identifiers.contains) {
            return type
        }

        return identifiers.first { identifier in
            guard let type = UTType(identifier) else { return false }
            return type.conforms(to: .image)
        }
    }

    private func textType(for provider: NSItemProvider) -> String? {
        let identifiers = provider.registeredTypeIdentifiers
        if identifiers.contains(UTType.text.identifier) {
            return UTType.text.identifier
        }
        if identifiers.contains(UTType.plainText.identifier) {
            return UTType.plainText.identifier
        }

        return identifiers.first { identifier in
            guard let type = UTType(identifier) else { return false }
            return type.conforms(to: .text)
        }
    }

    private func loadImageData(from provider: NSItemProvider, type: String, completion: @escaping DataCompletion) {
        provider.loadDataRepresentation(forTypeIdentifier: type) { data, error in
            if let data {
                completion(.success(data))
                return
            }

            provider.loadItem(forTypeIdentifier: type, options: nil) { item, itemError in
                if let data = item as? Data {
                    completion(.success(data))
                } else if let image = item as? UIImage,
                          let data = image.jpegData(compressionQuality: 0.95) {
                    completion(.success(data))
                } else if let url = item as? URL,
                          url.isFileURL,
                          let data = try? Data(contentsOf: url) {
                    completion(.success(data))
                } else {
                    completion(.failure(itemError ?? error ?? self.shareError("Impossible de lire l’image partagée.")))
                }
            }
        }
    }

    private func loadText(from provider: NSItemProvider, type: String, completion: @escaping PayloadCompletion) {
        provider.loadItem(forTypeIdentifier: type, options: nil) { item, error in
            let text: String?
            if let value = item as? String {
                text = value
            } else if let value = item as? NSAttributedString {
                text = value.string
            } else if let value = item as? URL {
                text = value.absoluteString
            } else {
                text = nil
            }

            guard let text, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                completion(.failure(error ?? self.shareError("Impossible de lire le texte partagé.")))
                return
            }

            completion(.success(SharedPayload(version: 1, id: UUID().uuidString, kind: "text", text: text, imageName: nil)))
        }
    }

    private func makeImagePayload(data: Data, type: String, identifier: String) throws -> SharedPayload {
        let directory = try sharedDirectory()
        let image = UIImage(data: data)
        let outputData = image?.jpegData(compressionQuality: 0.95) ?? data
        let fileExtension = image != nil || type != UTType.png.identifier ? "jpg" : "png"
        let imageURL = directory.appendingPathComponent("image-\(identifier).\(fileExtension)")
        try outputData.write(to: imageURL, options: .atomic)

        return SharedPayload(version: 1, id: identifier, kind: "image", text: nil, imageName: imageURL.lastPathComponent)
    }

    private func openQuotex(with payload: SharedPayload) {
        do {
            let payloadURL = try sharedDirectory()
                .appendingPathComponent("payload-\(payload.id).json")
            let data = try JSONEncoder().encode(payload)
            try data.write(to: payloadURL, options: .atomic)

            var components = URLComponents()
            components.scheme = Bundle.main.bundleIdentifier?.contains(".dev") == true ? "quotex-dev" : "quotex"
            components.host = "shared"
            components.queryItems = [URLQueryItem(name: "token", value: payload.id)]
            guard let url = components.url else {
                throw shareError("Impossible de créer le lien Quotex.")
            }

            openContainingApp(with: url) { [weak self] success in
                guard let self else { return }
                if success {
                    self.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
                } else {
                    self.showError(self.shareError("Quotex n’a pas pu être ouvert."))
                }
            }
        } catch {
            showError(error)
        }
    }

    private func openContainingApp(with url: URL, completion: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            var responder: UIResponder? = self
            while let currentResponder = responder {
                if let application = currentResponder as? UIApplication {
                    application.open(url, options: [:], completionHandler: completion)
                    return
                }
                responder = currentResponder.next
            }

            self.extensionContext?.open(url, completionHandler: completion)
        }
    }

    private func sharedDirectory() throws -> URL {
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupIdentifier
        ) else {
            throw shareError("L’App Group Quotex est indisponible.")
        }

        let directory = container.appendingPathComponent("QuotexShare", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }

    private func showError(_ error: Error) {
        DispatchQueue.main.async {
            self.spinner.stopAnimating()
            self.statusLabel.text = (error as NSError).localizedDescription
        }
    }

    private func shareError(_ message: String) -> NSError {
        NSError(
            domain: "QuotexShareExtension",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }
}
