// Shared by the public trend page and local CSV maintenance service.
const datePattern = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const numberFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export const formatNumber = value => numberFormat.format(value);
export const difficultyNames = ['很容易', '较容易', '中等', '较难', '很难'];

export function parseRows(text) {
  const input = text.replace(/^\uFEFF/, '');
  const field = /"((?:[^"]|"")*)"|([^",\r\n]*)/y;
  const comment = /[ \t]*#(?=[ \t\r\n]|$)[^\r\n]*/y;
  const rows = [];
  let row = [];
  let position = 0;
  let line = 1;
  let rowLine = 1;

  while (position <= input.length) {
    comment.lastIndex = position;
    const commentMatch = !row.length && comment.exec(input);
    if (commentMatch) {
      row.push(commentMatch[0].trim());
      position = comment.lastIndex;
    } else {
      field.lastIndex = position;
      const match = field.exec(input);
      position = field.lastIndex;
      row.push((match[1]?.replace(/""/g, '"') ?? match[2]).trim());
      line += match[0].match(/\r\n|[\r\n]/g)?.length ?? 0;
    }
    const delimiter = input[position];

    if (delimiter === ',') {
      position++;
    } else if (delimiter === '\n' || delimiter === '\r' || delimiter === undefined) {
      rows.push({ cells: row, line: rowLine });
      row = [];
      position += delimiter === '\r' && input[position + 1] === '\n' ? 2 : 1;
      rowLine = ++line;
    } else {
      throw new Error(`第 ${rowLine} 行的引号格式有误。`);
    }
  }
  return rows;
}

export function readDate(value, rowNumber) {
  const parts = datePattern.exec(value);
  if (parts) {
    const [, year, month, day] = parts.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return date.toISOString().slice(0, 10);
    }
  }
  throw new Error(`第 ${rowNumber} 行的考试日期无效，请使用 YYYY-MM-DD。`);
}

function readNumber(value, label, rowNumber, integer = false) {
  if (!value || value === '缺考' || value === '—') return null;
  const pattern = integer ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const number = Number(value);
  if (!pattern.test(value) || number > Number.MAX_SAFE_INTEGER / 100) {
    throw new Error(`第 ${rowNumber} 行的${label}无效。`);
  }
  return number;
}

export function parseGradesCsv(text) {
  const [header, ...rows] = parseRows(text)
    .filter(({ cells }) => cells.some(Boolean) && !/^#(?:\s|$)/.test(cells[0]));
  const headers = header?.cells ?? [];
  const required = ['姓名', '年级', '考试日期', '考试名称'];
  const columns = new Map(headers.map((header, index) => [header, index]));
  if (required.some(header => !columns.has(header))) {
    throw new Error('成绩文件须包含姓名、年级、考试日期和考试名称四列。');
  }
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) {
    throw new Error('CSV 有重复列名，请检查表头。');
  }
  const subjects = headers.filter(header => header.endsWith('成绩')).map(header => header.slice(0, -2));
  if (subjects.some(subject => !subject || !columns.has(`${subject}满分`))) {
    throw new Error('每个科目都需要成对的成绩与满分列，例如「数学成绩」和「数学满分」。');
  }
  const rankingHeaders = headers.filter(header => header.length > 2 && header.endsWith('排名'));
  if (!subjects.length && !rankingHeaders.length) {
    throw new Error('请至少提供一门科目成绩或一列排名。');
  }

  const exams = [];
  const examKeys = new Set();
  for (const { cells: row, line: rowNumber } of rows) {
    const cell = header => row[columns.get(header)] ?? '';
    if (row.slice(headers.length).some(Boolean) || required.some(header => !cell(header))) {
      throw new Error(`第 ${rowNumber} 行的列数或必填项有误，请核对表头。`);
    }
    const student = cell('姓名');
    const grade = cell('年级');
    const date = readDate(cell('考试日期'), rowNumber);
    const name = cell('考试名称');
    const key = JSON.stringify([student, grade, date, name]);
    if (examKeys.has(key)) throw new Error(`第 ${rowNumber} 行重复记录了同一场考试。`);
    const rankings = new Map();
    for (const title of rankingHeaders) {
      const participants = `${title.slice(0, -2)}参考人数`;
      const rank = readNumber(cell(title), title, rowNumber, true);
      let count = readNumber(cell(participants), participants, rowNumber, true);
      if (title === '班级排名' && count === null) count = readNumber(cell('参考人数'), '参考人数', rowNumber, true);
      if (rank === 0 || count === 0 || (rank !== null && count !== null && rank > count)) {
        throw new Error(`第 ${rowNumber} 行的${title}或对应参考人数有误。`);
      }
      rankings.set(title, { rank, count });
    }

    const scores = new Map();
    for (const subject of subjects) {
      const score = readNumber(cell(`${subject}成绩`), `${subject}成绩`, rowNumber);
      const max = readNumber(cell(`${subject}满分`), `${subject}满分`, rowNumber);
      const difficultyHeader = subject === '数学' && !columns.has('数学难度') && columns.has('数据难度') ? '数据难度' : `${subject}难度`;
      const difficulty = readNumber(cell(difficultyHeader), `${subject}难度`, rowNumber, true);
      if (difficulty !== null && (difficulty < 1 || difficulty > difficultyNames.length)) {
        throw new Error(`第 ${rowNumber} 行的${subject}难度应填写 1 至 ${difficultyNames.length}。`);
      }
      if (score === null && max === null && difficulty === null) continue;
      if (max === 0 || (score !== null && (max === null || score > max))) {
        throw new Error(`第 ${rowNumber} 行的${subject}成绩超出满分或缺少有效满分。`);
      }
      scores.set(subject, { score, max, difficulty });
    }

    examKeys.add(key);
    exams.push({ student, grade, date, name, rankings, scores });
  }
  return { exams, subjects, rankingHeaders };
}

export function groupExams(exams) {
  const byStudent = new Map();
  const newestFirst = [...exams].sort((first, second) => second.date.localeCompare(first.date));
  for (const exam of newestFirst) {
    if (!byStudent.has(exam.student)) byStudent.set(exam.student, new Map());
    const byGrade = byStudent.get(exam.student);
    if (!byGrade.has(exam.grade)) byGrade.set(exam.grade, []);
    byGrade.get(exam.grade).push(exam);
  }
  for (const grades of byStudent.values()) {
    for (const records of grades.values()) records.reverse();
  }
  return byStudent;
}

function totalResult(exam) {
  const subjects = [...exam.scores.keys()].sort();
  const scores = subjects.map(subject => exam.scores.get(subject));
  if (!scores.length || scores.some(({ score }) => score === null)) return { value: null };
  return {
    value: scores.reduce((sum, { score }) => sum + score, 0),
    max: scores.reduce((sum, { max }) => sum + max, 0),
    segment: JSON.stringify(subjects.map(subject => [subject, exam.scores.get(subject).max]))
  };
}

export function buildSeries(exams, metric, subject) {
  const { kind } = metric;
  const normalized = kind === 'subject'
    && new Set(exams.map(exam => exam.scores.get(subject)?.max).filter(max => max != null)).size > 1;
  const label = kind === 'subject' && subject ? subject : metric.label;
  const points = exams.map(exam => {
    if (kind === 'rank') {
      const { rank, count } = exam.rankings.get(metric.label);
      return { exam, value: rank, count, segment: 'rank' };
    }
    if (kind === 'total') return { exam, ...totalResult(exam) };
    const { score = null, max, difficulty = null } = exam.scores.get(subject) ?? {};
    const value = score === null || !normalized ? score : score / max * 100;
    return { exam, value, score, max, difficulty, segment: 'subject' };
  });
  return { points, label, kind, normalized };
}

export function describeResult(point, series) {
  if (point.value === null) return { value: '—', context: '' };
  if (series.kind === 'rank') {
    return {
      value: `第 ${formatNumber(point.value)} 名`,
      context: point.count === null ? '' : `共 ${formatNumber(point.count)} 人`
    };
  }
  if (series.normalized) {
    return { value: `${formatNumber(point.value)}%`, context: `${formatNumber(point.score)} / ${formatNumber(point.max)} 分` };
  }
  return { value: `${formatNumber(point.value)} 分`, context: `满分 ${formatNumber(point.max)}` };
}

export function describeChange(series, index) {
  const point = series.points[index];
  const previous = series.points[index - 1];
  if (!previous || previous.value === null || point.value === null) return { text: '—', direction: '' };
  if (previous.segment !== point.segment) return { text: '口径变化', direction: '' };
  const difference = Math.round((point.value - previous.value) * 100) / 100;
  if (!difference) return { text: '持平', direction: '' };
  if (series.kind === 'rank') {
    const amount = formatNumber(Math.abs(difference));
    return { text: difference < 0 ? `上升 ${amount} 名` : `下降 ${amount} 名`, direction: difference < 0 ? 'up' : 'down' };
  }
  const unit = series.normalized ? ' 个百分点' : ' 分';
  return {
    text: `${difference > 0 ? '+' : '−'}${formatNumber(Math.abs(difference))}${unit}`,
    direction: difference > 0 ? 'up' : 'down'
  };
}
