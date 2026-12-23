# Secret store

Capability: keeps a secret encrypted on this device.

`SecretStoreService` reads, keeps and forgets a named secret through the `SecretStorePort`, and replaces one it cannot read while keeping the old cipher aside (ADR-0245). `EncryptedFileSecretStoreAdapter` writes what the keychain encrypts to `secrets.json`, beside the database; `InMemorySecretStoreAdapter` keeps it in memory for tests and the fake host.

## Language

**Secret**:
A value only this device may read, kept encrypted under a name such as the server session.
_Avoid_: token store, saved login

**Cipher**:
What encrypts and decrypts a secret for the store; in the host, it asks the main process, which asks the keychain.
_Avoid_: encryptor, sealer

**Keychain**:
The system service that encrypts this device's secrets for its user alone: the macOS keychain, or a keyring such as GNOME Keyring or KWallet on Linux.
_Avoid_: safe storage, vault, keyring as a separate term

**Unreadable secret**:
A stored secret the keychain did not decrypt this time; unlike an absent secret, it is still stored (ADR-0172).
_Avoid_: missing secret, locked secret

**Lost secret**:
An unreadable secret the keychain does not decrypt although it works (ADR-0245).
_Avoid_: undecryptable secret, orphaned secret
