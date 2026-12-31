import { getAllSongs, getAudio, saveSong, updateSong, removeAll, getUsage, getPersistenceStatus, requestPersistentStorage, getStorageEstimate, replaceLibrary, formatBytes } from "./db.js";
import { createBackupArchive, readBackupArchive } from "./backup.js";

const $ = (id) => document.getElementById(id);
const audio = $("audio");
let songs = [];
let visibleSongs = [];
let currentId = null;
let currentUrl = null;
let filter = "all";
let sortNewest = true;
let shuffleOn = false;
let repeatOn = false;
let deferredInstall = null;
let toastTimer;

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}
function safeTitle(file) { return file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() || "Untitled audio"; }
function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function currentSong() { return songs.find(s => s.id === currentId); }

async function loadLibrary() {
  songs = await getAllSongs();
  renderSongs();
  updateNowPlaying();
  updateStorage();
}
async function importFiles(fileList) {
  const files = [...fileList].filter(file => file.type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(file.name));
  if (!files.length) return toast("No supported audio files selected.");
  let added = 0;
  for (const file of files) {
    const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const song = { id, title: safeTitle(file), artist: "", duration: 0, format: (file.name.split(".").pop() || "audio").toUpperCase(), size: file.size, dateAdded: Date.now() + added, lastPlayed: 0, playCount: 0, favourite: false, artwork: null };
    try {
      await saveSong(song, file);
      added++;
    } catch (error) {
      console.error(error);
      toast("Storage is full or the file could not be saved.");
      break;
    }
  }
  await loadLibrary();
  toast(`${added} ${added === 1 ? "song" : "songs"} imported.`);
  $("file-input").value = "";
}
function getFilteredSongs() {
  const query = $("search-input").value.trim().toLowerCase();
  let list = [...songs];
  if (filter === "recent") list = list.filter(s => s.lastPlayed).sort((a,b) => b.lastPlayed-a.lastPlayed);
  else if (filter === "favourites") list = list.filter(s => s.favourite);
  else list.sort((a,b) => sortNewest ? b.dateAdded-a.dateAdded : a.title.localeCompare(b.title));
  if (query) list = list.filter(s => `${s.title} ${s.artist || ""}`.toLowerCase().includes(query));
  return list;
}
function artMarkup(song, cls="song-art") {
  return `<div class="${cls}">${song?.artwork ? `<img src="${song.artwork}" alt="">` : "♫"}</div>`;
}
function renderSongs() {
  visibleSongs = getFilteredSongs();
  $("song-count").textContent = songs.length;
  const list = $("song-list");
  if (!visibleSongs.length) {
    const msg = songs.length ? "No songs match this view." : "Import audio files stored on your device to get started.";
    list.innerHTML = `<div class="empty-state"><div class="empty-icon">♫</div><h3>${songs.length ? "Nothing here" : "Your library is waiting"}</h3><p>${msg}</p>${songs.length ? "" : '<button class="secondary-button" id="empty-import">Choose music</button>'}</div>`;
    $("empty-import")?.addEventListener("click", chooseFiles);
    return;
  }
  list.innerHTML = visibleSongs.map(song => `<div class="song-row" data-id="${escapeHTML(song.id)}">
    ${artMarkup(song)}
    <button class="song-main song-open" data-action="play" style="text-align:left;background:none;padding:0">
      <strong>${escapeHTML(song.title)}</strong><span>${escapeHTML(song.artist || song.format || "Local audio")}</span>
    </button>
    <span class="song-duration">${song.duration ? formatTime(song.duration) : ""}</span>
    <button class="song-action ${song.favourite ? "fav" : ""}" data-action="favourite" aria-label="Toggle favourite">${song.favourite ? "♥" : "♡"}</button>
  </div>`).join("");
  list.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", async () => {
    const id = button.closest(".song-row").dataset.id;
    if (button.dataset.action === "play") await playSong(id);
    else {
      const song = songs.find(s => s.id === id);
      song.favourite = !song.favourite;
      await updateSong(song);
      await loadLibrary();
    }
  }));
}
async function playSong(id) {
  const song = songs.find(s => s.id === id);
  if (!song) return;
  const blob = await getAudio(id);
  if (!blob) return toast("This audio file is missing. Re-import it.");
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(blob);
  currentId = id;
  audio.src = currentUrl;
  audio.play().catch(() => toast("Tap play to start audio."));
  song.lastPlayed = Date.now();
  song.playCount = (song.playCount || 0) + 1;
  await updateSong(song);
  updateNowPlaying();
  renderSongs();
}
function updateNowPlaying() {
  const song = currentSong();
  const title = song?.title || "Nothing playing";
  const artist = song?.artist || (song ? song.format + " · Local audio" : "Choose a song from your library");
  $("now-title").textContent = title;
  $("now-artist").textContent = artist;
  $("player-title").textContent = title;
  $("player-artist").textContent = song?.artist || "Local audio";
  $("player-format").textContent = song?.format || "LOCAL AUDIO";
  const art = song?.artwork;
  $("mini-art").innerHTML = art ? `<img src="${art}" alt="">` : "<span>♫</span>";
  $("large-art").innerHTML = art ? `<img src="${art}" alt="">` : "<span>♫</span>";
  $("player-favourite").textContent = song?.favourite ? "♥ Remove from favourites" : "♡ Add to favourites";
  $("mini-play").textContent = audio.paused ? "▶" : "Ⅱ";
  $("main-play").textContent = audio.paused ? "▶" : "Ⅱ";
}
async function togglePlay() {
  if (!currentId) {
    if (songs.length) return playSong(songs[0].id);
    return toast("Import music to start listening.");
  }
  if (audio.paused) {
    try { await audio.play(); } catch { toast("Could not play this audio file."); }
  } else audio.pause();
  updateNowPlaying();
}
async function stepSong(direction) {
  if (!songs.length) return;
  const base = visibleSongs.length ? visibleSongs : songs;
  let index = base.findIndex(s => s.id === currentId);
  let next;
  if (shuffleOn && direction > 0 && base.length > 1) {
    const choices = base.filter(s => s.id !== currentId);
    next = choices[Math.floor(Math.random() * choices.length)];
  } else {
    if (index < 0) index = 0;
    let nextIndex = index + direction;
    if (repeatOn && direction > 0 && nextIndex >= base.length) nextIndex = 0;
    else nextIndex = Math.max(0, Math.min(base.length - 1, nextIndex));
    next = base[nextIndex];
  }
  if (next) await playSong(next.id);
}
function chooseFiles() { $("file-input").click(); }
function openPlayer() { $("player-view").classList.add("open"); $("player-view").setAttribute("aria-hidden","false"); }
function closePlayer() { $("player-view").classList.remove("open"); $("player-view").setAttribute("aria-hidden","true"); }
function openSettings() { $("settings-view").classList.add("open"); $("settings-view").setAttribute("aria-hidden","false"); updateStorage(); }
function closeSettings() { $("settings-view").classList.remove("open"); $("settings-view").setAttribute("aria-hidden","true"); }
async function updateStorage() {
  const [usage, protection] = await Promise.all([getUsage(), getPersistenceStatus()]);
  $("storage-info").textContent = usage;
  $("storage-protection-info").textContent = protection;
  const protectedStorage = protection === "Persistent storage is enabled";
  $("protect-storage").textContent = protectedStorage ? "Protected" : "Protect";
  $("protect-storage").disabled = protectedStorage || !navigator.storage?.persist;
}

function downloadBackup(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `nova-music-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function createLibraryBackup() {
  if (!songs.length) return toast("Your library is empty. Import music before creating a backup.");
  const button = $("backup-library");
  button.disabled = true;
  button.textContent = "Preparing…";
  try {
    const archive = await createBackupArchive(songs, getAudio);
    downloadBackup(archive);
    toast(`Backup created with ${songs.length} ${songs.length === 1 ? "song" : "songs"}.`);
  } catch (error) {
    console.error(error);
    toast(error.message || "Could not create the music backup.");
  } finally {
    button.disabled = false;
    button.textContent = "Backup";
  }
}

async function restoreLibraryBackup(file) {
  if (!file) return;
  const button = $("restore-library");
  button.disabled = true;
  button.textContent = "Checking…";
  try {
    const backup = await readBackupArchive(file);
    const totalBytes = backup.records.reduce((sum, record) => sum + record.blob.size, 0);
    const estimate = await getStorageEstimate();
    if (estimate?.quota && totalBytes > estimate.quota) {
      throw new Error(`This backup needs ${formatBytes(totalBytes)}, which exceeds the browser's estimated total quota of ${formatBytes(estimate.quota)}.`);
    }
    const count = backup.records.length;
    const confirmed = confirm(`Restore ${count} ${count === 1 ? "song" : "songs"} from this NOVA MUSIC backup? This replaces the music library currently stored in this browser.`);
    if (!confirmed) return;

    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null;
    currentId = null;
    await replaceLibrary(backup.records);
    await loadLibrary();
    closeSettings();
    toast(`Restored ${count} ${count === 1 ? "song" : "songs"}.`);
  } catch (error) {
    console.error(error);
    toast(error.message || "Could not restore this backup.");
  } finally {
    button.disabled = false;
    button.textContent = "Restore";
    $("restore-file-input").value = "";
  }
}

$("import-button").addEventListener("click", chooseFiles);
$("empty-import")?.addEventListener("click", chooseFiles);
$("file-input").addEventListener("change", e => importFiles(e.target.files));
$("search-input").addEventListener("input", renderSongs);
$("sort-button").addEventListener("click", () => {
  sortNewest = !sortNewest;
  $("sort-button").textContent = sortNewest ? "Recently added ↓" : "Name A–Z ↑";
  renderSongs();
});
document.querySelectorAll(".filter-chip").forEach(chip => chip.addEventListener("click", () => {
  filter = chip.dataset.filter;
  document.querySelectorAll(".filter-chip").forEach(c => c.classList.toggle("active", c === chip));
  renderSongs();
}));
$("mini-play").addEventListener("click", togglePlay);
$("main-play").addEventListener("click", togglePlay);
$("previous").addEventListener("click", () => stepSong(-1));
$("next").addEventListener("click", () => stepSong(1));
$("shuffle").addEventListener("click", () => { shuffleOn = !shuffleOn; $("shuffle").classList.toggle("selected", shuffleOn); });
$("repeat").addEventListener("click", () => { repeatOn = !repeatOn; $("repeat").classList.toggle("selected", repeatOn); audio.loop = repeatOn; });
$("player-favourite").addEventListener("click", async () => {
  const song = currentSong(); if (!song) return;
  song.favourite = !song.favourite; await updateSong(song); await loadLibrary();
});
$("seek").addEventListener("input", e => { if (audio.duration) audio.currentTime = (Number(e.target.value) / 1000) * audio.duration; });
audio.addEventListener("timeupdate", () => {
  $("seek").value = audio.duration ? Math.round(audio.currentTime / audio.duration * 1000) : 0;
  $("current-time").textContent = formatTime(audio.currentTime);
  $("duration").textContent = formatTime(audio.duration);
});
audio.addEventListener("loadedmetadata", () => {
  const song = currentSong();
  if (song && Number.isFinite(audio.duration)) { song.duration = audio.duration; updateSong(song); renderSongs(); }
  $("duration").textContent = formatTime(audio.duration);
});
audio.addEventListener("play", updateNowPlaying);
audio.addEventListener("pause", updateNowPlaying);
audio.addEventListener("ended", () => { if (repeatOn) return; stepSong(1); });
$("now-card").addEventListener("click", e => { if (e.target.id !== "mini-play") openPlayer(); });
$("nav-player").addEventListener("click", openPlayer);
$("nav-library").addEventListener("click", closePlayer);
$("close-player").addEventListener("click", closePlayer);
$("settings-button").addEventListener("click", openSettings);
$("nav-settings").addEventListener("click", openSettings);
$("close-settings").addEventListener("click", closeSettings);
$("settings-import").addEventListener("click", chooseFiles);
$("refresh-storage").addEventListener("click", updateStorage);
$("protect-storage").addEventListener("click", async () => {
  const button = $("protect-storage");
  button.disabled = true;
  button.textContent = "Checking…";
  const result = await requestPersistentStorage();
  await updateStorage();
  if (!result.supported) toast("Persistent storage is not supported by this browser.");
  else if (result.granted) toast("Persistent storage protection is enabled.");
  else toast("The browser did not grant storage protection. Keep a separate backup.");
});
$("backup-library").addEventListener("click", createLibraryBackup);
$("restore-library").addEventListener("click", () => $("restore-file-input").click());
$("restore-file-input").addEventListener("change", event => restoreLibraryBackup(event.target.files?.[0]));
$("clear-library").addEventListener("click", async () => {
  if (!confirm("Delete all imported music from NOVA MUSIC? This cannot be undone.")) return;
  audio.pause(); audio.removeAttribute("src"); currentId = null;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = null;
  await removeAll(); await loadLibrary(); closeSettings(); toast("Library cleared.");
});
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault(); deferredInstall = e; $("install-button").disabled = false;
});
$("install-button").addEventListener("click", async () => {
  if (!deferredInstall) return toast("Use your browser menu and choose Add to Home screen.");
  deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $("install-button").disabled = true;
});
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(console.error));
if ("mediaSession" in navigator) {
  navigator.mediaSession.setActionHandler("play", () => audio.play());
  navigator.mediaSession.setActionHandler("pause", () => audio.pause());
  navigator.mediaSession.setActionHandler("previoustrack", () => stepSong(-1));
  navigator.mediaSession.setActionHandler("nexttrack", () => stepSong(1));
}
loadLibrary().catch(error => { console.error(error); toast("Could not open the music library."); });
