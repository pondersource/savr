# Experimental all-backend storage preview

Preview 11 adds the OneDrive, Linked Web Storage, AtomicServer and NextGraph
provider icons. The NextGraph wallet server defaults to
https://nextgraph.net. The same selected origin receives wallet consent and SDK
requests. The choice survives the iframe handoff and the guest-export flow.

- core: `remotestoragejs-2.0.0-beta.10-pondersource.9-preview.9.tgz`; SHA-256
  `60ae5c01cf5bedf51651f5e0743cc5399b3ea32fdbbdd52a228b3532833902a8`; source
  `47cf02b312902298efcbfc8c7c6cd1bfb637e11c`.
- widget: `remotestorage-widget-1.8.2-pondersource.7.tgz`; SHA-256
  `6ad8639b37b191d5130a0d1e53e7fd73097f3f3209da5f3c125fb6d9907581ad`; source
  `ad040f3f52828a1a21b15dbb13e5926d21481f6a`.

Archives include source and artifact provenance. Existing document formats,
licenses, scope modules and durable recovery are retained. Real wallet/broker,
two-device/offline and signed-in OneDrive acceptance remain separate.
These are experimental fork builds and are not published to npm.

The wallet form remains visible after the mobile provider list collapses.
