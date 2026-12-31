(() => {
  "use strict";
  const mobileOnly = window.matchMedia("(max-width: 760px), (max-height: 600px) and (pointer: coarse)");
  const openButton = document.getElementById("mobileKhmerCompass");
  const panel = document.getElementById("khmerCompassPanel");
  if (!openButton || !panel) return;
  const closeButton = document.getElementById("khmerCompassClose");
  const enableButton = document.getElementById("khmerCompassEnable");
  const lockButton = document.getElementById("khmerCompassLock");
  const directionOutput = document.getElementById("khmerCompassDirection");
  const degreesOutput = document.getElementById("khmerCompassDegrees");
  const accuracyOutput = document.getElementById("khmerCompassAccuracy");
  const statusOutput = document.getElementById("khmerCompassStatus");
  const rotatingDial = document.getElementById("khmerCompassRotating");
  const directions = ["ទិសជើង","ទិសឦសាន","ទិសកើត","ទិសអាគ្នេយ៍","ទិសត្បូង","ទិសនិរតី","ទិសលិច","ទិសពាយ័ព្យ"];
  const khmerDigits = value => String(value).replace(/[0-9]/g, digit => "០១២៣៤៥៦៧៨៩"[Number(digit)]);
  let listening = false;
  let locked = false;
  let heading = null;
  let lastEventAt = 0;
  let sensorTimer = 0;
  let permissionGranted = false;
  const setStatus = (message, error = false) => {
    statusOutput.textContent = message;
    statusOutput.classList.toggle("is-error", error);
  };
  const renderHeading = value => {
    heading = ((value % 360) + 360) % 360;
    const rounded = Math.round(heading) % 360;
    const sector = Math.round(heading / 45) % 8;
    directionOutput.textContent = directions[sector];
    degreesOutput.textContent = khmerDigits(String(rounded).padStart(3, "0")) + "°";
    rotatingDial.style.transform = "rotate(" + (-heading) + "deg)";
  };
  const handleOrientation = event => {
    let nextHeading = null;
    if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading)) {
      nextHeading = event.webkitCompassHeading;
      if (typeof event.webkitCompassAccuracy === "number" && event.webkitCompassAccuracy >= 0) {
        accuracyOutput.textContent = "ភាពត្រឹមត្រូវ៖ ប្រហែល " + khmerDigits(Math.round(event.webkitCompassAccuracy)) + "°";
      } else {
        accuracyOutput.textContent = "កំពុងទទួលទិន្នន័យទិស";
      }
    } else if (event.absolute === true && typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
      const screenAngle = Number(window.screen.orientation?.angle ?? window.orientation ?? 0) || 0;
      nextHeading = 360 - event.alpha + screenAngle;
      accuracyOutput.textContent = "បានភ្ជាប់ឧបករណ៍ចាប់ទិស";
    } else if (typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
      const screenAngle = Number(window.screen.orientation?.angle ?? window.orientation ?? 0) || 0;
      nextHeading = 360 - event.alpha + screenAngle;
      accuracyOutput.textContent = "ទិសប្រហាក់ប្រហែល៖ ឧបករណ៍មិនផ្ដល់ទិន្នន័យទិសដាច់ខាត";
    }
    if (nextHeading === null) return;
    lastEventAt = Date.now();
    if (!locked) renderHeading(nextHeading);
    if (sensorTimer) window.clearTimeout(sensorTimer);
    sensorTimer = window.setTimeout(() => {
      if (Date.now() - lastEventAt > 3500) {
        accuracyOutput.textContent = "បាត់បង់សញ្ញាឧបករណ៍ចាប់ទិស";
        setStatus("សូមផ្លាស់ទីទូរស័ព្ទបន្តិច ឬពិនិត្យការកំណត់ Sensor។", true);
      }
    }, 3600);
    setStatus("កំពុងបង្ហាញទិសតាមទូរស័ព្ទ។");
  };
  const stopSensor = () => {
    if (!listening) return;
    window.removeEventListener("deviceorientationabsolute", handleOrientation, true);
    window.removeEventListener("deviceorientation", handleOrientation, true);
    listening = false;
    if (sensorTimer) window.clearTimeout(sensorTimer);
  };
  const startSensor = async () => {
    if (!mobileOnly.matches) return;
    if (!("DeviceOrientationEvent" in window)) {
      setStatus("ទូរស័ព្ទ ឬ Browser នេះមិនគាំទ្រឧបករណ៍ចាប់ទិសទេ។", true);
      return;
    }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === "function") {
        const permission = await DeviceOrientationEvent.requestPermission();
        if (permission !== "granted") {
          setStatus("អ្នកមិនទាន់អនុញ្ញាតការប្រើឧបករណ៍ចាប់ទិសទេ។", true);
          return;
        }
      }
      permissionGranted = true;
      stopSensor();
      window.addEventListener("deviceorientationabsolute", handleOrientation, true);
      window.addEventListener("deviceorientation", handleOrientation, true);
      listening = true;
      enableButton.textContent = "ភ្ជាប់ឧបករណ៍ចាប់ទិសរួច";
      enableButton.disabled = true;
      lockButton.disabled = false;
      setStatus("កំពុងរង់ចាំទិន្នន័យពីឧបករណ៍ចាប់ទិស...");
      window.setTimeout(() => {
        if (listening && !lastEventAt) {
          setStatus("មិនទាន់ទទួលបានទិន្នន័យទិស។ សូមពិនិត្យ Sensor និងសាកល្បង Browser ផ្សេង។", true);
        }
      }, 4000);
    } catch (error) {
      setStatus(error.name === "NotAllowedError"
        ? "ការអនុញ្ញាតឧបករណ៍ចាប់ទិសត្រូវបានបដិសេធ។"
        : "មិនអាចចាប់ផ្តើមឧបករណ៍ចាប់ទិសបានទេ។ សូមប្រើ HTTPS និង Browser ដែលគាំទ្រ។", true);
    }
  };
  const openPanel = () => {
    if (!mobileOnly.matches) return;
    document.getElementById("mobileSidebarClose")?.click();
    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("khmer-compass-open");
    closeButton.focus({ preventScroll: true });
    if (permissionGranted && !listening) startSensor();
  };
  const closePanel = () => {
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("khmer-compass-open");
    stopSensor();
    openButton.focus({ preventScroll: true });
  };
  openButton.addEventListener("click", openPanel);
  closeButton.addEventListener("click", closePanel);
  enableButton.addEventListener("click", startSensor);
  lockButton.addEventListener("click", () => {
    locked = !locked;
    lockButton.setAttribute("aria-pressed", String(locked));
    lockButton.textContent = locked ? "ដោះសោទិស" : "ចាក់សោទិស";
    setStatus(locked ? "បានចាក់សោទិសបច្ចុប្បន្ន។" : "កំពុងបង្ហាញទិសតាមទូរស័ព្ទ។");
  });
  panel.addEventListener("click", event => {
    if (event.target === panel) closePanel();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && panel.classList.contains("is-open")) closePanel();
  });
  window.addEventListener("pagehide", stopSensor);
})();
