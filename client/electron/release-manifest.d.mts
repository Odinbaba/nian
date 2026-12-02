export function artifactNames(version: string): Record<'apk' | 'exe' | 'portable' | 'mac' | 'linux-x64' | 'linux-arm64' | 'deb-x64' | 'deb-arm64', string>;
export function manifestProof(doc: unknown, origin: string): { bytes: Uint8Array; signature: string };
