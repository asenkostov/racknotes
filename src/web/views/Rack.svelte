<script lang="ts">
  import { tick } from 'svelte';
  import type { Device, Face } from '../../core/model.ts';
  import { meta, now } from '../../core/model.ts';
  import { nearestFit, placementError, uLabel, usedUnits } from '../../core/rack.ts';
  import { db, deleteRack, save, saveMany } from '../lib/db.ts';
  import { live } from '../lib/live.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { toast } from '../lib/ui.svelte.ts';
  import Icon from '../lib/Icon.svelte';
  import Sheet from '../lib/Sheet.svelte';
  import Photos from '../lib/Photos.svelte';
  import RackElevation from '../lib/RackElevation.svelte';
  import { roleColors } from '../../core/roles.ts';
  import { KINDS, roleFor, type Kind } from '../../core/kinds.ts';
  import { ref } from '../../core/catalog.ts';
  import { loadCatalog } from '../lib/catalog.svelte.ts';
  import { STATE_LABELS, STATE_SYMBOLS, nextPending, summary, verifyState } from '../../core/verify.ts';

  let { id, at = 0 }: { id: string; at?: number } = $props();

  const data = live(
    () => id,
    async rid => {
      const rack = await db.racks.get(rid);
      if (!rack) return null;
      const [room, devices, rooms, survey, all] = await Promise.all([
        db.rooms.get(rack.roomId),
        db.devices.where('rackId').equals(rid).toArray(),
        db.rooms.where('surveyId').equals(rack.surveyId).sortBy('name'),
        db.surveys.get(rack.surveyId),
        db.devices.where('surveyId').equals(rack.surveyId).toArray()
      ]);
      return { rack, room, devices, rooms, survey, all };
    }
  );

  // Back from a device: show the U it is on, not the top of the rack. Once, so later changes do not move the page.
  let scrolled = false;
  $effect(() => {
    if (scrolled || !at || !data.value) return;
    scrolled = true;
    tick().then(() => document.querySelector(`[data-u="${at}"]`)?.scrollIntoView({ block: 'center' }));
  });

  let face = $state<Face>('front');
  // Show device photos from the type library, or plain role colours. Remembered per browser.
  let images = $state(true);
  try {
    images = localStorage.getItem('rn.rackImages') !== '0';
  } catch {}
  function toggleImages() {
    images = !images;
    try {
      localStorage.setItem('rn.rackImages', images ? '1' : '0');
    } catch {}
  }
  const rack = $derived(data.value?.rack);
  const devices = $derived(data.value?.devices ?? []);
  const verifying = $derived(!!data.value?.survey?.verify);

  // --- move mode: pick a device, then ↑/↓ or tap free space ---
  let moveMode = $state(false);
  let movingId = $state('');
  const moving = $derived(devices.find(d => d.id === movingId));
  const placedDevs = $derived(devices.filter(d => !d.parentId));
  function startMove() {
    moveMode = true;
    movingId = '';
  }
  function stopMove() {
    moveMode = false;
    movingId = '';
  }
  function pickDev(d: Device) {
    if (d.parentId) return toast('Устройството е вътре в друго — премести него.');
    movingId = movingId === d.id ? '' : d.id;
  }
  /** Try a new spot; returns true when saved. */
  async function moveTo(d: Device, position: number, f: Face = d.face): Promise<boolean> {
    if (!rack) return false;
    const err = placementError(rack.uHeight, placedDevs, { ...d, position, face: f });
    if (err) {
      toast(err);
      return false;
    }
    await save('devices', $state.snapshot({ ...d, position, face: f }));
    return true;
  }
  async function step(delta: number) {
    if (!moving || !moving.position) return;
    await moveTo(moving, moving.position + delta);
  }
  async function flip() {
    if (!moving || !rack) return;
    const d = moving;
    const f: Face = d.face === 'front' ? 'rear' : 'front';
    const kids = devices.filter(c => c.parentId === d.id);
    if (!kids.length) return moveTo(d, d.position, f);
    // A tray or chassis turned round takes what is inside with it, in one write.
    const err = placementError(rack.uHeight, placedDevs, { ...d, face: f });
    if (err) return toast(err);
    const t = now();
    await saveMany([{ table: 'devices', rows: $state.snapshot([{ ...d, face: f }, ...kids.map(c => ({ ...c, face: f }))]).map(r => ({ ...r, updatedAt: t })) }]);
  }
  async function unplace() {
    if (moving) await moveTo(moving, 0);
  }
  /** Tapped free space: the nearest position that covers it, aligned to its top when possible. */
  async function target(f: Face, top: number, bottom: number, at = top) {
    const d = moving;
    if (!d || !rack) return;
    const face = d.fullDepth !== false ? d.face : f;
    const ok = nearestFit(rack.uHeight, placedDevs, { ...d, face }, top, bottom, at);
    if (ok === null) return toast(`Не се побира: устройството е ${Math.max(1, d.uHeight)}U.`);
    await moveTo(d, ok, face);
  }
  const vsum = $derived(summary(devices));
  const next = $derived(verifying ? nextPending(devices) : undefined);
  const withImages = $derived(devices.filter(d => d.catalog?.front || d.catalog?.rear).length);
  const unracked = $derived(devices.filter(d => d.position === 0 && !d.parentId));
  const childCount = $derived(devices.reduce((m, d) => (d.parentId ? m.set(d.parentId, (m.get(d.parentId) ?? 0) + 1) : m), new Map<string, number>()));
  // Two faces side by side when there is room; one face with a toggle on phones.
  let wide = $state(matchMedia('(min-width: 760px)').matches);
  $effect(() => {
    const mq = matchMedia('(min-width: 760px)');
    const on = () => (wide = mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  });
  const legend = $derived(
    [...new Map(devices.filter(d => !d.parentId && d.position > 0).map(d => [d.role || '—', roleColors(d.role, d.roleColor).bg])).entries()].sort((a, b) => a[0].localeCompare(b[0], 'bg'))
  );

  // --- tapped an empty U: what goes there ---
  let add = $state<{ face: Face; top: number; bottom: number; at: number } | null>(null);
  let addOpen = $state(false);
  /** A choice in the sheet is being saved: a second tap (double tap, slow phone) must not add a second device. */
  let busy = $state(false);
  async function once(fn: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try { await fn(); } finally { busy = false; }
  }
  function openAdd(f: Face, top: number, bottom: number, at: number) {
    add = { face: f, top, bottom, at };
    addOpen = true;
  }
  const usedRoles = $derived([...new Set((data.value?.all ?? []).map(d => d.role).filter(Boolean))]);
  /** The device added last in this survey (not inside another): "same as the previous one". */
  const previous = $derived(
    (data.value?.all ?? []).filter(d => !d.parentId && (d.manufacturer || d.model)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  );
  const formUrl = (extra: string) => (add ? `/d/new?rack=${rack!.id}&top=${add.at}&bottom=${add.bottom}&face=${add.face}${extra}` : '');
  /** Passive kinds and "same as previous" of 1U go straight in; the rest opens the form, pre-filled. */
  async function place(fields: Partial<Device>, uHeight: number, label: string) {
    if (!add || !rack) return;
    const d: Device = {
      ...meta(),
      surveyId: rack.surveyId,
      rackId: rack.id,
      name: '',
      manufacturer: '',
      model: '',
      role: '',
      uHeight,
      position: add.at,
      face: add.face,
      fullDepth: false,
      serial: '',
      assetTag: '',
      mgmtIp: '',
      status: 'check',
      notes: '',
      ...fields
    };
    // Taller things: the nearest position that covers the tapped U, as when moving.
    const pos = nearestFit(rack.uHeight, placedDevs, d, add.top, add.bottom, add.at);
    if (pos === null) return toast(`Не се побира тук: ${uHeight}U.`);
    d.position = pos;
    const err = placementError(rack.uHeight, placedDevs, d);
    if (err) return toast(err);
    // Close the sheet before saving, so a second tap has nothing to hit.
    addOpen = false;
    // Fields copied from a live record are reactive proxies: IndexedDB needs plain data.
    await save('devices', $state.snapshot(d) as Device);
    toast(`Добавено в ${uLabel(d.position + d.uHeight - 1, d.position)}: ${label}.`);
  }
  async function pickKind(k: Kind) {
    if (!add) return;
    const role = roleFor(k, usedRoles);
    if (!k.generic) {
      addOpen = false;
      return go(formUrl(`&role=${encodeURIComponent(role)}`));
    }
    const cat = await loadCatalog();
    const t = cat?.get(k.generic);
    await place(
      t ? { manufacturer: t.manufacturer, model: t.model, catalog: ref(t), fullDepth: t.fullDepth, role, status: k.key === 'patch' ? 'check' : 'confirmed' } : { role, status: 'check' },
      t ? Math.max(1, Math.ceil(t.uHeight)) : 1,
      k.label.toLowerCase()
    );
  }
  async function samePrevious() {
    const p = previous;
    if (!p || !add) return;
    // Passive things (no hostname/serial to write down) go straight in; anything else opens the form.
    if (KINDS.some(k => k.generic && roleFor(k, usedRoles) === p.role) && !p.name) {
      const { manufacturer, model, role, catalog, fullDepth, roleColor, uHeight } = p;
      return place({ manufacturer, model, role, fullDepth, status: p.status, ...(catalog ? { catalog } : {}), ...(roleColor ? { roleColor } : {}) }, uHeight, `${manufacturer} ${model}`.trim());
    }
    addOpen = false;
    go(formUrl(`&like=${p.id}`));
  }

  let editOpen = $state(false);
  let photosOpen = $state(false);
  let form = $state({ name: '', uHeight: 42, notes: '', roomId: '' });

  async function saveRack(e: SubmitEvent) {
    e.preventDefault();
    if (!rack) return;
    const uHeight = Math.trunc(Number(form.uHeight));
    const highest = Math.max(0, ...devices.map(d => (d.position ? d.position + d.uHeight - 1 : 0)));
    if (uHeight < highest) return toast(`Има устройство до U${highest}; шкафът не може да е по-нисък.`);
    await save('racks', { ...$state.snapshot(rack), name: form.name.trim() || rack.name, uHeight, notes: form.notes, roomId: form.roomId || rack.roomId });
    editOpen = false;
  }

  async function remove() {
    if (!rack || !confirm(`Да изтрия ли шкаф ${rack.name} с всичките ${devices.length} устройства в него?`)) return;
    const surveyId = rack.surveyId;
    await deleteRack(rack.id);
    go('/s/' + surveyId);
  }
</script>

<header class="topbar">
  <div class="row">
    <a class="icon-btn" href={rack ? '#/s/' + rack.surveyId : '#/'} aria-label="Назад към огледа" style="margin-left: -10px"><Icon name="back" /></a>
    <div style="display: flex">
      <button class="icon-btn" aria-label="Снимки на шкафа" onclick={() => (photosOpen = true)}><Icon name="camera" /></button>
      <button class="icon-btn" aria-label="Редактирай шкафа" onclick={() => { if (rack) { form = { name: rack.name, uHeight: rack.uHeight, notes: rack.notes, roomId: rack.roomId }; editOpen = true; } }}><Icon name="edit" /></button>
    </div>
  </div>
  {#if rack}
    <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 12px">
      <div>
        <div class="title">{rack.name}</div>
        <div class="sub">{data.value?.room?.name ?? ''} · {rack.uHeight}U · {usedUnits(rack.uHeight, devices)} заети</div>
      </div>
      {#if !wide}<div class="segmented" role="group" aria-label="Страна на шкафа">
        <button aria-pressed={face === 'front'} onclick={() => (face = 'front')}>Лице</button>
        <button aria-pressed={face === 'rear'} onclick={() => (face = 'rear')}>Гръб</button>
      </div>{/if}
    </div>
  {/if}
</header>

{#if data.loaded && !rack}
  <main><div class="empty">Шкафът не е намерен.</div></main>
{:else if rack}
  <main>
    <div class="legend">
      {#each legend as [role, bg]}<span><i style="background: {bg}"></i>{role}</span>{/each}
      <span><i style="box-shadow: inset 0 0 0 2px var(--accent)"></i>За проверка</span>
      <span><i style="background: repeating-linear-gradient(45deg, #c9d2cf 0 2px, #fff 2px 4px); border: 1px solid #8a979c"></i>Монтирано от другата страна</span>
      <button class="btn small" style="margin-left: auto" class:dark={moveMode} aria-pressed={moveMode} onclick={() => (moveMode ? stopMove() : startMove())}>{moveMode ? 'Готово' : '↕ Премести'}</button>
      {#if withImages}
        <button class="btn small" aria-pressed={images} onclick={toggleImages}>{images ? 'Цветове' : 'Изгледи'}</button>
      {/if}
    </div>

    {#if moveMode}
      <div class="card movebar">
        {#if moving}
          <div style="display: flex; justify-content: space-between; gap: 8px; align-items: baseline; flex-wrap: wrap">
            <b>{moving.name || moving.model}</b>
            <span class="muted mono">{moving.position ? uLabel(moving.position + moving.uHeight - 1, moving.position) : 'без U'} · {moving.face === 'front' ? 'лице' : 'гръб'}</span>
          </div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <button class="btn small" aria-label="Една U нагоре" onclick={() => step(1)} disabled={!moving.position}>↑ 1U</button>
            <button class="btn small" aria-label="Една U надолу" onclick={() => step(-1)} disabled={!moving.position}>↓ 1U</button>
            <button class="btn small" onclick={flip} disabled={!moving.position}>⇄ {moving.face === 'front' ? 'на гърба' : 'на лицето'}</button>
            <button class="btn small" onclick={unplace} disabled={!moving.position}>Без U</button>
            <button class="btn small" onclick={() => (movingId = '')}>Друго</button>
          </div>
          <span class="muted" style="font-size: 13px">Или докосни свободно място, за да го сложиш там.</span>
        {:else}
          <span>Докосни устройството, което да преместиш. Рафт или шаси се мести заедно с това, което е в него.</span>
        {/if}
      </div>
    {/if}

    {#if verifying && vsum.total + vsum.new}
      <div class="card vbar">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap">
          <b>Проверка: {vsum.done} от {vsum.total}</b>
          {#if next}<a class="btn small dark" href={'#/d/' + next.id} style="text-decoration: none">Следващо: {next.name || next.model} →</a>
          {:else if vsum.total}<span style="color: var(--ok); font-weight: 600">✓ Шкафът е проверен</span>{/if}
        </div>
        <div class="bar"><div style="width: {vsum.total ? Math.round((vsum.done / vsum.total) * 100) : 100}%"></div></div>
        <span class="muted" style="font-size: 13px">✓ {vsum.ok} съвпадат · ✎ {vsum.changed} различни · ✗ {vsum.missing} липсват · + {vsum.new} нови</span>
      </div>
    {/if}

    <div style="display: flex; gap: 28px; flex-wrap: wrap; align-items: flex-start">
      {#if wide}
        <RackElevation {rack} {devices} face="front" uPx={17} {childCount} {images} {verifying} label="Лице" moving={movingId} onpick={moveMode ? pickDev : undefined} ontarget={target} onadd={openAdd} />
        <RackElevation {rack} {devices} face="rear" uPx={17} {childCount} {images} {verifying} label="Гръб" moving={movingId} onpick={moveMode ? pickDev : undefined} ontarget={target} onadd={openAdd} />
      {:else}
        <RackElevation {rack} {devices} {face} uPx={20} {childCount} {images} {verifying} moving={movingId} onpick={moveMode ? pickDev : undefined} ontarget={target} onadd={openAdd} />
      {/if}
    </div>

    <div class="section-title">
      Без U позиция (0U, PDU, на рафт)
      <a class="btn small" href={`#/d/new?rack=${rack.id}&top=0&bottom=0&face=${face}`}><Icon name="plus" size={16} /> Добави</a>
    </div>
    {#if unracked.length}
      <div class="list">
        {#each unracked as d (d.id)}
          <svelte:element this={moveMode ? 'button' : 'a'} href={moveMode ? undefined : '#/d/' + d.id} type={moveMode ? 'button' : undefined} role={moveMode ? 'button' : 'link'} onclick={moveMode ? () => pickDev(d) : undefined} class:picked={movingId === d.id} class="unr">
            <span><b>{d.name || d.model || 'без име'}</b><br /><span class="muted">{d.manufacturer} {d.model}</span></span>
            {#if verifying}
              {@const st = verifyState(d)}
              <span class="vtag v-{st}">{STATE_SYMBOLS[st]} {STATE_LABELS[st]}</span>
            {:else}
              <span class="tag {d.status}">{d.status === 'check' ? 'За проверка' : 'Потвърдено'}</span>
            {/if}
          </svelte:element>
        {/each}
      </div>
    {/if}
    {#if moveMode}<div class="movepad" aria-hidden="true"></div>{/if}
  </main>

  <Sheet bind:open={photosOpen} title={'Снимки · ' + rack.name}>
    <Photos surveyId={rack.surveyId} ownerKind="rack" ownerId={rack.id} />
  </Sheet>

  <Sheet bind:open={addOpen} title={add ? `Какво има в U${add.at}?` : ''}>
    <div class="stack">
      {#if previous}
        <button type="button" class="btn block same" disabled={busy} onclick={() => once(samePrevious)}>
          <span>Като предишното</span>
          <span class="muted">{previous.manufacturer} {previous.model}{previous.role ? ' · ' + previous.role : ''} · {previous.uHeight}U</span>
        </button>
      {/if}
      <div class="kinds">
        {#each KINDS as k (k.key)}
          <button type="button" class="kind" class:passive={!!k.generic} style="--c: {roleColors(roleFor(k, usedRoles)).bg}" disabled={busy} onclick={() => once(() => pickKind(k))}>{k.label}</button>
        {/each}
        <button type="button" class="kind other" onclick={() => { addOpen = false; go(formUrl('')); }}>Друго…</button>
      </div>
      <p class="muted" style="margin: 0; font-size: 13px">Пач панел, органайзер, заглушка и рафт се слагат веднага (1U, общ модел) — отвори ги после, ако са други.</p>
    </div>
  </Sheet>

  <Sheet bind:open={editOpen} title="Шкаф">
    <form class="stack" onsubmit={saveRack}>
      <div class="grid2">
        <div class="field"><label for="n">Име</label><input id="n" class="mono" bind:value={form.name} required /></div>
        <div class="field"><label for="h">Височина (U)</label><input id="h" type="number" min="1" max="60" bind:value={form.uHeight} /></div>
      </div>
      <div class="field">
        <label for="rm">Помещение</label>
        <select id="rm" bind:value={form.roomId}>{#each data.value?.rooms ?? [] as r (r.id)}<option value={r.id}>{r.name}</option>{/each}</select>
      </div>
      <div class="field"><label for="no">Бележки</label><textarea id="no" bind:value={form.notes}></textarea></div>
      <button class="btn primary block" type="submit">Запази</button>
      <button class="btn danger block" type="button" onclick={remove}><Icon name="trash" size={18} /> Изтрий шкафа</button>
    </form>
  </Sheet>
{/if}

<style>
  .kinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
  .kind { min-height: 52px; padding: 8px 10px 8px 16px; border-radius: 12px; border: 1px solid var(--line-2); background: var(--card, #fff); font: inherit; font-weight: 600; text-align: left; position: relative; cursor: pointer; color: inherit; }
  .kind::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 5px; border-radius: 0 4px 4px 0; background: var(--c); }
  .kind.passive { font-weight: 500; }
  .kind.other::before { display: none; }
  .same { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; }
  .same .muted { font-size: 13px; font-weight: 400; }
  /* Under the thumb, and never over the rack the person is about to tap. */
  .movebar { gap: 8px; position: fixed; left: 8px; right: 8px; bottom: calc(8px + env(safe-area-inset-bottom)); z-index: 20; border: 2px solid #f08a4b; max-width: 640px; margin: 0 auto; box-shadow: 0 6px 24px rgb(0 0 0 / 0.18); }
  .movepad { height: 150px; }
  button.unr { width: 100%; background: none; border: 0; border-bottom: 1px solid var(--line-2); font: inherit; text-align: left; cursor: pointer; display: flex; justify-content: space-between; align-items: center; }
  .unr.picked { outline: 3px solid #f08a4b; outline-offset: -3px; }

  .vbar { gap: 8px; }
</style>
