import { sendLog, authHeaders } from "./api.js";
import { requireAuth, bindLogout } from "./auth.js";

const MAX_LEN = 100;

const createNoteButton = document.getElementById("createNoteButton");
const themeTabs = document.getElementById("themeTabs");
const notesList = document.getElementById("notesList");
const notesEmpty = document.getElementById("notesEmpty");
const notesListTitle = document.getElementById("notesListTitle");
const notesDetailEmpty = document.getElementById("notesDetailEmpty");
const notesDetail = document.getElementById("notesDetail");
const noteTitle = document.getElementById("noteTitle");
const savedIndicator = document.getElementById("savedIndicator");
const noteContent = document.getElementById("noteContent");

const modalOverlay = document.getElementById("noteModalOverlay");
const noteTitleInput = document.getElementById("noteTitleInput");
const noteThemeInput = document.getElementById("noteThemeInput");
const noteDescInput = document.getElementById("noteDescInput");
const noteTitleError = document.getElementById("noteTitleError");
const noteThemeError = document.getElementById("noteThemeError");
const noteDescError = document.getElementById("noteDescError");
const noteSaveButton = document.getElementById("noteSaveButton");
const noteCancelModal = document.getElementById("noteCancelModal");

let notes = [];
let selectedThemeKey = null;
let selectedNoteId = null;
let autosaveTimer = null;
let deleteArmedId = null;
let deleteArmedTimeout = null;
let editingNote = null;
let searchQuery = "";

bindLogout();

if (requireAuth()) {
  init();
}
async function init() {
  bindModal();
  bindEditor();
  bindSearch();

  try {
    notes = await fetchNotes();
  } catch (error) {
    console.error(error);
    showNotification("Не удалось загрузить заметки");
    await sendLog("error", "notes_load_error", { error: String(error) });
  }

  ensureSelection();
  renderAll();
}

async function fetchNotes() {
  const response = await fetch("/api/notes", { headers: authHeaders() });
  if (!response.ok) {
    throw new Error(`Failed to load notes: ${response.status}`);
  }
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

async function createNoteOnServer(note) {
  const response = await fetch("/api/notes", {
    method: "POST",
    headers: authHeaders("application/json"),
    body: JSON.stringify(note)
  });
  if (!response.ok) {
    throw new Error(`Failed to create note: ${response.status}`);
  }
  return await response.json();
}

async function updateNoteOnServer(id, note) {
  const response = await fetch(`/api/notes/${id}`, {
    method: "PUT",
    headers: authHeaders("application/json"),
    body: JSON.stringify(note)
  });
  if (!response.ok) {
    throw new Error(`Failed to update note: ${response.status}`);
  }
  return await response.json();
}

async function deleteNoteOnServer(id) {
  const response = await fetch(`/api/notes/${id}`, {
    method: "DELETE",
    headers: authHeaders()
  });
  if (!response.ok) {
    throw new Error(`Failed to delete note: ${response.status}`);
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
  setTimeout(() => notification.classList.add("show"), 10);
  setTimeout(() => {
    notification.classList.remove("show");
    setTimeout(() => notification.remove(), 300);
  }, 3000);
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

function themeKey(theme) {
  return (theme || "").trim().toLowerCase();
}

function formatDateTime(timestamp) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

function formatTimeHM(timestamp) {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}

function getGroups() {
  const groups = [];
  const byKey = new Map();

  const sorted = notes.slice().sort((a, b) => a.createdAt - b.createdAt);

  for (const note of sorted) {
    const key = themeKey(note.theme);

    if (!byKey.has(key)) {
      const group = {
        key,
        label: key === "" ? "Без темы" : (note.theme || "").trim(),
        notes: [],
        firstCreatedAt: note.createdAt
      };

      byKey.set(key, group);
      groups.push(group);
    }

    byKey.get(key).notes.push(note);
  }

  groups.sort((a, b) => {
    if (a.key === "") return -1;
    if (b.key === "") return 1;
    return a.firstCreatedAt - b.firstCreatedAt;
  });

  return groups;
}

function matchesSearch(note) {
  if (!searchQuery) {
    return true;
  }

  return (
    (note.title || "").toLowerCase().includes(searchQuery) ||
    (note.theme || "").toLowerCase().includes(searchQuery) ||
    (note.description || "").toLowerCase().includes(searchQuery) ||
    (note.content || "").toLowerCase().includes(searchQuery)
  );
}

function currentList() {
  const group = getGroups().find((g) => g.key === selectedThemeKey);

  if (!group) {
    return [];
  }

  return group.notes
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter(matchesSearch);
}

function bindSearch() {
  const input = document.querySelector(".search-input");

  if (!input) {
    return;
  }

  input.addEventListener("input", () => {
    searchQuery = input.value.trim().toLowerCase();
    renderAll();
  });
}

function ensureSelection() {
  const groups = getGroups();

  if (groups.length === 0) {
    selectedThemeKey = null;
    selectedNoteId = null;
    return;
  }

  if (selectedThemeKey === null || !groups.some((g) => g.key === selectedThemeKey)) {
    selectedThemeKey = groups[0].key;
  }

  const list = currentList();

  if (!selectedNoteId || !list.some((n) => n.id === selectedNoteId)) {
    selectedNoteId = list.length ? list[0].id : null;
  }
}

function renderAll() {
  renderThemeTabs();
  renderNotesList();
  renderDetail();
}

function renderThemeTabs() {
  if (!themeTabs) {
    return;
  }

  themeTabs.innerHTML = "";

  for (const group of getGroups()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tab-button" + (group.key === selectedThemeKey ? " active" : "");
    button.textContent = group.label;

    button.addEventListener("click", () => {
      selectedThemeKey = group.key;

      const list = currentList();
      selectedNoteId = list.length ? list[0].id : null;

      renderAll();
    });

    themeTabs.appendChild(button);
  }
}

function renderNotesList() {
  if (!notesList || !notesEmpty) {
    return;
  }

  notesList.innerHTML = "";

  const group = getGroups().find((g) => g.key === selectedThemeKey);
  const list = currentList();

  if (notesListTitle) {
    notesListTitle.textContent = group ? group.label : "Заметки";
  }

  notesEmpty.style.display = list.length ? "none" : "block";
  notesEmpty.textContent = notes.length
    ? "В этой теме пока нет заметок"
    : "Пока нет заметок";

  list.forEach((note) => {
    notesList.appendChild(createNoteItem(note));
  });
}

function createNoteItem(note) {
  const article = document.createElement("article");
  article.className = "note-item" + (note.id === selectedNoteId ? " selected" : "");

  const select = document.createElement("button");
  select.type = "button";
  select.className = "note-select";

  const title = document.createElement("div");
  title.className = "list-title";
  title.textContent = note.title;

  select.appendChild(title);

  if (note.description && note.description.trim()) {
    const desc = document.createElement("div");
    desc.className = "list-state";
    desc.textContent = note.description;
    select.appendChild(desc);
  }

  const meta = document.createElement("div");
  meta.className = "list-meta";
  meta.textContent = formatDateTime(note.createdAt);
  select.appendChild(meta);

  select.addEventListener("click", () => {
    selectedNoteId = note.id;
    renderNotesList();
    renderDetail();
  });

  const renameButton = document.createElement("button");
  renameButton.type = "button";
  renameButton.className = "btn btn-rename";
  renameButton.textContent = "✎";
  renameButton.title = "Редактировать";
  renameButton.addEventListener("click", () => {
    openModal(note);
  });

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "btn btn-delete";
  deleteButton.textContent = "✕";
  deleteButton.title = "Удалить";
  deleteButton.addEventListener("click", () => {
    handleDelete(note, deleteButton);
  });

  article.append(select, renameButton, deleteButton);

  return article;
}

async function handleDelete(note, button) {
  if (deleteArmedId === note.id) {
    clearTimeout(deleteArmedTimeout);
    deleteArmedId = null;

    try {
      await deleteNoteOnServer(note.id);
      notes = notes.filter((n) => n.id !== note.id);
    } catch (error) {
      console.error(error);
      showNotification("Не удалось удалить заметку");
      return;
    }

    if (selectedNoteId === note.id) {
      selectedNoteId = null;
    }

    ensureSelection();
    renderAll();

    sendLog("info", "note_deleted", { id: note.id });
    return;
  }

  deleteArmedId = note.id;
  button.textContent = "Точно?";

  clearTimeout(deleteArmedTimeout);
  deleteArmedTimeout = setTimeout(() => {
    deleteArmedId = null;
    renderNotesList();
  }, 3000);
}

function renderDetail() {
  const note = notes.find((n) => n.id === selectedNoteId);

  if (!note || !notesDetail || !notesDetailEmpty) {
    if (notesDetailEmpty) notesDetailEmpty.hidden = false;
    if (notesDetail) notesDetail.hidden = true;
    return;
  }

  notesDetailEmpty.hidden = true;
  notesDetail.hidden = false;

  if (noteTitle) {
    noteTitle.textContent = note.title;
  }

  if (savedIndicator) {
    savedIndicator.textContent =
      "Сохранено " + formatTimeHM(note.updatedAt || note.createdAt);
  }

  if (noteContent && document.activeElement !== noteContent) {
    noteContent.value = note.content || "";
  }
}

function bindEditor() {
  if (!noteContent) {
    return;
  }

  noteContent.addEventListener("input", () => {
    const note = notes.find((n) => n.id === selectedNoteId);

    if (!note) {
      return;
    }

    if (savedIndicator) {
      savedIndicator.textContent = "Сохранение...";
    }

    clearTimeout(autosaveTimer);

    autosaveTimer = setTimeout(async () => {
      note.content = noteContent.value;
      note.updatedAt = Date.now();

      try {
        await updateNoteOnServer(note.id, note);
        if (savedIndicator) {
          savedIndicator.textContent =
            "Сохранено " + formatTimeHM(note.updatedAt);
        }
      } catch (error) {
        console.error(error);
        if (savedIndicator) {
          savedIndicator.textContent = "Ошибка сохранения";
        }
        await sendLog("error", "note_autosave_error", {
          id: note.id,
          error: String(error)
        });
      }
    }, 500);
  });
}

function bindModal() {
  if (createNoteButton) {
    createNoteButton.addEventListener("click", () => {
      openModal(null);
    });
  }

  if (noteCancelModal) {
    noteCancelModal.addEventListener("click", closeModal);
  }

  if (modalOverlay) {
    modalOverlay.addEventListener("click", (event) => {
      if (event.target === modalOverlay) {
        closeModal();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modalOverlay && !modalOverlay.hidden) {
      closeModal();
    }
  });

  if (noteTitleInput) {
    noteTitleInput.addEventListener("input", () => {
      const length = noteTitleInput.value.trim().length;

      if (length > MAX_LEN) {
        setFieldError(noteTitleInput, noteTitleError, "Больше 100 символов");
      } else {
        clearFieldError(noteTitleInput, noteTitleError);
      }

      validateModal();
    });

    noteTitleInput.addEventListener("blur", () => {
      if (!noteTitleInput.value.trim()) {
        setFieldError(noteTitleInput, noteTitleError, "Название обязательно");
      }
    });
  }

  if (noteThemeInput) {
    noteThemeInput.addEventListener("input", () => {
      if (noteThemeInput.value.trim().length > MAX_LEN) {
        setFieldError(noteThemeInput, noteThemeError, "Больше 100 символов");
      } else {
        clearFieldError(noteThemeInput, noteThemeError);
      }

      validateModal();
    });
  }

  if (noteDescInput) {
    noteDescInput.addEventListener("input", () => {
      if (noteDescInput.value.trim().length > MAX_LEN) {
        setFieldError(noteDescInput, noteDescError, "Больше 100 символов");
      } else {
        clearFieldError(noteDescInput, noteDescError);
      }

      validateModal();
    });
  }

  if (noteSaveButton) {
    noteSaveButton.addEventListener("click", saveNote);
  }
}

function setFieldError(input, errorEl, message) {
  if (input) input.classList.add("input-invalid");
  if (errorEl) errorEl.textContent = message;
}

function clearFieldError(input, errorEl) {
  if (input) input.classList.remove("input-invalid");
  if (errorEl) errorEl.textContent = "";
}

function validateModal() {
  const titleLength = noteTitleInput ? noteTitleInput.value.trim().length : 0;
  const themeLength = noteThemeInput ? noteThemeInput.value.trim().length : 0;
  const descLength = noteDescInput ? noteDescInput.value.trim().length : 0;

  const valid =
    titleLength > 0 &&
    titleLength <= MAX_LEN &&
    themeLength <= MAX_LEN &&
    descLength <= MAX_LEN;

  if (noteSaveButton) {
    noteSaveButton.disabled = !valid;
  }

  return valid;
}

function openModal(note) {
  editingNote = note || null;

  if (noteTitleInput) noteTitleInput.value = note ? note.title : "";
  if (noteThemeInput) noteThemeInput.value = note ? (note.theme || "") : "";
  if (noteDescInput) noteDescInput.value = note ? (note.description || "") : "";

  clearFieldError(noteTitleInput, noteTitleError);
  clearFieldError(noteThemeInput, noteThemeError);
  clearFieldError(noteDescInput, noteDescError);

  const heading = modalOverlay
    ? modalOverlay.querySelector(".section-title")
    : null;

  if (heading) {
    heading.textContent = note ? "Редактирование заметки" : "Новая заметка";
  }

  validateModal();

  if (modalOverlay) modalOverlay.hidden = false;

  if (noteTitleInput) noteTitleInput.focus();
}

function closeModal() {
  if (modalOverlay) modalOverlay.hidden = true;

  editingNote = null;
}

async function saveNote() {
    if (!validateModal()) {
    if (noteTitleInput && !noteTitleInput.value.trim()) {
      setFieldError(noteTitleInput, noteTitleError, "Название обязательно");
    }
    return;
  }

  const title = noteTitleInput.value.trim();
  const theme = noteThemeInput.value.trim();
  const description = noteDescInput.value.trim();

   try {
    if (editingNote) {
      editingNote.title = title;
      editingNote.theme = theme;
      editingNote.description = description;
      editingNote.updatedAt = Date.now();

      await updateNoteOnServer(editingNote.id, editingNote);

      selectedThemeKey = themeKey(theme);
      selectedNoteId = editingNote.id;

      sendLog("info", "note_updated", { id: editingNote.id });
    } else {
      const now = Date.now();

      const note = {
        id: createId(),
        title,
        theme,
        description,
        content: "",
        createdAt: now,
        updatedAt: now
      };

      const created = await createNoteOnServer(note);
      notes.push(created);

      selectedThemeKey = themeKey(theme);
      selectedNoteId = created.id;

      sendLog("info", "note_created", {
        id: created.id,
        theme: theme || "(без темы)"
      });
    }
  } catch (error) {
    console.error(error);
    showNotification("Не удалось сохранить заметку");
    await sendLog("error", "note_save_error", { error: String(error) });
    return;
  }

  closeModal();
  ensureSelection();
  renderAll();

  if (noteContent) {
    noteContent.focus();
  }
}