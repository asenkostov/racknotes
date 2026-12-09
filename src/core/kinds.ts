// Quick picks for an empty U in a rack: what kind of device goes there.
// A kind sets the NetBox role (one spelling for the whole team) and, for passive
// equipment, a generic catalog type so it can be placed with a single tap.

export interface Kind {
  key: string;
  /** Tile label in the app. */
  label: string;
  /** NetBox device role. */
  role: string;
  /** Passive: placed straight away with this generic catalog type, no form. */
  generic?: string;
}

export const KINDS: Kind[] = [
  { key: 'server', label: 'Сървър', role: 'Server' },
  { key: 'switch', label: 'Суич', role: 'Switch' },
  { key: 'router', label: 'Рутер', role: 'Router' },
  { key: 'firewall', label: 'Защитна стена', role: 'Firewall' },
  { key: 'storage', label: 'Сторидж / NAS', role: 'Storage' },
  { key: 'ups', label: 'UPS', role: 'UPS' },
  { key: 'pdu', label: 'PDU', role: 'PDU' },
  { key: 'kvm', label: 'KVM / конзола', role: 'KVM' },
  { key: 'patch', label: 'Пач панел', role: 'Patch Panel', generic: 'generic-24-port-copper-patch-panel' },
  { key: 'cable', label: 'Кабелен органайзер', role: 'Cable Management', generic: 'generic-cable-management-panel-1u' },
  { key: 'blank', label: 'Заглушка', role: 'Blank Panel', generic: 'generic-blanking-panel-1u' },
  { key: 'shelf', label: 'Тава / рафт', role: 'Shelf', generic: 'generic-shelf-1he' }
];

export const kindByKey = (key: string | null | undefined) => KINDS.find(k => k.key === key);

/**
 * The role spelling to store: if the survey already uses this role written another way
 * ("server", "Сървър"), keep theirs so one survey does not end up with two roles.
 */
export function roleFor(kind: Kind, used: string[]): string {
  const synonyms: Record<string, string[]> = {
    server: ['server', 'сървър', 'сървъри', 'servers'],
    switch: ['switch', 'суич', 'switches', 'комутатор'],
    router: ['router', 'рутер'],
    firewall: ['firewall', 'защитна стена', 'fw'],
    storage: ['storage', 'сторидж', 'nas', 'san'],
    ups: ['ups'],
    pdu: ['pdu'],
    kvm: ['kvm', 'console', 'конзола'],
    patch: ['patch panel', 'пач панел', 'patchpanel', 'patch-panel'],
    cable: ['cable management', 'кабелен органайзер', 'органайзер', 'cable manager'],
    blank: ['blank panel', 'заглушка', 'blank', 'blanking panel'],
    shelf: ['shelf', 'рафт', 'тава', 'tray']
  };
  const want = synonyms[kind.key] ?? [kind.role.toLowerCase()];
  return used.find(r => want.includes(r.trim().toLowerCase())) ?? kind.role;
}
