const versionTag = /(?:\s*[（(]\s*v\s*([1-9]\d*)\s*[）)]|[\s_-]+v\s*([1-9]\d*))$/i;

export function videoStoryTitle(title: string): string {
  return title.trim().replace(versionTag, '').trim() || title.trim();
}

export function videoNameParts(file: string) {
  const match = /^(\d+)-(.+)-v([1-9]\d*)(?:-[^.]+)?\.(?:mp4|mov|m4v|webm)$/i.exec(file);
  if (!match) return null;
  const seq = match[1]!;
  const name = match[2]!;
  const revision = match[3]!;
  const legacy = versionTag.exec(name);
  const sequence = Number(seq);
  const version = Math.max(Number(revision), Number(legacy?.[1] ?? legacy?.[2] ?? 0));
  if (!Number.isSafeInteger(sequence) || sequence < 1 || !Number.isSafeInteger(version)) return null;
  return { sequence, title: videoStoryTitle(name), version };
}

export function nextVideoName(title: string, registered: readonly string[], disk: readonly string[], maxSequence: number) {
  const base = videoStoryTitle(title);
  const key = (value: string) => value.normalize('NFC').toLowerCase();
  const registeredVersions = registered.map(videoNameParts).filter((item) => item && key(item.title) === key(base));
  const existingVersions = disk.map(videoNameParts).filter((item) => item && key(item.title) === key(base));
  const original = registeredVersions.length ? registeredVersions : existingVersions;
  if (!original.length) return { sequenceNo: maxSequence + 1, version: 1, title: base };
  const sequenceNo = Math.min(...original.map((item) => item!.sequence));
  const version = Math.max(...[...registeredVersions, ...existingVersions].map((item) => item!.version)) + 1;
  return { sequenceNo, version, title: base };
}
