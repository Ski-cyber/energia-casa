import Foundation
import Security

// Identità fissa. Il segreto passa soltanto tramite pipe anonime del processo locale.
let item: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "it.energiacasa.octopus",
    kSecAttrAccount as String: "sincronizzazione"
]
func check(_ status: OSStatus) {
    if status != errSecSuccess {
        FileHandle.standardError.write(Data("Portachiavi non disponibile (\(status)).\n".utf8))
        exit(1)
    }
}
switch CommandLine.arguments.last {
case "save":
    guard isatty(STDIN_FILENO) == 0 else { exit(2) }
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard !data.isEmpty else { exit(2) }
    let fields = [kSecValueData as String: data]
    let status = SecItemUpdate(item as CFDictionary, fields as CFDictionary)
    if status == errSecItemNotFound {
        check(SecItemAdd(item.merging(fields) { _, value in value } as CFDictionary, nil))
    } else { check(status) }
case "read":
    guard isatty(STDOUT_FILENO) == 0 else { exit(2) }
    var query = item
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    check(SecItemCopyMatching(query as CFDictionary, &result))
    guard let data = result as? Data else { exit(1) }
    FileHandle.standardOutput.write(data)
case "remove":
    let status = SecItemDelete(item as CFDictionary)
    if status != errSecItemNotFound { check(status) }
default: exit(2)
}
