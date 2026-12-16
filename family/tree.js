const tree = document.querySelector('[data-family-tree]');

if (tree) {
  const noteToggle = tree.querySelector('[data-family-note-toggle]');
  const note = tree.querySelector('#family-kinship-note');
  if (noteToggle && note) {
    noteToggle.addEventListener('click', () => {
      const open = noteToggle.getAttribute('aria-expanded') !== 'true';
      noteToggle.setAttribute('aria-expanded', String(open));
      note.classList.toggle('is-open', open);
      note.setAttribute('aria-hidden', String(!open));
    });
  }
  loadTree(tree).catch(error => {
    const status = tree.querySelector('[data-family-status]');
    status.textContent = '暂时无法加载互动家谱，可查看下方原家谱图。';
    status.hidden = false;
    console.error('Unable to load the family tree', error);
  });
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function setShare(bar, value) {
  bar.style.flex = `${value} 1 0px`;
  bar.style.minWidth = value > 0 ? '4px' : '0px';
}

function generationName(depth) {
  const digit = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][depth];
  return `第${digit ?? depth + 1}代`;
}

function paginate(container, items, { pageSize, label, renderItems, page = { index: 0 }, pagerHost = container }) {
  const count = Math.ceil(items.length / pageSize);
  if (count <= 1) {
    page.index = 0;
    container.replaceChildren(renderItems(items));
    return;
  }

  page.index = Math.min(page.index, count - 1);
  const pager = element('div', 'family-memory-pagination');
  const controls = element('div', 'family-memory-pager');
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', `${label}分页`);
  const prev = element('button', '', '上一页');
  const next = element('button', '', '下一页');
  prev.type = next.type = 'button';
  const field = element('input', 'family-page-number');
  field.type = 'number';
  field.inputMode = 'numeric';
  field.min = '1';
  field.max = String(count);
  field.step = '1';
  field.style.width = `${String(count).length + 2}ch`;
  field.setAttribute('aria-label', `${label}页码，1 到 ${count} 页`);
  const range = element('span', 'family-page-range');
  range.append('第', field, `/ ${count} 页`);
  const status = element('p', 'family-page-status');
  status.setAttribute('role', 'status');
  const list = element('div');
  controls.append(prev, range, next);
  pager.append(controls, status);
  if (pagerHost === container) {
    container.replaceChildren(pager, list);
  } else {
    pagerHost.replaceChildren(pager);
    container.replaceChildren(list);
  }

  function updatePageNumber() {
    field.value = String(page.index + 1);
    status.classList.remove('is-error');
    status.textContent = `第 ${page.index + 1} 页，共 ${count} 页`;
  }

  function renderPage() {
    const start = page.index * pageSize;
    list.replaceChildren(renderItems(items.slice(start, start + pageSize)));
    updatePageNumber();
    prev.disabled = page.index === 0;
    next.disabled = page.index === count - 1;
  }
  function goToPage() {
    const number = field.valueAsNumber;
    if (!/^[0-9]+$/.test(field.value) || !field.validity.valid) {
      field.value = String(page.index + 1);
      status.classList.add('is-error');
      status.textContent = `请输入 1 到 ${count} 的整数。`;
      return;
    }
    if (number - 1 === page.index) {
      updatePageNumber();
      return;
    }
    page.index = number - 1;
    renderPage();
  }
  field.addEventListener('input', () => {
    if (!status.classList.contains('is-error')) return;
    status.classList.remove('is-error');
    status.textContent = '';
  });
  field.addEventListener('change', goToPage);
  field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    goToPage();
  });
  for (const [button, step] of [[prev, -1], [next, 1]]) {
    button.addEventListener('click', () => {
      page.index += step;
      renderPage();
      if (button.disabled) (button === prev ? next : prev).focus({ preventScroll: true });
    });
  }
  renderPage();
}

function parseMembers(records) {
  const members = new Map(records.map(record => [record.id, { ...record, children: [] }]));
  if (members.size !== records.length || records.some(record => !record.id || !record.name)) {
    throw new Error('Duplicate member ID or missing member name');
  }
  const partnerOwners = new Map();
  for (const member of members.values()) {
    if (!member.partner) continue;
    const partner = members.get(member.partner);
    if (!partner || partner === member || partner.parent || partner.partner || partnerOwners.has(partner.id)) {
      throw new Error('Invalid partner relationship');
    }
    partnerOwners.set(partner.id, member);
  }
  const roots = [];
  for (const member of members.values()) {
    if (partnerOwners.has(member.id)) continue;
    if (member.parent) {
      const parent = members.get(member.parent);
      if (!parent || partnerOwners.has(parent.id)) throw new Error('Unknown parent');
      parent.children.push(member);
    } else {
      roots.push(member);
    }
  }
  if (roots.length !== 1) throw new Error('The family tree needs one root');
  const [root] = roots;
  const units = new Map();
  let depthCount = 0;
  function joinFamily(member, depth) {
    member.depth = depth;
    units.set(member.id, member);
    if (member.partner) units.set(member.partner, member);
    depthCount = Math.max(depthCount, depth + 1);
    for (const child of member.children) joinFamily(child, depth + 1);
  }
  joinFamily(root, 0);
  if (units.size !== members.size) throw new Error('Some members are disconnected from the family tree');
  return { members, root, units, depthCount };
}

function arrange(root, childrenOf, lastDepth) {
  const entries = [];
  let lanes = 0;
  function visit(member, parent) {
    const entry = { member, parent, lane: 0 };
    entries.push(entry);
    const descendants = member.depth < lastDepth ? childrenOf(member).map(child => visit(child, entry)) : [];
    entry.lane = descendants.length ? (descendants[0].lane + descendants.at(-1).lane) / 2 : lanes++;
    return entry;
  }
  visit(root, null);
  return { entries, lanes };
}

async function loadTree(container) {
  const find = selector => container.querySelector(selector);
  const recordsUrl = new URL(container.dataset.recordsUrl, window.location.href);
  const response = await fetch(recordsUrl);
  if (!response.ok) throw new Error(`Family records HTTP ${response.status}`);
  const records = await response.json();
  const { root, members, units, depthCount } = parseMembers(records.members);
  const media = [];
  for (const item of records.media ?? []) {
    if (typeof item.src !== 'string' || !['photo', 'video'].includes(item.type)) continue;
    let url;
    try { url = new URL(item.src, recordsUrl); } catch { continue; }
    if (url.origin !== recordsUrl.origin || !['http:', 'https:'].includes(url.protocol)) continue;
    media.push({ ...item, url: url.href });
  }

  const view = find('[data-family-interactive]');
  const viewport = find('[data-family-viewport]');
  const chart = find('[data-family-chart]');
  const nodeLayer = find('[data-family-nodes]');
  const labelLayer = find('[data-generation-labels]');
  const lines = find('[data-family-lines]');
  const generationSelect = find('[data-family-generation]');
  const branchSelect = find('[data-family-branch]');
  const bioDialog = find('[data-bio-dialog]');
  const pager = find('[data-family-pager]');
  const prev = find('[data-generation-step="-1"]');
  const next = find('[data-generation-step="1"]');
  const orientationButtons = container.querySelectorAll('[data-orientation]');
  const memberViewButtons = container.querySelectorAll('[data-member-view]');
  const state = { orientation: 'horizontal', member: root.id, memberView: 'timeline', start: 0 };
  const memoryPages = { album: { index: 0 }, timeline: { index: 0 } };
  let memoryMember;
  const collapsed = new Set();
  const branchRoute = new Map();
  try {
    if (localStorage.getItem('family-tree-orientation') === 'vertical') state.orientation = 'vertical';
  } catch {
    // The controls also work when storage is unavailable.
  }

  const partners = new Set();
  let deceasedCount = 0;
  for (const member of members.values()) {
    if (member.partner) partners.add(member.partner);
    if (member.deceased === true) deceasedCount += 1;
  }
  let kinCount = 0;
  for (const member of members.values()) {
    if (!partners.has(member.id)) kinCount += 1;
  }
  const affineCount = members.size - kinCount;
  const livingCount = members.size - deceasedCount;
  find('[data-family-count]').textContent = `共 ${depthCount} 代 · ${members.size} 位成员`;
  find('[data-family-kin]').textContent = String(kinCount);
  find('[data-family-affine]').textContent = String(affineCount);
  find('[data-family-living]').textContent = String(livingCount);
  find('[data-family-deceased]').textContent = String(deceasedCount);
  setShare(find('[data-family-kin-bar]'), kinCount);
  setShare(find('[data-family-affine-bar]'), affineCount);
  setShare(find('[data-family-living-bar]'), livingCount);
  setShare(find('[data-family-deceased-bar]'), deceasedCount);
  find('[data-family-total]').hidden = false;
  find('[data-family-pairs]').hidden = false;
  const familyUnits = [...new Set(units.values())];
  for (let depth = 0; depth < depthCount; depth++) {
    const option = element('option', '', generationName(depth));
    option.value = String(depth);
    generationSelect.append(option);
  }
  generationSelect.value = String(Math.min(1, depthCount - 1));
  renderBranchOptions();
  const placements = new Map();
  let visibleEntries = [];
  let lastColumns = 0;

  function lineage(member) {
    const route = [];
    for (let ancestor = member; ancestor; ancestor = members.get(ancestor.parent)) route.push(ancestor);
    return route;
  }

  function scopedChildren(member) {
    const next = branchRoute.get(member.id);
    return next ? [next] : member.children;
  }

  function visibleChildren(member) {
    return collapsed.has(member.id) ? [] : scopedChildren(member);
  }

  function renderBranchOptions() {
    const all = element('option', '', '全部支系');
    all.value = '';
    branchSelect.replaceChildren(all);
    const depth = Number(generationSelect.value);
    for (const member of familyUnits) {
      if (member.depth !== depth) continue;
      const option = element('option', '', `${member.name}支系`);
      option.value = member.id;
      branchSelect.append(option);
    }
  }

  function showBranch(branch) {
    branchRoute.clear();
    if (branch) {
      for (const member of lineage(branch)) {
        collapsed.delete(member.id);
        if (member.parent) branchRoute.set(member.parent, member);
      }
      const descendants = [branch];
      while (descendants.length) {
        const member = descendants.pop();
        collapsed.delete(member.id);
        for (const child of member.children) descendants.push(child);
      }
      if (!lineage(units.get(state.member)).includes(branch)) {
        state.member = branch.id;
        renderMember();
      }
    }
    renderChart({ follow: true });
  }

  function toggleBranch(member) {
    const opened = collapsed.delete(member.id);
    if (!opened) {
      collapsed.add(member.id);
      const activeFamily = units.get(state.member);
      if (activeFamily !== member && lineage(activeFamily).includes(member)) {
        state.member = member.id;
        renderMember();
      }
    }
    renderChart({ anchor: member, revealNext: opened });
    nodeLayer.querySelector(`[data-family-toggle="${CSS.escape(member.id)}"]`)?.focus({ preventScroll: true });
  }

  function drawConnections() {
    const ancestors = new Set(lineage(units.get(state.member)));
    const emphasized = [];
    const normal = [];
    const connectedParents = new Set();
    const vertical = state.orientation === 'vertical';

    function addLine(d, selected = false) {
      const path = document.createElementNS(lines.namespaceURI, 'path');
      path.setAttribute('d', d);
      if (selected) path.classList.add('family-line-selected');
      (selected ? emphasized : normal).push(path);
    }

    for (const entry of visibleEntries) {
      if (!entry.parent) continue;
      const a = placements.get(entry.parent.member.id);
      const b = placements.get(entry.member.id);
      if (!a || !b) continue;
      connectedParents.add(entry.parent.member.id);
      const { joint } = a.branch;
      const d = vertical
        ? `M ${a.x} ${a.bottom} V ${joint} H ${b.x} V ${b.top}`
        : `M ${a.right} ${a.y} H ${joint} V ${b.y} H ${b.left}`;
      addLine(d, ancestors.has(entry.member));
    }
    for (const [id, box] of placements) {
      if (!box.branch || connectedParents.has(id)) continue;
      const d = vertical
        ? `M ${box.x} ${box.bottom} V ${box.branch.y}`
        : `M ${box.right} ${box.y} H ${box.branch.x}`;
      addLine(d);
    }
    lines.replaceChildren(...normal, ...emphasized);
  }

  function highlightSelection() {
    for (const button of nodeLayer.querySelectorAll('[data-family-member]')) {
      button.setAttribute('aria-pressed', String(button.dataset.familyMember === state.member));
    }
    drawConnections();
  }

  function addNode(member, box, people) {
    const card = element('div', 'family-node');
    Object.assign(card.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` });
    for (const person of people) {
      const button = element('button', 'family-person');
      button.type = 'button';
      button.dataset.familyMember = person.id;
      const deceased = person.deceased === true;
      button.toggleAttribute('data-deceased', deceased);
      button.setAttribute('aria-label', [
        person.name,
        deceased && '已故',
        generationName(member.depth),
        person.role,
        member.parent && `${members.get(member.parent).name}支系`
      ].filter(Boolean).join('，'));
      button.append(element('span', 'family-person-name', person.name));
      if (person.role) button.append(element('span', 'family-role', person.role));
      if (deceased) button.append(element('span', 'family-deceased-mark', '已故'));
      button.addEventListener('click', () => {
        state.member = person.id;
        highlightSelection();
        renderMember();
      });
      button.addEventListener('dblclick', () => {
        const profile = find('#family-member-profile');
        profile.scrollIntoView({ block: 'start' });
        profile.focus({ preventScroll: true });
      });
      card.append(button);
    }
    nodeLayer.append(card);
    if (box.branch) {
      const isCollapsed = collapsed.has(member.id);
      const toggle = element('button', 'family-toggle');
      const symbol = element('span', 'family-toggle-symbol', isCollapsed ? '+' : '−');
      toggle.type = 'button';
      toggle.dataset.familyToggle = member.id;
      toggle.setAttribute('aria-expanded', String(!isCollapsed));
      toggle.setAttribute('aria-label', `${isCollapsed ? '展开' : '收起'}${member.name}的后代`);
      toggle.style.left = `${box.branch.x}px`;
      toggle.style.top = `${box.branch.y}px`;
      symbol.setAttribute('aria-hidden', 'true');
      toggle.append(symbol);
      toggle.addEventListener('click', () => toggleBranch(member));
      nodeLayer.append(toggle);
    }
  }

  function markGeneration(depth, left, top, width) {
    const label = element('span', 'family-generation-label', generationName(depth));
    Object.assign(label.style, { left: `${left}px`, top: `${top}px`, width: `${width}px` });
    labelLayer.append(label);
  }

  function renderChart({ follow = false, anchor, revealNext = false } = {}) {
    const available = viewport.clientWidth;
    if (!available) return;
    const vertical = state.orientation === 'vertical';
    const previousBox = anchor && placements.get(anchor.id);
    const scrollLeft = viewport.scrollLeft;
    const scrollTop = viewport.scrollTop;
    const fullLayout = arrange(root, visibleChildren, depthCount - 1);
    const branchDepth = fullLayout.entries.reduce((deepest, { member }) => Math.max(deepest, member.depth + 1), 1);
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const buttonSize = touch ? 44 : 28;
    const connectorSpace = buttonSize + 8;
    const columns = branchDepth;
    const maxStart = 0;
    const selected = units.get(state.member);
    if (!vertical && (anchor || follow || columns !== lastColumns)) {
      const depth = anchor ? anchor.depth + Number(revealNext && columns > 1) : selected.depth;
      if (depth < state.start) state.start = depth;
      if (depth >= state.start + columns) state.start = depth - columns + 1;
    }
    state.start = Math.max(0, Math.min(state.start, maxStart));
    const start = vertical ? 0 : state.start;
    lastColumns = columns;
    const last = start + columns - 1;
    const { entries, lanes } = last === branchDepth - 1 ? fullLayout : arrange(root, visibleChildren, last);
    visibleEntries = entries.filter(({ member }) => member.depth >= start);
    placements.clear();
    nodeLayer.replaceChildren();
    labelLayer.replaceChildren();

    const railWidth = 51;
    const levelStep = touch ? 144 : 110;
    const minColumn = connectorSpace + (touch ? 88 : 72);
    const horizontalColumnWidth = Math.max(minColumn, available / Math.max(columns, 1));
    const width = vertical ? Math.max(available, railWidth + lanes * 113) : Math.max(available, columns * horizontalColumnWidth);
    const laneWidth = (width - railWidth) / lanes;
    const columnWidth = vertical ? width / columns : horizontalColumnWidth;
    const laneStep = touch ? 99 : (columnWidth - connectorSpace < 100 ? 78 : 67);
    const height = vertical ? branchDepth * levelStep + connectorSpace / 2 : Math.max(180, lanes * laneStep + 43);
    chart.style.width = `${width}px`;
    chart.style.height = `${height}px`;
    chart.dataset.direction = state.orientation;
    lines.setAttribute('width', String(width));
    lines.setAttribute('height', String(height));
    pager.hidden = vertical || !maxStart;
    prev.disabled = start === 0;
    next.disabled = start >= maxStart;
    find('[data-generation-range]').textContent = start === last
      ? generationName(start)
      : `${generationName(start)}至${generationName(last)}`;
    find('[data-scroll-hint]').hidden = width <= available;
    for (const button of orientationButtons) button.setAttribute('aria-pressed', String(button.dataset.orientation === state.orientation));

    for (let depth = start; depth <= last; depth++) {
      if (vertical) markGeneration(depth, 1, levelStep / 2 - 9 + depth * levelStep, railWidth - 2);
      else markGeneration(depth, (depth - start) * columnWidth, 7, columnWidth);
    }
    for (const { member, lane } of visibleEntries) {
      const x = vertical
        ? railWidth + (lane + .5) * laneWidth
        : (member.depth - start + .5) * columnWidth - buttonSize / 2;
      const y = vertical ? levelStep / 2 + member.depth * levelStep : 43 + (lane + .5) * laneStep;
      const nodeWidth = Math.min(vertical ? laneWidth - 14 : columnWidth - connectorSpace, 136);
      const people = member.partner ? [member, members.get(member.partner)] : [member];
      let nodeHeight = member.partner ? (touch ? 92 : 56) : (touch ? 46 : 35);
      if (!touch && nodeWidth < 100 && people.some(person => person.deceased === true)) {
        nodeHeight += member.partner ? 16 : 11;
      }
      const box = { x, y, left: x - nodeWidth / 2, right: x + nodeWidth / 2, top: y - nodeHeight / 2, bottom: y + nodeHeight / 2 };
      if (scopedChildren(member).length) {
        box.branch = vertical
          ? { x, y: box.bottom + connectorSpace / 2, joint: box.bottom + connectorSpace * .75 }
          : { x: box.right + connectorSpace / 2, y, joint: box.right + connectorSpace * .75 };
      }
      placements.set(member.id, box);
      addNode(member, box, people);
    }
    highlightSelection();
    const anchorBox = anchor && placements.get(anchor.id);
    if (previousBox && anchorBox) {
      viewport.scrollTo({ left: scrollLeft + anchorBox.x - previousBox.x, top: scrollTop + anchorBox.y - previousBox.y });
    } else if (follow) {
      const box = placements.get(selected.id);
      if (box) viewport.scrollTo({ left: box.x - viewport.clientWidth / 2, top: box.y - viewport.clientHeight / 2 });
    }
  }

  function mediaItems(items) {
    const gallery = element('ul', 'family-gallery');
    for (const item of items) {
      const card = element('li');
      const title = item.title || (item.type === 'photo' ? '照片' : '视频');
      if (item.type === 'photo') {
        const link = element('a');
        link.href = item.url;
        const picture = element('img');
        picture.src = item.url;
        picture.alt = title;
        picture.loading = 'lazy';
        link.append(picture);
        card.append(link);
      } else {
        const player = element('video');
        player.src = item.url;
        player.controls = true;
        player.preload = 'none';
        player.setAttribute('aria-label', title);
        card.append(player);
      }
      card.append(element('p', '', title));
      gallery.append(card);
    }
    return gallery;
  }

  function eventItems(events) {
    const list = document.createDocumentFragment();
    for (const event of events) {
      const details = element('details', 'family-event');
      details.append(element('summary', '', [event.date, event.title].filter(Boolean).join('　')));
      if (event.summary) details.append(element('p', '', event.summary));
      const attachments = media.filter(item => item.event === event.id);
      if (attachments.length) {
        const gallery = element('div');
        paginate(gallery, attachments, { pageSize: 6, label: '记事附件', renderItems: mediaItems });
        details.append(gallery);
      }
      list.append(details);
    }
    return list;
  }

  function renderMemories() {
    if (memoryMember !== state.member) {
      memoryMember = state.member;
      memoryPages.album.index = memoryPages.timeline.index = 0;
    }
    for (const button of memberViewButtons) {
      button.setAttribute('aria-pressed', String(state.memberView === button.dataset.memberView));
    }
    const timeline = find('[data-member-timeline]');
    const album = find('[data-member-album]');
    const pagerHost = find('[data-member-pager]');
    pagerHost.replaceChildren();
    timeline.hidden = state.memberView !== 'timeline';
    album.hidden = state.memberView !== 'album';
    const recordsForMember = (records.events ?? []).filter(event => event.members?.includes(state.member));
    if (timeline.hidden) {
      timeline.replaceChildren();
      const eventIds = new Set(recordsForMember.map(event => event.id));
      const items = media.filter(item => eventIds.has(item.event) || item.members?.includes(state.member));
      if (items.length) paginate(album, items, { pageSize: 6, label: '相册', renderItems: mediaItems, page: memoryPages.album, pagerHost });
      else album.replaceChildren(element('p', '', '暂无照片或视频。'));
      return;
    }
    album.replaceChildren();
    const events = recordsForMember.sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
    if (events.length) paginate(timeline, events, { pageSize: 10, label: '生平记事', renderItems: eventItems, page: memoryPages.timeline, pagerHost });
    else timeline.replaceChildren(element('p', '', '暂无生平记事。'));
  }

  function updateBioPreview() {
    const preview = find('[data-bio-preview]');
    if (preview) find('[data-bio-open]').hidden = preview.scrollHeight <= preview.clientHeight + 1;
  }

  function renderMember() {
    const person = members.get(state.member);
    const unit = units.get(person.id);
    const partner = members.get(person === unit ? unit.partner : unit.id);
    const parent = person === unit ? members.get(unit.parent) : null;
    find('[data-member-generation]').textContent = [generationName(unit.depth), person.role].filter(Boolean).join(' · ');
    find('[data-member-name]').textContent = person.name;
    find('[data-member-deceased]').hidden = person.deceased !== true;
    const fields = [
      ['出生年月', person.birth || '待补录'],
      ['农历生日', person.lunar || '待补录'],
      ['父母', parent && [parent.name, members.get(parent.partner)?.name].filter(Boolean).join('、')],
      ['配偶', partner?.name],
      ['子女', unit.children.map(child => [child.role, child.name].filter(Boolean).join(' ')).join('、')]
    ];
    const facts = find('[data-member-facts]');
    facts.replaceChildren();
    for (const [label, value] of fields) {
      if (!value) continue;
      const row = element('div');
      row.append(element('dt', '', label), element('dd', '', value));
      facts.append(row);
    }
    const bio = element('div');
    const bioValue = element('dd');
    const preview = element('p', 'family-bio-preview', person.bio || '待补录');
    preview.dataset.bioPreview = '';
    const readMore = element('button', 'family-bio-open', '查看全文');
    readMore.dataset.bioOpen = '';
    readMore.type = 'button';
    readMore.hidden = true;
    readMore.setAttribute('aria-haspopup', 'dialog');
    readMore.addEventListener('click', () => {
      find('[data-bio-title]').textContent = `${person.name}的简介`;
      const fullBio = find('[data-bio-full]');
      fullBio.textContent = person.bio;
      bioDialog.showModal();
      fullBio.scrollTop = 0;
    });
    bioValue.append(preview, readMore);
    bio.append(element('dt', '', '简介'), bioValue);
    facts.append(bio);
    updateBioPreview();
    renderMemories();
  }

  for (const button of orientationButtons) {
    button.addEventListener('click', () => {
      const mode = button.dataset.orientation;
      if (state.orientation === mode) return;
      state.orientation = mode;
      try { localStorage.setItem('family-tree-orientation', mode); } catch { /* Optional preference. */ }
      renderChart({ follow: true });
    });
  }
  generationSelect.addEventListener('change', () => {
    renderBranchOptions();
    if (branchRoute.size) showBranch();
  });
  branchSelect.addEventListener('change', () => showBranch(members.get(branchSelect.value)));
  for (const button of [prev, next]) {
    button.addEventListener('click', () => {
      state.start += Number(button.dataset.generationStep);
      viewport.scrollTop = 0;
      renderChart();
      if (button.disabled) (button === prev ? next : prev).focus();
    });
  }
  for (const button of memberViewButtons) {
    button.addEventListener('click', () => {
      if (state.memberView === button.dataset.memberView) return;
      state.memberView = button.dataset.memberView;
      renderMemories();
    });
  }

  view.hidden = false;
  renderChart({ follow: true });
  renderMember();
  new ResizeObserver(updateBioPreview).observe(find('.family-summary'));
  find('[data-family-fallback]').hidden = true;
  let lastWidth = viewport.clientWidth;
  new ResizeObserver(() => {
    const width = viewport.clientWidth;
    if (width === lastWidth) return;
    lastWidth = width;
    renderChart();
  }).observe(viewport);
}
