import { Recorder } from "./recorder.js?v=6";
import * as storage from "./storage.js?v=6";
import { sendLog, transcribeBlob, summarizeText } from "./api.js?v=7";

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

const panels = {
  record: document.getElementById("tab-record"),
  text: document.getElementById("tab-text"),
  notes: document.getElementById("tab-notes")
};

const timerElement = document.getElementById("timer");
const startButton = document.getElementById("startButton");
const pauseResumeButton = document.getElementById("pauseResumeButton");
const stopButton = document.getElementById("stopButton");
const recordStatus = document.getElementById("recordStatus");
const recordingNameInput = document.getElementById("recordingName");
const themeToggle = document.getElementById("themeToggle");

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
const notesEditButton = document.getElementById("notesEditButton");
const summaryStatus = document.getElementById("summaryStatus");
const notesOutput = document.getElementById("notesOutput");
const notesEditor = document.getElementById("notesEditor");
const notesEditorActions = document.getElementById("notesEditorActions");
const notesSaveButton = document.getElementById("notesSaveButton");
const notesCancelEditButton = document.getElementById("notesCancelEditButton");
const summaryDetailSelect = document.getElementById("summaryDetail");

let recordings = [];

let recorder = null;
let timerInterval = null;
let elapsedSeconds = 0;

let selectedTextId = null;
let selectedNotesId = null;
let isTranscribing = false;
let isSummarizing = false;
let processingId = null;

const textStatusById = new Map();
const notesStatusById = new Map();

let currentAudio = null;
let currentUrl = null;
let currentPlayButton = null;

const STOP_WORDS = new Set((
  "и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под будет ж тогда кто этот потому этого какой совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая много разве три эту моя впрочем свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно всю между это тоже мочь"
).split(/\s+/));

init();

async function init() {
  initTheme();
  bindTabs();
  bindRecorder();
  bindTranscribe();
  bindDownload();
  bindTextEdit();
  bindSummary();
  bindNotesEdit();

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
    recordings = await storage.getRecordings();
    renderAll();
  } catch (error) {
    console.error(error);

    setRecordStatus("Не удалось загрузить записи");

    await sendLog("error", "load_recordings_error", {
      error: String(error)
    });
  }
}

function renderAll() {
  renderRecordList();
  renderTextList();
  renderNotesList();
  renderTextDetail();
  renderNotesDetail();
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

function createId() {
  return globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function sanitizeFileName(name) {
  return name
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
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
  on(startButton, "click", startRecording);
  on(pauseResumeButton, "click", pauseOrResume);
  on(stopButton, "click", stopRecording);
}

async function startRecording() {
  try {
    setRecordStatus("Запрос доступа к микрофону...");

    elapsedSeconds = 0;
    updateTimer();

    recorder = new Recorder({
      onError: () => {
        setRecordStatus("Ошибка записи");
      }
    });

    await recorder.start();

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

  const blob = await recorder.stop();

  recorder = null;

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
      summarizedAt: null
    };

    try {
      await storage.saveRecording(recording);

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

function renderRecordList() {
  if (!recordList || !recordEmpty) {
    return;
  }

  recordList.innerHTML = "";

  recordEmpty.style.display = recordings.length ? "none" : "block";

  recordings.forEach((item) => {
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

  info.append(title, meta);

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
      await storage.updateRecording(item);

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
  if (!item.blob) {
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
    currentUrl = URL.createObjectURL(item.blob);
    currentAudio = new Audio(currentUrl);
    currentPlayButton = button;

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
  }

  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
  }

  if (currentPlayButton) {
    currentPlayButton.textContent = "▶";
    currentPlayButton.title = "Воспроизвести";
  }

  currentAudio = null;
  currentUrl = null;
  currentPlayButton = null;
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

  textList.innerHTML = "";

  textEmpty.style.display = recordings.length ? "none" : "block";

  recordings.forEach((item) => {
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

    button.append(title, meta, state);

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
    textOutput.textContent = recording.text || "";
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

function bindTranscribe() {
  on(transcribeButton, "click", handleTranscribe);
}

async function handleSummary() {
  if (isSummarizing || isTranscribing) {
    return;
  }

  const recording = findRecording(selectedNotesId);

  if (!recording) {
    return;
  }

  if (!recording.blob) {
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

      const text = await transcribeBlob(recording.blob);

      recording.text = text;
      recording.transcribedAt = Date.now();

      await storage.updateRecording(recording);

      setTextStatus(recording.id, "Текст распознан");
    }

    setNotesStatus(
      recording.id,
      "Нейросеть обрабатывает текст (это может занять несколько минут)..."
    );

    const detail = summaryDetailSelect
      ? summaryDetailSelect.value
      : "detailed";

    await sendLog("info", "summarize_requested", {
      id: recording.id,
      detail
    });

    const result = await summarizeText(recording.text, detail);

    if (result.cleaned) {
      recording.text = result.cleaned;
    }

    recording.summary = result.summary || "";
    recording.summarizedAt = Date.now();

    await storage.updateRecording(recording);

    await refreshRecordings();

    setNotesStatus(recording.id, "Конспект готов, текст очищен");
    setTextStatus(recording.id, "Текст очищен нейросетью");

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

    setHidden(textOutput, true);
    setHidden(textEditButton, true);
    setHidden(downloadButton, true);
    setHidden(textEditor, false);
    setHidden(textEditorActions, false);

    textEditor.focus();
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
      await storage.updateRecording(recording);

      await sendLog("info", "text_edited", {
        id: recording.id
      });

      await refreshRecordings();

      setTextStatus(recording.id, "Текст обновлён");
    } catch (error) {
      console.error(error);

      setTextStatus(recording.id, "Не удалось сохранить текст");
    }
  });
}

function makeSummary(text) {
  const clean = (text || "").trim();

  if (!clean) {
    return "";
  }

  const sentences = clean.match(/[^.!?\n]+[.!?]*/g) || [clean];

  if (sentences.length <= 3) {
    return clean;
  }

  const freq = new Map();
  const allWords = clean.toLowerCase().match(/[а-яёa-z0-9]+/gi) || [];

  for (const word of allWords) {
    if (word.length < 4 || STOP_WORDS.has(word)) {
      continue;
    }

    freq.set(word, (freq.get(word) || 0) + 1);
  }

  const scored = sentences.map((sentence, index) => {
    const words = sentence.toLowerCase().match(/[а-яёa-z0-9]+/gi) || [];

    let score = 0;

    for (const word of words) {
      score += freq.get(word) || 0;
    }

    return {
      index,
      sentence: sentence.trim(),
      score: words.length ? score / words.length : 0
    };
  });

  const count = Math.min(
    5,
    Math.max(2, Math.round(sentences.length * 0.25))
  );

  const top = scored
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.index - b.index);

  return top.map((item) => item.sentence).join("\n");
}

function bindSummary() {
  on(summaryButton, "click", handleSummary);
}

async function handleSummary() {
  if (isSummarizing || isTranscribing) {
    return;
  }

  const recording = findRecording(selectedNotesId);

  if (!recording) {
    return;
  }

  if (!recording.blob) {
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

      const text = await transcribeBlob(recording.blob);

      recording.text = text;
      recording.transcribedAt = Date.now();

      await storage.updateRecording(recording);

      setTextStatus(recording.id, "Текст сохранён");
    }

    setNotesStatus(recording.id, "Формирование конспекта...");

    recording.summary = makeSummary(recording.text);
    recording.summarizedAt = Date.now();

    await storage.updateRecording(recording);

    await refreshRecordings();

    setNotesStatus(recording.id, "Конспект готов");

    await sendLog("info", "summary_created", {
      id: recording.id
    });
  } catch (error) {
    console.error(error);

    setNotesStatus(
      recording.id,
      error.message || "Ошибка создания конспекта"
    );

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

    setHidden(notesOutput, true);
    setHidden(notesEditButton, true);
    setHidden(summaryButton, true);
    setHidden(notesEditor, false);
    setHidden(notesEditorActions, false);

    notesEditor.focus();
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
      await storage.updateRecording(recording);

      await sendLog("info", "summary_edited", {
        id: recording.id
      });

      await refreshRecordings();

      setNotesStatus(recording.id, "Конспект обновлён");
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

  notesList.innerHTML = "";

  notesEmpty.style.display = recordings.length ? "none" : "block";

  recordings.forEach((item) => {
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

    button.append(title, meta, state);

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
    notesOutput.innerHTML = renderMarkdown(recording.summary || "");  }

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