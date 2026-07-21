// ===========================================================
// 藥記得 — 純 JavaScript 版（不需要編譯、不需要安裝任何東西）
// 所有資料存在瀏覽器的 localStorage，跟「小花日記」做法一樣。
// ===========================================================

const STORAGE_KEY = "yaojide-data-v1";
const COLORS = ["#2E6B5A", "#F49A2E", "#4A7FC9", "#C15B6F", "#7D5BA6", "#5C9880", "#D97757", "#3D7C64"];

// ---------- state ----------
let state = loadState();
let currentView = "home";
let homeFilterMember = "all";
let historyRange = "today";
let calCursor = new Date();
let toastTimer = null;
let reminderTimers = [];

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        members: parsed.members || [],
        medications: parsed.medications || [],
        logs: parsed.logs || [],
      };
    }
  } catch (e) {
    console.warn("讀取資料失敗，將以空白資料開始", e);
  }
  return { members: [], medications: [], logs: [] };
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn("儲存資料失敗", e);
  }
}

function persist() {
  saveState();
  scheduleReminders();
}

// ---------- helpers ----------
function uid() {
  if (window.crypto && crypto.randomUUID) {
    try { return crypto.randomUUID(); } catch (e) { /* fall through */ }
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function memberById(id) { return state.members.find((m) => m.id === id); }
function medById(id) { return state.medications.find((m) => m.id === id); }

function logsForMed(medId) {
  return state.logs
    .filter((l) => l.medicationId === medId)
    .sort((a, b) => new Date(b.takenAt) - new Date(a.takenAt));
}

function computeNextSuggested(med, lastLog) {
  if (!lastLog || !med.intervalHours) return null;
  return new Date(new Date(lastLog.takenAt).getTime() + med.intervalHours * 3600000);
}

function formatClock(date) {
  return date.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatRelative(date) {
  const diffMin = Math.round((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return "剛剛";
  if (diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小時前`;
  return `${Math.round(diffHr / 24)} 天前`;
}

function formatFutureRelative(date) {
  const diffMs = date.getTime() - Date.now();
  if (diffMs <= 0) return "已到建議時間";
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 60) return `${diffMin} 分鐘後`;
  const h = Math.floor(diffMin / 60), m = diffMin % 60;
  return m > 0 ? `${h} 小時 ${m} 分後` : `${h} 小時後`;
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function startOfDay(d) { const x = new Date(d); x.setHours(0,0,0,0); return x; }
function startOfWeek(d) { const x = startOfDay(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; }
function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }

// ---------- toast ----------
function showToast(html) {
  const el = document.getElementById("toast");
  el.innerHTML = html;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 5000);
}
function hideToast() { document.getElementById("toast").classList.add("hidden"); }

// ---------- sheet ----------
function openSheet(title, bodyHtml, onOpen) {
  document.getElementById("sheetTitle").textContent = title;
  document.getElementById("sheetBody").innerHTML = bodyHtml;
  document.getElementById("sheetOverlay").classList.remove("hidden");
  if (onOpen) onOpen();
}
function closeSheet() {
  document.getElementById("sheetOverlay").classList.add("hidden");
  document.getElementById("sheetBody").innerHTML = "";
}

// ---------- navigation ----------
function setView(view) {
  currentView = view;
  document.querySelectorAll(".navbtn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  render();
}

function render() {
  const el = document.getElementById("view");
  if (currentView === "home") el.innerHTML = renderHome();
  else if (currentView === "history") el.innerHTML = renderHistory();
  else if (currentView === "calendar") el.innerHTML = renderCalendar();
  else if (currentView === "members") el.innerHTML = renderMembers();
}

// ===========================================================
// 首頁
// ===========================================================
function renderHome() {
  if (state.medications.length === 0) {
    return `
      <div class="empty">
        <div class="icon">💊</div>
        <div class="title">${state.members.length ? "還沒有任何藥品" : "還沒有家庭成員"}</div>
        <p>${state.members.length ? "到「成員」頁面，替家人新增第一個藥品吧。" : "到「成員」頁面新增家人，就能開始記錄吃藥了。"}</p>
        <button class="btn-primary" data-action="go-members">前往成員頁面</button>
      </div>`;
  }

  let chips = `<div class="chips">
    <button class="chip ${homeFilterMember === "all" ? "active" : ""}" data-action="filter-member" data-id="all">全部</button>`;
  state.members.forEach((m) => {
    chips += `<button class="chip ${homeFilterMember === m.id ? "active" : ""}" data-action="filter-member" data-id="${m.id}">${escapeHtml(m.name)}</button>`;
  });
  chips += `</div>`;

  const statuses = state.medications
    .filter((med) => homeFilterMember === "all" || med.memberId === homeFilterMember)
    .map((med) => {
      const member = memberById(med.memberId);
      if (!member) return null;
      const logs = logsForMed(med.id);
      const lastLog = logs[0] || null;
      const nextAt = computeNextSuggested(med, lastLog);
      const isDue = nextAt ? nextAt.getTime() <= Date.now() : false;
      return { med, member, lastLog, nextAt, isDue };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
      const an = a.nextAt ? a.nextAt.getTime() : Infinity;
      const bn = b.nextAt ? b.nextAt.getTime() : Infinity;
      return an - bn;
    });

  if (statuses.length === 0) {
    return chips + `<p class="empty" style="margin-top:40px">這位成員目前沒有藥品</p>`;
  }

  const cards = statuses.map(({ med, member, lastLog, nextAt, isDue }) => `
    <div class="card ${isDue ? "due" : ""}">
      <div class="card-top">
        <div class="avatar" style="background:${member.color}">${escapeHtml(member.name.slice(0,1))}</div>
        <div class="card-title">
          <div><span class="name">${escapeHtml(med.name)}</span>${med.dosage ? `<span class="dosage">${escapeHtml(med.dosage)}</span>` : ""}</div>
          <div class="member">${escapeHtml(member.name)}</div>
        </div>
        ${isDue ? `<span class="badge-due">該吃了</span>` : ""}
      </div>
      <div class="card-stats">
        <div>
          <div class="label">上次服藥</div>
          <div class="value">${lastLog ? formatClock(new Date(lastLog.takenAt)) : "尚未紀錄"}</div>
          ${lastLog ? `<div class="sub">${formatRelative(new Date(lastLog.takenAt))}</div>` : ""}
        </div>
        <div>
          <div class="label">建議下次</div>
          <div class="value ${isDue ? "due" : ""}">${nextAt ? formatClock(nextAt) : "—"}</div>
          ${nextAt ? `<div class="sub ${isDue ? "due" : ""}">${formatFutureRelative(nextAt)}</div>` : ""}
        </div>
      </div>
      <button class="btn-log" data-action="log-dose" data-med="${med.id}" data-member="${member.id}">✓ 我吃了</button>
    </div>
  `).join("");

  return chips + cards;
}

function logDose(medId, memberId) {
  const med = medById(medId);
  state.logs.unshift({ id: uid(), medicationId: medId, memberId, takenAt: new Date().toISOString() });
  persist();
  render();
  showToast(`已記錄「${escapeHtml(med ? med.name : "")}」 <button data-action="undo-log">復原</button>`);
}

function undoLastLog() {
  if (state.logs.length === 0) return;
  state.logs.shift();
  persist();
  render();
  hideToast();
}

// ===========================================================
// 歷史紀錄
// ===========================================================
function renderHistory() {
  const now = new Date();
  const since = historyRange === "today" ? startOfDay(now) : historyRange === "week" ? startOfWeek(now) : startOfMonth(now);

  const tabs = `<div class="tabs">
    ${["today","week","month"].map((r) => `<button class="tab ${historyRange === r ? "active" : ""}" data-action="history-range" data-range="${r}">${r === "today" ? "今天" : r === "week" ? "本週" : "本月"}</button>`).join("")}
  </div>`;

  const groups = state.medications.map((med) => {
    const logs = logsForMed(med.id).filter((l) => new Date(l.takenAt) >= since);
    return { med, logs };
  }).filter((g) => g.logs.length > 0)
    .sort((a, b) => new Date(b.logs[0].takenAt) - new Date(a.logs[0].takenAt));

  if (groups.length === 0) {
    return tabs + `<p class="empty" style="margin-top:40px">這段期間還沒有服藥紀錄</p>`;
  }

  const cards = groups.map(({ med, logs }) => {
    const member = memberById(med.memberId);
    const rows = logs.map((log) => `
      <li style="display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid var(--forest-50);font-size:14px;">
        <span style="color:#4A5F57">${new Date(log.takenAt).toLocaleDateString("zh-TW", { month: "numeric", day: "numeric", weekday: "short" })}</span>
        <span style="font-weight:700">${formatClock(new Date(log.takenAt))}</span>
      </li>`).join("");
    return `
      <div class="card">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
          ${member ? `<div class="avatar sm" style="background:${member.color}">${escapeHtml(member.name.slice(0,1))}</div>` : ""}
          <span style="font-weight:800;">${escapeHtml(med.name)}</span>
          <span style="margin-left:auto;font-size:12px;color:#9FB3AB;font-weight:700;">共 ${logs.length} 次</span>
        </div>
        <ul style="list-style:none;margin:0;padding:0;">${rows}</ul>
      </div>`;
  }).join("");

  return tabs + cards;
}

// ===========================================================
// 月曆
// ===========================================================
function renderCalendar() {
  const year = calCursor.getFullYear();
  const month = calCursor.getMonth();
  const first = new Date(year, month, 1);
  const firstWeekday = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const logsByDay = {};
  state.logs.forEach((log) => {
    const d = new Date(log.takenAt);
    if (d.getFullYear() !== year || d.getMonth() !== month) return;
    (logsByDay[d.getDate()] = logsByDay[d.getDate()] || []).push(log);
  });

  let cells = "";
  for (let i = 0; i < firstWeekday; i++) cells += `<div></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const logs = logsByDay[d] || [];
    const today = isSameDay(date, new Date());
    cells += `<button class="cal-cell ${logs.length ? "has-log" : ""} ${today ? "today" : ""}" ${logs.length ? `data-action="show-day" data-date="${date.toISOString()}"` : ""}>
      <span>${d}</span>${logs.length ? `<span class="cal-dot"></span>` : ""}
    </button>`;
  }

  return `
    <div class="cal-header">
      <button class="icon-btn" data-action="cal-prev">‹</button>
      <div class="cal-title">${year} 年 ${month + 1} 月</div>
      <button class="icon-btn" data-action="cal-next">›</button>
    </div>
    <div class="cal-grid-head">${["一","二","三","四","五","六","日"].map((d) => `<div>${d}</div>`).join("")}</div>
    <div class="cal-grid">${cells}</div>
  `;
}

function showDayLogs(dateIso) {
  const date = new Date(dateIso);
  const logs = state.logs
    .filter((l) => isSameDay(new Date(l.takenAt), date))
    .sort((a, b) => new Date(b.takenAt) - new Date(a.takenAt));

  const rows = logs.map((log) => {
    const med = medById(log.medicationId);
    const member = memberById(log.memberId);
    return `
      <div class="cal-log-item">
        ${member ? `<div class="avatar sm" style="background:${member.color}">${escapeHtml(member.name.slice(0,1))}</div>` : ""}
        <div class="info">
          <div class="n">${escapeHtml(med ? med.name : "已刪除的藥品")}</div>
          <div class="m">${member ? escapeHtml(member.name) : ""}</div>
        </div>
        <span class="t">${formatClock(new Date(log.takenAt))}</span>
      </div>`;
  }).join("");

  openSheet(date.toLocaleDateString("zh-TW", { month: "long", day: "numeric" }), rows);
}

// ===========================================================
// 成員
// ===========================================================
function renderMembers() {
  if (state.members.length === 0) {
    return `<button class="btn-primary" data-action="add-member" style="margin-bottom:16px;">+ 新增成員</button>
      <p class="empty">還沒有成員，先新增一位吧</p>`;
  }

  const cards = state.members.map((member) => {
    const meds = state.medications.filter((m) => m.memberId === member.id);
    const medRows = meds.map((med) => `
      <div class="med-item">
        <div class="info" data-action="edit-med" data-id="${med.id}" style="cursor:pointer;">
          <div class="n">${escapeHtml(med.name)}</div>
          <div class="d">${med.dosage ? escapeHtml(med.dosage) : "—"}${med.intervalHours ? ` · 每 ${med.intervalHours} 小時` : ""}</div>
        </div>
        <button class="btn-pill-small" data-action="archive-med" data-id="${med.id}" data-name="${escapeHtml(med.name)}">封存</button>
      </div>`).join("");

    return `
      <div class="card">
        <div class="member-row">
          <div class="avatar" style="background:${member.color}">${escapeHtml(member.name.slice(0,1))}</div>
          <div class="name">${escapeHtml(member.name)}</div>
          <button class="icon-btn" data-action="edit-member" data-id="${member.id}">✏️</button>
          <button class="icon-btn" data-action="delete-member" data-id="${member.id}" data-name="${escapeHtml(member.name)}">🗑️</button>
        </div>
        ${medRows}
        <button class="add-med-btn" data-action="add-med" data-member="${member.id}">＋ 新增藥品</button>
      </div>`;
  }).join("");

  return `<button class="btn-primary" data-action="add-member" style="margin-bottom:16px;">+ 新增成員</button>` + cards;
}

function memberFormHtml(member) {
  const name = member ? escapeHtml(member.name) : "";
  const color = member ? member.color : COLORS[0];
  return `
    <div class="field">
      <label>姓名</label>
      <input type="text" id="memberName" value="${name}" placeholder="例如：媽媽" />
    </div>
    <div class="field">
      <label>代表色</label>
      <div class="color-row" id="colorRow">
        ${COLORS.map((c) => `<button type="button" class="color-dot ${c === color ? "selected" : ""}" data-color="${c}" style="background:${c}"></button>`).join("")}
      </div>
    </div>
    <button class="btn-primary" id="memberSaveBtn">儲存</button>
  `;
}

function openMemberForm(member) {
  openSheet(member ? "編輯成員" : "新增成員", memberFormHtml(member), () => {
    let selectedColor = member ? member.color : COLORS[0];
    document.querySelectorAll("#colorRow .color-dot").forEach((dot) => {
      dot.addEventListener("click", () => {
        selectedColor = dot.dataset.color;
        document.querySelectorAll("#colorRow .color-dot").forEach((d) => d.classList.remove("selected"));
        dot.classList.add("selected");
      });
    });
    document.getElementById("memberSaveBtn").addEventListener("click", () => {
      const name = document.getElementById("memberName").value.trim();
      if (!name) return;
      if (member) {
        member.name = name;
        member.color = selectedColor;
      } else {
        state.members.push({ id: uid(), name, color: selectedColor, createdAt: new Date().toISOString() });
      }
      persist();
      closeSheet();
      render();
    });
  });
}

function deleteMember(id, name) {
  if (!confirm(`確定要刪除「${name}」嗎？相關藥品與紀錄也會一併刪除。`)) return;
  state.members = state.members.filter((m) => m.id !== id);
  const medIds = state.medications.filter((m) => m.memberId === id).map((m) => m.id);
  state.medications = state.medications.filter((m) => m.memberId !== id);
  state.logs = state.logs.filter((l) => !medIds.includes(l.medicationId));
  persist();
  render();
}

// ---------- medication form ----------
function medFormHtml(med) {
  return `
    <div class="field">
      <label>藥名 <span style="color:var(--alert)">*</span></label>
      <input type="text" id="medName" value="${med ? escapeHtml(med.name) : ""}" placeholder="例如：普拿疼" />
    </div>
    <div class="field">
      <label>劑量</label>
      <input type="text" id="medDosage" value="${med && med.dosage ? escapeHtml(med.dosage) : ""}" placeholder="例如：1 顆 / 5ml" />
    </div>
    <div class="field">
      <label>用法</label>
      <input type="text" id="medUsage" value="${med && med.usage ? escapeHtml(med.usage) : ""}" placeholder="例如：飯後服用" />
    </div>
    <div class="field">
      <label>建議間隔時間（小時）</label>
      <input type="number" min="0" step="0.5" inputmode="decimal" id="medInterval" value="${med && med.intervalHours != null ? med.intervalHours : ""}" placeholder="例如：4" />
      <div class="hint">只是建議，不會限制紀錄；不到時間仍可按「我吃了」。</div>
    </div>
    <div class="field">
      <label>備註</label>
      <textarea id="medNote" rows="3" placeholder="其他需要記住的事">${med && med.note ? escapeHtml(med.note) : ""}</textarea>
    </div>
    <div class="card" style="box-shadow:none;">
      <div class="toggle-row">
        <span class="toggle-label">開啟提醒</span>
        <input type="checkbox" id="medReminderEnabled" ${med && med.reminderEnabled ? "checked" : ""} />
      </div>
      <div id="reminderTimesWrap" style="margin-top:12px; ${med && med.reminderEnabled ? "" : "display:none;"}">
        <p style="font-size:13px;color:#6E8B80;margin:0 0 8px;">自訂提醒時間</p>
        <div class="time-chips" id="timeChips"></div>
        <div style="display:flex;gap:8px;">
          <input type="time" id="newTimeInput" value="08:00" style="flex:1;" />
          <button type="button" class="btn-secondary" id="addTimeBtn" style="width:auto;padding:0 16px;">加入</button>
        </div>
      </div>
    </div>
    <button class="btn-primary" id="medSaveBtn" style="margin-top:16px;">${med ? "儲存變更" : "新增藥品"}</button>
    ${med ? `<button class="btn-danger" id="medDeleteBtn" style="margin-top:10px;">永久刪除</button>` : ""}
  `;
}

function openMedForm(member, med) {
  let times = med && med.reminderTimes ? [...med.reminderTimes] : [];

  function renderTimeChips() {
    document.getElementById("timeChips").innerHTML = times.map((t) => `
      <span class="time-chip">${t}<button type="button" data-time="${t}">✕</button></span>
    `).join("");
    document.querySelectorAll("#timeChips button").forEach((btn) => {
      btn.addEventListener("click", () => {
        times = times.filter((t) => t !== btn.dataset.time);
        renderTimeChips();
      });
    });
  }

  openSheet(
    (med ? "編輯藥品" : "新增藥品") + " · " + member.name,
    medFormHtml(med),
    () => {
      renderTimeChips();

      document.getElementById("medReminderEnabled").addEventListener("change", (e) => {
        document.getElementById("reminderTimesWrap").style.display = e.target.checked ? "" : "none";
      });

      document.getElementById("addTimeBtn").addEventListener("click", () => {
        const val = document.getElementById("newTimeInput").value;
        if (val && !times.includes(val)) {
          times.push(val);
          times.sort();
          renderTimeChips();
        }
      });

      document.getElementById("medSaveBtn").addEventListener("click", async () => {
        const name = document.getElementById("medName").value.trim();
        if (!name) return;
        const reminderEnabled = document.getElementById("medReminderEnabled").checked;
        if (reminderEnabled) await requestNotificationPermission();
        const payload = {
          name,
          dosage: document.getElementById("medDosage").value.trim() || null,
          usage: document.getElementById("medUsage").value.trim() || null,
          note: document.getElementById("medNote").value.trim() || null,
          intervalHours: document.getElementById("medInterval").value ? Number(document.getElementById("medInterval").value) : null,
          reminderEnabled,
          reminderTimes: times,
        };
        if (med) {
          Object.assign(med, payload);
        } else {
          state.medications.push({ id: uid(), memberId: member.id, archived: false, createdAt: new Date().toISOString(), ...payload });
        }
        persist();
        closeSheet();
        render();
      });

      if (med) {
        document.getElementById("medDeleteBtn").addEventListener("click", () => {
          if (!confirm(`永久刪除「${med.name}」？所有相關服藥紀錄也會一併刪除，此動作無法復原。`)) return;
          state.medications = state.medications.filter((m) => m.id !== med.id);
          state.logs = state.logs.filter((l) => l.medicationId !== med.id);
          persist();
          closeSheet();
          render();
        });
      }
    }
  );
}

function archiveMed(id, name) {
  if (!confirm(`封存「${name}」？封存後首頁不再顯示，歷史紀錄仍會保留。`)) return;
  const med = medById(id);
  if (med) med.archived = true;
  persist();
  render();
}

// ===========================================================
// 設定
// ===========================================================
function openSettings() {
  const perm = ("Notification" in window) ? Notification.permission : "denied";
  const permText = perm === "granted" ? "通知已開啟，App 開著時會準時提醒。"
    : perm === "denied" ? "瀏覽器已封鎖通知權限，請至系統設定手動開啟。"
    : "開啟後，藥品到達建議服藥時間會通知你。";

  openSheet("設定", `
    <div class="card" style="box-shadow:none;">
      <div style="font-weight:800;margin-bottom:4px;">🔔 提醒通知</div>
      <p style="font-size:14px;color:#6E8B80;margin:0 0 10px;">${permText}</p>
      ${perm !== "granted" && perm !== "denied" ? `<button class="btn-primary" id="enableNotifBtn" style="width:auto;padding:10px 20px;">開啟通知</button>` : ""}
    </div>
    <div class="card" style="box-shadow:none;">
      <div style="font-weight:800;margin-bottom:4px;">📱 關於資料</div>
      <p style="font-size:14px;color:#6E8B80;margin:0;">所有資料只存在這支裝置的瀏覽器裡，不會上傳到任何地方，關閉分頁也不會消失。</p>
    </div>
    <button class="btn-danger" id="clearDataBtn">清除所有資料</button>
  `, () => {
    const btn = document.getElementById("enableNotifBtn");
    if (btn) btn.addEventListener("click", async () => {
      await requestNotificationPermission();
      openSettings();
    });
    document.getElementById("clearDataBtn").addEventListener("click", () => {
      if (!confirm("清除所有成員、藥品與服藥紀錄？此動作無法復原。")) return;
      state = { members: [], medications: [], logs: [] };
      persist();
      closeSheet();
      render();
    });
  });
}

// ===========================================================
// 提醒通知（App 開著或裝置背景執行時才會跳出）
// ===========================================================
async function requestNotificationPermission() {
  if (!("Notification" in window)) return "denied";
  if (Notification.permission === "granted") return "granted";
  return Notification.requestPermission();
}

function scheduleReminders() {
  reminderTimers.forEach((t) => clearTimeout(t));
  reminderTimers = [];

  if (!("Notification" in window) || Notification.permission !== "granted") return;

  state.medications.filter((m) => m.reminderEnabled && !m.archived).forEach((med) => {
    const member = memberById(med.memberId);
    const lastLog = logsForMed(med.id)[0] || null;
    const candidates = [];

    const nextInterval = computeNextSuggested(med, lastLog);
    if (nextInterval) candidates.push(nextInterval);

    (med.reminderTimes || []).forEach((t) => {
      const [h, mm] = t.split(":").map(Number);
      if (Number.isNaN(h) || Number.isNaN(mm)) return;
      const next = new Date();
      next.setHours(h, mm, 0, 0);
      if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
      candidates.push(next);
    });

    if (candidates.length === 0) return;
    const soonest = candidates.reduce((a, b) => (a < b ? a : b));
    const delay = soonest.getTime() - Date.now();
    if (delay <= 0 || delay > 12 * 3600000) return;

    const id = setTimeout(() => {
      try {
        new Notification("藥記得", {
          body: `該給${member ? member.name : ""}吃「${med.name}」了`,
          icon: "icons/icon-192.png",
          tag: med.id,
        });
      } catch (e) { /* some mobile browsers restrict this silently */ }
    }, delay);
    reminderTimers.push(id);
  });
}

// ===========================================================
// 事件綁定
// ===========================================================
document.addEventListener("DOMContentLoaded", () => {
  render();
  scheduleReminders();

  document.querySelectorAll(".navbtn").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });

  document.getElementById("settingsBtn").addEventListener("click", openSettings);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  document.getElementById("sheetOverlay").addEventListener("click", (e) => {
    if (e.target.id === "sheetOverlay") closeSheet();
  });

  // event delegation for dynamically rendered buttons
  document.getElementById("view").addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (action === "go-members") setView("members");
    else if (action === "filter-member") { homeFilterMember = el.dataset.id; render(); }
    else if (action === "log-dose") logDose(el.dataset.med, el.dataset.member);
    else if (action === "history-range") { historyRange = el.dataset.range; render(); }
    else if (action === "cal-prev") { calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1); render(); }
    else if (action === "cal-next") { calCursor = new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1); render(); }
    else if (action === "show-day") showDayLogs(el.dataset.date);
    else if (action === "add-member") openMemberForm(null);
    else if (action === "edit-member") openMemberForm(memberById(el.dataset.id));
    else if (action === "delete-member") deleteMember(el.dataset.id, el.dataset.name);
    else if (action === "add-med") openMedForm(memberById(el.dataset.member), null);
    else if (action === "edit-med") openMedForm(memberById(medById(el.dataset.id).memberId), medById(el.dataset.id));
    else if (action === "archive-med") archiveMed(el.dataset.id, el.dataset.name);
  });

  document.getElementById("toast").addEventListener("click", (e) => {
    if (e.target.closest("[data-action='undo-log']")) undoLastLog();
  });
});

// ---------- service worker (offline + installable) ----------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {
      // offline support just won't be available — app still works online
    });
  });
}

// keep due/relative-time labels fresh
setInterval(() => { if (currentView === "home") render(); }, 30000);
