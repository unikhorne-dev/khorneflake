// MV3 Content-Script-Loader: laedt main.js als ES-Modul ueber chrome.runtime.getURL.
(async () => {
  try {
    const url = chrome.runtime.getURL("content/main.js");
    const mod = await import(url);
    if (typeof mod.bootWareraOverlay === "function") {
      await mod.bootWareraOverlay();
    }
  } catch (err) {
    console.warn("[WarEra Overlay] Start fehlgeschlagen:", err);
  }
})();
