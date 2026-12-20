const STORAGE_URL = 'gantt_gas_url';
const STORAGE_TOKEN = 'gantt_gas_token';
const DAY_COUNT = 35; // 1画面に並べる日数（5週間分）

const state = {
  projects: [],
  tasks: [],
  viewStart: addDays(todayYmd(), -3),
  hideDone: false,
  busy: false,
};

// ============================================================
// 初期化
// ============================================================

window.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  bindEvents();

  const url = localStorage.getItem(STORAGE_URL);
  const token = localStorage.getItem(STORAGE_TOKEN);
  if (!url || !token) {
    openSettingsModal();
  } else {
    loadData(true);
  }
});

function bindEvents() {
  document.getElementById('btnAddProject').addEventListener('click', () => openProjectModal(null));
  document.getElementById('btnAddTask').addEventListener('click', () => openTaskModal(null, ''));
  document.getElementById('btnSync').addEventListener('click', () => syncNow());
  document.getElementById('btnSettings').addEventListener('click', () => openSettingsModal());

  document.getElementById('btnPrev').addEventListener('click', () => {
    state.viewStart = addDays(state.viewStart, -14);
    render();
  });
  document.getElementById('btnToday').addEventListener('click', () => {
    state.viewStart = addDays(todayYmd(), -3);
    render();
  });
  document.getElementById('btnNext').addEventListener('click', () => {
    state.viewStart = addDays(state.viewStart, 14);
    render();
  });
  document.getElementById('chkHideDone').addEventListener('change', (e) => {
    state.hideDone = e.target.checked;
    render();
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });

  document.getElementById('btnSaveSettings').addEventListener('click', () => {
    const url = document.getElementById('inpGasUrl').value.trim();
    const token = document.getElementById('inpToken').value.trim();
    if (!url || !token) {
      showToast('URLと合言葉の両方を入力してください');
      return;
    }
    localStorage.setItem(STORAGE_URL, url);
    localStorage.setItem(STORAGE_TOKEN, token);
    closeModal('settingsModal');
    loadData(true);
  });

  document.getElementById('btnSaveProject').addEventListener('click', saveProject);
  document.getElementById('btnDeleteProject').addEventListener('click', deleteProject);

  document.getElementById('btnSaveTask').addEventListener('click', saveTask);
  document.getElementById('btnDeleteTask').addEventListener('click', deleteTask);
}

// ============================================================
// GAS API通信
// ============================================================

async function apiPost(action, payload = {}) {
  const url = localStorage.getItem(STORAGE_URL);
  const token = localStorage.getItem(STORAGE_TOKEN);
  if (!url || !token) {
    openSettingsModal();
    throw new Error('接続設定が未入力です');
  }

  setBusy(true);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token, action, payload }),
    });
    const data = await res.json();
    if (!data.ok) {
      throw new Error(data.error || 'GAS側でエラーが発生しました');
    }
    state.projects = data.projects || [];
    state.tasks = data.tasks || [];
    updateStatusTime();
    render();
    return data;
  } finally {
    setBusy(false);
  }
}

async function loadData(withSync) {
  try {
    await apiPost('getAll', { sync: withSync });
    showToast(withSync ? 'Googleカレンダーと同期しました' : '読み込み完了');
  } catch (err) {
    showToast('エラー: ' + err.message);
  }
}

async function syncNow() {
  try {
    const data = await apiPost('sync');
    const s = data.summary || {};
    showToast(`同期完了（追加:${s.created || 0} / 更新:${(s.pushed || 0) + (s.pulled || 0)} / 取込:${s.imported || 0}）`);
  } catch (err) {
    showToast('同期エラー: ' + err.message);
  }
}

// ============================================================
// CRUD操作
// ============================================================

async function saveProject() {
  const payload = {
    project_id: document.getElementById('inpProjectId').value,
    name: document.getElementById('inpProjectName').value.trim(),
    start_date: document.getElementById('inpProjectStart').value,
    end_date: document.getElementById('inpProjectEnd').value,
    color: document.getElementById('inpProjectColor').value,
    notes: document.getElementById('inpProjectNotes').value,
  };
  if (!payload.name) {
    showToast('プロジェクト名を入力してください');
    return;
  }
  closeModal('projectModal');
  try {
    await apiPost('saveProject', payload);
    showToast('プロジェクトを保存しました');
  } catch (err) {
    showToast('エラー: ' + err.message);
  }
}

async function deleteProject() {
  const id = document.getElementById('inpProjectId').value;
  if (!id) return;
  if (!confirm('このプロジェクトを削除しますか？（子タスクは未分類として残ります）')) return;
  closeModal('projectModal');
  try {
    await apiPost('deleteProject', { project_id: id, deleteTasks: false });
    showToast('プロジェクトを削除しました');
  } catch (err) {
    showToast('エラー: ' + err.message);
  }
}

async function saveTask() {
  const payload = {
    task_id: document.getElementById('inpTaskId').value,
    project_id: document.getElementById('inpTaskProject').value,
    title: document.getElementById('inpTaskTitle').value.trim(),
    do_date: document.getElementById('inpTaskDate').value,
    deadline: document.getElementById('inpTaskDeadline').value,
    status: document.getElementById('inpTaskStatus').value,
    notes: document.getElementById('inpTaskNotes').value,
  };
  if (!payload.title) {
    showToast('タスク名を入力してください');
    return;
  }
  closeModal('taskModal');
  try {
    await apiPost('saveTask', payload);
    showToast(payload.do_date ? 'タスクを保存しカレンダーへ同期しました' : '未定タスクとして保存しました');
  } catch (err) {
    showToast('エラー: ' + err.message);
  }
}

async function toggleTask(taskId) {
  try {
    await apiPost('toggleTask', { task_id: taskId });
    showToast('完了状態をGoogleカレンダーへ反映しました');
  } catch (err) {
    showToast('エラー: ' + err.message);
    render();
  }
}

async function deleteTask() {
  const id = document.getElementById('inpTaskId').value;
  if (!id) return;
  if (!confirm('このタスクを削除しますか？（Googleカレンダーからも削除されます）')) return;
  closeModal('taskModal');
  try {
    await apiPost('deleteTask', { task_id: id });
    showToast('タスクを削除しました');
  } catch (err) {
    showToast('エラー: ' + err.message);
  }
}

// ============================================================
// ガントチャート描画
// ============================================================

function render() {
  const wrap = document.getElementById('ganttWrap');
  const days = [];
  const today = todayYmd();
  for (let i = 0; i < DAY_COUNT; i++) {
    days.push(addDays(state.viewStart, i));
  }
  const dayW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--day-w'), 10) || 36;
  const weekdays = ['日', '月', '火', '水', '木', '金', '土'];

  const grid = document.createElement('div');
  grid.className = 'gantt-grid';

  // ヘッダー行
  const headerRow = document.createElement('div');
  headerRow.className = 'gantt-row header-row';
  headerRow.innerHTML = `<div class="label-col"><span>プロジェクト / タスク</span></div>`;

  const headerTimeline = document.createElement('div');
  headerTimeline.className = 'timeline-col';
  days.forEach((d) => {
    const dt = parseYmd(d);
    const wd = dt.getDay();
    const cell = document.createElement('div');
    cell.className = 'day-cell' + (d === today ? ' today' : '') + (wd === 0 || wd === 6 ? ' weekend' : '');
    const m = dt.getMonth() + 1;
    const day = dt.getDate();
    cell.innerHTML = `<span>${day === 1 || d === days[0] ? m + '/' : ''}${day}</span><span>${weekdays[wd]}</span>`;
    headerTimeline.appendChild(cell);
  });
  headerRow.appendChild(headerTimeline);
  grid.appendChild(headerRow);

  // 親プロジェクトごとに描画
  const projectIds = new Set(state.projects.map((p) => p.project_id));
  state.projects.forEach((proj) => {
    grid.appendChild(buildProjectRow(proj, days, dayW, today));

    const children = state.tasks
      .filter((t) => t.project_id === proj.project_id)
      .filter((t) => !state.hideDone || t.status !== 'done')
      .sort((a, b) => (a.do_date || a.deadline || '9999').localeCompare(b.do_date || b.deadline || '9999'));

    children.forEach((task) => {
      grid.appendChild(buildTaskRow(task, proj.color || '#3b82f6', days, dayW, today));
    });
  });

  // 未分類タスク
  const orphans = state.tasks
    .filter((t) => !t.project_id || !projectIds.has(t.project_id))
    .filter((t) => !state.hideDone || t.status !== 'done')
    .sort((a, b) => (a.do_date || a.deadline || '9999').localeCompare(b.do_date || b.deadline || '9999'));

  if (orphans.length > 0) {
    const sep = document.createElement('div');
    sep.className = 'gantt-row project-row';
    sep.innerHTML = `<div class="label-col"><div class="project-meta"><div class="project-name" style="color:#64748b;">未分類タスク</div></div></div>`;
    sep.appendChild(buildEmptyCells(days, today));
    grid.appendChild(sep);

    orphans.forEach((task) => {
      grid.appendChild(buildTaskRow(task, '#64748b', days, dayW, today));
    });
  }

  wrap.innerHTML = '';
  if (state.projects.length === 0 && state.tasks.length === 0) {
    wrap.innerHTML = '<div class="empty-state">右上の「＋プロジェクト」から最初の予定を作成してください。</div>';
    return;
  }
  wrap.appendChild(grid);
}

function buildProjectRow(proj, days, dayW, today) {
  const row = document.createElement('div');
  row.className = 'gantt-row project-row';

  const label = document.createElement('div');
  label.className = 'label-col';

  const meta = document.createElement('div');
  meta.className = 'project-meta';
  meta.innerHTML = `
    <div class="project-name" style="color:${escapeHtml(proj.color || '#3b82f6')};">● ${escapeHtml(proj.name)}</div>
    <div class="project-sub">${proj.progress || 0}% (${proj.doneCount || 0}/${proj.totalCount || 0})</div>
  `;
  meta.addEventListener('click', () => openProjectModal(proj));

  const addBtn = document.createElement('button');
  addBtn.className = 'btn-sm';
  addBtn.textContent = '＋';
  addBtn.title = 'このプロジェクトに子タスクを追加';
  addBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openTaskModal(null, proj.project_id);
  });

  label.appendChild(meta);
  label.appendChild(addBtn);
  row.appendChild(label);

  const timeline = buildEmptyCells(days, today);

  if (proj.start_date && proj.end_date) {
    const viewEnd = days[days.length - 1];
    if (proj.end_date >= days[0] && proj.start_date <= viewEnd) {
      const clampedStart = proj.start_date < days[0] ? days[0] : proj.start_date;
      const clampedEnd = proj.end_date > viewEnd ? viewEnd : proj.end_date;
      const startIdx = diffDays(days[0], clampedStart);
      const span = diffDays(clampedStart, clampedEnd) + 1;

      const bar = document.createElement('div');
      bar.className = 'project-bar';
      bar.style.left = startIdx * dayW + 2 + 'px';
      bar.style.width = Math.max(span * dayW - 4, 18) + 'px';
      bar.style.background = proj.color || '#3b82f6';
      bar.innerHTML = `
        <div class="project-bar-fill" style="width:${proj.progress || 0}%;"></div>
        <span>${escapeHtml(proj.name)} (${proj.progress || 0}%)</span>
      `;
      bar.addEventListener('click', () => openProjectModal(proj));
      timeline.appendChild(bar);
    }
  }

  row.appendChild(timeline);
  return row;
}

function buildTaskRow(task, color, days, dayW, today) {
  const row = document.createElement('div');
  row.className = 'gantt-row task-row' + (task.status === 'done' ? ' done' : '');

  const label = document.createElement('div');
  label.className = 'label-col task-indent';

  const chk = document.createElement('input');
  chk.type = 'checkbox';
  chk.className = 'task-check';
  chk.checked = task.status === 'done';
  chk.addEventListener('change', () => toggleTask(task.task_id));

  const title = document.createElement('div');
  title.className = 'label-title';
  title.textContent = task.title;
  title.addEventListener('click', () => openTaskModal(task, task.project_id));

  label.appendChild(chk);
  label.appendChild(title);

  if (!task.do_date) {
    const tag = document.createElement('span');
    tag.className = 'unscheduled-tag';
    tag.textContent = '未定';
    label.appendChild(tag);
  }
  row.appendChild(label);

  const timeline = buildEmptyCells(days, today);
  const viewStart = days[0];
  const viewEnd = days[days.length - 1];
  const isDone = task.status === 'done';
  const openEdit = () => openTaskModal(task, task.project_id);

  // 1. 実行日〜期限をつなぐ横線（実行日と期限が別日のとき）
  if (task.do_date && task.deadline && task.do_date !== task.deadline) {
    const isOverdue = task.deadline < task.do_date;
    const spanStart = isOverdue ? task.deadline : task.do_date;
    const spanEnd = isOverdue ? task.do_date : task.deadline;

    if (spanEnd >= viewStart && spanStart <= viewEnd) {
      const leftX =
        spanStart < viewStart
          ? 0
          : diffDays(viewStart, spanStart) * dayW + dayW / 2;
      const rightX =
        spanEnd > viewEnd
          ? days.length * dayW
          : diffDays(viewStart, spanEnd) * dayW + dayW / 2;

      const line = document.createElement('div');
      line.className = 'task-span-line' + (isDone ? ' done' : '');
      line.style.left = leftX + 'px';
      line.style.width = Math.max(0, rightX - leftX) + 'px';
      line.style.background = isOverdue && !isDone ? '#ef4444' : color;
      line.title = `実行日:${task.do_date} → 期限:${task.deadline}`;
      line.addEventListener('click', openEdit);
      timeline.appendChild(line);
    }
  }

  // 2. 実行日の塗りつぶし丸
  if (task.do_date && task.do_date >= viewStart && task.do_date <= viewEnd) {
    const idx = diffDays(viewStart, task.do_date);
    const dot = document.createElement('div');
    dot.className = 'task-dot' + (isDone ? ' done' : '');
    dot.style.left = idx * dayW + Math.floor((dayW - 22) / 2) + 'px';
    dot.style.background = color;
    dot.textContent = isDone ? '✓' : '●';
    dot.title = task.deadline
      ? `実行日:${task.do_date} / 期限:${task.deadline} ${task.title}`
      : `実行日:${task.do_date} ${task.title}`;

    // 実行日と期限が同じ日の場合は外側にリングを重ねる
    if (task.deadline && task.deadline === task.do_date) {
      const ringColor = isDone ? '#94a3b8' : color;
      dot.style.boxShadow = `0 0 0 2px #fff, 0 0 0 4.5px ${ringColor}`;
    }

    dot.addEventListener('click', openEdit);
    timeline.appendChild(dot);
  }

  // 3. 期限の白抜き丸（実行日と別日のとき）
  if (
    task.deadline &&
    task.deadline !== task.do_date &&
    task.deadline >= viewStart &&
    task.deadline <= viewEnd
  ) {
    const idx = diffDays(viewStart, task.deadline);
    const isOverdue = task.do_date && task.deadline < task.do_date;
    const deadlineDot = document.createElement('div');
    deadlineDot.className = 'task-deadline-dot' + (isDone ? ' done' : '');
    deadlineDot.style.left = idx * dayW + Math.floor((dayW - 22) / 2) + 'px';
    deadlineDot.style.borderColor = isOverdue && !isDone ? '#ef4444' : color;
    deadlineDot.title = `期限:${task.deadline} ${task.title}`;
    deadlineDot.addEventListener('click', openEdit);
    timeline.appendChild(deadlineDot);
  }

  row.appendChild(timeline);
  return row;
}

function buildEmptyCells(days, today) {
  const timeline = document.createElement('div');
  timeline.className = 'timeline-col';
  days.forEach((d) => {
    const wd = parseYmd(d).getDay();
    const cell = document.createElement('div');
    cell.className = 'day-cell' + (d === today ? ' today' : '') + (wd === 0 || wd === 6 ? ' weekend' : '');
    timeline.appendChild(cell);
  });
  return timeline;
}

// ============================================================
// モーダル制御・ユーティリティ
// ============================================================

function openSettingsModal() {
  document.getElementById('inpGasUrl').value = localStorage.getItem(STORAGE_URL) || '';
  document.getElementById('inpToken').value = localStorage.getItem(STORAGE_TOKEN) || '';
  document.getElementById('settingsModal').classList.add('open');
}

function openProjectModal(proj) {
  document.getElementById('projectModalTitle').textContent = proj ? 'プロジェクト編集' : 'プロジェクト作成';
  document.getElementById('inpProjectId').value = proj ? proj.project_id : '';
  document.getElementById('inpProjectName').value = proj ? proj.name : '';
  document.getElementById('inpProjectStart').value = proj ? proj.start_date : todayYmd();
  document.getElementById('inpProjectEnd').value = proj ? proj.end_date : addDays(todayYmd(), 14);
  document.getElementById('inpProjectColor').value = proj ? proj.color || '#3b82f6' : '#3b82f6';
  document.getElementById('inpProjectNotes').value = proj ? proj.notes || '' : '';
  document.getElementById('btnDeleteProject').style.display = proj ? 'inline-block' : 'none';
  document.getElementById('projectModal').classList.add('open');
}

function openTaskModal(task, defaultProjectId) {
  const sel = document.getElementById('inpTaskProject');
  sel.innerHTML = '<option value="">（未分類）</option>';
  state.projects.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.project_id;
    opt.textContent = p.name;
    sel.appendChild(opt);
  });

  document.getElementById('taskModalTitle').textContent = task ? 'タスク編集' : 'タスク作成';
  document.getElementById('inpTaskId').value = task ? task.task_id : '';
  sel.value = task ? task.project_id || '' : defaultProjectId || '';
  document.getElementById('inpTaskTitle').value = task ? task.title : '';
  document.getElementById('inpTaskDate').value = task ? task.do_date || '' : todayYmd();
  document.getElementById('inpTaskDeadline').value = task ? task.deadline || '' : '';
  document.getElementById('inpTaskStatus').value = task ? task.status || 'open' : 'open';
  document.getElementById('inpTaskNotes').value = task ? task.notes || '' : '';
  document.getElementById('btnDeleteTask').style.display = task ? 'inline-block' : 'none';
  document.getElementById('taskModal').classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function setBusy(flag) {
  state.busy = flag;
  document.getElementById('loadingBar').classList.toggle('active', flag);
}

function updateStatusTime() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  document.getElementById('statusText').textContent = `最終同期 ${hh}:${mm}`;
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function todayYmd() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(ymd, offset) {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function diffDays(ymdA, ymdB) {
  const a = parseYmd(ymdA);
  const b = parseYmd(ymdB);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
