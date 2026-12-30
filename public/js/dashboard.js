const token = localStorage.getItem('token');
const user = JSON.parse(localStorage.getItem('user') || 'null');
if (!token || !user) window.location.href = '/';

const isPrivileged = ['Admin', 'Manager'].includes(user.role);
const initials = (user.name || 'U').split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);

document.getElementById('sidebarAvatar').textContent = initials;
document.getElementById('topbarAvatar').textContent = initials;
document.getElementById('sidebarName').textContent = user.name;
document.getElementById('topbarName').textContent = user.name;
document.getElementById('sidebarRole').textContent = user.role;
document.getElementById('topbarRole').textContent = user.role;
document.getElementById('welcomeName').textContent = `${user.name} (You)`;

function handleLogout() {
  localStorage.clear();
  window.location.href = '/';
}
document.getElementById('logoutBtn').addEventListener('click', handleLogout);
document.getElementById('topbarLogoutBtn').addEventListener('click', handleLogout);

let allTasks = [];
let allUsers = [];
let selectedIds = new Set();
let activeStatus = 'All';
let activeView = 'list';
let statusChartInstance = null;
let priorityChartInstance = null;

function showToast(msg, type = 'success') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(options.headers || {}) }
  });
  if (res.status === 401) {
    handleLogout();
    return null;
  }
  return res;
}

async function loadInitialData() {
  document.getElementById('viewContainer').innerHTML = '<div class="kpi-card">Loading workspace...</div>';
  const [tasksRes, usersRes] = await Promise.all([apiFetch('/api/tasks'), apiFetch('/api/users')]);
  if (tasksRes && tasksRes.ok) allTasks = await tasksRes.json();
  if (usersRes && usersRes.ok) allUsers = await usersRes.json();

  populateFilterDropdowns();
  updateKPIsAndCounts();
  renderCurrentView();
}

function populateFilterDropdowns() {
  const events = [...new Set(allTasks.map((t) => t.eventName || 'General'))];
  document.getElementById('eventFilter').innerHTML =
    '<option value="All">All Events/Projects</option>' +
    events.map((e) => `<option value="${e}">${e}</option>`).join('');

  document.getElementById('assigneeFilter').innerHTML =
    '<option value="All">All Assignees</option>' +
    allUsers.map((u) => `<option value="${u._id}">${u.name}</option>`).join('');

  const assigneeSelect = document.getElementById('taskAssignee');
  assigneeSelect.innerHTML = allUsers.map((u) => `<option value="${u._id}">${u.name} (${u.role})</option>`).join('');
}

function updateKPIsAndCounts() {
  const total = allTasks.length;
  const approval = allTasks.filter((t) => t.status === 'Awaiting My Approval').length;
  const pending = allTasks.filter((t) => t.status === 'Pending').length;
  const progress = allTasks.filter((t) => t.status === 'In Progress').length;
  const done = allTasks.filter((t) => t.status === 'Done').length;
  const na = allTasks.filter((t) => t.status === 'Not Applicable').length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  document.getElementById('totalPill').textContent = `${total} Deliverables`;
  document.getElementById('kpiTotal').textContent = `${total} Deliverables`;
  document.getElementById('kpiApproval').textContent = `${approval} Need Review`;
  document.getElementById('kpiDone').textContent = `${done} Verified (${pct}%)`;
  document.getElementById('kpiProgress').textContent = `${progress} Active`;
  document.getElementById('kpiPending').textContent = `${pending} Pending`;

  document.getElementById('cntAll').textContent = total;
  document.getElementById('cntApproval').textContent = approval;
  document.getElementById('cntPending').textContent = pending;
  document.getElementById('cntProgress').textContent = progress;
  document.getElementById('cntDone').textContent = done;
  document.getElementById('cntNA').textContent = na;
}

function getFilteredTasks() {
  const query = document.getElementById('searchInput').value.toLowerCase();
  const prio = document.getElementById('priorityFilter').value;
  const ev = document.getElementById('eventFilter').value;
  const assignee = document.getElementById('assigneeFilter').value;
  const sort = document.getElementById('sortSelect').value;

  return allTasks
    .filter((t) => {
      if (activeStatus !== 'All' && t.status !== activeStatus) return false;
      if (prio !== 'All' && (t.priority || 'Medium') !== prio) return false;
      if (ev !== 'All' && (t.eventName || 'General') !== ev) return false;
      if (assignee !== 'All' && t.assignedTo?._id !== assignee) return false;
      if (query && !t.title.toLowerCase().includes(query)) return false;
      return true;
    })
    .sort((a, b) => {
      const da = a.eventDate ? new Date(a.eventDate) : new Date(0);
      const db = b.eventDate ? new Date(b.eventDate) : new Date(0);
      return sort === 'latest' ? db - da : da - db;
    });
}

function getDueBadge(t) {
  if (!t.eventDate || t.status === 'Done') return '';
  const diffHours = (new Date(t.eventDate) - new Date()) / (1000 * 60 * 60);
  if (diffHours < 0) return '<span class="badge badge-overdue">Overdue</span>';
  if (diffHours <= 48) return '<span class="badge badge-soon">Due Soon</span>';
  return '';
}

function renderCurrentView() {
  const tasks = getFilteredTasks();
  if (activeView === 'list') renderListView(tasks);
  else if (activeView === 'kanban') renderKanbanView(tasks);
  else if (activeView === 'calendar') renderCalendarView(tasks);
  else if (activeView === 'analytics') renderAnalyticsView(tasks);
}

function renderListView(tasks) {
  const container = document.getElementById('viewContainer');
  if (!tasks.length) {
    container.innerHTML = `<div class="empty-state"><h3>No deliverables found</h3><p>Try adjusting your filters or create a new task.</p></div>`;
    return;
  }

  const groups = {};
  tasks.forEach((t) => {
    const key = t.eventName || 'General';
    if (!groups[key]) groups[key] = [];
    groups[key].push(t);
  });

  container.innerHTML = Object.entries(groups)
    .map(
      ([eventName, items]) => `
      <div class="event-group">
        <div class="event-header" onclick="this.nextElementSibling.hidden = !this.nextElementSibling.hidden">
          <span>${eventName} (${items.length})</span>
          <span>&#9662;</span>
        </div>
        <div>
          ${items
            .map(
              (t) => `
            <div class="task-row">
              <div class="task-left">
                <input type="checkbox" class="task-chk" data-id="${t._id}" ${selectedIds.has(t._id) ? 'checked' : ''} />
                <span class="task-title-link" onclick="openDetailDrawer('${t._id}')">${t.title}</span>
                ${getDueBadge(t)}
              </div>
              <div class="task-right">
                <span class="badge prio-${t.priority || 'Medium'}">${t.priority || 'Medium'}</span>
                <span class="kpi-title">${t.assignedTo?.name || 'Unassigned'}</span>
                <span class="kpi-title">${t.eventDate ? new Date(t.eventDate).toLocaleDateString() : 'No date'}</span>
                <select class="status-select" onchange="updateTaskStatus('${t._id}', this.value)">
                  ${['Awaiting My Approval', 'Pending', 'In Progress', 'Done', 'Not Applicable']
                    .map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s}</option>`)
                    .join('')}
                </select>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </div>`
    )
    .join('');

  document.querySelectorAll('.task-chk').forEach((chk) => {
    chk.addEventListener('change', (e) => {
      if (e.target.checked) selectedIds.add(e.target.dataset.id);
      else selectedIds.delete(e.target.dataset.id);
      updateBulkBar();
    });
  });
}

function updateBulkBar() {
  const bar = document.getElementById('bulkBar');
  bar.hidden = selectedIds.size === 0;
  document.getElementById('bulkCount').textContent = `${selectedIds.size} selected`;
}

function renderKanbanView(tasks) {
  const cols = ['Pending', 'In Progress', 'Awaiting My Approval', 'Done'];
  const container = document.getElementById('viewContainer');
  container.innerHTML = `<div class="kanban-board">
    ${cols
      .map((col) => {
        const colTasks = tasks.filter((t) => t.status === col);
        return `
        <div class="kanban-col" data-status="${col}" ondragover="event.preventDefault(); this.classList.add('drag-over')" ondragleave="this.classList.remove('drag-over')" ondrop="handleDrop(event, '${col}', this)">
          <div class="kanban-col-header"><span>${col}</span><span>${colTasks.length}</span></div>
          ${colTasks
            .map(
              (t) => `
            <div class="kanban-card" draggable="true" ondragstart="event.dataTransfer.setData('text/plain', '${t._id}')" onclick="openDetailDrawer('${t._id}')">
              <div style="font-weight:600; margin-bottom:6px;">${t.title}</div>
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="badge prio-${t.priority || 'Medium'}">${t.priority || 'Medium'}</span>
                <span class="kpi-title">${t.assignedTo?.name || ''}</span>
              </div>
            </div>`
            )
            .join('')}
        </div>`;
      })
      .join('')}
  </div>`;
}

window.handleDrop = async (e, newStatus, colEl) => {
  e.preventDefault();
  colEl.classList.remove('drag-over');
  const taskId = e.dataTransfer.getData('text/plain');
  if (taskId) await updateTaskStatus(taskId, newStatus);
};

function renderCalendarView(tasks) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let html = `<div class="calendar-grid">${days.map((d) => `<div class="cal-day-header">${d}</div>`).join('')}`;
  for (let d = 1; d <= daysInMonth; d++) {
    const dayTasks = tasks.filter((t) => {
      if (!t.eventDate) return false;
      const dt = new Date(t.eventDate);
      return dt.getFullYear() === year && dt.getMonth() === month && dt.getDate() === d;
    });
    html += `<div class="cal-cell"><strong>${d}</strong>${dayTasks
      .map((t) => `<div class="cal-event prio-${t.priority || 'Medium'}" onclick="openDetailDrawer('${t._id}')">${t.title}</div>`)
      .join('')}</div>`;
  }
  html += '</div>';
  document.getElementById('viewContainer').innerHTML = html;
}

function renderAnalyticsView(tasks) {
  document.getElementById('viewContainer').innerHTML = `
    <div class="analytics-grid">
      <div class="chart-card"><h3>Tasks by Status</h3><canvas id="statusChart"></canvas></div>
      <div class="chart-card"><h3>Tasks by Priority</h3><canvas id="priorityChart"></canvas></div>
    </div>`;

  const statuses = ['Pending', 'In Progress', 'Awaiting My Approval', 'Done', 'Not Applicable'];
  const statusCounts = statuses.map((s) => tasks.filter((t) => t.status === s).length);
  if (statusChartInstance) statusChartInstance.destroy();
  statusChartInstance = new Chart(document.getElementById('statusChart'), {
    type: 'doughnut',
    data: { labels: statuses, datasets: [{ data: statusCounts, backgroundColor: ['#94a3b8', '#005696', '#f59e0b', '#10b981', '#cbd5e1'] }] }
  });

  const prios = ['Low', 'Medium', 'High', 'Urgent'];
  const prioCounts = prios.map((p) => tasks.filter((t) => (t.priority || 'Medium') === p).length);
  if (priorityChartInstance) priorityChartInstance.destroy();
  priorityChartInstance = new Chart(document.getElementById('priorityChart'), {
    type: 'bar',
    data: { labels: prios, datasets: [{ label: 'Tasks', data: prioCounts, backgroundColor: ['#64748b', '#0ea5e9', '#f97316', '#dc2626'] }] }
  });
}

window.updateTaskStatus = async (id, status) => {
  const res = await apiFetch(`/api/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  if (res && res.ok) {
    showToast(`Status updated to ${status}`);
    await loadInitialData();
  } else showToast('Failed to update status', 'error');
};

window.openDetailDrawer = (id) => {
  const t = allTasks.find((x) => x._id === id);
  if (!t) return;
  const subs = t.subtasks || [];
  const doneSubs = subs.filter((s) => s.completed).length;
  const pct = subs.length ? Math.round((doneSubs / subs.length) * 100) : 0;

  const detailsHtml = isPrivileged
    ? `
      <div class="form-group"><label>Title</label><input id="detTitle" value="${t.title}" /></div>
      <div class="form-group"><label>Description</label><textarea id="detDesc" rows="3">${t.description || ''}</textarea></div>
      <div class="form-row">
        <div class="form-group"><label>Priority</label>
          <select id="detPrio">${['Low', 'Medium', 'High', 'Urgent'].map((p) => `<option ${t.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Status</label>
          <select id="detStatus">${['Awaiting My Approval', 'Pending', 'In Progress', 'Done', 'Not Applicable'].map((s) => `<option ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        </div>
      </div>
      <button class="btn-primary" onclick="saveTaskDetails('${t._id}')">Save Changes</button>`
    : `
      <div class="form-group"><label>Title</label><p style="font-weight:600;">${t.title}</p></div>
      <div class="form-group"><label>Description</label><p style="color:var(--muted); font-size:0.9rem;">${t.description || 'No description provided.'}</p></div>
      <div class="form-row" style="margin-bottom:10px;">
        <div><label style="font-size:0.8rem; font-weight:600;">Priority:</label> <span class="badge prio-${t.priority || 'Medium'}">${t.priority || 'Medium'}</span></div>
        <div><label style="font-size:0.8rem; font-weight:600;">Status:</label> <span>${t.status}</span></div>
      </div>`;

  const proofsHtml = `
    <hr style="margin:16px 0; border:none; border-top:1px solid var(--border);" />
    <h4>Proof of Work (Document / Link)</h4>
    <div style="margin:8px 0;">
      ${(t.proofs || []).length
        ? (t.proofs || []).map((p) => `<div class="comment-item"><a href="${p.url}" target="_blank" style="color:var(--primary); font-weight:600;">${p.label}</a> <span class="kpi-title">&bull; by ${p.uploadedBy}</span></div>`).join('')
        : '<p class="kpi-title">No proof submitted yet.</p>'}
    </div>
    <div style="display:flex; gap:8px; margin-top:8px;">
      <input id="proofLabel" placeholder="Document / Link name" style="flex:1; padding:6px; border:1px solid var(--border); border-radius:6px;" />
      <input id="proofUrl" placeholder="https://... (optional if uploading file)" style="flex:1; padding:6px; border:1px solid var(--border); border-radius:6px;" />
      <button class="btn-primary" onclick="addProof('${t._id}')">Submit</button>
    </div>
    <div style="margin-top:8px;">
      <input type="file" id="proofFile" style="font-size:0.82rem;" />
    </div>`;

  document.getElementById('detailContent').innerHTML = `
    ${detailsHtml}
    ${proofsHtml}
    <hr style="margin:16px 0; border:none; border-top:1px solid var(--border);" />
    <h4>Subtasks (${doneSubs}/${subs.length})</h4>
    <div class="progress-bar-bg"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
    <div>${subs.map((s) => `<div class="subtask-item"><input type="checkbox" ${s.completed ? 'checked' : ''} onchange="toggleSubtask('${t._id}', '${s._id}', this.checked)" /><span>${s.text}</span></div>`).join('')}</div>
    <div style="display:flex; gap:8px; margin-top:8px;">
      <input id="newSubText" placeholder="Add subtask..." style="flex:1; padding:6px; border:1px solid var(--border); border-radius:6px;" />
      <button class="btn-secondary" onclick="addSubtask('${t._id}')">Add</button>
    </div>
    <hr style="margin:16px 0; border:none; border-top:1px solid var(--border);" />
    <h4>Comments</h4>
    <div style="margin:8px 0;">${(t.comments || []).map((c) => `<div class="comment-item"><strong>${c.author}:</strong> ${c.text}</div>`).join('')}</div>
    <div style="display:flex; gap:8px;">
      <input id="newCommentText" placeholder="Write a comment..." style="flex:1; padding:6px; border:1px solid var(--border); border-radius:6px;" />
      <button class="btn-secondary" onclick="addComment('${t._id}')">Post</button>
    </div>
    <hr style="margin:16px 0; border:none; border-top:1px solid var(--border);" />
    <h4>Activity Log</h4>
    <div>${(t.activityLog || []).slice().reverse().map((a) => `<div class="activity-item">${a.user} &bull; ${a.action}</div>`).join('')}</div>
  `;
  document.getElementById('detailDrawer').hidden = false;
};

window.saveTaskDetails = async (id) => {
  const res = await apiFetch(`/api/tasks/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: document.getElementById('detTitle').value,
      description: document.getElementById('detDesc').value,
      priority: document.getElementById('detPrio').value,
      status: document.getElementById('detStatus').value
    })
  });
  if (res && res.ok) {
    showToast('Task updated');
    document.getElementById('detailDrawer').hidden = true;
    await loadInitialData();
  }
};

window.addSubtask = async (id) => {
  const text = document.getElementById('newSubText').value.trim();
  if (!text) return;
  const res = await apiFetch(`/api/tasks/${id}/subtasks`, { method: 'POST', body: JSON.stringify({ text }) });
  if (res && res.ok) {
    await loadInitialData();
    openDetailDrawer(id);
  }
};

window.toggleSubtask = async (id, subId, completed) => {
  const res = await apiFetch(`/api/tasks/${id}/subtasks/${subId}`, { method: 'PATCH', body: JSON.stringify({ completed }) });
  if (res && res.ok) {
    await loadInitialData();
    openDetailDrawer(id);
  }
};

window.addProof = async (id) => {
  const label = document.getElementById('proofLabel').value.trim();
  const url = document.getElementById('proofUrl').value.trim();
  const fileInput = document.getElementById('proofFile');
  const file = fileInput?.files?.[0];

  if (!url && !file) return showToast('Please enter a link or choose a file', 'error');

  const submitProof = async (finalLabel, finalUrl) => {
    const res = await apiFetch(`/api/tasks/${id}/proofs`, {
      method: 'POST',
      body: JSON.stringify({ label: finalLabel, url: finalUrl })
    });
    if (res && res.ok) {
      showToast('Proof submitted');
      await loadInitialData();
      openDetailDrawer(id);
    } else showToast('Failed to submit proof', 'error');
  };

  if (file) {
    const reader = new FileReader();
    reader.onload = () => submitProof(label || file.name, reader.result);
    reader.readAsDataURL(file);
  } else {
    await submitProof(label || 'Proof Link', url);
  }
};

window.addComment = async (id) => {
  const text = document.getElementById('newCommentText').value.trim();
  if (!text) return;
  const res = await apiFetch(`/api/tasks/${id}/comments`, { method: 'POST', body: JSON.stringify({ text }) });
  if (res && res.ok) {
    showToast('Comment added');
    await loadInitialData();
    openDetailDrawer(id);
  }
};

// Event Listeners
document.getElementById('closeDetailBtn').addEventListener('click', () => (document.getElementById('detailDrawer').hidden = true));

const newTaskDrawer = document.getElementById('newTaskDrawer');
document.getElementById('openNewTaskBtn').addEventListener('click', () => {
  if (!isPrivileged) {
    document.getElementById('newTaskTitle').textContent = 'Self Assign Task';
    document.getElementById('assigneeGroup').hidden = true;
  }
  newTaskDrawer.hidden = false;
});
document.getElementById('closeNewTaskBtn').addEventListener('click', () => (newTaskDrawer.hidden = true));
document.getElementById('cancelNewTaskBtn').addEventListener('click', () => (newTaskDrawer.hidden = true));

document.getElementById('newTaskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    title: document.getElementById('taskTitle').value,
    eventName: document.getElementById('taskEvent').value || 'General',
    priority: document.getElementById('taskPriority').value,
    eventDate: document.getElementById('taskDate').value || undefined,
    description: document.getElementById('taskDesc').value
  };
  if (isPrivileged) payload.assignedTo = document.getElementById('taskAssignee').value;

  const res = await apiFetch('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
  if (res && res.ok) {
    showToast('Task created');
    newTaskDrawer.hidden = true;
    e.target.reset();
    await loadInitialData();
  } else showToast('Failed to create task', 'error');
});

function setActiveStatusFilter(status) {
  activeStatus = status;
  document.querySelectorAll('.kpi-card[data-status]').forEach((card) => {
    card.classList.toggle('active', card.dataset.status === status);
  });
  document.querySelectorAll('.filter-pill[data-status]').forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.status === status);
  });
  renderCurrentView();
}

document.querySelectorAll('.kpi-card[data-status]').forEach((card) => {
  card.addEventListener('click', () => setActiveStatusFilter(card.dataset.status));
});

document.querySelectorAll('.filter-pill[data-status]').forEach((btn) => {
  btn.addEventListener('click', () => setActiveStatusFilter(btn.dataset.status));
});

document.querySelectorAll('.view-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.view-tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    activeView = tab.dataset.view;
    renderCurrentView();
  });
});

['searchInput', 'priorityFilter', 'eventFilter', 'assigneeFilter', 'sortSelect'].forEach((id) => {
  document.getElementById(id).addEventListener('input', renderCurrentView);
  document.getElementById(id).addEventListener('change', renderCurrentView);
});

document.getElementById('exportCsvBtn').addEventListener('click', async () => {
  const res = await apiFetch('/api/tasks/export');
  if (res && res.ok) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cmr-tasks.csv';
    a.click();
    showToast('Exported CSV');
  }
});

document.getElementById('bulkDoneBtn').addEventListener('click', async () => {
  await Promise.all([...selectedIds].map((id) => apiFetch(`/api/tasks/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Done' }) })));
  selectedIds.clear();
  updateBulkBar();
  showToast('Marked selected as Done');
  await loadInitialData();
});

document.getElementById('bulkPrioritySelect').addEventListener('change', async (e) => {
  if (!e.target.value) return;
  await Promise.all([...selectedIds].map((id) => apiFetch(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify({ priority: e.target.value }) })));
  selectedIds.clear();
  e.target.value = '';
  updateBulkBar();
  showToast('Updated priority');
  await loadInitialData();
});

document.getElementById('bulkDeleteBtn').addEventListener('click', async () => {
  await Promise.all([...selectedIds].map((id) => apiFetch(`/api/tasks/${id}`, { method: 'DELETE' })));
  selectedIds.clear();
  updateBulkBar();
  showToast('Deleted selected tasks');
  await loadInitialData();
});

loadInitialData();
