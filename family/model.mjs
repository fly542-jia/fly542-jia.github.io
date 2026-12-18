export function generationName(depth) {
  const digit = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][depth];
  return `第${digit ?? depth + 1}代`;
}

export function parseMembers(records) {
  const members = new Map(records.map(record => [record.id, { ...record, children: [] }]));
  if (members.size !== records.length || records.some(record => !record.id || !record.name)) {
    throw new Error('成员编号重复或缺少姓名、编号');
  }
  const partnerOwners = new Map();
  for (const member of members.values()) {
    if (!member.partner) continue;
    const partner = members.get(member.partner);
    if (!partner || partner === member || partner.parent || partner.partner || partnerOwners.has(partner.id)) {
      throw new Error('配偶关系无效');
    }
    partnerOwners.set(partner.id, member);
  }
  const roots = [];
  for (const member of members.values()) {
    if (partnerOwners.has(member.id)) continue;
    if (member.parent) {
      const parent = members.get(member.parent);
      if (!parent || partnerOwners.has(parent.id)) throw new Error('父母关系无效');
      parent.children.push(member);
    } else {
      roots.push(member);
    }
  }
  if (roots.length !== 1) throw new Error('家谱必须有且只有一个始祖');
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
  if (units.size !== members.size) throw new Error('部分成员没有连接到始祖，请检查父母关系或循环关系');
  return { members, root, units, depthCount };
}
