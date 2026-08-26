import { getToken, logout } from "./auth.js";

export function authHeaders(contentType) {
    const headers = {};

  if (contentType) {
    headers["Content-Type"] = contentType;
  }

  const token = getToken();

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  return headers;
}

export function kickOutIfUnauthorized(response) {
  if (response.status === 401) {
    logout();
  }
}

export async function sendLog(level, message, context = {}) {
  try {
    await fetch("/api/logs", {
      method: "POST",
      headers: authHeaders("application/json"),
      body: JSON.stringify({
        level,
        message,
        context
      })
    });
  } catch (error) {
    console.warn("Failed to send log", error);
  }
}

export async function transcribeBlob(blob) {
  const wavBlob = await blobToWav16kMono(blob);

  const formData = new FormData();
  formData.append("file", wavBlob, "recording.wav");

  const response = await fetch("/api/transcribe", {
    method: "POST",
    headers: authHeaders(),
    body: formData
  });

  kickOutIfUnauthorized(response);

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Ошибка сервера: ${response.status}`);
  }

  if (!data.text) {
    throw new Error("Сервер вернул пустой текст распознавания");
  }

  return data.text;
}

export async function summarizeText(text, detail, onProgress) {
  const response = await fetch("/api/summarize", {
    method: "POST",
    headers: authHeaders("application/json"),
    body: JSON.stringify({ text, detail })
  });

  kickOutIfUnauthorized(response);

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Ошибка сервера: ${response.status}`);
  }

  const operationId = data.operationId;
  if (!operationId) {
    throw new Error("Сервер не вернул operationId");
  }

  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const statusResponse = await fetch(
      `/api/summarize-status?id=${encodeURIComponent(operationId)}`,
      { headers: authHeaders() }
    );

    kickOutIfUnauthorized(statusResponse);

    const status = await statusResponse.json().catch(() => ({}));

    if (!statusResponse.ok) {
      throw new Error(status.error || `Ошибка сервера: ${statusResponse.status}`);
    }

    if (onProgress && status.stage) {
      onProgress({ stage: status.stage, progress: status.progress });
    }

    if (status.status === "done" && status.result) {
      if (!status.result.summary) {
        throw new Error("Сервер вернул пустой конспект");
      }
      return {
        cleaned: status.result.cleaned,
        summary: status.result.summary
      };
    }

    if (status.status === "error") {
      throw new Error(status.error || "Ошибка создания конспекта");
    }
  }
}

async function blobToWav16kMono(blob) {
  const arrayBuffer = await blob.arrayBuffer();

  const AudioContextClass =
    window.AudioContext ||
    window.webkitAudioContext;

  if (!AudioContextClass) {
    throw new Error("AudioContext не поддерживается браузером");
  }

  const audioContext = new AudioContextClass();

  const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

  await audioContext.close();

  const targetSampleRate = 16000;
  const length = Math.max(
    1,
    Math.ceil(audioBuffer.duration * targetSampleRate)
  );

  const OfflineAudioContextClass =
    window.OfflineAudioContext ||
    window.webkitOfflineAudioContext;

  if (!OfflineAudioContextClass) {
    throw new Error("OfflineAudioContext не поддерживается браузером");
  }

  const offlineContext = new OfflineAudioContextClass(
    1,
    length,
    targetSampleRate
  );

  const source = offlineContext.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(offlineContext.destination);
  source.start();

  const renderedBuffer = await offlineContext.startRendering();

  return encodeWav(renderedBuffer);
}

function encodeWav(audioBuffer) {
  const numChannels = 1;
  const sampleRate = audioBuffer.sampleRate;
  const data = audioBuffer.getChannelData(0);

  const buffer = new ArrayBuffer(44 + data.length * 2);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + data.length * 2, true);
  writeString(view, 8, "WAVE");

  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);

  writeString(view, 36, "data");
  view.setUint32(40, data.length * 2, true);

  let offset = 44;

  for (let i = 0; i < data.length; i++, offset += 2) {
    const sample = Math.max(-1, Math.min(1, data[i]));

    view.setInt16(
      offset,
      sample < 0 ? sample * 0x8000 : sample * 0x7fff,
      true
    );
  }

  return new Blob([view], {
    type: "audio/wav"
  });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}