<script lang="ts">
  import type { Device, OwnerKind, Photo } from '../../core/model.ts';
  import { meta } from '../../core/model.ts';
  import { db, deletePhoto, save } from './db.ts';
  import { fetchPhotoBlob, sha256Hex } from './sync.svelte.ts';
  import { live } from './live.svelte.ts';
  import { compressPhoto, withCaption } from './photo.ts';
  import { captionFile } from '../../core/caption.ts';
  import { photoCaption } from './caption.ts';
  import { downloadBlob } from './backup.ts';
  import { toast } from './ui.svelte.ts';
  import Icon from './Icon.svelte';

  let { surveyId, ownerKind, ownerId, draft }: { surveyId: string; ownerKind: OwnerKind; ownerId: string; /** The device form, for the caption of a device not saved yet. */ draft?: Device } = $props();

  const photos = live(
    () => [ownerKind, ownerId] as const,
    ([k, id]) => db.photos.where('[ownerKind+ownerId]').equals([k, id]).sortBy('createdAt')
  );

  // Object URLs for thumbnails; revoked when the list changes or the component goes away.
  let urls = $state<Record<string, string>>({});
  $effect(() => {
    const list = photos.value ?? [];
    const next: Record<string, string> = {};
    for (const p of list) {
      if (p.blob) next[p.id] = URL.createObjectURL(p.blob);
      else fetchPhotoBlob(p);
    }
    urls = next;
    return () => Object.values(next).forEach(u => URL.revokeObjectURL(u));
  });

  let input: HTMLInputElement;
  let viewer: HTMLDialogElement;
  let current = $state<Photo | null>(null);
  let busy = $state(false);

  async function add(e: Event) {
    const files = Array.from((e.target as HTMLInputElement).files ?? []);
    if (!files.length) return;
    busy = true;
    try {
      for (const f of files) {
        const { blob, width, height } = await compressPhoto(f);
        const hash = await sha256Hex(blob);
        await save('photos', { ...meta(), surveyId, ownerKind, ownerId, blob, hash, mime: blob.type || 'image/jpeg', width, height });
      }
      toast(files.length === 1 ? 'Снимката е запазена.' : `${files.length} снимки са запазени.`);
    } catch (err) {
      toast((err as Error).message || 'Снимката не можа да се запази.');
    } finally {
      busy = false;
      input.value = '';
    }
  }

  let parts = $state<string[]>([]);
  /** The captioned copy, made as soon as the photo is opened: iOS allows sharing only right after the tap. */
  let copy: Promise<File | null> = Promise.resolve(null);
  let sharing = $state(false);

  async function show(p: Photo) {
    current = p;
    parts = [];
    viewer.showModal();
    const draftNow = draft && $state.snapshot(draft);
    const text = photoCaption(p, draftNow as Device | undefined);
    copy = text.then(async t => {
      const blob = p.blob ?? (await db.photos.get(p.id))?.blob;
      return blob ? new File([await withCaption(blob, t)], captionFile(t), { type: 'image/jpeg' }) : null;
    });
    copy.catch(() => {}); // reported when the person taps „Сподели“
    const t = await text;
    if (current?.id === p.id) parts = t;
  }

  async function share() {
    sharing = true;
    try {
      const file = await copy;
      if (!file) return toast('Снимката още не е изтеглена на това устройство.');
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch (e) {
          if ((e as Error).name === 'AbortError') return; // closed the share sheet
        }
      }
      downloadBlob(file, file.name);
    } catch (e) {
      toast((e as Error).message || 'Снимката не можа да се сподели.');
    } finally {
      sharing = false;
    }
  }

  async function remove() {
    if (!current || !confirm('Да изтрия ли снимката?')) return;
    await deletePhoto(current.id);
    viewer.close();
  }
</script>

<div class="photos">
  {#each photos.value ?? [] as p (p.id)}
    <button type="button" class="thumb" onclick={() => show(p)} aria-label="Отвори снимката">
      {#if urls[p.id]}<img src={urls[p.id]} alt="" />{:else}<span class="add" style="cursor: default">…</span>{/if}
    </button>
  {/each}
  <button type="button" class="add" onclick={() => input.click()} disabled={busy}>
    <Icon name="camera" size={20} stroke="#C2410C" />{busy ? '…' : 'Снимка'}
  </button>
  <input bind:this={input} type="file" accept="image/*" capture="environment" multiple hidden onchange={add} />
</div>

<dialog class="viewer" bind:this={viewer} onclose={() => (current = null)}>
  {#if current}
    <img src={urls[current.id]} alt="Снимка" />
    {#if parts.length}<div class="caption">{parts.join(' · ')}</div>{/if}
    <div style="display: flex; gap: 8px; padding: 8px; background: #13232B; flex-wrap: wrap">
      <button class="btn small primary" type="button" onclick={share} disabled={sharing}>{sharing ? '…' : 'Сподели'}</button>
      <button class="btn small danger" type="button" onclick={remove} style="background: #fff">Изтрий</button>
      <button class="btn small" type="button" onclick={() => viewer.close()}>Затвори</button>
    </div>
  {/if}
</dialog>
