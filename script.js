// ══════════════════════════════════════════════════════════════════════════════
// PRODUCTIVITY TRACKER — app.js
// ══════════════════════════════════════════════════════════════════════════════

// ── CONSTANTS ─────────────────────────────────────────────────────────────────
const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const MONTHS_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const QUOTES = [
  "Focus is the art of knowing what to ignore.",
  "Done is better than perfect.",
  "Small steps every day lead to big results.",
  "The secret of getting ahead is getting started.",
  "Your future is created by what you do today.",
  "Discipline is the bridge between goals and accomplishment.",
  "Success is the sum of small efforts repeated daily.",
  "One task at a time. Deep work changes everything.",
  "Plan your work, then work your plan.",
  "Productivity is never an accident. It's a commitment."
];

// ── STORAGE HELPERS ───────────────────────────────────────────────────────────
function load(key, def) {
  try { return JSON.parse(localStorage.getItem(key)) ?? def; }
  catch { return def; }
}
function save(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

// ── STATE ─────────────────────────────────────────────────────────────────────
// timeSlots: array of { id, start: "HH:MM", end: "HH:MM" }
// Legacy: if old format was string array, convert
function loadSlots() {
  const raw = load('timeSlots_v2', null);
  if (raw) return raw;
  // migrate from old string-based slots
  const old = load('timeSlots', null);
  if (Array.isArray(old) && old.length && typeof old[0] === 'string') {
    const migrated = old.map(s => {
      const [h, m] = s.split(':').map(Number);
      const endH = (h + 1) % 24;
      return { id: s + '_legacy', start: s, end: `${String(endH).padStart(2,'0')}:${String(m).padStart(2,'0')}` };
    });
    save('timeSlots_v2', migrated);
    return migrated;
  }
  // Default: 6AM–11PM, each 1hr
  const defaults = [];
  for (let h = 6; h <= 22; h++) {
    const start = `${String(h).padStart(2,'0')}:00`;
    const end   = `${String(h+1).padStart(2,'0')}:00`;
    defaults.push({ id: `slot_${h}`, start, end });
  }
  save('timeSlots_v2', defaults);
  return defaults;
}

let timeSlots = loadSlots();
let tasks = load('tasks', {});
let weekOffset = 0;
let editTaskCtx = null;
let activeFilter = 'all';
let searchQuery = '';

// ── WEEK UTILITIES ────────────────────────────────────────────────────────────
function getWeekDates(offset = 0) {
  const now = new Date();
  const day = now.getDay();
  const monday = new Date(now);
  monday.setDate(now.getDate() - (day === 0 ? 6 : day - 1) + offset * 7);
  monday.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}
function weekKey(dates) {
  return `${dates[0].toISOString().slice(0, 10)}_${dates[6].toISOString().slice(0, 10)}`;
}
function dateKey(date) { return date.toISOString().slice(0, 10); }
function isToday(date) { return date.toDateString() === new Date().toDateString(); }
function formatDate(date) {
  return `${String(date.getDate()).padStart(2,'0')}/${String(date.getMonth()+1).padStart(2,'0')}`;
}

// ── TIME FORMATTING ───────────────────────────────────────────────────────────
function fmt24(t) { return t; } // already HH:MM
function fmt12(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2,'0')} ${ampm}`;
}
function slotLabel(slot) { return `${fmt12(slot.start)} – ${fmt12(slot.end)}`; }
function slotDuration(slot) {
  const [sh, sm] = slot.start.split(':').map(Number);
  const [eh, em] = slot.end.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  if (mins <= 0) return '';
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return hrs > 0 ? (rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`) : `${rem}m`;
}

// ── CLOCK ─────────────────────────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  document.getElementById('clockDisplay').textContent =
    now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  document.getElementById('dateDisplay').textContent =
    now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}
setInterval(updateClock, 1000);
updateClock();

// ── THEME ─────────────────────────────────────────────────────────────────────
let isDark = load('theme', 'dark') === 'dark';
function applyTheme() {
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  document.getElementById('themeIcon').className = isDark ? 'bi bi-moon-fill' : 'bi bi-sun-fill';
  save('theme', isDark ? 'dark' : 'light');
}
document.getElementById('themeToggle').onclick = () => { isDark = !isDark; applyTheme(); };
applyTheme();

// ── QUOTES ────────────────────────────────────────────────────────────────────
const quoteIdx = Math.floor(Date.now() / 86400000) % QUOTES.length;
document.getElementById('quoteTicker').textContent = `"${QUOTES[quoteIdx]}"`;

// ── TABS ──────────────────────────────────────────────────────────────────────
document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    document.getElementById('tab-' + tab).classList.add('active');
    if (tab === 'weekly') renderWeekly();
    if (tab === 'monthly') renderMonthly();
  });
});

// ── FILTER & SEARCH ───────────────────────────────────────────────────────────
document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeFilter = btn.dataset.filter;
    renderGrid();
  });
});
document.getElementById('searchInput').addEventListener('input', e => {
  searchQuery = e.target.value.toLowerCase().trim();
  renderGrid();
});

// ── TASK DATA ACCESS ──────────────────────────────────────────────────────────
function getTasksForCell(wk, day, slotId) {
  return tasks?.[wk]?.[day]?.[slotId] || [];
}
function setTasksForCell(wk, day, slotId, arr) {
  if (!tasks[wk]) tasks[wk] = {};
  if (!tasks[wk][day]) tasks[wk][day] = {};
  tasks[wk][day][slotId] = arr;
  save('tasks', tasks);
}

// ── RENDER GRID ───────────────────────────────────────────────────────────────
function changeWeek(dir) { weekOffset += dir; renderGrid(); }

function renderGrid() {
  const dates = getWeekDates(weekOffset);
  const wk = weekKey(dates);

  document.getElementById('weekLabel').textContent =
    weekOffset === 0 ? 'This Week' :
    weekOffset === -1 ? 'Last Week' :
    weekOffset === 1 ? 'Next Week' :
    `${formatDate(dates[0])} – ${formatDate(dates[6])}`;

  const grid = document.getElementById('plannerGrid');
  grid.innerHTML = '';

  // Header row
  const emptyHdr = document.createElement('div');
  emptyHdr.className = 'grid-header-cell';
  emptyHdr.innerHTML = '<span style="color:var(--text3);font-size:0.7rem;font-family:\'Space Mono\',monospace">SLOT</span>';
  grid.appendChild(emptyHdr);

  dates.forEach((date, i) => {
    const hdr = document.createElement('div');
    hdr.className = 'grid-header-cell' + (isToday(date) ? ' today-header' : '');
    hdr.innerHTML = `<div class="day-name">${DAYS[i].slice(0, 3)}</div><div class="day-date">${formatDate(date)}</div>`;
    grid.appendChild(hdr);
  });

  // Sort slots by start time
  const sorted = [...timeSlots].sort((a, b) => a.start.localeCompare(b.start));

  sorted.forEach(slot => {
    const dur = slotDuration(slot);

    // Time label cell
    const tc = document.createElement('div');
    tc.className = 'time-cell';
    tc.innerHTML = `
      <span class="time-cell-label">${fmt12(slot.start)}</span>
      <span class="time-cell-range">↓ ${fmt12(slot.end)}${dur ? '<br><span style="color:var(--accent3)">' + dur + '</span>' : ''}</span>
      <div class="time-cell-controls">
        <button class="time-del-btn" title="Delete slot" onclick="deleteTimeSlot('${slot.id}')">
          <i class="bi bi-trash3"></i>
        </button>
      </div>`;
    grid.appendChild(tc);

    // Task cell for each day
    dates.forEach((date, di) => {
      const day = DAYS[di];
      let cellTasks = getTasksForCell(wk, day, slot.id);

      // Filtering
      if (activeFilter === 'completed') cellTasks = cellTasks.filter(t => t.status === 'completed');
      else if (activeFilter === 'pending') cellTasks = cellTasks.filter(t => !t.status);
      else if (activeFilter === 'failed') cellTasks = cellTasks.filter(t => t.status === 'failed');
      if (searchQuery) cellTasks = cellTasks.filter(t => t.name.toLowerCase().includes(searchQuery));

      const cell = document.createElement('div');
      cell.className = 'task-cell' + (isToday(date) ? ' today-col' : '');

      cellTasks.forEach(task => {
        const nameHtml = searchQuery && task.name.toLowerCase().includes(searchQuery)
          ? task.name.replace(new RegExp(`(${searchQuery})`, 'gi'), '<span class="task-highlight">$1</span>')
          : task.name;
        const div = document.createElement('div');
        div.className = 'task-item' + (task.status === 'completed' ? ' completed' : task.status === 'failed' ? ' failed' : '');
        div.innerHTML = `
          <div class="task-name">${nameHtml}</div>
          <div class="task-actions">
            <button class="task-btn done" onclick="setTaskStatus('${wk}','${day}','${slot.id}','${task.id}','completed')">✓</button>
            <button class="task-btn fail" onclick="setTaskStatus('${wk}','${day}','${slot.id}','${task.id}','failed')">✗</button>
            <button class="task-btn edit" onclick="openEditTask('${wk}','${day}','${slot.id}','${task.id}')"><i class="bi bi-pencil"></i></button>
            <button class="task-btn del" onclick="deleteTask('${wk}','${day}','${slot.id}','${task.id}')"><i class="bi bi-trash3"></i></button>
          </div>`;
        cell.appendChild(div);
      });

      const addBtn = document.createElement('button');
      addBtn.className = 'add-task-btn';
      addBtn.innerHTML = '<i class="bi bi-plus"></i>';
      addBtn.onclick = () => openAddTask(wk, day, slot.id);
      cell.appendChild(addBtn);
      grid.appendChild(cell);
    });
  });

  renderEfficiency(dates, wk);
  scheduleNotifications(dates, wk);
}

// ── TASK OPERATIONS ───────────────────────────────────────────────────────────
function setTaskStatus(wk, day, slotId, id, status) {
  const arr = getTasksForCell(wk, day, slotId);
  const t = arr.find(x => x.id === id);
  if (t) t.status = (t.status === status) ? null : status;
  setTasksForCell(wk, day, slotId, arr);
  renderGrid();
}
function deleteTask(wk, day, slotId, id) {
  const arr = getTasksForCell(wk, day, slotId).filter(x => x.id !== id);
  setTasksForCell(wk, day, slotId, arr);
  renderGrid();
}

// ── TASK MODAL ────────────────────────────────────────────────────────────────
function openAddTask(wk, day, slotId) {
  editTaskCtx = { wk, day, slotId, taskId: null };
  document.getElementById('taskModalTitle').textContent = 'Add Task';
  document.getElementById('taskNameInput').value = '';
  populateTaskModalDropdowns(day, slotId);
  document.getElementById('taskModal').classList.add('show');
  setTimeout(() => document.getElementById('taskNameInput').focus(), 100);
}
function openEditTask(wk, day, slotId, id) {
  const t = getTasksForCell(wk, day, slotId).find(x => x.id === id);
  if (!t) return;
  editTaskCtx = { wk, day, slotId, taskId: id };
  document.getElementById('taskModalTitle').textContent = 'Edit Task';
  document.getElementById('taskNameInput').value = t.name;
  populateTaskModalDropdowns(day, slotId);
  document.getElementById('taskModal').classList.add('show');
  setTimeout(() => document.getElementById('taskNameInput').focus(), 100);
}
function populateTaskModalDropdowns(selDay, selSlotId) {
  const daySelect = document.getElementById('taskDayInput');
  const slotSelect = document.getElementById('taskTimeInput');
  daySelect.innerHTML = DAYS.map(d => `<option value="${d}" ${d === selDay ? 'selected' : ''}>${d}</option>`).join('');
  const sorted = [...timeSlots].sort((a, b) => a.start.localeCompare(b.start));
  slotSelect.innerHTML = sorted.map(s =>
    `<option value="${s.id}" ${s.id === selSlotId ? 'selected' : ''}>${slotLabel(s)}${slotDuration(s) ? ' (' + slotDuration(s) + ')' : ''}</option>`
  ).join('');
}
function saveTask() {
  const name = document.getElementById('taskNameInput').value.trim();
  if (!name) { document.getElementById('taskNameInput').focus(); return; }
  const day = document.getElementById('taskDayInput').value;
  const slotId = document.getElementById('taskTimeInput').value;
  const wk = editTaskCtx.wk;
  if (editTaskCtx.taskId) {
    // Remove from old cell
    const oldArr = getTasksForCell(wk, editTaskCtx.day, editTaskCtx.slotId).filter(x => x.id !== editTaskCtx.taskId);
    setTasksForCell(wk, editTaskCtx.day, editTaskCtx.slotId, oldArr);
    // Add to (possibly new) cell
    const newArr = getTasksForCell(wk, day, slotId);
    newArr.push({ id: editTaskCtx.taskId, name, status: null });
    setTasksForCell(wk, day, slotId, newArr);
  } else {
    const arr = getTasksForCell(wk, day, slotId);
    arr.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, status: null });
    setTasksForCell(wk, day, slotId, arr);
  }
  closeTaskModal();
  renderGrid();
}
function closeTaskModal() { document.getElementById('taskModal').classList.remove('show'); }

// ── TIME SLOT MODAL ───────────────────────────────────────────────────────────
// Build 24-hour time options in 30-min increments
function buildTimeOptions(selectedVal = '') {
  let opts = '';
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 30) {
      const val = `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
      opts += `<option value="${val}" ${val === selectedVal ? 'selected' : ''}>${fmt12(val)}</option>`;
    }
  }
  // add :00 of midnight as last option
  opts += `<option value="24:00" ${selectedVal === '24:00' ? 'selected' : ''}>${fmt12('00:00')} (midnight)</option>`;
  return opts;
}

function openAddTimeSlot() {
  renderExistingSlotsList();
  // Reset selects
  document.getElementById('slotStartSelect').innerHTML = buildTimeOptions('07:00');
  document.getElementById('slotEndSelect').innerHTML = buildTimeOptions('09:00');
  updateRangePreview();
  document.getElementById('timeSlotModal').classList.add('show');
}

function updateRangePreview() {
  const start = document.getElementById('slotStartSelect').value;
  const end   = document.getElementById('slotEndSelect').value;
  const preview = document.getElementById('rangePreview');
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end === '24:00' ? [24, 0] : end.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);

  if (mins <= 0) {
    preview.innerHTML = `<span class="range-icon">⚠️</span> End time must be after start time`;
    preview.style.color = 'var(--red)';
  } else {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    const durStr = hrs > 0 ? (rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`) : `${rem}m`;
    preview.innerHTML = `<span class="range-icon">🕐</span> ${fmt12(start)} → ${fmt12(end === '24:00' ? '00:00' : end)} &nbsp; <span class="range-badge">⏱ ${durStr}</span>`;
    preview.style.color = 'var(--accent2)';
  }
}

document.getElementById('slotStartSelect').addEventListener('change', updateRangePreview);
document.getElementById('slotEndSelect').addEventListener('change', updateRangePreview);

function renderExistingSlotsList() {
  const container = document.getElementById('existingSlotsList');
  const sorted = [...timeSlots].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.length === 0) {
    container.innerHTML = '<div style="padding:0.75rem;color:var(--text3);font-size:0.8rem;text-align:center">No slots yet</div>';
    return;
  }
  container.innerHTML = sorted.map(s => `
    <div class="slot-list-item">
      <div>
        <span class="slot-label">${fmt12(s.start)} – ${fmt12(s.end)}</span>
        <span class="slot-range"> &nbsp; ${slotDuration(s)}</span>
      </div>
      <button class="slot-del-inline" onclick="deleteTimeSlot('${s.id}', true)" title="Delete"><i class="bi bi-trash3"></i></button>
    </div>`).join('');
}

function saveTimeSlot() {
  const start = document.getElementById('slotStartSelect').value;
  const end   = document.getElementById('slotEndSelect').value;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end === '24:00' ? [24, 0] : end.split(':').map(Number);
  if ((eh * 60 + em) - (sh * 60 + sm) <= 0) {
    alert('End time must be after start time!');
    return;
  }
  // Check for duplicate
  const exists = timeSlots.some(s => s.start === start && s.end === end);
  if (exists) { alert('This time slot already exists!'); return; }

  const newSlot = { id: `slot_${start}_${end}_${Date.now()}`, start, end };
  timeSlots.push(newSlot);
  save('timeSlots_v2', timeSlots);
  renderExistingSlotsList();
  renderGrid();
}

function deleteTimeSlot(id, fromModal = false) {
  if (!fromModal && !confirm('Delete this time slot? Tasks in it will be lost.')) return;
  timeSlots = timeSlots.filter(s => s.id !== id);
  save('timeSlots_v2', timeSlots);
  // Remove tasks in this slot across all data
  Object.keys(tasks).forEach(wk => {
    Object.keys(tasks[wk] || {}).forEach(day => {
      delete tasks[wk][day][id];
    });
  });
  save('tasks', tasks);
  if (fromModal) renderExistingSlotsList();
  renderGrid();
}

function closeTimeModal() { document.getElementById('timeSlotModal').classList.remove('show'); }

// ── EFFICIENCY CARDS ──────────────────────────────────────────────────────────
function getDayStats(wk, day) {
  const dayTasks = tasks?.[wk]?.[day] || {};
  let total = 0, completed = 0, failed = 0;
  Object.values(dayTasks).forEach(arr => {
    arr.forEach(t => {
      total++;
      if (t.status === 'completed') completed++;
      if (t.status === 'failed') failed++;
    });
  });
  return { total, completed, failed, pending: total - completed - failed,
    eff: total > 0 ? Math.round((completed / total) * 100) : 0 };
}

function renderEfficiency(dates, wk) {
  const grid = document.getElementById('efficiencyGrid');
  grid.innerHTML = '';
  dates.forEach((date, i) => {
    const day = DAYS[i];
    const { total, completed, failed, pending, eff } = getDayStats(wk, day);
    const color = eff >= 80 ? 'var(--green)' : eff >= 50 ? 'var(--orange)' : eff > 0 ? 'var(--red)' : 'var(--border)';
    const circ = 2 * Math.PI * 36;
    const offset = circ - (eff / 100) * circ;
    const card = document.createElement('div');
    card.className = 'efficiency-card';
    card.innerHTML = `
      <div class="day-card-name">${day.slice(0,3)} ${formatDate(date)}</div>
      <div class="circular-progress">
        <svg viewBox="0 0 90 90" width="90" height="90">
          <circle class="bg-circle" cx="45" cy="45" r="36"/>
          <circle class="progress-circle" cx="45" cy="45" r="36"
            stroke="${color}" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
        </svg>
        <div class="percent-text" style="color:${color}">${eff}%</div>
      </div>
      <div class="efficiency-stats">
        <div class="stat-row"><span class="stat-label">Total</span><span class="stat-val">${total}</span></div>
        <div class="stat-row"><span class="stat-label">Done</span><span class="stat-val green">${completed}</span></div>
        <div class="stat-row"><span class="stat-label">Missed</span><span class="stat-val red">${failed}</span></div>
        <div class="stat-row"><span class="stat-label">Pending</span><span class="stat-val orange">${pending}</span></div>
      </div>`;
    grid.appendChild(card);
  });
}

// ── WEEKLY ANALYTICS ─────────────────────────────────────────────────────────
let weeklyLineChart, weeklyBarChart;
function renderWeekly() {
  const dates = getWeekDates(weekOffset);
  const wk = weekKey(dates);
  const labels = dates.map((_, i) => DAYS[i].slice(0, 3));
  const allStats = dates.map((_, i) => getDayStats(wk, DAYS[i]));

  const chartOpts = (maxY) => ({
    responsive: true,
    plugins: { legend: { labels: { color: getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#e8e8f0', font: { family: 'Space Mono' } } } },
    scales: {
      x: { grid: { color: 'rgba(128,128,180,0.08)' }, ticks: { color: '#9999b0' } },
      y: { grid: { color: 'rgba(128,128,180,0.08)' }, ticks: { color: '#9999b0' }, beginAtZero: true, ...(maxY ? { max: maxY } : {}) }
    }
  });

  if (weeklyLineChart) weeklyLineChart.destroy();
  weeklyLineChart = new Chart(document.getElementById('weeklyLineChart'), {
    type: 'line',
    data: {
      labels,
      datasets: [{ label: 'Efficiency %', data: allStats.map(s => s.eff),
        borderColor: '#7c3aed', backgroundColor: 'rgba(124,58,237,0.12)',
        tension: 0.4, fill: true, pointBackgroundColor: '#7c3aed', pointRadius: 5 }]
    },
    options: chartOpts(100)
  });

  if (weeklyBarChart) weeklyBarChart.destroy();
  weeklyBarChart = new Chart(document.getElementById('weeklyBarChart'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Completed', data: allStats.map(s => s.completed), backgroundColor: 'rgba(16,185,129,0.75)', borderRadius: 6 },
        { label: 'Missed',    data: allStats.map(s => s.failed),    backgroundColor: 'rgba(239,68,68,0.75)',  borderRadius: 6 }
      ]
    },
    options: chartOpts()
  });

  const totalTasks = allStats.reduce((s, x) => s + x.total, 0);
  const totalDone  = allStats.reduce((s, x) => s + x.completed, 0);
  const totalFail  = allStats.reduce((s, x) => s + x.failed, 0);
  const weekEff    = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;
  const best  = allStats.reduce((b, x, i) => x.eff > (b?.eff ?? -1) ? { ...x, i } : b, null);
  const worst = allStats.filter(x => x.total > 0).reduce((b, x, i) => x.eff < (b?.eff ?? 101) ? { ...x, i } : b, null);

  document.getElementById('weeklyStatsCards').innerHTML = [
    { icon: '📋', val: totalTasks, label: 'Total Tasks' },
    { icon: '✅', val: totalDone,  label: 'Completed' },
    { icon: '❌', val: totalFail,  label: 'Missed' },
    { icon: '🏆', val: best  ? DAYS[best.i].slice(0,3)  : '—', label: 'Best Day' },
    { icon: '📉', val: worst ? DAYS[worst.i].slice(0,3) : '—', label: 'Worst Day' },
    { icon: '⚡', val: weekEff + '%', label: 'Week Efficiency' },
  ].map(x => `
    <div class="stat-card">
      <div class="stat-card-icon">${x.icon}</div>
      <div class="stat-card-val">${x.val}</div>
      <div class="stat-card-label">${x.label}</div>
    </div>`).join('');
}

// ── MONTHLY ANALYTICS ─────────────────────────────────────────────────────────
let monthlyLineChart, monthlyBarChart;
function initMonthPicker() {
  const ms = document.getElementById('monthSelect');
  const ys = document.getElementById('yearSelect');
  MONTHS_NAMES.forEach((m, i) => ms.appendChild(Object.assign(document.createElement('option'), { value: i, textContent: m })));
  const now = new Date();
  for (let y = now.getFullYear() - 1; y <= now.getFullYear() + 1; y++) {
    ys.appendChild(Object.assign(document.createElement('option'), { value: y, textContent: y }));
  }
  ms.value = now.getMonth();
  ys.value = now.getFullYear();
}

function renderMonthly() {
  const month = parseInt(document.getElementById('monthSelect').value);
  const year  = parseInt(document.getElementById('yearSelect').value);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const labels = [], effArr = [], compArr = [], failArr = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const dow  = date.getDay();
    const dayName = DAYS[dow === 0 ? 6 : dow - 1];
    const mon = new Date(date);
    mon.setDate(date.getDate() - (dow === 0 ? 6 : dow - 1));
    mon.setHours(0, 0, 0, 0);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    const wk = `${mon.toISOString().slice(0,10)}_${sun.toISOString().slice(0,10)}`;
    const st = getDayStats(wk, dayName);
    labels.push(d); effArr.push(st.eff); compArr.push(st.completed); failArr.push(st.failed);
  }

  const chartOpts = (maxY) => ({
    responsive: true,
    plugins: { legend: { labels: { color: '#e8e8f0', font: { family: 'Space Mono' } } } },
    scales: {
      x: { grid: { color: 'rgba(128,128,180,0.08)' }, ticks: { color: '#9999b0', maxTicksLimit: 16 } },
      y: { grid: { color: 'rgba(128,128,180,0.08)' }, ticks: { color: '#9999b0' }, beginAtZero: true, ...(maxY ? { max: maxY } : {}) }
    }
  });

  if (monthlyLineChart) monthlyLineChart.destroy();
  monthlyLineChart = new Chart(document.getElementById('monthlyLineChart'), {
    type: 'line',
    data: { labels, datasets: [{ label: 'Efficiency %', data: effArr,
      borderColor: '#06b6d4', backgroundColor: 'rgba(6,182,212,0.1)',
      tension: 0.4, fill: true, pointBackgroundColor: '#06b6d4', pointRadius: 3 }] },
    options: chartOpts(100)
  });

  if (monthlyBarChart) monthlyBarChart.destroy();
  monthlyBarChart = new Chart(document.getElementById('monthlyBarChart'), {
    type: 'bar',
    data: { labels, datasets: [
      { label: 'Completed', data: compArr, backgroundColor: 'rgba(16,185,129,0.7)', borderRadius: 4 },
      { label: 'Missed',    data: failArr, backgroundColor: 'rgba(239,68,68,0.7)',  borderRadius: 4 }
    ]},
    options: chartOpts()
  });

  const totalTasks = compArr.reduce((s,x)=>s+x,0) + failArr.reduce((s,x)=>s+x,0);
  const totalDone  = compArr.reduce((s,x)=>s+x,0);
  const totalFail  = failArr.reduce((s,x)=>s+x,0);
  const monthEff   = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;
  const bestIdx    = effArr.reduce((bi, v, i) => v > effArr[bi] ? i : bi, 0);
  const worstFilt  = effArr.map((v,i) => ({v,i})).filter(x => compArr[x.i] + failArr[x.i] > 0);
  const worstIdx   = worstFilt.length ? worstFilt.reduce((b,x) => x.v < b.v ? x : b, worstFilt[0]).i : null;

  document.getElementById('monthlyStatsCards').innerHTML = [
    { icon: '📋', val: totalTasks, label: 'Total Tasks' },
    { icon: '✅', val: totalDone,  label: 'Completed' },
    { icon: '❌', val: totalFail,  label: 'Missed' },
    { icon: '🏆', val: `Day ${bestIdx + 1}`, label: 'Best Day' },
    { icon: '📉', val: worstIdx !== null ? `Day ${worstIdx + 1}` : '—', label: 'Worst Day' },
    { icon: '⚡', val: monthEff + '%', label: 'Month Efficiency' },
  ].map(x => `
    <div class="stat-card">
      <div class="stat-card-icon">${x.icon}</div>
      <div class="stat-card-val">${x.val}</div>
      <div class="stat-card-label">${x.label}</div>
    </div>`).join('');
}

// ── EXPORT CSV ────────────────────────────────────────────────────────────────
function exportCSV() {
  const dates = getWeekDates(weekOffset);
  const wk = weekKey(dates);
  let csv = 'Day,Date,Time Slot,Duration,Task,Status\n';
  const sorted = [...timeSlots].sort((a,b)=>a.start.localeCompare(b.start));
  dates.forEach((date, i) => {
    const day = DAYS[i];
    sorted.forEach(slot => {
      getTasksForCell(wk, day, slot.id).forEach(t => {
        csv += `"${day}","${dateKey(date)}","${slotLabel(slot)}","${slotDuration(slot)}","${t.name.replace(/"/g,'""')}","${t.status || 'pending'}"\n`;
      });
    });
  });
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `tasks_${wk}.csv`;
  a.click();
}

// ── EXPORT PDF ────────────────────────────────────────────────────────────────
function exportPDF() {
  const dates = getWeekDates(weekOffset);
  const wk = weekKey(dates);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Productivity Tracker Report', 14, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Week: ${dates[0].toDateString()} – ${dates[6].toDateString()}`, 14, 27);
  let y = 38;
  const sorted = [...timeSlots].sort((a,b)=>a.start.localeCompare(b.start));
  dates.forEach((date, i) => {
    const day = DAYS[i];
    const st = getDayStats(wk, day);
    if (y > 270) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
    doc.text(`${day} (${dateKey(date)})  —  Efficiency: ${st.eff}%`, 14, y); y += 7;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    sorted.forEach(slot => {
      getTasksForCell(wk, day, slot.id).forEach(t => {
        if (y > 280) { doc.addPage(); y = 18; }
        doc.text(`  ${slotLabel(slot)}  |  ${t.name}  [${t.status || 'pending'}]`, 14, y); y += 5;
      });
    });
    y += 4;
  });
  doc.save(`productivity_${wk}.pdf`);
}

// ── NOTIFICATIONS ─────────────────────────────────────────────────────────────
function requestNotifPermission() {
  if (!('Notification' in window)) { alert('Notifications not supported.'); return; }
  Notification.requestPermission().then(p => {
    if (p === 'granted') {
      document.getElementById('notifDot').style.display = 'block';
      new Notification('Productivity Tracker', { body: 'Notifications enabled! Upcoming task reminders are on.' });
    }
  });
}
function scheduleNotifications(dates, wk) {
  if (Notification.permission !== 'granted') return;
  const now = new Date();
  const sorted = [...timeSlots].sort((a,b)=>a.start.localeCompare(b.start));
  dates.forEach((date, i) => {
    const day = DAYS[i];
    sorted.forEach(slot => {
      getTasksForCell(wk, day, slot.id).forEach(t => {
        if (t.status) return;
        const [h, m] = slot.start.split(':').map(Number);
        const taskTime = new Date(date);
        taskTime.setHours(h, m, 0, 0);
        const diff = taskTime - now - 5 * 60 * 1000;
        if (diff > 0 && diff < 86400000) {
          setTimeout(() => new Notification('⏰ Upcoming Task', { body: `${t.name} at ${fmt12(slot.start)}` }), diff);
        }
      });
    });
  });
}

// ── MODAL OUTSIDE CLICK ───────────────────────────────────────────────────────
document.getElementById('taskModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeTaskModal(); });
document.getElementById('timeSlotModal').addEventListener('click', e => { if (e.target === e.currentTarget) closeTimeModal(); });

// ── KEYBOARD SHORTCUTS ────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeTaskModal(); closeTimeModal(); }
  if (e.key === 'Enter' && document.getElementById('taskModal').classList.contains('show')) saveTask();
});

// ── INIT ──────────────────────────────────────────────────────────────────────
initMonthPicker();
renderGrid();