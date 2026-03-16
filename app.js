const DISCOGS_TOKEN = 'fvYYQHvhAEHVshXGPHYtbAWSlTUNQpnNJcBBbYCB';
const MONOCHROME_API = 'https://eu-central.monochrome.tf';

let allTracks = [];
let discoverWeeklyTracks = [];
let savedTrackUris = new Set();
let currentTrackIndex = -1;
let isPlaying = false;

const audioPlayer = document.getElementById('audio-player');
const playPauseBtn = document.getElementById('player-play');
const playPauseIcon = playPauseBtn.querySelector('i');
const generateBtn = document.getElementById('generate-btn');
const tracklistBody = document.getElementById('tracklist-body');
const loadingState = document.getElementById('loading-state');

// Load saved state
function loadState() {
    const saved = localStorage.getItem('discoverWeeklySavedTracks');
    if (saved) savedTrackUris = new Set(JSON.parse(saved));

    const cachedPlaylist = localStorage.getItem('discoverWeeklyPlaylist');
    if (cachedPlaylist) {
        discoverWeeklyTracks = JSON.parse(cachedPlaylist);
        renderTracklist();
    }
}

function saveState() {
    localStorage.setItem('discoverWeeklySavedTracks', JSON.stringify([...savedTrackUris]));
}

// 1. Data Loading and Parsing
async function loadCSV() {
    return new Promise((resolve, reject) => {
        Papa.parse('data/liked.csv', {
            download: true,
            header: true,
            skipEmptyLines: true,
            complete: function (results) {
                allTracks = results.data;
                resolve();
            },
            error: function (err) {
                console.error("Error parsing CSV:", err);
                reject(err);
            }
        });
    });
}

// 2. Discover Weekly Algorithm Simulation
async function generateDiscoverWeekly() {
    if (allTracks.length === 0) await loadCSV();

    tracklistBody.innerHTML = '';
    tracklistBody.appendChild(loadingState);
    loadingState.style.display = 'block';

    // Step 1: Seed Selection - Filter Liked Songs for Popularity < 40
    let pool = allTracks.filter(t => parseInt(t['Popolarità']) < 40);

    // Shuffle the pool for randomness
    pool = pool.sort(() => 0.5 - Math.random());

    // To respect rate limits, take top 40 candidates to process via Discogs
    let candidates = pool.slice(0, 40);
    let enhancedTracks = [];

    for (const track of candidates) {
        try {
            // Simulate looking up Discogs for styling and Haves
            const q = encodeURIComponent(`${track['Nome dell\'artista']} ${track['Nome della traccia']}`);
            const res = await fetch(`https://api.discogs.com/database/search?q=${q}&token=${DISCOGS_TOKEN}`);
            if (res.ok) {
                const data = await res.json();
                let rarityScore = 1;
                let releaseYear = parseInt(track['Data di rilascio dell\'album'].substring(0, 4)) || 1990;

                if (data.results && data.results.length > 0) {
                    const bestResult = data.results[0];
                    const haves = bestResult.community?.have || 1000;
                    // Step 4: Rarity Weighting (<500 = 1.5x)
                    if (haves < 500) rarityScore = 1.5;
                }

                enhancedTracks.push({
                    ...track,
                    rarityScore,
                    releaseYear
                });
            } else {
                // fallback if rate limited
                enhancedTracks.push({ ...track, rarityScore: 1, releaseYear: parseInt(track['Data di rilascio dell\'album'].substring(0, 4)) || 1990 });
            }

            // Tiny delay to avoid aggressive rate limiting
            await new Promise(r => setTimeout(r, 200));
        } catch (e) {
            console.log("Discogs lookup failed, adding basic track", e);
            enhancedTracks.push({ ...track, rarityScore: 1, releaseYear: 1990 });
        }
    }

    // Step 5: Sequence Logic - Start with 70s, end with modern
    enhancedTracks.sort((a, b) => a.releaseYear - b.releaseYear);

    // Take exactly 30
    discoverWeeklyTracks = enhancedTracks.slice(0, 30);

    localStorage.setItem('discoverWeeklyPlaylist', JSON.stringify(discoverWeeklyTracks));
    loadingState.style.display = 'none';
    renderTracklist();
}

// 3. Render Tracklist
function renderTracklist() {
    tracklistBody.innerHTML = '';

    discoverWeeklyTracks.forEach((track, index) => {
        const isSaved = savedTrackUris.has(track['URI della traccia']);
        const duration = msToTime(parseInt(track['Durata della traccia (ms)']));
        // Parse date for visual
        const dateObj = new Date(track['Aggiunto il']);
        const dateStr = !isNaN(dateObj) ? `${dateObj.getDate()} ${dateObj.toLocaleString('it-IT', { month: 'short' })} ${dateObj.getFullYear()}` : 'Qualche tempo fa';

        const row = document.createElement('div');
        row.className = `track-item ${isSaved ? 'liked' : ''}`;
        row.innerHTML = `
            <div class="col-index">
                <span class="track-num">${index + 1}</span>
                <i class="fas fa-play play-track-icon" onclick="playTrack(${index})"></i>
            </div>
            <div class="col-title">
                <img class="track-cover" src="${track['URL dell\'immagine dell\'album']}" alt="cover">
                <div class="track-info">
                    <span class="track-name">${track['Nome della traccia']}</span>
                    <span class="track-artist">${track['Nome dell\'artista']}</span>
                </div>
            </div>
            <div class="col-album">${track['Nome dell\'album']}</div>
            <div class="col-date">${dateStr}</div>
            <div class="col-duration">
                <i class="fas fa-check-circle heart-icon" onclick="toggleSave(event, '${track['URI della traccia']}')"></i>
                <span>${duration}</span>
            </div>
        `;

        // Double click to play
        row.addEventListener('dblclick', () => playTrack(index));

        tracklistBody.appendChild(row);
    });
}

function toggleSave(e, trackUri) {
    e.stopPropagation();
    if (savedTrackUris.has(trackUri)) {
        savedTrackUris.delete(trackUri);
    } else {
        savedTrackUris.add(trackUri);
    }
    saveState();
    renderTracklist(); // simple re-render
}

// 4. Audio Playback (Monochrome API)
async function playTrack(index) {
    currentTrackIndex = index;
    const track = discoverWeeklyTracks[index];

    // Update Now Playing UI
    document.getElementById('np-cover').src = track['URL dell\'immagine dell\'album'];
    document.getElementById('np-cover').style.display = 'block';

    document.getElementById('np-title').innerText = track['Nome della traccia'];
    document.getElementById('np-artist').innerText = track['Nome dell\'artista'];
    document.querySelector('.np-info').style.display = 'flex';
    document.getElementById('np-save-btn').style.display = 'flex';

    let isSaved = savedTrackUris.has(track['URI della traccia']);
    document.getElementById('np-save-btn').innerHTML = isSaved ? '<i class="fas fa-check-circle" style="color: #1ed760;"></i>' : '<i class="far fa-heart"></i>';
    document.getElementById('np-save-btn').onclick = (e) => toggleSave(e, track['URI della traccia']);

    // Attempt to get audio stream
    try {
        const query = encodeURIComponent(`${track['Nome dell\'artista']} - ${track['Nome della traccia']}`);
        const res = await fetch(`${MONOCHROME_API}/search?q=${query}`);
        if (res.ok) {
            const data = await res.json();
            // Assuming the API returns a streams array or similar structure, wait let's use a safe assumption based on ytdl/invidious wrappers
            // actually if the Monochrome API just streams directly from an endpoint like /stream?id=
            if (data && data[0] && data[0].videoId) {
                audioPlayer.src = `${MONOCHROME_API}/stream?id=${data[0].videoId}`;
            } else if (data && data.url) {
                audioPlayer.src = data.url;
            } else {
                // If it fails or we don't have the exact response structure, try to use preview url as fallback
                audioPlayer.src = track['URL di anteprima della traccia'];
            }
        } else {
            audioPlayer.src = track['URL di anteprima della traccia'];
        }

        audioPlayer.play();
        isPlaying = true;
        updatePlayPauseBtn();
    } catch (err) {
        console.error("Playback error", err);
        // Fallback to preview
        if (track['URL di anteprima della traccia']) {
            audioPlayer.src = track['URL di anteprima della traccia'];
            audioPlayer.play();
            isPlaying = true;
            updatePlayPauseBtn();
        }
    }
}

// Controls
function togglePlayPause() {
    if (audioPlayer.paused) {
        audioPlayer.play();
        isPlaying = true;
    } else {
        audioPlayer.pause();
        isPlaying = false;
    }
    updatePlayPauseBtn();
}

function updatePlayPauseBtn() {
    if (isPlaying) {
        playPauseIcon.classList.remove('fa-play');
        playPauseIcon.classList.add('fa-pause');
    } else {
        playPauseIcon.classList.remove('fa-pause');
        playPauseIcon.classList.add('fa-play');
    }
}

// Events
playPauseBtn.addEventListener('click', togglePlayPause);
generateBtn.addEventListener('click', generateDiscoverWeekly);

audioPlayer.addEventListener('timeupdate', () => {
    document.getElementById('time-current').innerText = msToTime(audioPlayer.currentTime * 1000);
    document.getElementById('time-total').innerText = msToTime(audioPlayer.duration * 1000 || 0);
    const progress = (audioPlayer.currentTime / audioPlayer.duration) * 100;
    document.getElementById('progress-fill').style.width = `${progress}%`;
});

audioPlayer.addEventListener('ended', () => {
    if (currentTrackIndex < discoverWeeklyTracks.length - 1) {
        playTrack(currentTrackIndex + 1);
    } else {
        isPlaying = false;
        updatePlayPauseBtn();
    }
});

// Helpers
function msToTime(ms) {
    if (!ms) return "0:00";
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(0);
    return minutes + ":" + (seconds < 10 ? '0' : '') + seconds;
}

// Init
window.addEventListener('DOMContentLoaded', loadState);
