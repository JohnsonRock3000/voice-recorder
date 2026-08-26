import { Recorder } from "./recorder.js";
import * as storage from "./storage.js";
import { sendLog, transcribeBlob, summarizeText } from "./api.js";
import { requireAuth, bindLogout } from "./auth.js";

function on(element, event, handler) {
  if (element) {
    element.addEventListener(event, handler);
  }
}

function setHidden(element, value) {
  if (element) {
    element.hidden = value;
  }
}

const tabs = Array.from(document.querySelectorAll(".tab-button"));
const filterButtons = Array.from(document.querySelectorAll(".filter-button"));

const panels = {
  record: document.getElementById("tab-record"),
  text: document.getElementById("tab-text"),
  notes: document.getElementById("tab-notes"),
  upload: document.getElementById("tab-upload"),
  stats: document.getElementById("tab-stats")
};

const timerElement = document.getElementById("timer");
const startButton = document.getElementById("startButton");
const pauseResumeButton = document.getElementById("pauseResumeButton");
const stopButton = document.getElementById("stopButton");
const recordStatus = document.getElementById("recordStatus");
const recordingNameInput = document.getElementById("recordingName");
const themeToggle = document.getElementById("themeToggle");
const processingToggle = document.getElementById("processingToggle");
const searchInputs = Array.from(document.querySelectorAll(".search-input"));
const autoTranscribeToggle = document.getElementById("autoTranscribeToggle");
const searchInput = document.getElementById("searchInput");

const dropZone = document.getElementById("dropZone");
const pickFilesButton = document.getElementById("pickFilesButton");
const fileInput = document.getElementById("fileInput");
const uploadQueue = document.getElementById("uploadQueue");

const recordList = document.getElementById("recordList");
const recordEmpty = document.getElementById("recordEmpty");

const textList = document.getElementById("textList");
const textEmpty = document.getElementById("textEmpty");
const textDetailEmpty = document.getElementById("textDetailEmpty");
const textDetail = document.getElementById("textDetail");
const textTitle = document.getElementById("textTitle");
const transcribeButton = document.getElementById("transcribeButton");
const downloadButton = document.getElementById("downloadButton");
const textEditButton = document.getElementById("textEditButton");
const transcriptionStatus = document.getElementById("transcriptionStatus");
const textOutput = document.getElementById("textOutput");
const textEditor = document.getElementById("textEditor");
const textEditorActions = document.getElementById("textEditorActions");
const textSaveButton = document.getElementById("textSaveButton");
const textCancelEditButton = document.getElementById("textCancelEditButton");

const notesList = document.getElementById("notesList");
const notesEmpty = document.getElementById("notesEmpty");
const notesDetailEmpty = document.getElementById("notesDetailEmpty");
const notesDetail = document.getElementById("notesDetail");
const notesTitle = document.getElementById("notesTitle");
const summaryButton = document.getElementById("summaryButton");
const summaryDetailSelect = document.getElementById("summaryDetail");
const notesEditButton = document.getElementById("notesEditButton");
const summaryStatus = document.getElementById("summaryStatus");
const notesOutput = document.getElementById("notesOutput");
const notesEditor = document.getElementById("notesEditor");
const notesEditorActions = document.getElementById("notesEditorActions");
const notesSaveButton = document.getElementById("notesSaveButton");
const notesCancelEditButton = document.getElementById("notesCancelEditButton");
const notesDownloadButton = document.getElementById("notesDownloadButton");
const playerBar = document.getElementById("playerBar");
const playerTitle = document.getElementById("playerTitle");
const playerBack = document.getElementById("playerBack");
const playerPlayPause = document.getElementById("playerPlayPause");
const playerForward = document.getElementById("playerForward");
const playerSpeed = document.getElementById("playerSpeed");
const playerSeek = document.getElementById("playerSeek");
const playerCurrent = document.getElementById("playerCurrent");
const playerDuration = document.getElementById("playerDuration");
const playerClose = document.getElementById("playerClose");
const textRenameButton = document.getElementById("textRenameButton");
const textDeleteButton = document.getElementById("textDeleteButton");
const notesRenameButton = document.getElementById("notesRenameButton");
const notesDeleteButton = document.getElementById("notesDeleteButton");

const ACCEPTED_EXTENSIONS = [
  "mp3", "wav", "ogg", "oga", "opus", "m4a", "aac", "flac", "webm"
];

const MAX_FILE_SIZE = 250 * 1024 * 1024;

let recordings = [];

let recorder = null;
let timerInterval = null;
let elapsedSeconds = 0;

let selectedTextId = null;
let selectedNotesId = null;
let isTranscribing = false;
let isSummarizing = false;
let processingId = null;

let currentFilter = localStorage.getItem("voice-recorder-filter") || "all";
let searchQuery = "";

let uploadQueueItems = [];
let isProcessingQueue = false;

const textStatusById = new Map();
const notesStatusById = new Map();

let currentAudio = null;
let currentUrl = null;
let currentPlayButton = null;
let currentPlayingId = null;
const sentencePlayButton = { textContent: "", title: "" };

bindLogout();

if (requireAuth()) {
  init();
}
async function init() {
  initTheme();
  bindProcessing();
  bindAutoTranscribeToggle();
  bindTabs();
  bindFilters();
  bindSearch();
  bindRecorder();
  bindHotkeys();
  bindPlayer();
  bindUpload();
  bindTranscribe();
  bindDownload();
  bindTextEdit();
  bindSummary();
  bindNotesEdit();
  bindNotesDownload();
  bindDetailActions();

  setHidden(textEditor, true);
  setHidden(textEditorActions, true);
  setHidden(notesEditor, true);
  setHidden(notesEditorActions, true);

  setControlsState("idle");
  updateTimer();

  await refreshRecordings();
}

function initTheme() {
  if (!themeToggle) {
    return;
  }

  const saved = localStorage.getItem("voice-recorder-theme");

  applyTheme(saved === "light" ? "light" : "dark");

  themeToggle.addEventListener("change", () => {
    applyTheme(themeToggle.checked ? "light" : "dark");
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);

  localStorage.setItem("voice-recorder-theme", theme);

  if (themeToggle) {
    themeToggle.checked = theme === "light";
  }
}

function bindProcessing() {
  if (!processingToggle) {
    return;
  }

  const saved = localStorage.getItem("voice-recorder-processing");

  processingToggle.checked = saved !== "off";

  processingToggle.addEventListener("change", () => {
    localStorage.setItem(
      "voice-recorder-processing",
      processingToggle.checked ? "on" : "off"
    );
  });
}

function bindFilters() {
  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      currentFilter = button.dataset.filter;

      localStorage.setItem("voice-recorder-filter", currentFilter);

      updateFilterButtons();
      renderAll();
    });
  });

  updateFilterButtons();
}

function updateFilterButtons() {
  filterButtons.forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.filter === currentFilter
    );
  });
}

function matchesSearch(item) {
  if (!searchQuery) {
    return true;
  }

  const d = new Date(item.createdAt);
  const dateVariants = [
    formatDateTime(item.createdAt).toLowerCase(),
    d.toLocaleDateString("ru-RU"),
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  ];

  return (
    (item.title || "").toLowerCase().includes(searchQuery) ||
    (item.text || "").toLowerCase().includes(searchQuery) ||
    (item.summary || "").toLowerCase().includes(searchQuery) ||
    dateVariants.some((variant) => variant.includes(searchQuery))
  );
}


function filteredRecordings() {
  return recordings.filter((item) => {
    const source = item.source === "uploaded" ? "uploaded" : "recorded";

    if (currentFilter === "uploaded" && source !== "uploaded") {
      return false;
    }

    if (currentFilter === "recorded" && source !== "recorded") {
      return false;
    }

    return matchesSearch(item);
  });
}

function bindSearch() {
  searchInputs.forEach((input) => {
    input.addEventListener("input", () => {
      searchQuery = input.value.trim().toLowerCase();

      // синхронизируем поля поиска во всех вкладках
      searchInputs.forEach((other) => {
        if (other !== input) {
          other.value = input.value;
        }
      });

      renderAll();
    });
  });
}

function setEmptyState(emptyEl, total, filtered) {
  if (!emptyEl) {
    return;
  }

  if (total === 0) {
    emptyEl.textContent = "Пока нет записей";
    emptyEl.style.display = "block";
  } else if (filtered === 0) {
    emptyEl.textContent = "Нет записей с выбранным фильтром";
    emptyEl.style.display = "block";
  } else {
    emptyEl.style.display = "none";
  }
}

function findRecording(id) {
  return recordings.find((item) => item.id === id);
}

function setTextStatus(id, message) {
  textStatusById.set(id, message);

  if (selectedTextId === id && transcriptionStatus) {
    transcriptionStatus.textContent = message;
  }
}

function setNotesStatus(id, message) {
  notesStatusById.set(id, message);

  if (selectedNotesId === id && summaryStatus) {
    summaryStatus.textContent = message;
  }
}

function showNotification(message) {
  let container = document.getElementById("notifications");

  if (!container) {
    container = document.createElement("div");
    container.id = "notifications";
    container.className = "notifications";
    document.body.appendChild(container);
  }

  const notification = document.createElement("div");
  notification.className = "notification";
  notification.textContent = message;

  container.appendChild(notification);

  setTimeout(() => {
    notification.classList.add("show");
  }, 10);

  setTimeout(() => {
    notification.classList.remove("show");

    setTimeout(() => {
      notification.remove();
    }, 300);
  }, 3000);
}

function bindTabs() {
  tabs.forEach((tabButton) => {
    tabButton.addEventListener("click", () => {
      activateTab(tabButton.dataset.tab);
    });
  });
}

function activateTab(tabName) {
  tabs.forEach((tabButton) => {
    tabButton.classList.toggle(
      "active",
      tabButton.dataset.tab === tabName
    );
  });

  Object.entries(panels).forEach(([key, panel]) => {
    if (panel) {
      panel.classList.toggle("active", key === tabName);
    }
  });
}

async function refreshRecordings() {
  try {
    recordings = await storage.loadRecordings();
    renderAll();
  } catch (error) {
    console.error(error);
    setRecordStatus("Не удалось загрузить записи");
    await sendLog("error", "load_recordings_error", {
      error: String(error)
    });
  }
}

function formatTotalDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);

  if (h > 0) {
    return `${h} ч ${m} мин`;
  }

  return `${m} мин`;
}

function renderStats() {
  const grid = document.getElementById("statsGrid");
  const chart = document.getElementById("statsChart");

  if (!grid || !chart) {
    return;
  }

  const total = recordings.length;
  const uploaded = recordings.filter((r) => r.source === "uploaded").length;
  const recorded = total - uploaded;
  const totalDuration = recordings.reduce((s, r) => s + (r.duration || 0), 0);
  const transcribed = recordings.filter((r) => r.text).length;
  const summarized = recordings.filter((r) => r.summary).length;

  const cards = [
    { label: "Всего записей", value: String(total) },
    { label: "Записано / загружено", value: `${recorded} / ${uploaded}` },
    { label: "Общее время", value: formatTotalDuration(totalDuration) },
    {
      label: "Распознано",
      value: total ? `${transcribed} (${Math.round((transcribed * 100) / total)}%)` : "0"
    },
    { label: "Конспектов", value: String(summarized) }
  ];

  grid.innerHTML = "";

  for (const card of cards) {
    const div = document.createElement("div");
    div.className = "stat-card";

    const value = document.createElement("div");
    value.className = "stat-value";
    value.textContent = card.value;

    const label = document.createElement("div");
    label.className = "stat-label";
    label.textContent = card.label;

    div.append(value, label);
    grid.appendChild(div);
  }

  // Активность за последние 14 дней
  const days = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);

    days.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      label: d.getDate(),
      count: 0
    });
  }

  for (const r of recordings) {
    const d = new Date(r.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const day = days.find((x) => x.key === key);

    if (day) {
      day.count += 1;
    }
  }

  const max = Math.max(1, ...days.map((d) => d.count));

  chart.innerHTML = "";

  for (const day of days) {
    const col = document.createElement("div");
    col.className = "stats-col";

    const bar = document.createElement("div");
    bar.className = "stats-bar";
    bar.style.height = Math.round((day.count / max) * 100) + "%";
    bar.title = `${day.key}: записей — ${day.count}`;

    const label = document.createElement("div");
    label.className = "stats-col-label";
    label.textContent = day.label;

    col.append(bar, label);
    chart.appendChild(col);
  }
}

function renderAll() {
  renderRecordList();
  renderTextList();
  renderNotesList();
  renderTextDetail();
  renderNotesDetail();
  renderStats();
}

function setRecordStatus(text) {
  if (recordStatus) {
    recordStatus.textContent = text;
  }
}

function formatDuration(totalSeconds = 0) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatDateTime(timestamp) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

function fallbackTitle(createdAt) {
  return `Запись ${formatDateTime(createdAt)}`;
}

export function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  // Fallback для старых браузеров
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
function sanitizeFileName(name) {
  return name
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return bytes + " Б";
  }

  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + " КБ";
  }

  return (bytes / (1024 * 1024)).toFixed(1) + " МБ";
}

function updateTimer() {
  if (timerElement) {
    timerElement.textContent = formatTime(elapsedSeconds);
  }
}

function formatTime(value) {
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function startTimer() {
  stopTimer();

  timerInterval = setInterval(() => {
    elapsedSeconds += 1;
    updateTimer();
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
  }

  timerInterval = null;
}

function setControlsState(state) {
  switch (state) {
    case "recording": {
      startButton.disabled = true;
      pauseResumeButton.disabled = false;
      pauseResumeButton.textContent = "Пауза";
      stopButton.disabled = false;
      break;
    }

    case "paused": {
      startButton.disabled = true;
      pauseResumeButton.disabled = false;
      pauseResumeButton.textContent = "Продолжить";
      stopButton.disabled = false;
      break;
    }

    case "saving": {
      startButton.disabled = true;
      pauseResumeButton.disabled = true;
      stopButton.disabled = true;
      break;
    }

    default: {
      startButton.disabled = false;
      pauseResumeButton.disabled = true;
      pauseResumeButton.textContent = "Пауза";
      stopButton.disabled = true;

      if (timerElement) {
        timerElement.classList.remove("active");
      }
      break;
    }
  }
}

function bindRecorder() {
  on(startButton, "click", (event) => {
    event.currentTarget.blur();
    startRecording();
  });
  on(pauseResumeButton, "click", (event) => {
    event.currentTarget.blur();
    pauseOrResume();
  });
  on(stopButton, "click", (event) => {
    event.currentTarget.blur();
    stopRecording();
  });
}

function isTypingTarget(element) {
  if (!element) {
    return false;
  }

  const tag = (element.tagName || "").toLowerCase();

  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    element.isContentEditable
  );
}

function bindHotkeys() {
  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (isTypingTarget(document.activeElement)) {
      return;
    }

    if (event.code === "KeyR") {
      event.preventDefault();
      startRecording();
      return;
    }

    if (event.code === "Space") {
      if (recorder && (recorder.state === "recording" || recorder.state === "paused")) {
        event.preventDefault();
        pauseOrResume();
      }
      return;
    }

    if (event.code === "KeyS") {
      if (recorder && recorder.state !== "inactive") {
        event.preventDefault();
        stopRecording();
      }
    }
  });
}

async function startRecording() {
  if (recorder) {
    console.warn("Запись уже идёт, игнорируем повторный запрос");
    return;
  }
  try {

    setRecordStatus("Запрос доступа к микрофону...");

    elapsedSeconds = 0;
    updateTimer();

    recorder = new Recorder({
      processing: processingToggle ? processingToggle.checked : true,
      onError: () => {
        setRecordStatus("Ошибка записи");
      }
    });

    await recorder.start();

    await sendLog("info", "recorder_settings", recorder.getInfo());

    setControlsState("recording");

    if (timerElement) {
      timerElement.classList.add("active");
    }

    startTimer();

    setRecordStatus("Идет запись");

    await sendLog("info", "record_start");
  } catch (error) {
    console.error(error);

    setRecordStatus("Нет доступа к микрофону или запись не поддерживается браузером");

    await sendLog("error", "record_start_error", {
      error: String(error)
    });

    setControlsState("idle");
  }
}

async function pauseOrResume() {
  if (!recorder) {
    return;
  }

  if (recorder.state === "recording") {
    recorder.pause();
    stopTimer();

    setControlsState("paused");
    setRecordStatus("Пауза");

    await sendLog("info", "record_pause");
  } else if (recorder.state === "paused") {
    recorder.resume();
    startTimer();

    setControlsState("recording");
    setRecordStatus("Идет запись");

    await sendLog("info", "record_resume");
  }
}

async function stopRecording() {
  if (!recorder) {
    return;
  }

  const currentRecorder = recorder;
  recorder = null; // сразу блокируем повторный вход

  stopTimer();

  const duration = elapsedSeconds;
  const customName = recordingNameInput
    ? recordingNameInput.value.trim()
    : "";

  if (timerElement) {
    timerElement.classList.remove("active");
  }

  setControlsState("saving");

  setRecordStatus("Сохранение записи...");

  await sendLog("info", "record_stop", {
    duration
  });

  const blob = await currentRecorder.stop();

  if (blob && blob.size > 0) {
    const id = createId();
    const createdAt = Date.now();
    const title = customName || `Запись ${formatDateTime(createdAt)}`;

    const recording = {
      id,
      title,
      createdAt,
      duration,
      mimeType: blob.type,
      blob,
      text: "",
      transcribedAt: null,
      summary: "",
      summarizedAt: null,
      source: "recorded"
    };

    try {
      await storage.saveRecording(recording, blob);

      autoTranscribe(recording);

      setRecordStatus("Запись сохранена");

      await sendLog("info", "recording_saved", {
        id,
        title,
        duration
      });

      await refreshRecordings();
    } catch (error) {
      console.error(error);
      setRecordStatus("Не удалось сохранить запись");
      await sendLog("error", "recording_save_error", {
        id,
        error: String(error)
      });
    }
  } else {
    setRecordStatus("Запись не была сохранена");

    await sendLog("warn", "recording_empty");
  }

  if (recordingNameInput) {
    recordingNameInput.value = "";
  }

  elapsedSeconds = 0;
  updateTimer();

  setControlsState("idle");
}

function bindUpload() {
  on(pickFilesButton, "click", () => {
    if (fileInput) {
      fileInput.click();
    }
  });

  on(fileInput, "change", () => {
    handleFiles(Array.from(fileInput.files || []));
    fileInput.value = "";
  });

  if (dropZone) {
    dropZone.addEventListener("dragover", (event) => {
      event.preventDefault();
      dropZone.classList.add("dragover");
    });

    dropZone.addEventListener("dragleave", () => {
      dropZone.classList.remove("dragover");
    });

    dropZone.addEventListener("drop", (event) => {
      event.preventDefault();
      dropZone.classList.remove("dragover");

      handleFiles(Array.from(event.dataTransfer.files || []));
    });
  }
}

async function handleFiles(files) {
  for (const file of files) {
    const item = createUploadItem(file);

    item.cancelButton.onclick = () => {
      if (item.state === "processing" && item.abortController) {
        item.abortController.abort();
      } else if (item.state === "pending") {
        item.state = "cancelled";
        item.status.textContent = "Отменено";
        item.actions.style.display = "none";
      }
    };

    uploadQueueItems.push(item);

    if (uploadQueue) {
      uploadQueue.appendChild(item.row);
    }

    await sendLog("info", "upload_queued", {
      file: file.name,
      size: file.size
    });
  }

  processQueue();
}

function createUploadItem(file) {
  const row = document.createElement("div");
  row.className = "upload-item";

  const top = document.createElement("div");
  top.className = "upload-item-top";

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "name-input upload-name-input";
  nameInput.maxLength = 80;
  nameInput.value = file.name.replace(/\.[^/.]+$/, "");

  const size = document.createElement("span");
  size.className = "upload-size";
  size.textContent = formatBytes(file.size);

  top.append(nameInput, size);

  const progress = document.createElement("div");
  progress.className = "upload-progress";

  const bar = document.createElement("div");
  bar.className = "upload-progress-bar";
  progress.appendChild(bar);

  const status = document.createElement("div");
  status.className = "upload-status";
  status.textContent = "В очереди...";

  const actions = document.createElement("div");
  actions.className = "upload-actions";
  actions.style.display = "none";

  const retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className = "btn btn-retry";
  retryButton.textContent = "Повторить";
  retryButton.style.display = "none";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "btn btn-cancel";
  cancelButton.textContent = "Отмена";

  actions.append(retryButton, cancelButton);

  row.append(top, progress, status, actions);

  return {
    file,
    row,
    bar,
    status,
    nameInput,
    actions,
    retryButton,
    cancelButton,
    state: "pending",
    abortController: null
  };
}

async function processQueue() {
  if (isProcessingQueue) {
    return;
  }

  isProcessingQueue = true;

  for (const item of uploadQueueItems) {
    if (item.state === "pending") {
      await processUpload(item);
    }
  }

  isProcessingQueue = false;
}

function readFileWithProgress(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress((event.loaded / event.total) * 70);
      }
    };

    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);

    reader.readAsArrayBuffer(file);
  });
}

async function probeAudioDuration(buffer) {
  const AudioContextClass =
    window.AudioContext ||
    window.webkitAudioContext;

  if (!AudioContextClass) {
    return 0;
  }

  const context = new AudioContextClass();

  try {
    const decoded = await context.decodeAudioData(buffer.slice(0));
    return decoded.duration || 0;
  } finally {
    await context.close();
  }
}

function failUpload(item, message) {
  item.state = "error";

  item.row.classList.add("error");
  item.status.textContent = message;
  item.bar.style.width = "100%";
}

function flashDropZoneSuccess() {
  if (!dropZone) {
    return;
  }

  dropZone.classList.add("success");

  setTimeout(() => {
    dropZone.classList.remove("success");
  }, 1500);
}

async function processUpload(item) {
  item.state = "processing";
  item.abortController = new AbortController();

  const extension = (item.file.name.split(".").pop() || "").toLowerCase();
  const isAudioType = (item.file.type || "").startsWith("audio/");

  if (!ACCEPTED_EXTENSIONS.includes(extension) && !isAudioType) {
    failUpload(item, "Неподдерживаемый формат файла");
    await sendLog("warn", "upload_rejected", {
      file: item.file.name,
      reason: "unsupported_format"
    });
    return;
  }

  if (item.file.size > MAX_FILE_SIZE) {
    failUpload(
      item,
      "Файл больше лимита 250 МБ (примерно 2 часа звука)"
    );
    await sendLog("warn", "upload_rejected", {
      file: item.file.name,
      reason: "too_large",
      size: item.file.size
    });
    return;
  }

  try {
    item.status.textContent = "Чтение файла...";

    const buffer = await readFileWithProgress(item.file, (progress) => {
      item.bar.style.width = progress + "%";
    });

    item.status.textContent = "Проверка формата...";
    item.bar.style.width = "80%";

    const duration = await probeAudioDuration(buffer);

    item.status.textContent = "Загрузка на сервер...";
    item.bar.style.width = "90%";

    const id = createId();
    const defaultName = item.file.name.replace(/\.[^/.]+$/, "");
    const title = item.nameInput.value.trim() || defaultName;
    const mimeType = item.file.type || `audio/${extension}`;

    const recording = {
      id,
      title,
      createdAt: Date.now(),
      duration: Math.round(duration),
      mimeType,
      blob: new Blob([buffer], { type: mimeType }),
      text: "",
      transcribedAt: null,
      summary: "",
      summarizedAt: null,
      source: "uploaded"
    };

    await storage.saveRecording(recording, recording.blob);

    autoTranscribe(recording);

    item.bar.style.width = "100%";
    item.state = "done";

    item.row.classList.add("done");
    item.status.textContent = "Готово";
    item.actions.style.display = "none";

    flashDropZoneSuccess();

    await sendLog("info", "upload_success", {
      id,
      title,
      size: item.file.size,
      duration: Math.round(duration)
    });

    await refreshRecordings();
  } catch (error) {
    if (error.name === "AbortError") {
      item.state = "cancelled";
      item.status.textContent = "Отменено";
      item.actions.style.display = "none";
      return;
    }

    console.error(error);

    const message = error && error.name === "EncodingError"
      ? "Неподдерживаемый формат: не удалось прочитать аудио"
      : (error.message || "Ошибка загрузки файла");

    failUpload(item, message);

    item.retryButton.style.display = "inline-block";
    item.actions.style.display = "block";

    item.retryButton.onclick = async () => {
      item.state = "pending";
      item.row.classList.remove("error");
      item.retryButton.style.display = "none";
      item.actions.style.display = "none";
      item.status.textContent = "Повтор...";
      item.bar.style.width = "0%";
      await processUpload(item);
    };

    await sendLog("error", "upload_error", {
      file: item.file.name,
      error: String(error)
    });
  }
}

function createSourceBadge(item) {
  const badge = document.createElement("div");
  badge.className = "source-badge";

  badge.textContent = item.source === "uploaded"
    ? "⬆ Загружено"
    : "🎙 Записано";

  return badge;
}

function renderRecordList() {
  if (!recordList || !recordEmpty) {
    return;
  }

  const list = filteredRecordings();

  recordList.innerHTML = "";

  setEmptyState(recordEmpty, recordings.length, list.length);

  list.forEach((item) => {
    recordList.appendChild(createRecordListItem(item));
  });
}

function createRecordListItem(item) {
  const article = document.createElement("article");
  article.className = "recording";

  const playButton = document.createElement("button");
  playButton.type = "button";
  playButton.className = "btn btn-play";
  playButton.textContent = "▶";
  playButton.title = "Воспроизвести";

  const info = document.createElement("div");
  info.className = "recording-info";

  const title = document.createElement("div");
  title.className = "recording-title";
  title.textContent = item.title || fallbackTitle(item.createdAt);

  const meta = document.createElement("div");
  meta.className = "recording-meta";
  meta.textContent = `${formatDuration(item.duration)} • ${formatDateTime(item.createdAt)}`;

  info.append(title, meta, createSourceBadge(item));

  const renameButton = document.createElement("button");
  renameButton.type = "button";
  renameButton.className = "btn btn-rename";
  renameButton.textContent = "✎";
  renameButton.title = "Переименовать";

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "btn btn-delete";
  deleteButton.textContent = "Удалить";

  playButton.addEventListener("click", () => {
    togglePlay(item, playButton);
  });

  renameButton.addEventListener("click", () => {
    startRename(item, title);
  });

  deleteButton.addEventListener("click", async () => {
    cleanupCurrentAudio();
    await deleteRecording(item.id);
  });

  article.append(playButton, info, renameButton, deleteButton);

  return article;
}

function startRename(item, titleEl) {
  if (titleEl.dataset.renaming === "1") {
    return;
  }

  const input = document.createElement("input");
  input.type = "text";
  input.className = "rename-input";
  input.maxLength = 80;
  input.value = item.title || fallbackTitle(item.createdAt);

  titleEl.dataset.renaming = "1";
  titleEl.replaceWith(input);

  input.focus();
  input.select();

  let done = false;

  const finish = async (save) => {
    if (done) {
      return;
    }

    done = true;

    input.replaceWith(titleEl);
    delete titleEl.dataset.renaming;

    if (!save) {
      return;
    }

    const newTitle = input.value.trim();

    if (!newTitle || newTitle === item.title) {
      return;
    }

    item.title = newTitle;

    try {
      await storage.updateRecording(item.id, {
        title: item.title,
        text: item.text || "",
        summary: item.summary || ""
      });

      await sendLog("info", "recording_renamed", {
        id: item.id,
        title: newTitle
      });

      await refreshRecordings();
    } catch (error) {
      console.error(error);

      setRecordStatus("Не удалось переименовать запись");

      await sendLog("error", "recording_rename_error", {
        id: item.id,
        error: String(error)
      });
    }
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      finish(true);
    }

    if (event.key === "Escape") {
      finish(false);
    }
  });

  input.addEventListener("blur", () => {
    finish(true);
  });
}

async function togglePlay(item, button) {
  if (!item.blob && !item.hasAudio) {
    setRecordStatus("Нет аудио для воспроизведения");
    return;

  }

  if (currentAudio && currentPlayButton === button) {
    if (currentAudio.paused) {
      await currentAudio.play();
      button.textContent = "⏸";
      button.title = "Пауза";
    } else {
      currentAudio.pause();
      button.textContent = "▶";
      button.title = "Воспроизвести";
    }

    return;
  }

  cleanupCurrentAudio();

  try {
    let blob = item.blob;

    if (!blob && item.hasAudio) {
      setRecordStatus("Загрузка аудио...");
      blob = await storage.getAudioBlob(item.id);
      item.blob = blob;
      setRecordStatus("");
    }

    currentUrl = URL.createObjectURL(blob);
    currentAudio = new Audio(currentUrl);
    currentPlayButton = button;
        currentPlayingId = item.id;

    button.textContent = "⏸";
    button.title = "Пауза";

    currentAudio.onended = () => {
      if (currentPlayButton === button) {
        cleanupCurrentAudio();
      }
    };

    currentAudio.onerror = () => {
      cleanupCurrentAudio();
      button.textContent = "▶";
      button.title = "Воспроизвести";
      setRecordStatus("Не удалось воспроизвести запись");
    };

    currentAudio.ontimeupdate = () => {
      if (playerCurrent) {
        playerCurrent.textContent = formatTime(Math.floor(currentAudio.currentTime));
      }
      if (playerSeek && currentAudio.duration) {
        playerSeek.value = (currentAudio.currentTime / currentAudio.duration) * 100;
      }
    };

    currentAudio.onloadedmetadata = () => {
      if (playerDuration) {
        playerDuration.textContent = formatTime(Math.floor(currentAudio.duration));
      }
    };

    currentAudio.onplay = () => {
      if (playerPlayPause) playerPlayPause.textContent = "⏸";
    };

    currentAudio.onpause = () => {
      if (playerPlayPause) playerPlayPause.textContent = "▶";
    };

    if (playerBar) {
      playerBar.hidden = false;
      if (playerTitle) {
        playerTitle.textContent = item.title || fallbackTitle(item.createdAt);
      }
    }

    if (playerSpeed && currentAudio) {
      currentAudio.playbackRate = parseFloat(playerSpeed.value || "1");
    }

    await currentAudio.play();
  } catch (error) {
    console.error(error);
    cleanupCurrentAudio();
    button.textContent = "▶";
    button.title = "Воспроизвести";
    setRecordStatus("Не удалось воспроизвести запись");
  }
}

function cleanupCurrentAudio() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.ontimeupdate = null;
    currentAudio.onloadedmetadata = null;
    currentAudio.onplay = null;
    currentAudio.onpause = null;
  }

  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
  }

  if (currentPlayButton) {
    currentPlayButton.textContent = "▶";
    currentPlayButton.title = "Воспроизвести";
  }

  if (playerBar) {
    playerBar.hidden = true;
  }

  if (playerSeek) {
    playerSeek.value = 0;
  }

  currentAudio = null;
  currentUrl = null;
  currentPlayButton = null;
  currentPlayingId = null;
}

function bindPlayer() {
  on(playerBack, "click", () => {
    if (currentAudio) {
      currentAudio.currentTime = Math.max(0, currentAudio.currentTime - 15);
    }
  });

  on(playerForward, "click", () => {
    if (currentAudio) {
      currentAudio.currentTime = Math.min(
        currentAudio.duration || 0,
        currentAudio.currentTime + 15
      );
    }
  });

  on(playerPlayPause, "click", () => {
    if (!currentAudio) {
      return;
    }
    if (currentAudio.paused) {
      currentAudio.play();
    } else {
      currentAudio.pause();
    }
  });

  on(playerSpeed, "change", () => {
    if (currentAudio) {
      currentAudio.playbackRate = parseFloat(playerSpeed.value);
    }
  });

  on(playerSeek, "input", () => {
    if (currentAudio && currentAudio.duration) {
      currentAudio.currentTime =
        (parseFloat(playerSeek.value) / 100) * currentAudio.duration;
    }
  });

  on(playerClose, "click", () => {
    cleanupCurrentAudio();
  });
}

function startDetailRename(item, titleEl) {
  if (titleEl.dataset.renaming === "1") {
    return;
  }

  const input = document.createElement("input");
  input.type = "text";
  input.className = "rename-input";
  input.maxLength = 80;
  input.value = item.title || fallbackTitle(item.createdAt);

  titleEl.dataset.renaming = "1";
  titleEl.replaceWith(input);
  input.focus();
  input.select();

  let done = false;

  const finish = async (save) => {
    if (done) {
      return;
    }
    done = true;

    input.replaceWith(titleEl);
    delete titleEl.dataset.renaming;

    if (!save) {
      return;
    }

    const newTitle = input.value.trim();
    if (!newTitle || newTitle === item.title) {
      return;
    }

    item.title = newTitle;

    try {
      await storage.updateRecording(item.id, {
        title: item.title,
        text: item.text || "",
        summary: item.summary || ""
      });

      await sendLog("info", "recording_renamed", { id: item.id, title: newTitle });
      await refreshRecordings();
    } catch (error) {
      console.error(error);
      showNotification("Не удалось переименовать запись");
    }
  };

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") finish(true);
    if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

function bindDeleteWithArm(button, getSelectedId) {
  let armed = false;
  let timer = null;

  on(button, "click", async () => {
    const id = getSelectedId();
    if (!id) {
      return;
    }

    if (!armed) {
      armed = true;
      button.textContent = "Точно?";
      clearTimeout(timer);
      timer = setTimeout(() => {
        armed = false;
        button.textContent = "Удалить";
      }, 3000);
      return;
    }

    clearTimeout(timer);
    armed = false;
    button.textContent = "Удалить";
    cleanupCurrentAudio();
    await deleteRecording(id);
  });
}

function bindDetailActions() {
  on(textRenameButton, "click", () => {
    const recording = findRecording(selectedTextId);
    if (recording && textTitle) {
      startDetailRename(recording, textTitle);
    }
  });

  on(notesRenameButton, "click", () => {
    const recording = findRecording(selectedNotesId);
    if (recording && notesTitle) {
      startDetailRename(recording, notesTitle);
    }
  });

  bindDeleteWithArm(textDeleteButton, () => selectedTextId);
  bindDeleteWithArm(notesDeleteButton, () => selectedNotesId);
}

async function deleteRecording(id) {
  try {
    await storage.deleteRecording(id);

    if (selectedTextId === id) {
      selectedTextId = null;
    }

    if (selectedNotesId === id) {
      selectedNotesId = null;
    }

    textStatusById.delete(id);
    notesStatusById.delete(id);

    await refreshRecordings();

    setRecordStatus("Запись удалена");

    await sendLog("info", "recording_deleted", {
      id
    });
  } catch (error) {
    console.error(error);

    setRecordStatus("Не удалось удалить запись");

    await sendLog("error", "recording_delete_error", {
      id,
      error: String(error)
    });
  }
}

function setStateLine(state, item) {
  if (processingId === item.id) {
    state.className = "list-state processing";

    const spinner = document.createElement("span");
    spinner.className = "spinner";

    state.append(spinner, document.createTextNode("Распознаётся..."));
    return;
  }

  state.className = "list-state";

  if (state.dataset.kind === "text") {
    state.textContent = item.text ? "Текст сохранён" : "Не распознано";
  } else {
    state.textContent = item.summary ? "Конспект сохранён" : "Конспекта нет";
  }
}

function renderTextList() {
  if (!textList || !textEmpty) {
    return;
  }

  const list = filteredRecordings();

  textList.innerHTML = "";

  setEmptyState(textEmpty, recordings.length, list.length);

  list.forEach((item) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "list-item" + (item.id === selectedTextId ? " selected" : "");

    const title = document.createElement("div");
    title.className = "list-title";
    title.textContent = item.title || fallbackTitle(item.createdAt);

    const meta = document.createElement("div");
    meta.className = "list-meta";
    meta.textContent = `${formatDuration(item.duration)} • ${formatDateTime(item.createdAt)}`;

    const state = document.createElement("div");
    state.dataset.kind = "text";
    setStateLine(state, item);

    button.append(title, meta, createSourceBadge(item), state);

    button.addEventListener("click", () => {
      selectTextRecording(item.id);
    });

    textList.appendChild(button);
  });
}

function selectTextRecording(id) {
  selectedTextId = id;

  if (transcriptionStatus) {
    transcriptionStatus.textContent = textStatusById.get(id) || "";
  }

  renderTextList();
  renderTextDetail();
}

async function seekToSentence(item, seconds) {
  if (currentAudio && currentPlayingId === item.id) {
    currentAudio.currentTime = seconds;
    if (currentAudio.paused) {
      await currentAudio.play();
    }
    return;
  }

  await togglePlay(item, sentencePlayButton);

  if (currentAudio) {
    const apply = () => {
      if (currentAudio) {
        currentAudio.currentTime = seconds;
      }
    };

    if (currentAudio.readyState >= 1) {
      apply();
    } else {
      currentAudio.addEventListener("loadedmetadata", apply, { once: true });
    }
  }
}

function splitIntoSegments(paragraph) {
  let segments = paragraph.match(/[^.!?…,;]+[.!?…,;]*/g) || [paragraph];

  // Нет пунктуации — бьём на куски по ~12 слов,
  // чтобы подсветка не была целым абзацем
  if (segments.length === 1 && paragraph.trim().length > 60) {
    const words = paragraph.trim().split(/\s+/);
    segments = [];

    for (let i = 0; i < words.length; i += 12) {
      segments.push(words.slice(i, i + 12).join(" ") + " ");
    }
  }

  return segments;
}

function renderTextWithTimecodes(container, text, duration, item) {
  container.innerHTML = "";

  const paragraphs = (text || "").split(/\n+/).filter((p) => p.trim());

  if (!paragraphs.length) {
    return;
  }

  // Нет длительности — тайм-коды бессмысленны, обычный текст
  if (!duration) {
    container.textContent = text;
    return;
  }

  const totalChars = (text || "").replace(/\s+/g, "").length || 1;
  let charCursor = 0;

  for (const paragraph of paragraphs) {
    const pEl = document.createElement("p");
    pEl.className = "text-paragraph";

    for (const sentence of splitIntoSegments(paragraph)) {
      const seconds = Math.floor((charCursor / totalChars) * duration);

      const span = document.createElement("span");
      span.className = "text-sentence";
      span.textContent = sentence;
      span.title = formatTime(seconds);

      span.addEventListener("click", () => {
        seekToSentence(item, seconds);
      });

      charCursor += sentence.replace(/\s+/g, "").length;
      pEl.appendChild(span);
    }

    container.appendChild(pEl);
  }
}

function renderTextDetail() {
  const recording = findRecording(selectedTextId);

  if (!recording || !textDetail || !textDetailEmpty) {
    if (textDetailEmpty) textDetailEmpty.hidden = false;
    if (textDetail) textDetail.hidden = true;
    return;
  }

  textDetailEmpty.hidden = true;
  textDetail.hidden = false;

  if (textTitle) {
    textTitle.textContent =
      recording.title || fallbackTitle(recording.createdAt);
  }

  if (textOutput) {
    textOutput.hidden = false;
    renderTextWithTimecodes(textOutput, recording.text || "", recording.duration || 0, recording);
  }

  setHidden(textEditor, true);
  setHidden(textEditorActions, true);

  if (transcribeButton) {
    transcribeButton.textContent = recording.text
      ? "Распознать заново"
      : "Распознать текст";
    transcribeButton.disabled = isTranscribing;
  }

  setHidden(downloadButton, !recording.text);
  setHidden(textEditButton, !recording.text);
}

const AUTO_TRANSCRIBE_MIN_SECONDS = 30;

function isAutoTranscribeOn() {
  return localStorage.getItem("voice-recorder-autotranscribe") !== "off";
}

function bindAutoTranscribeToggle() {
  if (!autoTranscribeToggle) {
    return;
  }

  autoTranscribeToggle.checked = isAutoTranscribeOn();

  autoTranscribeToggle.addEventListener("change", () => {
    localStorage.setItem(
      "voice-recorder-autotranscribe",
      autoTranscribeToggle.checked ? "on" : "off"
    );
  });
}

async function autoTranscribe(recording) {
  if (!isAutoTranscribeOn()) return;
  if ((recording.duration || 0) < AUTO_TRANSCRIBE_MIN_SECONDS) return;
  if (recording.text || isTranscribing || isSummarizing) return;
  if (!recording.blob && !recording.hasAudio) return;

  isTranscribing = true;
  processingId = recording.id;
  renderTextList();
  renderNotesList();

  try {
    let blob = recording.blob;

    if (!blob && recording.hasAudio) {
      blob = await storage.getAudioBlob(recording.id);
    }

    if (!blob) {
      return;
    }

    const text = await transcribeBlob(blob);

    recording.text = text;
    recording.transcribedAt = Date.now();

    await storage.updateRecording(recording.id, {
      title: recording.title,
      text: recording.text,
      summary: recording.summary || "",
      transcribedAt: recording.transcribedAt
    });

    await refreshRecordings();
    showNotification("Текст распознан автоматически");
    await sendLog("info", "auto_transcription_success", { id: recording.id });
  } catch (error) {
    console.error(error);
    setTextStatus(recording.id, error.message || "Ошибка распознавания текста");
    await sendLog("error", "auto_transcription_error", {
      id: recording.id,
      error: String(error)
    });
  } finally {
    isTranscribing = false;
    processingId = null;
    renderTextList();
    renderNotesList();
    renderTextDetail();
  }
}

function bindTranscribe() {
  on(transcribeButton, "click", handleTranscribe);
}

async function handleTranscribe() {
  const recording = findRecording(selectedTextId);

  if (!recording) {
    return;
  }

  if (!recording.blob && !recording.hasAudio) {
    setTextStatus(recording.id, "Нет аудио для распознавания");
    return;
  }

  isTranscribing = true;
  processingId = recording.id;

  if (transcribeButton) transcribeButton.disabled = true;

  const startTime = Date.now();

  const waitTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - startTime) / 1000);
    setTextStatus(recording.id, `Ожидание ответа от Yandex (${elapsed} сек)...`);
  }, 1000);

  renderTextList();
  renderNotesList();

  await sendLog("info", "transcription_requested", {
    id: recording.id
  });

  try {
    let blob;

    if (recording.blob) {
      blob = recording.blob;
    } else if (recording.hasAudio) {
      setTextStatus(recording.id, "Загрузка аудио с сервера...");
      blob = await storage.getAudioBlob(recording.id);
    }

    if (!blob) {
      setTextStatus(recording.id, "Нет аудио для распознавания");
      return;
    }

    const text = await transcribeBlob(blob);

    recording.text = text;
    recording.transcribedAt = Date.now();

    await storage.updateRecording(recording.id, {
      title: recording.title,
      text: recording.text,
      summary: recording.summary || "",
      transcribedAt: recording.transcribedAt
    });

    await refreshRecordings();

    setTextStatus(recording.id, "");
    showNotification("Текст успешно распознан");

    await sendLog("info", "transcription_success", {
      id: recording.id,
      textLength: text.length
    });
  } catch (error) {
    clearInterval(waitTimer);

    console.error(error);

    let message = error.message || "Ошибка распознавания текста";

    if (error instanceof TypeError) {
      message = "Нет интернета или сервис распознавания недоступен.";
    }

    setTextStatus(recording.id, message);

    await sendLog("error", "transcription_error", {
      id: recording.id,
      error: String(error)
    });
  } finally {
    clearInterval(waitTimer);
    isTranscribing = false;
    processingId = null;

    if (transcribeButton) transcribeButton.disabled = false;

    renderTextList();
    renderNotesList();
    renderTextDetail();
  }
}

function bindDownload() {
  on(downloadButton, "click", handleDownload);
}

function handleDownload() {
  const recording = findRecording(selectedTextId);

  if (!recording || !recording.text) {
    return;
  }

  const title = recording.title || fallbackTitle(recording.createdAt);
  const baseName = sanitizeFileName(title) || "recording";

  if (window.pdfMake && typeof window.pdfMake.createPdf === "function") {
    try {
      const docDefinition = {
        pageSize: "A4",
        pageMargins: [40, 40, 40, 40],
        content: [
          { text: title, style: "header" },
          {
            text: `Дата: ${formatDateTime(recording.createdAt)} • Длительность: ${formatDuration(recording.duration)}`,
            style: "meta"
          },
          { text: recording.text, style: "body" }
        ],
        styles: {
          header: {
            fontSize: 16,
            bold: true,
            margin: [0, 0, 0, 8]
          },
          meta: {
            fontSize: 10,
            color: "#666666",
            margin: [0, 0, 0, 16]
          },
          body: {
            fontSize: 12,
            lineHeight: 1.4
          }
        }
      };

      window.pdfMake.createPdf(docDefinition).download(baseName + ".pdf");

      sendLog("info", "text_downloaded", {
        id: recording.id,
        format: "pdf"
      });

      return;
    } catch (error) {
      console.error(error);
    }
  }

  const content =
    `${title}\n` +
    `Дата: ${formatDateTime(recording.createdAt)}\n` +
    `Длительность: ${formatDuration(recording.duration)}\n\n` +
    `${recording.text}\n`;

  const blob = new Blob([content], {
    type: "text/plain;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = baseName + ".txt";

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);

  setTextStatus(
    recording.id,
    "PDF недоступен — текст скачан в формате .txt"
  );

  sendLog("warn", "text_downloaded", {
    id: recording.id,
    format: "txt"
  });
}

function bindTextEdit() {
  on(textEditButton, "click", () => {
    const recording = findRecording(selectedTextId);

    if (!recording || !textEditor) {
      return;
    }

    textEditor.value = recording.text || "";
    textEditor.dataset.originalValue = recording.text || "";

    if (textSaveButton) textSaveButton.disabled = true;

    setHidden(textOutput, true);
    setHidden(textEditButton, true);
    setHidden(downloadButton, true);
    setHidden(textEditor, false);
    setHidden(textEditorActions, false);

    textEditor.focus();
  });

  on(textEditor, "input", () => {
    if (!textSaveButton) {
      return;
    }

    textSaveButton.disabled =
      textEditor.value === textEditor.dataset.originalValue;
  });

  on(textCancelEditButton, "click", () => {
    renderTextDetail();
  });

  on(textSaveButton, "click", async () => {
    const recording = findRecording(selectedTextId);

    if (!recording || !textEditor) {
      return;
    }

    recording.text = textEditor.value.trim();

    try {
      await storage.updateRecording(recording.id, {
        title: recording.title,
        text: recording.text,
        summary: recording.summary || ""
      });
      await sendLog("info", "text_edited", {
        id: recording.id
      });

      await refreshRecordings();

      showNotification("Текст сохранён");
    } catch (error) {
      console.error(error);

      setTextStatus(recording.id, "Не удалось сохранить текст");
    }
  });
}

function bindSummary() {
  on(summaryButton, "click", handleSummary);
}

async function handleSummary() {
  const recording = findRecording(selectedNotesId);

  if (!recording) {
    return;
  }

  if (!recording.blob && !recording.hasAudio) {
    setNotesStatus(recording.id, "Нет аудио для распознавания");
    return;
  }

  isSummarizing = true;
  processingId = recording.id;

  if (summaryButton) summaryButton.disabled = true;

  renderTextList();
  renderNotesList();

  try {
    if (!recording.text) {
      setNotesStatus(recording.id, "Распознавание текста...");

      await sendLog("info", "transcription_requested", {
        id: recording.id,
        source: "notes"
      });

      let blob;

      if (recording.blob) {
        blob = recording.blob;
      } else if (recording.hasAudio) {
        setNotesStatus(recording.id, "Загрузка аудио с сервера...");
        blob = await storage.getAudioBlob(recording.id);
      }

      if (!blob) {
        setNotesStatus(recording.id, "Нет аудио для распознавания");
        return;
      }

      const text = await transcribeBlob(blob);

      recording.text = text;
      recording.transcribedAt = Date.now();

      await storage.updateRecording(recording.id, {
        title: recording.title,
        text: recording.text,
        summary: recording.summary || ""
      });

      setTextStatus(recording.id, "Текст распознан");
    }

    const detail = summaryDetailSelect
      ? summaryDetailSelect.value
      : "detailed";

    await sendLog("info", "summarize_requested", {
      id: recording.id,
      detail
    });

    const result = await summarizeText(recording.text, detail, (progress) => {
      if (progress.stage) {
        setNotesStatus(recording.id, `${progress.stage} (${progress.progress}%)`);
      }
    });

    if (result.cleaned) {
      recording.text = result.cleaned;
    }

    recording.summary = result.summary || "";
    recording.summarizedAt = Date.now();

    await storage.updateRecording(recording.id, {
      title: recording.title,
      text: recording.text,
      summary: recording.summary,
      summarizedAt: recording.summarizedAt
    });
    await refreshRecordings();

    setNotesStatus(recording.id, "");
    setTextStatus(recording.id, "");
    showNotification("Конспект успешно создан");

    await sendLog("info", "summary_created", {
      id: recording.id
    });
  } catch (error) {
    console.error(error);

    let message = error.message || "Ошибка создания конспекта";

    if (error instanceof TypeError) {
      message = "Нет интернета или сервис YandexGPT недоступен.";
    }

    setNotesStatus(recording.id, message);

    await sendLog("error", "summary_error", {
      id: recording.id,
      error: String(error)
    });
  } finally {
    isSummarizing = false;
    processingId = null;

    if (summaryButton) summaryButton.disabled = false;

    renderTextList();
    renderNotesList();
    renderNotesDetail();
  }
}

function bindNotesEdit() {
  on(notesEditButton, "click", () => {
    const recording = findRecording(selectedNotesId);

    if (!recording || !notesEditor) {
      return;
    }

    notesEditor.value = recording.summary || "";
    notesEditor.dataset.originalValue = recording.summary || "";

    if (notesSaveButton) notesSaveButton.disabled = true;

    setHidden(notesOutput, true);
    setHidden(notesEditButton, true);
    setHidden(summaryButton, true);
    setHidden(notesDownloadButton, true);
    setHidden(notesEditor, false);
    setHidden(notesEditorActions, false);

    notesEditor.focus();
  });

  on(notesEditor, "input", () => {
    if (!notesSaveButton) {
      return;
    }

    notesSaveButton.disabled =
      notesEditor.value === notesEditor.dataset.originalValue;
  });

  on(notesCancelEditButton, "click", () => {
    renderNotesDetail();
  });

  on(notesSaveButton, "click", async () => {
    const recording = findRecording(selectedNotesId);

    if (!recording || !notesEditor) {
      return;
    }

    recording.summary = notesEditor.value.trim();

    try {
      await storage.updateRecording(recording.id, {
        title: recording.title,
        text: recording.text || "",
        summary: recording.summary
      });
      await sendLog("info", "summary_edited", {
        id: recording.id
      });

      await refreshRecordings();

      showNotification("Конспект сохранён");
    } catch (error) {
      console.error(error);

      setNotesStatus(recording.id, "Не удалось сохранить конспект");
    }
  });
}

function renderNotesList() {
  if (!notesList || !notesEmpty) {
    return;
  }

  const list = filteredRecordings();

  notesList.innerHTML = "";

  setEmptyState(notesEmpty, recordings.length, list.length);

  list.forEach((item) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "list-item" + (item.id === selectedNotesId ? " selected" : "");

    const title = document.createElement("div");
    title.className = "list-title";
    title.textContent = item.title || fallbackTitle(item.createdAt);

    const meta = document.createElement("div");
    meta.className = "list-meta";
    meta.textContent = `${formatDuration(item.duration)} • ${formatDateTime(item.createdAt)}`;

    const state = document.createElement("div");
    state.dataset.kind = "notes";
    setStateLine(state, item);

    button.append(title, meta, createSourceBadge(item), state);

    button.addEventListener("click", () => {
      selectNotesRecording(item.id);
    });

    notesList.appendChild(button);
  });
}

function selectNotesRecording(id) {
  selectedNotesId = id;

  if (summaryStatus) {
    summaryStatus.textContent = notesStatusById.get(id) || "";
  }

  renderNotesList();
  renderNotesDetail();
}

function renderNotesDetail() {
  const recording = findRecording(selectedNotesId);

  if (!recording || !notesDetail || !notesDetailEmpty) {
    if (notesDetailEmpty) notesDetailEmpty.hidden = false;
    if (notesDetail) notesDetail.hidden = true;
    return;
  }

  notesDetailEmpty.hidden = true;
  notesDetail.hidden = false;

  if (notesTitle) {
    notesTitle.textContent =
      recording.title || fallbackTitle(recording.createdAt);
  }

  if (notesOutput) {
    notesOutput.hidden = false;
    notesOutput.innerHTML = renderMarkdown(recording.summary || "");
  }

  setHidden(notesEditor, true);
  setHidden(notesEditorActions, true);

  if (summaryButton) {
    summaryButton.hidden = false;
    summaryButton.disabled = isSummarizing || isTranscribing;

    summaryButton.textContent = recording.text
      ? "Сделать конспект"
      : "Распознать текст и сделать конспект";
  }

  setHidden(notesEditButton, !recording.summary);
  setHidden(notesDownloadButton, !recording.summary);
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineMarkdown(value) {
  return value
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function renderMarkdown(markdown) {
  const source = escapeHtml(markdown || "");
  const lines = source.split(/\r?\n/);

  let html = "";
  let listType = null;

  const closeList = () => {
    if (listType) {
      html += `</${listType}>`;
      listType = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      closeList();
      continue;
    }

    let match;

    if ((match = line.match(/^(#{1,3})\s+(.*)$/))) {
      closeList();
      const level = match[1].length + 1;
      html += `<h${level}>${inlineMarkdown(match[2])}</h${level}>`;
    } else if ((match = line.match(/^[-*]\s+(.*)$/))) {
      if (listType !== "ul") {
        closeList();
        html += "<ul>";
        listType = "ul";
      }
      html += `<li>${inlineMarkdown(match[1])}</li>`;
    } else if ((match = line.match(/^\d+[.)]\s+(.*)$/))) {
      if (listType !== "ol") {
        closeList();
        html += "<ol>";
        listType = "ol";
      }
      html += `<li>${inlineMarkdown(match[1])}</li>`;
    } else {
      closeList();
      html += `<p>${inlineMarkdown(line)}</p>`;
    }
  }

  closeList();

  return html;
}

function bindNotesDownload() {
  on(notesDownloadButton, "click", handleNotesDownload);
}

function markdownToPlain(markdown) {
  return (markdown || "")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1");
}

function handleNotesDownload() {
  const recording = findRecording(selectedNotesId);

  if (!recording || !recording.summary) {
    return;
  }

  const title = recording.title || fallbackTitle(recording.createdAt);
  const baseName = (sanitizeFileName(title) || "recording") + " (конспект)";
  const plain = markdownToPlain(recording.summary);

  if (window.pdfMake && typeof window.pdfMake.createPdf === "function") {
    try {
      const docDefinition = {
        pageSize: "A4",
        pageMargins: [40, 40, 40, 40],
        content: [
          { text: title, style: "header" },
          {
            text: `Дата: ${formatDateTime(recording.createdAt)} • Длительность: ${formatDuration(recording.duration)}`,
            style: "meta"
          },
          { text: plain, style: "body" }
        ],
        styles: {
          header: {
            fontSize: 16,
            bold: true,
            margin: [0, 0, 0, 8]
          },
          meta: {
            fontSize: 10,
            color: "#666666",
            margin: [0, 0, 0, 16]
          },
          body: {
            fontSize: 12,
            lineHeight: 1.4
          }
        }
      };

      window.pdfMake.createPdf(docDefinition).download(baseName + ".pdf");

      showNotification("Конспект скачан");

      sendLog("info", "summary_downloaded", {
        id: recording.id,
        format: "pdf"
      });

      return;
    } catch (error) {
      console.error(error);
    }
  }

  const content =
    `${title}\n` +
    `Дата: ${formatDateTime(recording.createdAt)}\n` +
    `Длительность: ${formatDuration(recording.duration)}\n\n` +
    `${plain}\n`;

  const blob = new Blob([content], {
    type: "text/plain;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = baseName + ".txt";

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);

  showNotification("Конспект скачан (.txt)");

  sendLog("warn", "summary_downloaded", {
    id: recording.id,
    format: "txt"
  });
}