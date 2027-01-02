// Invented survey for the demo: a colleague can try the app, and the README screenshots come from it.
// Everything is made up: company, site, people. Addresses are from the documentation range (RFC 5737,
// 192.0.2.0/24) and serial numbers start with DEMO-. Models are real ones from the device type catalog.
// Pure data; covered by tests/demo.test.ts.

import type { Cable, Device, Floor, OwnerKind, Rack, Room, Survey } from './model.ts';

export const DEMO_SURVEY = 'demo-survey';

/** A photo to draw in the browser (there are no real pictures in the demo). */
export interface DemoPhoto {
  id: string;
  ownerKind: OwnerKind;
  ownerId: string;
  /** Equipment drawn front-on: one strip per entry. */
  strips: string[];
  createdAt: string;
}

export interface DemoData {
  surveys: Survey[];
  floors: Floor[];
  rooms: Room[];
  racks: Rack[];
  devices: Device[];
  cables: Cable[];
  photos: DemoPhoto[];
}

export function demoData(now: Date = new Date()): DemoData {
  // Yesterday morning, so the survey always looks recent.
  const start = now.getTime() - 26 * 3600_000;
  let step = 0;
  const m = (id: string) => {
    const t = new Date(start + step++ * 4 * 60_000).toISOString();
    return { id, createdAt: t, updatedAt: t };
  };
  const s = { surveyId: DEMO_SURVEY };

  const survey: Survey = { ...m(DEMO_SURVEY), tenant: 'Примерна фирма ООД', site: 'Офис Център', building: 'Сграда А', status: 'in_progress', author: 'Демо Техник', notes: 'Измислени данни. Пробвай каквото искаш — нищо не се изпраща.' };
  const floor: Floor = { ...m('demo-floor'), ...s, level: 1, name: 'Етаж 1' };
  const room: Room = {
    ...m('demo-room'), ...s, floorId: floor.id, name: 'Сървърно 1.04', widthM: 5, depthM: 4,
    doors: [{ wall: 'bottom', offset: 3.6, width: 0.9 }],
    items: [
      { id: 'demo-item-ac', kind: 'ac', sub: 'wall', x: 0.3, y: 0, facing: 'down', name: 'Климатик 1' },
      { id: 'demo-item-panel', kind: 'panel', x: 4.75, y: 2.2, facing: 'left', name: 'Табло ТС-1' },
      { id: 'demo-item-fire', kind: 'fire', sub: 'extinguisher', x: 4.8, y: 3.7 },
      { id: 'demo-item-det', kind: 'detector', sub: 'smoke', x: 2.5, y: 2 }
    ]
  };
  const rack = (id: string, name: string, x: number, notes = ''): Rack => ({
    ...m(id), ...s, roomId: room.id, name, uHeight: 42, notes, widthMm: 600, depthMm: 1000,
    plan: { x, y: 0.9, facing: 'down' }, doors: { front: 'left', rear: 'double' }
  });
  const racks = [rack('demo-r01', 'R01', 1.5, 'Мрежа. Ключът е при портиера.'), rack('demo-r02', 'R02', 2.1, 'Сървъри')];

  let sn = 1;
  const dev = (id: string, rackId: string, name: string, manufacturer: string, model: string, role: string, position: number, uHeight: number, slug: string, extra: Partial<Device> = {}, img: [string?, string?] = []): Device => ({
    ...m('demo-' + id), ...s, rackId, name, manufacturer, model, role, uHeight, position, face: 'front', fullDepth: true,
    serial: `DEMO-${String(sn++).padStart(4, '0')}`, assetTag: '', mgmtIp: '', status: 'confirmed', notes: '',
    ...(slug ? { catalog: { slug, ...(img[0] ? { front: `${manufacturer}/${slug}.front.${img[0]}` } : {}), ...(img[1] ? { rear: `${manufacturer}/${slug}.rear.${img[1]}` } : {}) } } : {}),
    ...extra
  });
  const passive = { serial: '' };
  const devices = [
    dev('patch1', 'demo-r01', 'PP-01', 'Generic', '24-port Copper Patch Panel', 'Patch Panel', 42, 1, 'generic-24-port-copper-patch-panel', passive, ['png']),
    dev('cm1', 'demo-r01', 'CM-01', 'Generic', 'Cable Management Panel 1U', 'Cable Management', 41, 1, 'generic-cable-management-panel-1u', { ...passive, fullDepth: false }, ['jpg']),
    dev('core1', 'demo-r01', 'sw-core-01', 'Cisco', 'Catalyst 9300-48P', 'Switch', 40, 1, 'cisco-c9300-48p', { mgmtIp: '192.0.2.11', assetTag: 'A-1001' }, ['png', 'png']),
    dev('core2', 'demo-r01', 'sw-core-02', 'Cisco', 'Catalyst 9300-48P', 'Switch', 39, 1, 'cisco-c9300-48p', { mgmtIp: '192.0.2.12', assetTag: 'A-1002' }, ['png', 'png']),
    dev('acc1', 'demo-r01', 'sw-access-01', 'Cisco', 'Catalyst 9200L-48T-4X', 'Switch', 37, 1, 'cisco-c9200l-48t-4x', { mgmtIp: '192.0.2.13', fullDepth: false }, ['png']),
    dev('fw1', 'demo-r01', 'fw-01', 'Fortinet', 'FortiGate 100F', 'Firewall', 35, 1, 'fortinet-fg-100f', { mgmtIp: '192.0.2.1', fullDepth: false }, ['png', 'png']),
    dev('rtr1', 'demo-r01', 'rtr-01', 'Cisco', 'ISR4331', 'Router', 33, 1, 'cisco-isr4331', { mgmtIp: '192.0.2.2', status: 'check', notes: 'Серийният номер не се чете — да се провери.', serial: '' }, ['png', 'png']),
    dev('ups1', 'demo-r01', 'ups-01', 'APC', 'SMT3000RMI2UC', 'UPS', 1, 2, 'apc-smt3000rmi2uc', { mgmtIp: '192.0.2.31' }, ['png', 'png']),
    dev('srv1', 'demo-r02', 'srv-hv-01', 'Dell', 'PowerEdge R750', 'Server', 30, 2, 'dell-poweredge-r750', { mgmtIp: '192.0.2.21', assetTag: 'A-2001' }, ['png', 'png']),
    dev('srv2', 'demo-r02', 'srv-hv-02', 'Dell', 'PowerEdge R750', 'Server', 28, 2, 'dell-poweredge-r750', { mgmtIp: '192.0.2.22', assetTag: 'A-2002' }, ['png', 'png']),
    dev('srv3', 'demo-r02', 'srv-bkp-01', 'HPE', 'ProLiant DL380 Gen10', 'Server', 25, 2, 'hpe-proliant-dl380-gen10', { mgmtIp: '192.0.2.23', status: 'check', notes: 'Един диск свети в оранжево.' }, ['png', 'png']),
    dev('nas1', 'demo-r02', 'nas-01', 'Synology', 'RS1221+', 'Storage', 22, 2, 'synology-rs1221-plus', { mgmtIp: '192.0.2.24' }, ['jpeg']),
    dev('tray1', 'demo-r02', 'Рафт 1', 'Generic', 'shelf-1he', 'Shelf', 18, 1, 'generic-shelf-1he', { ...passive, fullDepth: false }),
    dev('mini1', 'demo-r02', 'srv-mon-01', 'Dell', 'OptiPlex 7070 Micro', 'Server', 0, 1, 'dell-optiplex-7070-micro', { parentId: 'demo-tray1', mgmtIp: '192.0.2.25' }),
    dev('ups2', 'demo-r02', 'ups-02', 'APC', 'SMT3000RMI2UC', 'UPS', 1, 2, 'apc-smt3000rmi2uc', { mgmtIp: '192.0.2.32' }, ['png', 'png'])
  ];

  const cable = (id: string, label: string, type: Cable['type'], a: [string, string, Cable['a']['kind']], b: [string, string, Cable['a']['kind']]): Cable => ({
    ...m('demo-' + id), ...s, label, type, status: 'confirmed', notes: '',
    a: { deviceId: 'demo-' + a[0], port: a[1], kind: a[2] }, b: { deviceId: 'demo-' + b[0], port: b[1], kind: b[2] }
  });
  const cables = [
    cable('cab1', 'C-001', 'data', ['core1', 'Te1/1/1', 'interface'], ['srv1', 'NIC1', 'interface']),
    cable('cab2', 'C-002', 'data', ['core2', 'Te1/1/1', 'interface'], ['srv1', 'NIC2', 'interface']),
    cable('cab3', 'C-003', 'data', ['core1', 'Gi1/0/48', 'interface'], ['fw1', 'port1', 'interface']),
    cable('cab4', 'P-001', 'power', ['ups2', 'Outlet 1', 'poweroutlet'], ['srv1', 'PSU1', 'powerport'])
  ];

  const photo = (id: string, ownerKind: OwnerKind, ownerId: string, strips: string[]): DemoPhoto => ({ id: 'demo-photo-' + id, ownerKind, ownerId, strips, createdAt: m('x').createdAt });
  const photos = [
    photo('core1', 'device', 'demo-core1', ['switch']),
    photo('srv1', 'device', 'demo-srv1', ['server', 'server']),
    photo('r01', 'rack', 'demo-r01', ['patch', 'switch', 'switch', 'blank', 'switch', 'server', 'blank', 'server'])
  ];
  return { surveys: [survey], floors: [floor], rooms: [room], racks, devices, cables, photos };
}
