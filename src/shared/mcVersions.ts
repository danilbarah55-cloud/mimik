export interface McVersionOption {
  id: string;
  label: string;
  protocol: number | null;
  javaHint: string;
}

export const MC_VERSIONS: McVersionOption[] = [
  { id: 'auto', label: 'Авто (как в лаунчере)', protocol: null, javaHint: 'Java 17 / 21' },
  { id: '1.21.11', label: '1.21.11', protocol: 774, javaHint: 'Java 21' },
  { id: '1.21.8', label: '1.21.8', protocol: 772, javaHint: 'Java 21' },
  { id: '1.21.5', label: '1.21.5', protocol: 770, javaHint: 'Java 21' },
  { id: '1.21.4', label: '1.21.4', protocol: 769, javaHint: 'Java 21' },
  { id: '1.21.1', label: '1.21.1', protocol: 767, javaHint: 'Java 21' },
  { id: '1.20.4', label: '1.20.4', protocol: 765, javaHint: 'Java 17' },
  { id: '1.20.1', label: '1.20.1', protocol: 763, javaHint: 'Java 17' },
  { id: '1.19.4', label: '1.19.4', protocol: 762, javaHint: 'Java 17' },
  { id: '1.18.2', label: '1.18.2', protocol: 758, javaHint: 'Java 17' },
  { id: '1.16.5', label: '1.16.5', protocol: 754, javaHint: 'Java 8 / 16' },
  { id: '1.12.2', label: '1.12.2', protocol: 340, javaHint: 'Java 8' },
  { id: '1.8.9', label: '1.8.9', protocol: 47, javaHint: 'Java 8' },
];

export function getMcVersionInfo(versionId: string | undefined): McVersionOption {
  const found = MC_VERSIONS.find((v) => v.id === versionId);
  return found ?? MC_VERSIONS[0];
}

export function getMcProtocolNumber(versionId: string | undefined): number | null {
  return getMcVersionInfo(versionId).protocol;
}
