import { captionParts } from '../../core/caption.ts';
import type { Device, Photo } from '../../core/model.ts';
import { db } from './db.ts';

/** Caption of a photo from the records it belongs to. `draft` = the device form, which may not be saved yet. */
export async function photoCaption(p: Photo, draft?: Device): Promise<string[]> {
  const photo = { ownerKind: p.ownerKind, createdAt: p.createdAt };
  switch (p.ownerKind) {
    case 'device': {
      const device = draft?.id === p.ownerId ? draft : await db.devices.get(p.ownerId);
      const parent = device?.parentId ? await db.devices.get(device.parentId) : undefined;
      return captionParts({ photo, device, parent, rack: device && (await db.racks.get(device.rackId)) });
    }
    case 'rack': {
      const rack = await db.racks.get(p.ownerId);
      return captionParts({ photo, rack, room: rack && (await db.rooms.get(rack.roomId)) });
    }
    case 'room': {
      const room = await db.rooms.get(p.ownerId);
      return captionParts({ photo, room, floor: room && (await db.floors.get(room.floorId)) });
    }
    case 'item': {
      const room = await db.rooms.where('surveyId').equals(p.surveyId).filter(r => !!r.items?.some(i => i.id === p.ownerId)).first();
      return captionParts({ photo, room, item: room?.items?.find(i => i.id === p.ownerId) });
    }
    case 'floor':
      return captionParts({ photo, floor: await db.floors.get(p.ownerId) });
    default:
      return captionParts({ photo });
  }
}
