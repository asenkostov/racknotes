<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { Device, Face, VerifyStatus } from '../../core/model.ts';
  import { meta, now } from '../../core/model.ts';
  import { namesDiffer, norm, ref, type CatalogType } from '../../core/catalog.ts';
  import { catalog, imgUrl, loadCatalog } from '../lib/catalog.svelte.ts';
  import { STATE_LABELS, STATE_SYMBOLS, diff, nextPending, verifyState } from '../../core/verify.ts';
  import { fittingPositions, placementError, rackPath, uLabel } from '../../core/rack.ts';
  import { db, deleteDevice, discardPhotos, save, saveMany } from '../lib/db.ts';
  import { live } from '../lib/live.svelte.ts';
  import { go } from '../lib/router.svelte.ts';
  import { toast } from '../lib/ui.svelte.ts';
  import Icon from '../lib/Icon.svelte';
  import Photos from '../lib/Photos.svelte';

  let { id, params }: { id: string; params: URLSearchParams } = $props();
  const isNew = untrack(() => id === 'new');
  let saved = false;

  // Form state; for a new device the id exists from the start so photos can attach to it.
  let form = $state<Device | null>(null);
  let error = $state('');

  const ctx = live(
    () => (isNew ? params.get('rack') ?? '' : id),
    async key => {
      const existing = isNew ? undefined : await db.devices.get(key);
      const rackId = existing?.rackId ?? key;
      const rack = await db.racks.get(rackId);
      if (!rack) return null;
      const [others, all, survey, racks] = await Promise.all([
        db.devices.where('rackId').equals(rackId).toArray(),
        db.devices.toArray(),
        db.surveys.get(rack.surveyId),
        db.racks.where('surveyId').equals(rack.surveyId).sortBy('name')
      ]);
      return { existing, rack, others, all, survey, racks };
    }
  );

  // Initialise the form once, when the context first arrives.
  $effect(() => {
    const c = ctx.value;
    if (!c || form) return;
    if (c.existing) {
      form = { ...c.existing };
      return;
    }
    const top = Number(params.get('top') ?? 0);
    // Adding a device inside a tray / shelf / chassis.
    const parent = c.others.find(d => d.id === params.get('parent') && !d.parentId);
    const face = (parent ? parent.face : params.get('face') === 'rear' ? 'rear' : 'front') as Face;
    form = {
      ...meta(),
      surveyId: c.rack.surveyId,
      rackId: c.rack.id,
      name: '',
      manufacturer: '',
      model: '',
      role: '',
      uHeight: 1,
      position: parent ? 0 : top > 0 ? top : 0,
      face,
      ...(parent ? { parentId: parent.id } : {}),
      fullDepth: true,
      serial: '',
      assetTag: '',
      mgmtIp: '',
      status: 'check',
      notes: ''
    };
    // From the quick pick on an empty U: a role, or "same as the previous device".
    const role = params.get('role');
    if (role) form.role = role;
    const like = c.all.find(d => d.id === params.get('like'));
    if (like && !parent) {
      Object.assign(form, { manufacturer: like.manufacturer, model: like.model, role: like.role, uHeight: like.uHeight, fullDepth: like.fullDepth });
      if (like.catalog) form.catalog = { ...like.catalog };
      if (like.roleColor) form.roleColor = like.roleColor;
    }
  });

  // Local catalog (until the NetBox catalog arrives in milestone 3): values used before.
  const distinct = (pick: (d: Device) => string) =>
    [...new Set((ctx.value?.all ?? []).map(pick).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bg'));
  const manufacturers = $derived(distinct(d => d.manufacturer));
  const models = $derived(distinct(d => d.model));
  const roles = $derived(distinct(d => d.role));

  // --- device type library: suggestions while typing, link on pick ---
  loadCatalog();
  const makerList = $derived([...new Set([...manufacturers, ...(catalog.cat?.makers ?? [])])]);
  let suggestOpen = $state(false);
  const suggestions = $derived(suggestOpen && form && catalog.cat ? catalog.cat.search(form.manufacturer, form.model, 6) : []);
  const linked = $derived(form?.catalog ? catalog.cat?.get(form.catalog.slug) : undefined);
  // "Did you mean …?" for a device the catalog does not recognise as typed. One tap applies it.
  const fix = $derived(form && !form.catalog && catalog.cat ? catalog.cat.suggestFix(form.manufacturer, form.model) : undefined);
  /** Linked, but written differently from the catalog: offer the catalog spelling. */
  const respell = $derived(form && linked && namesDiffer(form.manufacturer, form.model, linked) ? linked : undefined);
  const makerFix = $derived(form && !form.catalog && !fix && catalog.cat ? catalog.cat.suggestMaker(form.manufacturer) : undefined);

  function pick(t: CatalogType) {
    if (!form) return;
    form.manufacturer = t.manufacturer;
    form.model = t.model;
    form.catalog = ref(t);
    if (t.uHeight >= 1) form.uHeight = Math.ceil(t.uHeight);
    else form.position = 0; // 0U: vertical PDUs and the like
    form.fullDepth = t.fullDepth;
    suggestOpen = false;
  }
  function unlink() {
    if (form) delete form.catalog;
  }
  function modelTyped() {
    suggestOpen = true;
    // Editing the model away from the linked type drops the link.
    if (form?.catalog && linked && ![norm(linked.model), norm(linked.part)].includes(norm(form.model))) delete form.catalog;
  }

  function modelChosen() {
    if (!form) return;
    const prev = ctx.value?.all.find(d => d.model === form!.model && d.id !== form!.id);
    if (!prev) return;
    if (!form.manufacturer) form.manufacturer = prev.manufacturer;
    if (!form.role) form.role = prev.role;
    if (isNew) {
      form.uHeight = prev.uHeight;
      form.fullDepth = prev.fullDepth;
    }
  }

  const others = $derived((ctx.value?.others ?? []).filter(d => d.id !== form?.id));
  const positions = $derived(
    form && ctx.value ? fittingPositions(ctx.value.rack.uHeight, others, form.face, Math.max(1, Number(form.uHeight) || 1), form.id) : []
  );

  // Keep the chosen position valid when height/face changes: snap to the nearest fitting slot.
  $effect(() => {
    if (!form || form.position === 0 || !positions.length) return;
    const pos = untrack(() => form!.position);
    if (!positions.includes(pos)) {
      const nearest = positions.reduce((a, b) => (Math.abs(b - pos) < Math.abs(a - pos) ? b : a));
      untrack(() => (form!.position = nearest));
    }
  });

  // --- where it sits: rack, or inside another device (tray, shelf, chassis) ---
  const hasKids = () => !!related.value?.children.length;
  const hosts = $derived(others.filter(d => !d.parentId));
  function setParent(v: string) {
    if (!form) return;
    if (v) {
      const p = hosts.find(h => h.id === v);
      form.parentId = v;
      form.position = 0;
      if (p) form.face = p.face;
    } else delete form.parentId;
  }
  function setRack(v: string) {
    if (!form || v === form.rackId) return;
    form.rackId = v;
    // The new rack's free spots are chosen there, with "↕ Премести".
    form.position = 0;
    delete form.parentId;
  }
  const movedRack = $derived(!!form && !!ctx.value && form.rackId !== ctx.value.rack.id);

  // --- verification against NetBox ---
  const verifying = $derived(!!ctx.value?.survey?.verify);
  const checkable = $derived(verifying && !!form?.netboxId);
  const liveDiff = $derived(form && checkable ? diff($state.snapshot(form) as Device) : []);
  const vstate = $derived(form && verifying ? verifyState($state.snapshot(form) as Device) : null);
  /** After a verification action: the next device to check in this rack, or back to the rack. */
  function goNext(d: Device) {
    const list = (ctx.value?.others ?? []).map(o => (o.id === d.id ? d : o));
    const next = nextPending(list, d.id);
    if (next) go('/d/' + next.id);
    else {
      toast('Всичко в шкафа е проверено.');
      go(rackPath(d, others));
    }
  }

  async function submit(status: VerifyStatus, mark?: 'ok' | 'missing' | null) {
    if (!form || !ctx.value) return;
    error = '';
    const d: Device = {
      ...$state.snapshot(form),
      uHeight: Math.trunc(Number(form.uHeight)),
      position: Math.trunc(Number(form.position)),
      name: form.name.trim(),
      model: form.model.trim(),
      manufacturer: form.manufacturer.trim(),
      role: form.role.trim(),
      serial: form.serial.trim(),
      assetTag: form.assetTag.trim(),
      mgmtIp: form.mgmtIp.trim(),
      status
    };
    if (mark === null) delete d.verify;
    else if (mark) d.verify = mark;
    if (!d.name && !d.model) return (error = 'Въведи поне име или модел.');
    if (!d.catalog && catalog.cat) {
      const t = catalog.cat.exact(d.manufacturer, d.model, d.typeSlug);
      if (t) d.catalog = ref(t);
    }
    if (d.mgmtIp && !/^[0-9a-fA-F:.]+$/.test(d.mgmtIp)) return (error = 'IP адресът изглежда невалиден (без маска).');
    if (d.parentId) d.position = 0;
    const err = movedRack ? null : placementError(ctx.value.rack.uHeight, others, d);
    if (err) return (error = err);
    // Moving a tray or chassis to another rack takes what is inside with it — in one write,
    // so a child can never be left behind pointing at a parent in another rack.
    if (movedRack && related.value?.children.length) {
      const t = now();
      const kids = $state.snapshot(related.value.children).map(c => ({ ...c, rackId: d.rackId, updatedAt: t }));
      await saveMany([{ table: 'devices', rows: [{ ...d, updatedAt: t }, ...kids] }]);
    } else await save('devices', d);
    saved = true;
    if (mark !== undefined && checkable) {
      toast(mark === 'missing' ? 'Отбелязано като липсващо.' : diff(d).length ? 'Разликите са записани.' : 'Съвпада ✓');
      return goNext(d);
    }
    toast(isNew ? 'Устройството е добавено.' : 'Промените са запазени.');
    go(rackPath(d, others));
  }

  async function confirmChildren() {
    const kids = $state.snapshot(related.value?.children ?? []).filter(c => verifyState(c) === 'pending');
    await saveMany([{ table: 'devices', rows: kids.map(c => ({ ...c, verify: 'ok' as const })) }]);
    toast(`Потвърдени ${kids.length} в шасито.`);
  }

  async function remove() {
    if (!form) return;
    const q = checkable
      ? `${form.name || form.model} е от NetBox. Ако го няма на място, натисни „✗ Липсва“ — така влиза в разликите. Да го изтрия ли все пак?`
      : `Да изтрия ли ${form.name || form.model || 'устройството'}?`;
    if (!confirm(q)) return;
    await deleteDevice(form.id);
    saved = true;
    go('/r/' + form.rackId);
  }

  // The rack the device is going to (it can be changed in the form).
  const rackName = $derived(ctx.value?.racks.find(r => r.id === form?.rackId)?.name ?? ctx.value?.rack.name ?? '');

  /** Closing a new, unsaved device with something typed in asks first: the field person may have tapped X by mistake. */
  function confirmClose(e: MouseEvent) {
    if (!isNew || saved || !form) return;
    const typed = [form.name, form.model, form.manufacturer, form.serial, form.assetTag, form.mgmtIp, form.notes].some(v => String(v ?? '').trim());
    if (typed && !confirm('Устройството не е записано. Да го изхвърля ли?')) e.preventDefault();
  }

  // A new device that was never saved should not leave orphan photos behind.
  onDestroy(() => {
    if (isNew && !saved && form) discardPhotos('device', form.id);
  });

  // --- serial number from barcode (Chrome on Android; not available in iOS Safari) ---
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window;
  let scanInput = $state<HTMLInputElement>();
  async function scan(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (scanInput) scanInput.value = '';
    if (!file || !form) return;
    try {
      // @ts-expect-error BarcodeDetector is not in the TS DOM lib yet
      const detector = new window.BarcodeDetector();
      const codes: { rawValue: string }[] = await detector.detect(await createImageBitmap(file));
      if (!codes.length) return toast('Не открих баркод. Опитай по-отблизо и с повече светлина.');
      form.serial = codes[0].rawValue;
      toast('Серийният номер е прочетен — провери го.');
    } catch {
      toast('Сканирането не е налично на това устройство.');
    }
  }

  const stamp = (iso: string) => new Date(iso).toLocaleString('bg-BG');

  // Read-only context for an existing device: what it is installed in, what is installed in it, and its cables.
  const related = live(
    () => (isNew ? '' : id),
    async did => {
      if (!did) return null;
      const self = await db.devices.get(did);
      const [parent, children, a, b] = await Promise.all([
        self?.parentId ? db.devices.get(self.parentId) : undefined,
        db.devices.where('parentId').equals(did).sortBy('name'),
        db.cables.where('a.deviceId').equals(did).toArray(),
        db.cables.where('b.deviceId').equals(did).toArray()
      ]);
      const cables = [...a.map(c => ({ c, mine: c.a, other: c.b })), ...b.map(c => ({ c, mine: c.b, other: c.a }))];
      const otherIds = [...new Set(cables.map(x => x.other.deviceId).filter((v): v is string => !!v))];
      const names = new Map((await db.devices.bulkGet(otherIds)).filter(Boolean).map(d => [d!.id, d!.name || d!.model]));
      const rows = cables
        .map(x => ({
          id: x.c.id,
          label: x.c.label,
          power: x.c.type === 'power',
          port: x.mine.port,
          to: x.other.deviceId ? (names.get(x.other.deviceId) ?? 'изтрито устройство') : (x.other.external ?? '—'),
          toId: x.other.deviceId && names.has(x.other.deviceId) ? x.other.deviceId : '',
          toPort: x.other.port
        }))
        .sort((p, q) => Number(p.power) - Number(q.power) || p.port.localeCompare(q.port, 'en', { numeric: true }));
      return { parent, children, rows };
    }
  );
</script>

<header class="topbar">
  <div class="row" style="justify-content: flex-start">
    <a class="icon-btn" href={ctx.value ? '#/r/' + ctx.value.rack.id : '#/'} aria-label="Затвори" style="margin-left: -10px" onclick={confirmClose}><Icon name="close" /></a>
    <div>
      <div style="font-size: 18px; font-weight: 700">{isNew ? 'Ново устройство' : form?.name || form?.model || 'Устройство'}</div>
      {#if ctx.value}<div class="sub">{rackName}{form?.position ? ' · ' + uLabel(form.position + form.uHeight - 1, form.position) : ' · без U позиция'}</div>{/if}
    </div>
  </div>
</header>

{#if ctx.loaded && !ctx.value}
  <main><div class="empty">Устройството или шкафът не са намерени.</div></main>
{:else if form && ctx.value}
  <main>
    <form class="stack" onsubmit={e => { e.preventDefault(); submit(form!.status); }}>
      {#if verifying && vstate}
        <div class="verify v-{vstate}">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
            <b>{STATE_SYMBOLS[vstate]} {vstate === 'new' ? 'Ново — няма го в NetBox' : 'Проверка: ' + STATE_LABELS[vstate]}</b>
            {#if form.verify}<button type="button" class="link" onclick={() => submit(form!.status, null)}>върни за проверка</button>{/if}
          </div>
          {#if checkable && !liveDiff.length && vstate !== 'missing'}
            <span style="font-size: 14px">Сравни с това на място. Поправи каквото е различно — разликите се записват спрямо NetBox.</span>
          {/if}
          {#each liveDiff as x}
            <span class="vdiff"><span class="muted">{x.label}:</span> <s>{x.field === 'rackId' ? 'друг шкаф' : x.was || '—'}</s> → <b>{x.field === 'rackId' ? ctx.value.rack.name : x.now || '—'}</b></span>
          {/each}
        </div>
      {/if}
      <div class="grid2">
        <div class="field">
          <label for="mf">Производител</label>
          <input id="mf" list="mf-list" bind:value={form.manufacturer} autocomplete="off" />
          <datalist id="mf-list">{#each makerList as v}<option value={v}></option>{/each}</datalist>
        </div>
        <div class="field">
          <label for="md">Модел</label>
          <input id="md" list="md-list" bind:value={form.model} onchange={modelChosen} oninput={modelTyped} autocomplete="off" />
          <datalist id="md-list">{#each models as v}<option value={v}></option>{/each}</datalist>
        </div>
        {#if suggestions.length}
          <div class="suggest" role="listbox" aria-label="Предложения от каталога">
            <div class="suggest-head">От каталога <button type="button" class="link" onclick={() => (suggestOpen = false)}>скрий</button></div>
            {#each suggestions as t (t.slug)}
              <button type="button" role="option" aria-selected="false" class="suggest-row" onclick={() => pick(t)}>
                <span class="thumb">{#if t.front}<img src={imgUrl(t.front)} alt="" loading="lazy" />{/if}</span>
                <span class="suggest-text">
                  <b>{t.model}</b>
                  <span class="muted">{t.manufacturer}{t.part !== t.model ? ' · ' + t.part : ''} · {t.uHeight ? t.uHeight + 'U' : '0U'}{t.front ? '' : ' · без изглед'}</span>
                </span>
              </button>
            {/each}
          </div>
        {/if}
        {#if fix && !suggestions.length}
          <div class="didyou">
            <span>Имаше предвид <b>{fix.type.manufacturer} {fix.type.model}</b>?<span class="muted"> · {fix.type.uHeight ? fix.type.uHeight + 'U' : '0U'}{fix.type.front ? ' · с изглед' : ''}</span></span>
            <button type="button" class="btn small" onclick={() => pick(fix!.type)}>Да</button>
          </div>
        {:else if makerFix}
          <div class="didyou">
            <span>Производител <b>{makerFix}</b>?</span>
            <button type="button" class="btn small" onclick={() => (form!.manufacturer = makerFix!)}>Да</button>
          </div>
        {/if}
        {#if respell}
          <div class="didyou">
            <span>Изпиши като в каталога: <b>{respell.manufacturer} {respell.model}</b>?</span>
            <button type="button" class="btn small" onclick={() => { form!.manufacturer = respell!.manufacturer; form!.model = respell!.model; }}>Да</button>
          </div>
        {/if}
        {#if form.catalog}
          <div class="linked">
            <div class="linked-imgs">
              {#if form.catalog.front}<img src={imgUrl(form.catalog.front)} alt="Отпред" />{/if}
              {#if form.catalog.rear}<img src={imgUrl(form.catalog.rear)} alt="Отзад" />{/if}
              {#if !form.catalog.front && !form.catalog.rear}<span class="muted" style="font-size: 13px">Моделът е в каталога, но няма изображение.</span>{/if}
            </div>
            <span class="muted" style="font-size: 13px">Свързано с каталога: <span class="mono">{form.catalog.slug}</span> · <button type="button" class="link" onclick={unlink}>откачи</button></span>
          </div>
        {/if}
        <div class="field"><label for="nm">Име (hostname)</label><input id="nm" class="mono" bind:value={form.name} autocomplete="off" autocapitalize="characters" /></div>
        <div class="field">
          <label for="rl">Роля</label>
          <input id="rl" list="rl-list" bind:value={form.role} autocomplete="off" />
          <datalist id="rl-list">{#each roles as v}<option value={v}></option>{/each}</datalist>
        </div>
        <div class="field"><label for="uh">Височина (U)</label><input id="uh" type="number" min="1" max="60" bind:value={form.uHeight} /></div>
        <div class="field">
          <label for="rk">Шкаф</label>
          <select id="rk" value={form.rackId} onchange={e => setRack((e.target as HTMLSelectElement).value)}>
            {#each ctx.value.racks as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
          </select>
        </div>
        <div class="field">
          <label for="pa">Вътре в</label>
          <select id="pa" value={form.parentId ?? ''} disabled={hasKids() || movedRack} onchange={e => setParent((e.target as HTMLSelectElement).value)}>
            <option value="">— направо в шкафа</option>
            {#each hosts as h (h.id)}<option value={h.id}>{h.name || h.model}{h.position ? ' · U' + h.position : ''}</option>{/each}
          </select>
        </div>
        {#if movedRack}<p class="muted" style="grid-column: 1 / -1; margin: 0; font-size: 13px">Отива в {ctx.value.racks.find(r => r.id === form!.rackId)?.name} без U позиция — после го сложи на място с „↕ Премести“.{hasKids() ? ' Това, което е вътре, отива с него.' : ''}</p>{/if}
        {#if form.parentId}<p class="muted" style="grid-column: 1 / -1; margin: 0; font-size: 13px">Стои на/в {hosts.find(h => h.id === form!.parentId)?.name || 'друго устройство'} — няма собствена U позиция.</p>{/if}
        {#if !form.parentId && !movedRack}
        <div class="field">
          <label for="ps">Позиция</label>
          <select id="ps" bind:value={form.position}>
            <option value={0}>Без U (0U / рафт)</option>
            {#each positions as p}<option value={p}>{uLabel(p + Number(form.uHeight) - 1, p)}</option>{/each}
          </select>
        </div>
        <div class="field">
          <label for="fc">Страна</label>
          <select id="fc" bind:value={form.face}><option value="front">Лице</option><option value="rear">Гръб</option></select>
        </div>
        <div class="field">
          <label for="fd">Дълбочина</label>
          <select id="fd" bind:value={form.fullDepth}><option value={true}>Пълна (заема и двете страни)</option><option value={false}>Половин</option></select>
        </div>
        {/if}
      </div>

      <div class="field">
        <label for="sn">Сериен номер</label>
        <div class="with-btn">
          <input id="sn" class="mono" bind:value={form.serial} autocomplete="off" autocapitalize="characters" style="flex: 1; min-width: 0" />
          {#if canScan}
            <button type="button" class="btn small" aria-label="Сканирай баркод" onclick={() => scanInput?.click()} style="height: 46px">▥ Скан</button>
            <input bind:this={scanInput} type="file" accept="image/*" capture="environment" hidden onchange={scan} />
          {/if}
        </div>
      </div>
      <div class="grid2">
        <div class="field"><label for="at">Инвентарен №</label><input id="at" class="mono" bind:value={form.assetTag} autocomplete="off" /></div>
        <div class="field"><label for="ip">IP за управление</label><input id="ip" class="mono" inputmode="decimal" bind:value={form.mgmtIp} autocomplete="off" placeholder="10.0.0.10" /></div>
      </div>
      <div class="field"><label for="nt">Бележки</label><textarea id="nt" bind:value={form.notes}></textarea></div>

      <div class="field">
        <span style="font-size: 13px; font-weight: 600; color: var(--muted)">Снимки (етикет, лице, гръб)</span>
        <Photos surveyId={form.surveyId} ownerKind="device" ownerId={form.id} draft={form} />
      </div>

      {#if related.value?.parent}
        <p class="muted" style="margin: 0">Монтирано в <a href={'#/d/' + related.value.parent.id}>{related.value.parent.name}</a></p>
      {/if}
      {#if !form.parentId && !isNew && !related.value?.children.length}
        <div class="field">
          <span style="font-size: 13px; font-weight: 600; color: var(--muted)">Вътре</span>
          <p class="muted" style="margin: 0; font-size: 14px">Тава, рафт или шаси: добави устройствата, които стоят на/в него — например два малки суича в 1U или няколко NAS на тава.</p>
          <a class="btn small" style="align-self: flex-start; text-decoration: none" href={`#/d/new?rack=${form.rackId}&parent=${form.id}`}><Icon name="plus" size={16} /> Добави вътре</a>
        </div>
      {/if}
      {#if related.value?.children.length}
        <div class="field">
          <span style="font-size: 13px; font-weight: 600; color: var(--muted)">Вътре ({related.value.children.length}) <a class="btn small" style="margin-left: 8px; text-decoration: none" href={`#/d/new?rack=${form.rackId}&parent=${form.id}`}><Icon name="plus" size={14} /> Добави</a></span>
          <div class="list">
            {#each related.value.children as ch (ch.id)}
              {@const cs = verifying ? verifyState(ch) : null}
              <a href={'#/d/' + ch.id}><span><b>{ch.name}</b><br /><span class="muted">{ch.model}{ch.serial ? ' · ' + ch.serial : ''}</span></span>
                {#if cs}<span class="vtag v-{cs}">{STATE_SYMBOLS[cs]} {STATE_LABELS[cs]}</span>{:else}<Icon name="chevron" size={16} />{/if}</a>
            {/each}
          </div>
          {#if verifying && related.value.children.some(c => verifyState(c) === 'pending')}
            <button type="button" class="btn small" style="align-self: flex-start" onclick={confirmChildren}>✓ Всички вътре съвпадат</button>
          {/if}
        </div>
      {/if}
      {#if related.value?.rows.length}
        <div class="field">
          <span style="font-size: 13px; font-weight: 600; color: var(--muted)">Връзки ({related.value.rows.length})</span>
          <div class="list">
            {#each related.value.rows as r (r.id)}
              <div style="font-size: 14px">
                <span style="min-width: 0">
                  <span class="mono">{r.port}</span> → {#if r.toId}<a href={'#/d/' + r.toId}>{r.to}</a>{:else}{r.to}{/if} <span class="mono">{r.toPort}</span><br />
                  <span class="muted" style="font-size: 12px">{r.power ? 'захранване' : 'данни'} · {r.label}</span>
                </span>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if !isNew}
        <p class="muted">Създадено {stamp(form.createdAt)} · последна промяна {stamp(form.updatedAt ?? now())}</p>
        <button class="btn danger small" type="button" onclick={remove} style="align-self: flex-start"><Icon name="trash" size={18} /> Изтрий</button>
      {/if}
    </form>
  </main>

  <div class="footer-actions">
    <div class="inner">
      {#if checkable}
        <button class="btn" type="button" style="color: #9B1C1C" onclick={() => submit(form!.status, 'missing')}>✗ Липсва</button>
        <button class="btn dark" type="button" onclick={() => submit('confirmed', 'ok')}>{liveDiff.length ? '✎ Запиши разликите' : '✓ Съвпада'} →</button>
      {:else}
        <button class="btn" type="button" onclick={() => submit('check')}>За проверка</button>
        <button class="btn dark" type="button" onclick={() => submit('confirmed')}>Потвърдено ✓</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .suggest, .linked { grid-column: 1 / -1; background: var(--card); border: 1px solid var(--field); border-radius: 10px; overflow: hidden; }
  .suggest-head { display: flex; justify-content: space-between; padding: 8px 12px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.6px; color: var(--muted); }
  .suggest-row { display: flex; gap: 10px; align-items: center; width: 100%; padding: 8px 12px; background: none; border: 0; border-top: 1px solid var(--line-2); text-align: left; cursor: pointer; min-height: 52px; }
  .suggest-row:hover { background: #f6f8f7; }
  .thumb { width: 96px; height: 22px; flex: none; background: #eef2f1; border-radius: 3px; overflow: hidden; display: block; }
  .thumb img { width: 100%; height: 100%; object-fit: fill; display: block; }
  .suggest-text { display: flex; flex-direction: column; min-width: 0; font-size: 14px; }
  .suggest-text b, .suggest-text span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .linked { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .linked-imgs { display: flex; flex-direction: column; gap: 6px; }
  .linked-imgs img { width: 100%; max-height: 120px; object-fit: contain; background: #eef2f1; border-radius: 4px; }
  .verify { border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; border: 2px solid; background: var(--card); }
  .v-pending { border-color: #8a979c; }
  .v-ok { border-color: #15803d; color: #14532d; }
  .v-changed { border-color: #1d4ed8; }
  .v-missing { border-color: #b91c1c; color: #7f1d1d; }
  .v-new { border-color: #7c3aed; }
  .vdiff { font-size: 14px; }
  .didyou { grid-column: 1 / -1; display: flex; gap: 10px; align-items: center; justify-content: space-between; padding: 8px 8px 8px 12px; border-radius: 10px; background: #eef6ff; border: 1px solid #93c5fd; font-size: 14px; }
  .didyou .btn { flex: none; min-width: 64px; }
  .link { background: none; border: 0; padding: 0; color: var(--accent-ink); font-weight: 600; cursor: pointer; text-decoration: underline; }
</style>
