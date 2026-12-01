# Secret store

Capability: keeps a secret encrypted on this device.

`SecretStoreService` reads, keeps and forgets a named secret through the `SecretStorePort`. `EncryptedFileSecretStoreAdapter` writes what the keychain encrypts to `secrets.json`, beside the database; `InMemorySecretStoreAdapter` keeps it in memory for tests and the fake host.

## Language

**Secret**:
A value only this device may read, kept encrypted under a name such as the server session.
_Avoid_: token store, saved login

**Cipher**:
What encrypts and decrypts a secret for the store; in the host, it asks the main process, which asks the keychain.
_Avoid_: encryptor, sealer

**Keychain**:
The macOS service that encrypts this device's secrets for its user alone. When it does not answer, a secret reads as absent.
_Avoid_: safe storage, vault
