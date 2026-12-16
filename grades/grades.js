import { buildSeries, describeChange, describeResult, difficultyNames, formatNumber, groupExams, parseGradesCsv } from './data.js';

const byId = id => document.getElementById(id);
const studentSelect = byId('exam-student');
const gradeSelect = byId('exam-grade');
const subjectSelect = byId('exam-subject');
const subjectField = byId('exam-subject-field');
const plotScroll = byId('exam-plot-scroll');
const plot = byId('exam-plot');
const drawing = byId('exam-drawing');
const pointLayer = byId('exam-points');
const difficultyMarks = [...document.querySelectorAll('.grades-difficulty-scale span')];

let students;
let exams = [];
let gradeBands = [];
let series;
let pointButtons = [];
let metricButtons = [];
let metric;
let selected = 0;

function setOptions(select, choices, preferred) {
  select.replaceChildren(...Array.from(choices, choice => new Option(choice, choice)));
  if ([...select.options].some(option => option.value === preferred)) select.value = preferred;
}

function setMetricOptions(subjects, rankingHeaders) {
  const metrics = rankingHeaders.map(label => ({ kind: 'rank', label }));
  if (subjects.length) metrics.unshift({ kind: 'subject', label: '单科成绩' }, { kind: 'total', label: '总分' });
  metric = metrics[0];
  subjectField.hidden = !subjects.length;
  metricButtons = metrics.map(option => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.metric = option.kind === 'rank' ? option.label : option.kind;
    button.textContent = option.label;
    button.addEventListener('click', () => {
      metric = option;
      renderReport();
    });
    return button;
  });
  byId('exam-metrics').replaceChildren(...metricButtons);
}

function selectStudent() {
  const showAll = gradeSelect.options.length > 0 && gradeSelect.value === '';
  const grades = students.get(studentSelect.value);
  setOptions(gradeSelect, grades.keys());
  if (grades.size > 1) {
    gradeSelect.prepend(new Option('所有年级', ''));
    gradeSelect.value = showAll ? '' : grades.keys().next().value;
  }
  selectGrade();
}

function selectGrade() {
  const grades = students.get(studentSelect.value);
  const showAll = gradeSelect.value === '';
  exams = showAll
    ? [...grades.values()].flat().sort((first, second) => first.date.localeCompare(second.date))
    : grades.get(gradeSelect.value);
  gradeBands = showAll ? groupGradeBands(exams) : [];
  selected = exams.length - 1;
  const subjects = new Set(exams.flatMap(exam => [...exam.scores.keys()]));
  const preferred = subjects.has(subjectSelect.value) ? subjectSelect.value : '数学';
  setOptions(subjectSelect, subjects, preferred);

  const first = exams[0].date;
  const last = exams.at(-1).date;
  byId('exam-period').textContent = first === last ? first : `${first} 至 ${last}`;
  renderReport(true);
}

function groupGradeBands(records) {
  const bands = [];
  for (const [index, exam] of records.entries()) {
    const previous = bands.at(-1);
    if (previous?.grade === exam.grade) previous.end = index + 1;
    else bands.push({ grade: exam.grade, start: index, end: index + 1 });
  }
  return bands;
}

function niceStep(value) {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const fraction = value / magnitude;
  if (fraction < 1.5) return magnitude;
  if (fraction < 3.5) return 2 * magnitude;
  if (fraction < 7.5) return 5 * magnitude;
  return 10 * magnitude;
}

function chartScale() {
  const values = series.points.filter(point => point.value !== null);
  if (series.kind === 'rank') {
    const maximum = values.reduce((max, point) => Math.max(max, point.count ?? point.value), 1);
    const step = Math.max(1, niceStep(maximum / 4));
    const ticks = [1];
    for (let rank = step; rank < maximum; rank += step) {
      if (rank > 1 && maximum - rank >= step / 3) ticks.push(rank);
    }
    if (maximum > 1) ticks.push(maximum);
    return { ticks, upper: 1, lower: Math.max(2, maximum) };
  }

  const maximum = series.normalized ? 100 : values.reduce((max, point) => Math.max(max, point.max), 0);
  const minimum = values.reduce((min, point) => Math.min(min, point.value), maximum);
  const range = Math.max(maximum - minimum, maximum * .3);
  const step = Math.max(.01, niceStep(range / 4));
  const upper = Math.ceil(maximum / step - 1e-9) * step;
  const lower = Math.max(0, Math.floor((minimum - step / 2) / step) * step);
  const ticks = Array.from({ length: Math.round((upper - lower) / step) + 1 }, (_, index) => upper - index * step);
  return { ticks, upper, lower };
}

function addShape(tag, attributes, content) {
  const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
  if (content !== undefined) shape.textContent = content;
  drawing.append(shape);
}

function renderGradeBands(left, right, top, bottom) {
  const positions = [];
  const width = right - left;
  const minimum = Math.min(40, width / gradeBands.length);
  const remaining = width - minimum * gradeBands.length;
  let x = left;
  for (const [index, { grade, start, end }] of gradeBands.entries()) {
    const count = end - start;
    const bandWidth = minimum + remaining * count / exams.length;
    const spacing = bandWidth / count;
    const center = x + bandWidth / 2;
    if (index % 2 === 0) addShape('rect', { x, y: top, width: bandWidth, height: bottom - top, class: 'grade-band' });
    if (index) addShape('line', { x1: x, x2: x, y1: top, y2: bottom, class: 'grade-divider' });
    const labelLength = Math.max(2, Math.floor(bandWidth / 11));
    const label = grade.length > labelLength ? `${grade.slice(0, labelLength - 1)}…` : grade;
    const firstYear = exams[start].date.slice(0, 4);
    const lastYear = exams[end - 1].date.slice(0, 4);
    addShape('text', { x: center, y: bottom + 17, 'text-anchor': 'middle', class: 'grade-label' }, label);
    addShape('text', { x: center, y: bottom + 33, 'text-anchor': 'middle', class: 'axis-text' }, firstYear === lastYear ? firstYear : `${firstYear}–${lastYear.slice(-2)}`);
    for (let offset = 0; offset < count; offset++) positions.push({ x: x + spacing * (offset + .5), spacing });
    x += bandWidth;
  }
  return positions;
}

function renderPlot() {
  const width = plot.clientWidth;
  const height = plot.clientHeight;
  if (!series || plotScroll.hidden || !width || !height) return;
  const { ticks, upper, lower } = chartScale();
  const tickWidth = Math.max(...ticks.map(tick => formatNumber(tick).length)) * 6 + 9;
  const left = Math.max(width < 400 ? 36 : 48, tickWidth);
  const right = width - 28;
  const top = 28;
  const bottom = height - 43;
  const spacing = (right - left) / Math.max(1, exams.length - 1);
  const showAll = gradeBands.length > 0;
  const yAt = value => top + (value - upper) / (lower - upper) * (bottom - top);

  drawing.replaceChildren();
  const positions = showAll ? renderGradeBands(left, right, top, bottom) : [];
  const marks = series.points.map((point, index) => ({
    ...point,
    x: positions[index]?.x ?? (exams.length === 1 ? (left + right) / 2 : left + spacing * index),
    y: point.value === null ? null : yAt(point.value)
  }));

  for (const tick of ticks) {
    const y = yAt(tick);
    addShape('line', { x1: left, x2: right, y1: y, y2: y, class: 'axis-line' });
    addShape('text', { x: left - 7, y: y + 4, 'text-anchor': 'end', class: 'axis-text' }, formatNumber(Math.max(0, tick)));
  }
  const selectedX = marks[selected].x;
  addShape('line', { x1: selectedX, x2: selectedX, y1: top, y2: bottom, class: 'guide-line' });

  let path = [];
  for (const [index, mark] of marks.entries()) {
    const previous = marks[index - 1];
    if (mark.y === null || (previous && previous.segment !== mark.segment)) {
      if (path.length > 1) addShape('polyline', { points: path.join(' '), class: 'trend-line' });
      path = [];
    }
    if (mark.y !== null) path.push(`${mark.x},${mark.y}`);
  }
  if (path.length > 1) addShape('polyline', { points: path.join(' '), class: 'trend-line' });

  const firstPoint = marks.findIndex(mark => mark.y !== null);
  const lastPoint = marks.findLastIndex(mark => mark.y !== null);
  marks.forEach(({ exam, x, y, value }, index) => {
    const point = pointButtons[index];
    if (y === null) {
      point.hidden = true;
    } else {
      point.hidden = false;
      point.style.left = `${x}px`;
      point.style.top = `${y}px`;
      if (showAll) point.style.setProperty('--point-slot', `${positions[index].spacing}px`);
      point.setAttribute('aria-pressed', String(index === selected));
      const isEndpoint = index === firstPoint || index === lastPoint;
      const showValue = showAll ? isEndpoint && Math.abs(x - selectedX) >= 38 : spacing >= 55;
      if (showValue || index === selected) {
        addShape('text', { x, y: y - 13, 'text-anchor': 'middle', class: 'point-value' }, formatNumber(value));
      }
    }
    if (!showAll) {
      const maxChars = spacing < 55 ? 4 : 6;
      const label = exam.name.length > maxChars ? `${exam.name.slice(0, maxChars - 1)}…` : exam.name;
      addShape('text', { x, y: bottom + 17, 'text-anchor': 'middle', class: 'exam-text' }, label);
      addShape('text', { x, y: bottom + 33, 'text-anchor': 'middle', class: 'axis-text' }, exam.date.slice(5).replace('-', '/'));
    }
  });
}

function selectExam(index) {
  selected = index;
  renderDetail();
  renderPlot();
}

function renderDetail() {
  const point = series.points[selected];
  const result = describeResult(point, series);
  const change = describeChange(series, selected);
  byId('exam-name').textContent = gradeBands.length ? `${point.exam.grade} · ${point.exam.name}` : point.exam.name;
  byId('exam-date').textContent = point.exam.date;
  byId('exam-value-label').textContent = series.label;
  byId('exam-value').textContent = result.value;
  byId('exam-value-context').textContent = result.context;
  if (series.kind === 'subject') {
    byId('exam-difficulty').textContent = difficultyNames[point.difficulty - 1] ?? '—';
    byId('exam-difficulty-level').textContent = point.difficulty === null ? '' : `${point.difficulty}/${difficultyNames.length}`;
    difficultyMarks.forEach((mark, index) => mark.toggleAttribute('data-filled', index < point.difficulty));
  }
  const changeElement = byId('exam-change');
  changeElement.textContent = change.text;
  changeElement.dataset.direction = change.direction;
}

function renderReport(showLatest = false) {
  series = buildSeries(exams, metric, subjectSelect.value);
  const { kind } = series;
  const showAll = gradeBands.length > 0;
  if (showAll && kind === 'rank' && series.points[selected].value === null) {
    const latestRank = series.points.findLastIndex(point => point.value !== null);
    if (latestRank >= 0) selected = latestRank;
  }
  const isSubject = kind === 'subject';
  const selectedMetric = kind === 'rank' ? metric.label : kind;
  for (const button of metricButtons) button.setAttribute('aria-pressed', String(button.dataset.metric === selectedMetric));
  subjectField.toggleAttribute('data-inactive', !isSubject || !subjectSelect.options.length);
  byId('exam-detail').dataset.difficulty = String(isSubject);
  byId('exam-difficulty-field').hidden = !isSubject;
  byId('exam-column-difficulty').hidden = !isSubject;
  const title = isSubject && subjectSelect.value ? `${series.label}成绩` : series.label;
  byId('exam-chart-title').textContent = title;
  const maximum = series.points.find(point => point.max != null)?.max;
  const note = {
    subject: series.normalized ? '以得分率比较不同满分' : maximum == null ? '' : `满分 ${formatNumber(maximum)} 分`,
    total: '科目或满分变化时分段显示',
    rank: '第 1 名在上方'
  }[kind];
  const gradeRange = showAll ? `${exams[0].grade}至${exams.at(-1).grade}` : '';
  byId('exam-chart-context').textContent = [gradeRange, note, `${exams.length} 次考试`].filter(Boolean).join(' · ');
  byId('exam-column-grade').hidden = !showAll;
  byId('exam-column-metric').textContent = series.label;
  byId('exam-rows').replaceChildren(...series.points.map((point, index) => {
    const row = document.createElement('tr');
    const result = describeResult(point, series);
    if (showAll) row.insertCell().textContent = point.exam.grade;
    row.insertCell().textContent = point.exam.name;
    const date = document.createElement('time');
    date.dateTime = date.textContent = point.exam.date;
    row.insertCell().append(date);
    row.insertCell().textContent = result.context ? `${result.value}（${result.context}）` : result.value;
    if (isSubject) {
      const level = point.difficulty;
      row.insertCell().textContent = level === null ? '—' : `${level} · ${difficultyNames[level - 1]}`;
    }
    row.insertCell().textContent = describeChange(series, index).text;
    return row;
  }));

  const hasData = series.points.some(point => point.value !== null);
  plotScroll.hidden = !hasData;
  const empty = byId('exam-chart-empty');
  empty.hidden = hasData;
  const scope = showAll ? '所选孩子' : '当前年级';
  empty.textContent = kind === 'rank' ? `${scope}暂无${series.label}记录。` : `${scope}暂无可绘制的成绩记录。`;
  plot.toggleAttribute('data-across-grades', showAll);
  const minWidth = showAll ? gradeBands.length * 40 + 76 : series.points.length > 6 ? series.points.length * 58 + 25 : 0;
  plot.style.minWidth = minWidth ? `${minWidth}px` : '';
  pointButtons = series.points.map((point, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'plot-point';
    const result = describeResult(point, series);
    const difficulty = point.difficulty ? `试卷难度 ${point.difficulty} 档，${difficultyNames[point.difficulty - 1]}` : '';
    const grade = showAll ? point.exam.grade : '';
    button.setAttribute('aria-label', [grade, point.exam.date, point.exam.name, result.value, result.context, difficulty].filter(Boolean).join('，'));
    button.addEventListener('click', () => selectExam(index));
    return button;
  });
  pointLayer.replaceChildren(...pointButtons);
  renderDetail();
  renderPlot();
  if (showLatest) plotScroll.scrollLeft = showAll ? 0 : plotScroll.scrollWidth;
}

function decodeCsv(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

async function loadRecords() {
  const main = byId('grades-main');
  const status = byId('exam-load-status');
  status.hidden = false;
  status.textContent = '正在读取成绩记录…';
  try {
    const response = await fetch(main.dataset.recordsUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error('成绩文件暂时无法读取，请稍后刷新页面。');
    const { exams: records, subjects, rankingHeaders } = parseGradesCsv(decodeCsv(await response.arrayBuffer()));
    if (!records.length) {
      status.textContent = '暂无成绩记录。';
      return;
    }
    students = groupExams(records);
    setOptions(studentSelect, students.keys());
    setMetricOptions(subjects, rankingHeaders);
  } catch (error) {
    status.textContent = error instanceof TypeError ? '成绩文件暂时无法读取，请稍后刷新页面。' : error.message;
    status.classList.add('grades-error');
    return;
  } finally {
    main.removeAttribute('aria-busy');
  }
  status.hidden = true;
  byId('grades-controls').hidden = false;
  byId('exam-report').hidden = false;
  selectStudent();
  new ResizeObserver(renderPlot).observe(plot);
}

studentSelect.addEventListener('change', selectStudent);
gradeSelect.addEventListener('change', selectGrade);
subjectSelect.addEventListener('change', () => renderReport());

// The only persisted setting read here is Fluid's display preference.
try {
  const theme = localStorage.getItem('Fluid_Color_Scheme');
  if (theme === 'light' || theme === 'dark') document.documentElement.style.colorScheme = theme;
} catch {
  // Use the system preference when storage is unavailable.
}

loadRecords();
