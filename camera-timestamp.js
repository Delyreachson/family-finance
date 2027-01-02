(() => {
  "use strict";

  const mobileOnly = window.matchMedia("(max-width: 760px), (max-height: 600px) and (pointer: coarse)");
  const openButton = document.getElementById("mobileCameraTimestamp");
  const panel = document.getElementById("cameraTimestampPanel");
  if (!openButton || !panel) return;

  const video = panel.querySelector("#cameraTimestampVideo");
  const stage = video?.parentElement;
  const overlay = panel.querySelector("#cameraTimestampOverlay");
  const status = panel.querySelector("#cameraTimestampStatus");
  const photoButton = panel.querySelector("#cameraTakePhoto");
  const recordButton = panel.querySelector("#cameraRecordVideo");
  const stopButton = panel.querySelector("#cameraStopVideo");
  const closeButton = panel.querySelector("#cameraTimestampClose");
  const switchButton = panel.querySelector("#cameraSwitchFacing");
  if (![video, stage, overlay, status, photoButton, recordButton, stopButton, closeButton, switchButton].every(Boolean)) return;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return;

  const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh", day: "2-digit", month: "2-digit", year: "numeric"
  });
  const timeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Phnom_Penh", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true
  });

  let cameraStream = null;
  let microphoneStream = null;
  let recorder = null;
  let recordingStream = null;
  let chunks = [];
  let facingMode = "environment";
  let locationText = "ទីតាំងមិនទាន់អាចកំណត់បាន";
  let coordinatesText = "មិនមាន GPS";
  let orientationFromSensor = "";
  let sensorPermissionRequested = false;
  let renderFrameId = 0;
  let lastVideoFrameAt = 0;
  let recordingGeometry = null;
  let locationRequestId = 0;
  let overlayTimer = 0;

  const setStatus = (message, isError = false) => {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  };

  const getOrientation = () => {
    if (orientationFromSensor) return orientationFromSensor;
    const screenType = window.screen?.orientation?.type || "";
    if (screenType.startsWith("landscape")) return "landscape";
    if (screenType.startsWith("portrait")) return "portrait";
    const legacyAngle = Number(window.orientation);
    if (Number.isFinite(legacyAngle) && Math.abs(legacyAngle) === 90) return "landscape";
    if (Number.isFinite(legacyAngle) && legacyAngle === 0) return "portrait";
    if (window.innerWidth && window.innerHeight) return window.innerWidth > window.innerHeight ? "landscape" : "portrait";
    return stage.clientWidth > stage.clientHeight ? "landscape" : "portrait";
  };

  const requestOrientationPermission = async () => {
    if (sensorPermissionRequested) return;
    sensorPermissionRequested = true;
    const orientationApi = window.DeviceOrientationEvent;
    if (!orientationApi || typeof orientationApi.requestPermission !== "function") return;
    try {
      const permission = await orientationApi.requestPermission();
      if (permission !== "granted") return;
      window.addEventListener("deviceorientation", event => {
        if (typeof event.gamma !== "number" || !Number.isFinite(event.gamma)) return;
        if (Math.abs(event.gamma) > 45) orientationFromSensor = "landscape";
        else if (Math.abs(event.gamma) < 25) orientationFromSensor = "portrait";
        refreshLayout();
      }, { passive: true });
    } catch (error) {
      // Orientation sensing is optional; camera and viewport fallbacks remain active.
    }
  };

  const getTimestampLines = () => [
    "DATE: " + dateFormatter.format(new Date()),
    "TIME: " + timeFormatter.format(new Date()),
    "LOCATION: " + locationText,
    "GPS: " + coordinatesText
  ];

  const renderHtmlOverlay = () => {
    overlay.replaceChildren();
    getTimestampLines().forEach(line => {
      const item = document.createElement("span");
      item.textContent = line;
      overlay.appendChild(item);
    });
  };

  const getGeometry = (orientation = getOrientation()) => {
    const sourceWidth = video.videoWidth || 1280;
    const sourceHeight = video.videoHeight || 720;
    const sourceLandscape = sourceWidth > sourceHeight;
    const targetLandscape = orientation === "landscape";
    const rotate = sourceLandscape !== targetLandscape;
    return {
      sourceWidth,
      sourceHeight,
      width: rotate ? sourceHeight : sourceWidth,
      height: rotate ? sourceWidth : sourceHeight,
      rotate,
      rotation: sourceLandscape ? -Math.PI / 2 : Math.PI / 2,
      orientation
    };
  };

  const fitFrame = (width, height, boundsWidth, boundsHeight) => {
    const scale = Math.min(boundsWidth / width, boundsHeight / height);
    const frameWidth = width * scale;
    const frameHeight = height * scale;
    return {
      width: frameWidth,
      height: frameHeight,
      left: (boundsWidth - frameWidth) / 2,
      top: (boundsHeight - frameHeight) / 2
    };
  };

  const applyPreviewLayout = () => {
    if (!video.videoWidth || !stage.clientWidth || !stage.clientHeight) return;
    const geometry = getGeometry();
    const frame = fitFrame(geometry.width, geometry.height, stage.clientWidth, stage.clientHeight);

    video.style.position = "absolute";
    video.style.left = "50%";
    video.style.top = "50%";
    video.style.width = (geometry.rotate ? frame.height : frame.width) + "px";
    video.style.height = (geometry.rotate ? frame.width : frame.height) + "px";
    video.style.maxWidth = "none";
    video.style.maxHeight = "none";
    video.style.objectFit = "fill";
    video.style.transform = "translate(-50%, -50%)" + (geometry.rotate ? " rotate(" + (geometry.rotation * 180 / Math.PI) + "deg)" : "");

    overlay.classList.toggle("is-landscape", geometry.orientation === "landscape");
    overlay.style.left = Math.max(0, frame.left + 10) + "px";
    overlay.style.right = "auto";
    overlay.style.top = "auto";
    overlay.style.bottom = Math.max(0, stage.clientHeight - frame.top - frame.height + 10) + "px";
    overlay.style.width = Math.max(120, frame.width - 20) + "px";
    overlay.style.maxWidth = Math.max(120, frame.width - 20) + "px";
    renderHtmlOverlay();
  };

  const drawCameraFrame = (target, width, height, geometry) => {
    target.fillStyle = "#000";
    target.fillRect(0, 0, width, height);
    const frame = fitFrame(geometry.width, geometry.height, width, height);
    target.save();
    target.translate(frame.left, frame.top);
    if (geometry.rotate) {
      target.translate(frame.width / 2, frame.height / 2);
      target.rotate(geometry.rotation);
      target.drawImage(video, -frame.height / 2, -frame.width / 2, frame.height, frame.width);
    } else {
      target.drawImage(video, 0, 0, frame.width, frame.height);
    }
    target.restore();
  };

  const drawTimestamp = (target, width, height, orientation) => {
    const lines = getTimestampLines();
    const landscape = orientation === "landscape";
    const fontSize = Math.max(13, Math.round(width * (landscape ? 0.022 : 0.027)));
    const paddingX = Math.round(fontSize * 0.7);
    const paddingY = Math.round(fontSize * 0.55);
    const inset = Math.max(10, Math.round(width * 0.012));
    const columnGap = Math.round(fontSize * 1.0);
    target.save();
    target.font = "600 " + fontSize + "px Arial, sans-serif";
    target.textBaseline = "top";
    const columns = landscape ? [[0, 2], [1, 3]] : [[0], [1], [2], [3]];
    const columnWidths = columns.map(indices => Math.max(...indices.map(index => target.measureText(lines[index]).width)));
    const boxWidth = Math.min(width - inset * 2, columnWidths.reduce((sum, value) => sum + value, 0) + paddingX * 2 * columns.length + (columns.length - 1) * columnGap);
    const lineHeight = Math.round(fontSize * 1.45);
    const boxHeight = (landscape ? 2 : 4) * lineHeight + paddingY * 2;
    const boxLeft = inset;
    const boxTop = Math.max(inset, height - boxHeight - inset);
    target.fillStyle = "rgba(0,0,0,.62)";
    target.fillRect(boxLeft, boxTop, boxWidth, boxHeight);
    target.fillStyle = "#fff";
    let columnLeft = boxLeft + paddingX;
    columns.forEach((indices, columnIndex) => {
      indices.forEach((lineIndex, rowIndex) => {
        target.fillText(lines[lineIndex], columnLeft, boxTop + paddingY + rowIndex * lineHeight, Math.max(40, columnWidths[columnIndex]));
      });
      columnLeft += columnWidths[columnIndex] + paddingX * 2 + columnGap;
    });
    target.restore();
  };

  const renderComposite = (target, width, height, orientation) => {
    const geometry = getGeometry(orientation);
    drawCameraFrame(target, width, height, geometry);
    drawTimestamp(target, width, height, orientation);
  };

  const refreshLayout = () => {
    if (!panel.classList.contains("is-open")) return;
    window.requestAnimationFrame(applyPreviewLayout);
  };

  const updateOverlayClock = () => {
    if (!panel.classList.contains("is-open")) return;
    renderHtmlOverlay();
    overlayTimer = window.setTimeout(updateOverlayClock, 1000);
  };

  const resolveLocation = async () => {
    const requestId = ++locationRequestId;
    if (!navigator.geolocation) {
      locationText = "GPS មិនត្រូវបានគាំទ្រ";
      coordinatesText = "មិនមាន GPS";
      renderHtmlOverlay();
      return;
    }
    navigator.geolocation.getCurrentPosition(async position => {
      if (requestId !== locationRequestId) return;
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      coordinatesText = latitude.toFixed(6) + ", " + longitude.toFixed(6);
      locationText = "ទីតាំង GPS បានកំណត់";
      renderHtmlOverlay();
      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 7000);
        const url = "https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" +
          encodeURIComponent(latitude) + "&lon=" + encodeURIComponent(longitude) + "&zoom=10";
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
        window.clearTimeout(timeout);
        if (!response.ok || requestId !== locationRequestId) return;
        const result = await response.json();
        const address = result.address || {};
        const place = address.village || address.town || address.city || address.suburb || address.county || address.state || "";
        const country = address.country || "";
        locationText = [place, country].filter(Boolean).join(", ") || "ទីតាំង GPS បានកំណត់";
        renderHtmlOverlay();
      } catch (error) {
        // Keep the GPS coordinates visible when reverse geocoding is unavailable.
      }
    }, error => {
      if (requestId !== locationRequestId) return;
      locationText = error.code === 1 ? "មិនបានអនុញ្ញាត Location" : "មិនអាចកំណត់ទីតាំងបាន";
      coordinatesText = "មិនមាន GPS";
      renderHtmlOverlay();
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  };

  const stopMicrophone = () => {
    if (microphoneStream) microphoneStream.getTracks().forEach(track => track.stop());
    microphoneStream = null;
  };

  const stopCamera = () => {
    if (renderFrameId) cancelAnimationFrame(renderFrameId);
    renderFrameId = 0;
    if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    video.srcObject = null;
    stopMicrophone();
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

  const createFilename = kind => "Family-Finance-" + kind + "-" + new Date().toISOString().replace(/[:.]/g, "-");

  const takePhoto = async () => {
    if (!cameraStream || video.readyState < 2 || !video.videoWidth) return;
    const orientation = getOrientation();
    const geometry = getGeometry(orientation);
    canvas.width = geometry.width;
    canvas.height = geometry.height;
    renderComposite(context, canvas.width, canvas.height, orientation);
    canvas.toBlob(async blob => {
      if (!blob) {
        setStatus("មិនអាចបង្កើតរូបភាពបានទេ។", true);
        return;
      }
      await saveBlob(blob, createFilename("Photo") + ".jpg");
    }, "image/jpeg", 0.94);
  };

  const drawRecordingFrame = timestamp => {
    if (!recorder || recorder.state !== "recording" || !recordingGeometry || video.readyState < 2) return;
    if (timestamp - lastVideoFrameAt >= 1000 / 30) {
      renderComposite(context, canvas.width, canvas.height, recordingGeometry.orientation);
      lastVideoFrameAt = timestamp;
    }
    renderFrameId = requestAnimationFrame(drawRecordingFrame);
  };

  const startRecording = async () => {
    if (!cameraStream || !canvas.captureStream || !window.MediaRecorder) {
      setStatus("Browser នេះមិនគាំទ្រការថតវីដេអូជាមួយ Timestamp ទេ។", true);
      return;
    }
    const supportedType = typeof MediaRecorder.isTypeSupported === "function"
      ? (["video/mp4;codecs=h264,aac", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"]
        .find(type => MediaRecorder.isTypeSupported(type)) || "")
      : "";

    try {
      microphoneStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (error) {
      microphoneStream = null;
      setStatus("កំពុងថតវីដេអូដោយគ្មានសំឡេង ព្រោះ Microphone មិនអនុញ្ញាត។");
    }

    recordingGeometry = getGeometry(getOrientation());
    canvas.width = recordingGeometry.width;
    canvas.height = recordingGeometry.height;
    renderComposite(context, canvas.width, canvas.height, recordingGeometry.orientation);
    recordingStream = canvas.captureStream(30);
    microphoneStream?.getAudioTracks().forEach(track => recordingStream.addTrack(track));

    try {
      recorder = new MediaRecorder(recordingStream, supportedType ? { mimeType: supportedType } : undefined);
      chunks = [];
      recorder.ondataavailable = event => {
        if (event.data?.size) chunks.push(event.data);
      };
      recorder.onerror = () => setStatus("មានបញ្ហាក្នុងការថតវីដេអូ។", true);
      recorder.onstop = async () => {
        if (renderFrameId) cancelAnimationFrame(renderFrameId);
        renderFrameId = 0;
        recordingStream?.getTracks().forEach(track => track.stop());
        recordingStream = null;
        stopMicrophone();
        const type = recorder.mimeType || supportedType || "video/webm";
        const blob = new Blob(chunks, { type });
        const extension = type.includes("mp4") ? "mp4" : "webm";
        if (blob.size) await saveBlob(blob, createFilename("Video") + "." + extension);
        recordButton.hidden = false;
        stopButton.hidden = true;
        switchButton.disabled = false;
        recorder = null;
      };
      recorder.start(1000);
      lastVideoFrameAt = 0;
      switchButton.disabled = true;
      recordButton.hidden = true;
      stopButton.hidden = false;
      setStatus("កំពុងថតវីដេអូ... ទិសរូបភាពត្រូវបានកំណត់តាមពេលចាប់ផ្តើមថត។");
      renderFrameId = requestAnimationFrame(drawRecordingFrame);
    } catch (error) {
      recordingStream?.getTracks().forEach(track => track.stop());
      recordingStream = null;
      stopMicrophone();
      setStatus("មិនអាចចាប់ផ្តើមថតវីដេអូបានទេ៖ " + error.message, true);
    }
  };

  const startCamera = async (requestedMode = facingMode) => {
    if (!mobileOnly.matches) {
      setStatus("មុខងារនេះអាចប្រើបានតែលើទូរស័ព្ទ។", true);
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("Browser នេះមិនគាំទ្រកាមេរ៉ាទេ។ សូមប្រើ HTTPS និង Browser ថ្មី។", true);
      return false;
    }
    const previousStream = cameraStream;
    let nextStream = null;
    try {
      setStatus("កំពុងបើកកាមេរ៉ា...");
      nextStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: requestedMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      });
      const nextVideoTrack = nextStream.getVideoTracks()[0];
      if (!nextVideoTrack) throw new Error("មិនមាន Camera Track ទេ។");
      video.srcObject = nextStream;
      await video.play();
      const previousStream = cameraStream;
      cameraStream = nextStream;
      facingMode = requestedMode;
      previousStream?.getTracks().forEach(track => track.stop());
      photoButton.disabled = false;
      recordButton.disabled = false;
      switchButton.disabled = false;
      setStatus("កាមេរ៉ារួចរាល់។ ជ្រើសរើស Photo ឬ Video។");
      refreshLayout();
      void resolveLocation();
      return true;
    } catch (error) {
      nextStream?.getTracks().forEach(track => track.stop());
      if (previousStream) {
        video.srcObject = previousStream;
        try { await video.play(); } catch (playError) { /* Preserve the previous camera for recovery. */ }
      } else {
        video.srcObject = null;
        photoButton.disabled = true;
        recordButton.disabled = true;
        switchButton.disabled = true;
      }
      setStatus(error.name === "NotAllowedError"
        ? "សូមអនុញ្ញាត Camera ក្នុង Browser។"
        : "មិនអាចបើកកាមេរ៉ាបានទេ៖ " + error.message, true);
      return false;
    }
  };

  const closePanel = () => {
    if (recorder?.state === "recording") recorder.stop();
    stopCamera();
    if (overlayTimer) window.clearTimeout(overlayTimer);
    overlayTimer = 0;
    locationRequestId += 1;
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("camera-timestamp-open");
    openButton.focus({ preventScroll: true });
  };

  openButton.addEventListener("click", async () => {
    if (!mobileOnly.matches) return;
    document.getElementById("mobileSidebarClose")?.click();
    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("camera-timestamp-open");
    await requestOrientationPermission();
    setStatus("សូមអនុញ្ញាត Camera និង Location នៅពេល Browser សួរ។");
    await startCamera();
    closeButton.focus({ preventScroll: true });
    updateOverlayClock();
  });

  closeButton.addEventListener("click", closePanel);
  photoButton.addEventListener("click", takePhoto);
  recordButton.addEventListener("click", startRecording);
  stopButton.addEventListener("click", () => {
    if (recorder?.state === "recording") {
      recorder.stop();
      setStatus("កំពុងបញ្ចប់វីដេអូ...");
    }
  });
  switchButton.addEventListener("click", async () => {
    if (!cameraStream || recorder?.state === "recording") return;
    switchButton.disabled = true;
    const opened = await startCamera(facingMode === "environment" ? "user" : "environment");
    if (!opened) {
      switchButton.disabled = false;
      setStatus("មិនអាចប្តូរកាមេរ៉ាបានទេ។", true);
    }
  });

  panel.addEventListener("click", event => {
    if (event.target === panel) closePanel();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel.classList.contains("is-open")) closePanel();
  });

  const onOrientationChange = () => {
    if (orientationFromSensor) orientationFromSensor = "";
    refreshLayout();
  };
  window.addEventListener("orientationchange", onOrientationChange, { passive: true });
  window.addEventListener("resize", refreshLayout, { passive: true });
  window.screen?.orientation?.addEventListener?.("change", onOrientationChange);
  window.visualViewport?.addEventListener("resize", refreshLayout, { passive: true });
  video.addEventListener("loadedmetadata", refreshLayout);
  video.addEventListener("resize", refreshLayout);
  if ("ResizeObserver" in window) new ResizeObserver(refreshLayout).observe(stage);
  window.addEventListener("pagehide", () => {
    if (recorder?.state === "recording") recorder.stop();
    stopCamera();
  });
})();
