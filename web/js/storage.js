import { authHeaders, kickOutIfUnauthorized } from "./api.js";

const API_BASE = "/api/recordings";

let recordingsCache = [];

export async function loadRecordings() {
  try {
    const response = await fetch(API_BASE, {
      headers: authHeaders()
    });

    if (!response.ok) {
      kickOutIfUnauthorized(response);
      throw new Error(`Failed to load recordings: ${response.status}`);
    }
    
    recordingsCache = await response.json();
    return recordingsCache;
  } catch (error) {
    console.error("loadRecordings error", error);
    return [];
  }
}

export async function saveRecording(recording, audioBlob) {
  const formData = new FormData();

  formData.append("id", recording.id);
  formData.append("title", recording.title || "");
  formData.append("duration", String(recording.duration || 0));
  formData.append("mimeType", recording.mimeType || "audio/webm");
  formData.append("text", recording.text || "");
  formData.append("summary", recording.summary || "");
  formData.append("source", recording.source || "recorded");
  formData.append("createdAt", String(recording.createdAt || Date.now()));

  if (recording.transcribedAt) {
    formData.append("transcribedAt", String(recording.transcribedAt));
  }

  if (recording.summarizedAt) {
    formData.append("summarizedAt", String(recording.summarizedAt));
  }

  if (audioBlob) {
    formData.append("audio", audioBlob, `recording.${recording.mimeType?.split("/")[1] || "webm"}`);
  }

  try {
    const response = await fetch(API_BASE, {
      method: "POST",
      headers: authHeaders(),
      body: formData
    });

    if (!response.ok) {
      throw new Error(`Failed to save recording: ${response.status}`);
    }

    const saved = await response.json();
    recordingsCache.unshift(saved);
    return saved;
  } catch (error) {
    console.error("saveRecording error", error);
    throw error;
  }
}

export async function updateRecording(id, updates) {
  try {
    const response = await fetch(`${API_BASE}/${id}`, {
      method: "PUT",
      headers: authHeaders("application/json"),
      body: JSON.stringify(updates)
    });

    if (!response.ok) {
      throw new Error(`Failed to update recording: ${response.status}`);
    }

    const index = recordingsCache.findIndex((r) => r.id === id);

    if (index !== -1) {
      Object.assign(recordingsCache[index], updates);
    }

    return recordingsCache[index];
  } catch (error) {
    console.error("updateRecording error", error);
    throw error;
  }
}

export async function deleteRecording(id) {
  try {
    const response = await fetch(`${API_BASE}/${id}`, {
      method: "DELETE",
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(`Failed to delete recording: ${response.status}`);
    }

    recordingsCache = recordingsCache.filter((r) => r.id !== id);
  } catch (error) {
    console.error("deleteRecording error", error);
    throw error;
  }
}

export async function getAudioBlob(id) {
  try {
    const response = await fetch(`${API_BASE}/${id}/audio`, {
      headers: authHeaders()
    });

    if (!response.ok) {
      throw new Error(`Failed to load audio: ${response.status}`);
    }

    return await response.blob();
  } catch (error) {
    console.error("getAudioBlob error", error);
    throw error;
  }
}

export async function initStorage() {
  return true;
}