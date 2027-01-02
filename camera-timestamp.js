(() => {
  "use strict";
  const mobileOnly = window.matchMedia("(max-width: 760px), (max-height: 600px) and (pointer: coarse)");
  const openButton = document.getElementById("mobileCameraTimestamp");
  const panel = document.getElementById("cameraTimestampPanel");
  if (!openButton || !panel) return;

  const video = panel.querySelector("#cameraTimestampVideo");
  const overlay = panel.querySelector("#cameraTimestampOverlay");
  const status = panel.querySelector("#cameraTimestampStatus");
  const photoButton = panel.querySelector("#cameraTakePhoto");
  const recordButton = panel.querySelector("#cameraRecordVideo");
  const stopButton = panel.querySelector("#cameraStopVideo");
  const closeButton = panel.querySelector("#cameraTimestampClose");
  const switchButton = panel.querySelector("#cameraSwitchFacing");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  let stream = null;
  let recorder = null;
  let chunks = [];
  let animationFrame = 0;
  let facingMode = "environment";
  let locationText = "ទីតាំងមិនទាន់អាចកំណត់បាន";
  let coordinatesText = "មិនមាន GPS";
  let locationReady = false;
  let recordingStartedAt = 0;

  const setStatus = (message, isError = false) => {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  };
  const pad = value => String(value).padStart(2, "0");
  const getTimestamp = () => {
    const now = new Date();
    return {
      date: new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Phnom_Penh", day: "2-digit", month: "2-digit", year: "numeric"
      }).format(now),
      time: new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Phnom_Penh", hour: "2-digit", minute: "2-digit", second: "2-digit",
        hour12: true
      }).format(now)
    };
  };
  const overlayLines = () => {
    const stamp = getTimestamp();
    return [
      "DATE: " + stamp.date,
      "TIME: " + stamp.time,
      "LOCATION: " + locationText,
      "GPS: " + coordinatesText
    ];
  };
  const renderOverlay = () => {
    overlay.replaceChildren();
    overlayLines().forEach(line => {
      const row = document.createElement("span");
      row.textContent = line;
      overlay.appendChild(row);
    });
  };
  const updateOverlay = () => {
    renderOverlay();
    if (panel.classList.contains("is-open")) window.setTimeout(updateOverlay, 1000);
  };
  const resolveLocation = async () => {
    if (!("geolocation" in navigator)) {
      locationText = "GPS មិនត្រូវបានគាំទ្រ";
      coordinatesText = "មិនមាន GPS";
      renderOverlay();
      return;
    }
    setStatus("កំពុងស្វែងរកទីតាំង GPS...");
    navigator.geolocation.getCurrentPosition(async position => {
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      coordinatesText = latitude.toFixed(6) + ", " + longitude.toFixed(6);
      locationText = "ទីតាំង GPS បានកំណត់";
      locationReady = true;
      renderOverlay();
      setStatus("បានកំណត់ទីតាំង GPS រួចរាល់។");
      try {
        const url = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" +
          encodeURIComponent(latitude) + "&lon=" + encodeURIComponent(longitude) + "&zoom=10";
        const response = await fetch(url, { headers: { "Accept": "application/json" } });
        if (response.ok) {
          const result = await response.json();
          const address = result.address || {};
          const place = address.village || address.town || address.city || address.suburb ||
            address.county || address.state || "";
          const country = address.country || "";
          locationText = [place, country].filter(Boolean).join(", ") || "ទីតាំង GPS បានកំណត់";
          renderOverlay();
        }
      } catch (error) {
        // Coordinates remain available even if reverse geocoding is unavailable.
      }
    }, error => {
      locationText = error.code === 1 ? "មិនបានអនុញ្ញាត Location" : "មិនអាចកំណត់ទីតាំងបាន";
      coordinatesText = "មិនមាន GPS";
      locationReady = false;
      renderOverlay();
      setStatus("សូមអនុញ្ញាត Location ដើម្បីបង្ហាញទីតាំង និង GPS។", true);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };
  const drawTimestamp = (target, width, height) => {
    const lines = overlayLines();
    const fontSize = Math.max(18, Math.round(width * 0.027));
    const lineHeight = Math.round(fontSize * 1.55);
    const padding = Math.round(fontSize * 0.7);
    const inset = Math.max(10, Math.round(width * 0.01));
    target.save();
    target.font = "600 " + fontSize + "px Arial, sans-serif";
    const textWidth = Math.max(...lines.map(line => target.measureText(line).width));
    const boxWidth = Math.min(width - inset * 2, textWidth + padding * 2);
    const boxHeight = lineHeight * lines.length + padding * 2;
    const boxLeft = inset;
    const boxTop = Math.max(inset, height - boxHeight - inset);
    target.fillStyle = "rgba(0,0,0,.58)";
    target.fillRect(boxLeft, boxTop, boxWidth, boxHeight);
    target.fillStyle = "#fff";
    target.textBaseline = "top";
    lines.forEach((line, index) => {
      target.fillText(line, boxLeft + padding, boxTop + padding + index * lineHeight, boxWidth - padding * 2);
    });
    target.restore();
  };
  // Match the saved media orientation to the phone's current camera view.
  // Some mobile browsers keep the camera track in portrait dimensions after
  // the phone is turned sideways, so rotate those frames before stamping.
  const getCaptureGeometry = () => {
    const sourceWidth = video.videoWidth || 1280;
    const sourceHeight = video.videoHeight || 720;
    // In iOS Home Screen PWAs, the orientation media query can remain stale
    // after rotating the handset. The camera stage is laid out by the actual
    // visible viewport, so use its dimensions as the primary orientation
    // signal. Fall back to viewport/screen measurements before layout settles.
    const stage = video.parentElement;
    const stageWidth = stage?.clientWidth || 0;
    const stageHeight = stage?.clientHeight || 0;
    const landscape = stageWidth && stageHeight
      ? stageWidth > stageHeight
      : (window.innerWidth > window.innerHeight ||
        (window.screen?.orientation?.type || "").startsWith("landscape") ||
        Math.abs(window.orientation || 0) === 90);
    const sourceLandscape = sourceWidth > sourceHeight;
    const rotate = landscape !== sourceLandscape;
    return {
      width: rotate ? sourceHeight : sourceWidth,
      height: rotate ? sourceWidth : sourceHeight,
      rotate,
      rotation: sourceLandscape ? -Math.PI / 2 : Math.PI / 2
    };
  };
  const drawCameraFrame = (target, geometry) => {
    target.clearRect(0, 0, geometry.width, geometry.height);
    if (geometry.rotate) {
      target.save();
      if (geometry.rotation < 0) {
        target.translate(0, geometry.height);
        target.rotate(geometry.rotation);
      } else {
        target.translate(geometry.width, 0);
        target.rotate(geometry.rotation);
      }
      target.drawImage(video, 0, 0, geometry.height, geometry.width);
      target.restore();
    } else {
      target.drawImage(video, 0, 0, geometry.width, geometry.height);
    }
  };
  // Rotate the live preview itself when the browser keeps a portrait
  // camera track while the handset is held landscape (or vice versa).
  // The video element and timestamp overlay then share the same visible frame.
  const syncVideoPreviewOrientation = () => {
    const stage = video.parentElement;
    if (!stage || !video.videoWidth || !video.videoHeight) return;
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    if (!stageWidth || !stageHeight) return;

    const geometry = getCaptureGeometry();
    if (!geometry.rotate) {
      video.style.position = "relative";
      video.style.left = "auto";
      video.style.top = "auto";
      video.style.width = "100%";
      video.style.height = "100%";
      video.style.transform = "none";
      return;
    }

    // Before rotation, size the video to the inverse stage dimensions.
    // Rotating that rectangle around its center makes the camera image fill
    // the landscape/portrait stage without stretching or cropping.
    video.style.position = "absolute";
    video.style.left = "50%";
    video.style.top = "50%";
    const scale = Math.min(stageWidth / geometry.width, stageHeight / geometry.height);
    video.style.width = geometry.height * scale + "px";
    video.style.height = geometry.width * scale + "px";
    video.style.transform = "translate(-50%, -50%) rotate(" +
      (geometry.rotation * 180 / Math.PI) + "deg)";
  };
  const updateOverlayPosition = () => {
    const stage = video.parentElement;
    if (!stage || !overlay) return;
    syncVideoPreviewOrientation();
    const stageRect = stage.getBoundingClientRect();
    const videoRect = video.getBoundingClientRect();
    const inset = 10;
    if (videoRect.width <= 0 || videoRect.height <= 0) return;

    // getBoundingClientRect() includes the preview's CSS rotation, so the
    // overlay is positioned against the exact frame visible to the user.
    const geometry = getCaptureGeometry();
    const scale = Math.min(videoRect.width / geometry.width, videoRect.height / geometry.height);
    const frameWidth = geometry.width * scale;
    const frameHeight = geometry.height * scale;
    const frameLeft = videoRect.left - stageRect.left + (videoRect.width - frameWidth) / 2;
    const frameTop = videoRect.top - stageRect.top + (videoRect.height - frameHeight) / 2;
    const frameBottom = frameTop + frameHeight;
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width || window.innerWidth;
    const viewportHeight = viewport?.height || window.innerHeight;
    const screenLandscape = viewportWidth > viewportHeight ||
      window.innerWidth > window.innerHeight ||
      (window.screen?.orientation?.type || "").startsWith("landscape") ||
      Math.abs(window.orientation || 0) === 90;
    const landscape = screenLandscape || geometry.width > geometry.height;

    // Use the actual phone viewport as well as the camera frame. In iOS
    // Home Screen PWAs, the camera stage can retain portrait layout metrics
    // even while the visible camera preview has rotated to landscape.
    overlay.classList.toggle("is-landscape", landscape);
    overlay.style.left = Math.max(0, frameLeft + inset) + "px";
    overlay.style.right = "auto";
    overlay.style.top = "auto";
    overlay.style.bottom = Math.max(0, stageRect.height - frameBottom + inset) + "px";
    overlay.style.width = landscape ? Math.max(100, frameWidth - inset * 2) + "px" : "auto";
    overlay.style.maxWidth = Math.max(100, frameWidth - inset * 2) + "px";
  };
  let recordingGeometry = null;
  const drawVideoFrame = () => {
    if (!stream || video.readyState < 2 || !recorder || recorder.state !== "recording") return;
    // Re-read the real camera/stage geometry while recording so turning the
    // phone between portrait and landscape also updates the saved video.
    recordingGeometry = getCaptureGeometry();
    if (canvas.width !== recordingGeometry.width || canvas.height !== recordingGeometry.height) {
      canvas.width = recordingGeometry.width;
      canvas.height = recordingGeometry.height;
    }
    drawCameraFrame(context, recordingGeometry);
    drawTimestamp(context, canvas.width, canvas.height);
    animationFrame = requestAnimationFrame(drawVideoFrame);
  };
  const stopTracks = () => {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
  };
  const closePanel = () => {
    if (recorder && recorder.state === "recording") recorder.stop();
    stopTracks();
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("camera-timestamp-open");
    openButton.focus({ preventScroll: true });
  };
  const findCameraDevice = async (mode, excludeDeviceId = "") => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter(device => device.kind === "videoinput" && device.deviceId);
      const pattern = mode === "environment"
        ? /(back|rear|environment|world|ក្រោយ)/i
        : /(front|user|facetime|មុខ)/i;
      // Do not guess based on device order: phones may expose several
      // rear lenses, so an unlabeled alternative is not necessarily front-facing.
      return cameras.find(device => device.deviceId !== excludeDeviceId && pattern.test(device.label)) || null;
    } catch (error) {
      return null;
    }
  };
  const startCamera = async (requestedMode = facingMode, requestedDeviceId = "") => {
    if (!mobileOnly.matches) {
      setStatus("មុខងារនេះអាចប្រើបានតែលើទូរស័ព្ទ។", true);
      return false;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("Browser នេះមិនគាំទ្រកាមេរ៉ាទេ។ សូមប្រើ HTTPS និង Browser ថ្មី។", true);
      return false;
    }
    const previousStream = stream;
    let nextStream = null;
    try {
      setStatus("កំពុងបើកកាមេរ៉ា...");
      const videoConstraints = {
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      };
      if (requestedDeviceId) videoConstraints.deviceId = { exact: requestedDeviceId };
      else videoConstraints.facingMode = { exact: requestedMode };
      try {
        // Keep the existing microphone track during a camera-only switch.
        nextStream = await navigator.mediaDevices.getUserMedia({ audio: previousStream ? false : true, video: videoConstraints });
      } catch (firstError) {
        // Prefer the browser's exact front/rear constraint. Use device labels
        // only as a fallback, and never guess from device enumeration order.
        if (requestedDeviceId) throw firstError;
        const previousDeviceId = previousStream?.getVideoTracks?.()[0]?.getSettings?.().deviceId || "";
        const device = await findCameraDevice(requestedMode, previousDeviceId);
        if (!device) throw firstError;
        nextStream = await navigator.mediaDevices.getUserMedia({
          audio: previousStream ? false : true,
          video: {
            deviceId: { exact: device.deviceId },
            width: { ideal: 1920 },
            height: { ideal: 1080 }
          }
        });
      }
      const nextTrack = nextStream.getVideoTracks()[0];
      const actualSettings = nextTrack?.getSettings?.() || {};
      if (actualSettings.facingMode && actualSettings.facingMode !== requestedMode) {
        throw new Error("Browser បានបើកកាមេរ៉ាមិនត្រូវនឹងទិសដែលបានស្នើសុំ។");
      }
      if (requestedDeviceId && actualSettings.deviceId && actualSettings.deviceId !== requestedDeviceId) {
        throw new Error("Browser បានបើក Camera Device មិនត្រូវនឹងឧបករណ៍ដែលបានជ្រើសរើស។");
      }
      // Reuse the already-authorized microphone while replacing only the
      // camera track; this avoids opening a second microphone during switch.
      if (previousStream) {
        const previousAudioTrack = previousStream.getAudioTracks()[0];
        if (previousAudioTrack) nextStream.addTrack(previousAudioTrack);
      }
      video.srcObject = nextStream;
      await video.play();
      stream = nextStream;
      facingMode = requestedMode;
      if (previousStream && previousStream !== nextStream) {
        previousStream.getVideoTracks().forEach(track => track.stop());
      }
      refreshCameraLayout();
      photoButton.disabled = false;
      recordButton.disabled = false;
      switchButton.disabled = false;
      setStatus("កាមេរ៉ារួចរាល់។ ជ្រើសរើស Photo ឬ Video។");
      void resolveLocation();
      updateOverlay();
      return true;
    } catch (error) {
      if (nextStream && nextStream !== previousStream) {
        const previousTracks = previousStream ? previousStream.getTracks() : [];
        nextStream.getTracks().forEach(track => {
          if (!previousTracks.includes(track)) track.stop();
        });
      }
      stream = previousStream;
      if (previousStream) {
        video.srcObject = previousStream;
        try { await video.play(); } catch (playError) { /* Keep the previous stream available for recovery. */ }
      } else {
        video.srcObject = null;
      }
      photoButton.disabled = !previousStream;
      recordButton.disabled = !previousStream;
      switchButton.disabled = !previousStream;
      setStatus(error.name === "NotAllowedError"
        ? "សូមអនុញ្ញាត Camera និង Microphone ក្នុង Browser។"
        : "មិនអាចបើកកាមេរ៉ាដែលបានជ្រើសរើសបានទេ៖ " + error.message, true);
      return false;
    }
  };
  const saveBlob = async (blob, filename) => {
    const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({ files: [file], title: "Family Finance Camera Timestamp" });
        setStatus("បានបើក Share ដើម្បីរក្សាទុកឯកសារ។");
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    setStatus("បានរៀបចំឯកសារសម្រាប់រក្សាទុកក្នុងទូរស័ព្ទ។");
  };
  const takePhoto = async () => {
    if (!stream || !video.videoWidth) return;
    const geometry = getCaptureGeometry();
    canvas.width = geometry.width;
    canvas.height = geometry.height;
    drawCameraFrame(context, geometry);
    drawTimestamp(context, canvas.width, canvas.height);
    canvas.toBlob(async blob => {
      if (!blob) return setStatus("មិនអាចបង្កើតរូបភាពបានទេ។", true);
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      await saveBlob(blob, "Family-Finance-Photo-" + stamp + ".jpg");
    }, "image/jpeg", 0.94);
  };
  const startRecording = () => {
    if (!stream || !canvas.captureStream || !window.MediaRecorder) {
      setStatus("Browser នេះមិនគាំទ្រការថតវីដេអូជាមួយ Timestamp ទេ។", true);
      return;
    }
    recordingGeometry = getCaptureGeometry();
    canvas.width = recordingGeometry.width;
    canvas.height = recordingGeometry.height;
    const canvasStream = canvas.captureStream(30);
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) canvasStream.addTrack(audioTrack);
    const mimeType = ["video/mp4;codecs=h264,aac", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"]
      .find(type => MediaRecorder.isTypeSupported(type));
    try {
      recorder = new MediaRecorder(canvasStream, mimeType ? { mimeType } : undefined);
      chunks = [];
      recorder.ondataavailable = event => { if (event.data && event.data.size) chunks.push(event.data); };
      recorder.onerror = () => setStatus("មានបញ្ហាក្នុងការថតវីដេអូ។", true);
      recorder.onstop = async () => {
        if (animationFrame) cancelAnimationFrame(animationFrame);
        canvasStream.getTracks().forEach(track => track.stop());
        switchButton.disabled = false;
        const type = recorder.mimeType || mimeType || "video/webm";
        const blob = new Blob(chunks, { type });
        const extension = type.includes("mp4") ? "mp4" : "webm";
        if (blob.size) {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-");
          await saveBlob(blob, "Family-Finance-Video-" + stamp + "." + extension);
        }
        recordButton.hidden = false;
        stopButton.hidden = true;
      };
      recorder.start(1000);
      recordingStartedAt = Date.now();
      switchButton.disabled = true;
      recordButton.hidden = true;
      stopButton.hidden = false;
      setStatus("កំពុងថតវីដេអូ... Timestamp ត្រូវបានបញ្ចូលក្នុងវីដេអូ។");
      drawVideoFrame();
    } catch (error) {
      canvasStream.getTracks().forEach(track => track.stop());
      setStatus("មិនអាចចាប់ផ្តើមថតវីដេអូបានទេ៖ " + error.message, true);
    }
  };

  openButton.addEventListener("click", async () => {
    if (!mobileOnly.matches) return;
    document.getElementById("mobileSidebarClose")?.click();
    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("camera-timestamp-open");
    setStatus("សូមអនុញ្ញាត Camera និង Location នៅពេល Browser សួរ។");
    await startCamera();
    closeButton.focus({ preventScroll: true });
  });
  closeButton.addEventListener("click", closePanel);
  photoButton.addEventListener("click", takePhoto);
  recordButton.addEventListener("click", startRecording);
  stopButton.addEventListener("click", () => {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      setStatus("កំពុងបញ្ចប់វីដេអូ...");
    }
  });
  switchButton.addEventListener("click", async () => {
    if (!stream || (recorder && recorder.state === "recording")) return;
    const nextMode = facingMode === "environment" ? "user" : "environment";
    switchButton.disabled = true;
    // Keep the current stream alive until the opposite-facing camera has
    // successfully opened and started playing.
    const opened = await startCamera(nextMode);
    if (!opened) {
      switchButton.disabled = false;
      setStatus("មិនអាចប្តូរទៅកាមេរ៉ាផ្ទុយបានទេ។ កាមេរ៉ាមុននៅតែដំណើរការ។", true);
    }
  });
  panel.addEventListener("click", event => {
    if (event.target === panel) closePanel();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel.classList.contains("is-open")) closePanel();
  });
  window.addEventListener("resize", updateOverlayPosition, { passive: true });
  const refreshCameraLayout = () => {
    // Mobile browsers may update viewport metrics after the orientation event.
    // Recalculate over several frames so the preview and overlay use the
    // settled orientation and stage dimensions.
    window.requestAnimationFrame(() => {
      updateOverlayPosition();
      window.setTimeout(updateOverlayPosition, 120);
      window.setTimeout(updateOverlayPosition, 360);
    });
  };
  window.addEventListener("orientationchange", refreshCameraLayout);
  window.addEventListener("resize", refreshCameraLayout, { passive: true });
  mobileOnly.addEventListener?.("change", refreshCameraLayout);
  video.addEventListener("loadedmetadata", updateOverlayPosition);
  video.addEventListener("resize", refreshCameraLayout);
  const cameraStage = video.parentElement;
  if (cameraStage && "ResizeObserver" in window) {
    new ResizeObserver(refreshCameraLayout).observe(cameraStage);
  }
  if (screen.orientation?.addEventListener) {
    screen.orientation.addEventListener("change", refreshCameraLayout);
  }
  window.visualViewport?.addEventListener("resize", refreshCameraLayout, { passive: true });
  window.addEventListener("pagehide", stopTracks);
})();
