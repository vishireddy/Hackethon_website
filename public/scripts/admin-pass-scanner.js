const scanner = document.querySelector("[data-pass-qr-scanner]");

if (scanner) {
  const status = scanner.querySelector("[data-scanner-status]");
  const video = scanner.querySelector("[data-scanner-video]");
  const startButton = scanner.querySelector("[data-scanner-start]");
  const stopButton = scanner.querySelector("[data-scanner-stop]");
  const manualForm = scanner.querySelector("[data-manual-scan-form]");
  const manualInput = scanner.querySelector("#pass-qr-manual-input");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let stream = null;
  let frameId = null;
  let scanning = false;
  let lastScanAt = 0;
  let lastRejectedPayload = "";

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function stopScanner() {
    scanning = false;
    if (frameId !== null) {
      cancelAnimationFrame(frameId);
      frameId = null;
    }
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    video.pause();
    video.srcObject = null;
    video.hidden = true;
    startButton.hidden = false;
    stopButton.hidden = true;
  }

  function openPassFromQr(value) {
    let scannedUrl;
    try {
      scannedUrl = new URL(value.trim());
    } catch {
      if (value !== lastRejectedPayload) {
        setStatus("That QR code is not a valid pass link. Please scan a participant pass.", true);
        lastRejectedPayload = value;
      }
      return false;
    }

    const expectedOrigin = new URL(scanner.dataset.expectedOrigin).origin;
    const validPassPath = /^\/admin\/passes\/check-in\/[A-Za-z0-9_-]{43}$/;
    if (
      scannedUrl.origin !== expectedOrigin ||
      scannedUrl.username ||
      scannedUrl.password ||
      scannedUrl.search ||
      scannedUrl.hash ||
      !validPassPath.test(scannedUrl.pathname)
    ) {
      if (value !== lastRejectedPayload) {
        setStatus("This QR code is not a valid pass for this event.", true);
        lastRejectedPayload = value;
      }
      return false;
    }

    stopScanner();
    setStatus("Pass found. Opening its check-in details…");
    window.location.assign(scannedUrl.href);
    return true;
  }

  function scanFrame() {
    if (!scanning) {
      return;
    }
    const now = performance.now();
    if (
      now - lastScanAt >= 120 &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      video.videoWidth > 0
    ) {
      lastScanAt = now;
      const scale = Math.min(1, 720 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const result = window.jsQR(image.data, image.width, image.height, {
        inversionAttempts: "attemptBoth",
      });
      if (result?.data && openPassFromQr(result.data)) {
        return;
      }
    }
    frameId = requestAnimationFrame(scanFrame);
  }

  startButton.addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("This browser cannot access a camera. Use HTTPS or paste the pass QR link below.", true);
      return;
    }
    if (typeof window.jsQR !== "function" || !context) {
      setStatus("The QR scanner could not load. Reload the page or paste the pass QR link below.", true);
      return;
    }

    startButton.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      video.srcObject = stream;
      await video.play();
      scanning = true;
      video.hidden = false;
      startButton.hidden = true;
      stopButton.hidden = false;
      setStatus("Camera is on. Point it at a participant's pass QR code.");
      frameId = requestAnimationFrame(scanFrame);
    } catch (error) {
      stopScanner();
      if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
        setStatus("Camera permission was denied. Allow camera access in your browser settings or paste the pass QR link below.", true);
      } else if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
        setStatus("No camera was found. Paste the pass QR link below to continue.", true);
      } else {
        setStatus(`Could not start the camera: ${error.message}`, true);
      }
    } finally {
      startButton.disabled = false;
    }
  });

  stopButton.addEventListener("click", () => {
    stopScanner();
    setStatus("Camera stopped. Start it again when you're ready to scan.");
  });

  manualForm.addEventListener("submit", (event) => {
    event.preventDefault();
    openPassFromQr(manualInput.value);
  });
  manualInput.addEventListener("input", () => {
    lastRejectedPayload = "";
  });

  window.addEventListener("pagehide", stopScanner);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && scanning) {
      stopScanner();
      setStatus("Camera paused when the page was hidden. Start it again to scan.");
    }
  });
}
