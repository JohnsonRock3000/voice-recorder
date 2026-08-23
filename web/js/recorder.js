export class Recorder {
  constructor({ onStateChange, onError } = {}) {
    this.onStateChange = onStateChange;
    this.onError = onError;

    this.mediaRecorder = null;
    this.stream = null;
    this.audioContext = null;
    this.recordDestination = null;
    this.chunks = [];
    this.mimeType = "";
    this.nativeSampleRate = null;
  }

  get state() {
    return this.mediaRecorder ? this.mediaRecorder.state : "inactive";
  }

  getInfo() {
    return {
      nativeSampleRate: this.nativeSampleRate,
      contextSampleRate: this.audioContext
        ? this.audioContext.sampleRate
        : null,
      mimeType: this.mimeType || "default",
      audioBitsPerSecond: 192000,
      processing: this.recordDestination ? "filters+limiter" : "none"
    };
  }

  selectMimeType() {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm"
    ];

    for (const type of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    }

    return "";
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      throw new Error("Recording is not supported in this browser");
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1
      }
    });

    // Пункт 1: узнаём нативную частоту микрофона
    const track = this.stream.getAudioTracks()[0];
    const trackSettings = track ? track.getSettings() : {};
    this.nativeSampleRate = trackSettings.sampleRate || 48000;

    const AudioContextClass =
      window.AudioContext ||
      window.webkitAudioContext;

    if (AudioContextClass) {
      // Пункт 1: контекст на нативной частоте микрофона — без ресемплинга
      try {
        this.audioContext = new AudioContextClass({
          sampleRate: this.nativeSampleRate
        });
      } catch (error) {
        this.audioContext = new AudioContextClass();
      }

      await this.audioContext.resume();

      const source = this.audioContext.createMediaStreamSource(this.stream);

      const highpass = this.audioContext.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 100;

      const notch = this.audioContext.createBiquadFilter();
      notch.type = "notch";
      notch.frequency.value = 50;
      notch.Q.value = 0.8;

      const lowpass = this.audioContext.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 12000;

      // Пункт 5: лимитер против клиппинга
      const limiter = this.audioContext.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;

      this.recordDestination = this.audioContext.createMediaStreamDestination();

      source.connect(highpass);
      highpass.connect(notch);
      notch.connect(lowpass);
      lowpass.connect(limiter);
      limiter.connect(this.recordDestination);
    }

    this.mimeType = this.selectMimeType();

    // Пункт 2: высокий битрейт
    const options = {
      audioBitsPerSecond: 192000
    };

    if (this.mimeType) {
      options.mimeType = this.mimeType;
    }

    const recordStream = this.recordDestination
      ? this.recordDestination.stream
      : this.stream;

    this.mediaRecorder = new MediaRecorder(recordStream, options);
    this.chunks = [];

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    this.mediaRecorder.start();

    this.onStateChange?.("recording");
  }

  pause() {
    if (this.state !== "recording") {
      return;
    }

    this.mediaRecorder.pause();
    this.onStateChange?.("paused");
  }

  resume() {
    if (this.state !== "paused") {
      return;
    }

    this.mediaRecorder.resume();
    this.onStateChange?.("recording");
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || this.state === "inactive") {
        this.cleanup();
        resolve(null);
        return;
      }

      this.mediaRecorder.onstop = () => {
        const type = this.mimeType || "audio/webm";
        const blob = new Blob(this.chunks, { type });

        this.cleanup();
        resolve(blob);
      };

      try {
        this.mediaRecorder.stop();
      } catch (error) {
        this.onError?.(error);
        this.cleanup();
        resolve(null);
      }
    });
  }

  cleanup() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
    }

    if (this.audioContext) {
      this.audioContext.close();
    }

    this.mediaRecorder = null;
    this.stream = null;
    this.audioContext = null;
    this.recordDestination = null;
    this.chunks = [];

    this.onStateChange?.("inactive");
  }
}