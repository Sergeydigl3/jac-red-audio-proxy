const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();

app.use(express.json());
app.use(express.static('public'));

// Путь к файлу настроек (используем папку data для Docker volumes)
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'filters.json');

// Создаем папку data если её нет
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Загрузка настроек из файла
const loadFilters = () => {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const data = fs.readFileSync(SETTINGS_FILE, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error('Ошибка загрузки настроек:', error.message);
  }
  return { language: '', codec: '', voiceName: '', excludeName: '', minChannels: '', maxChannels: '' };
};

// Сохранение настроек в файл
const saveFilters = (filters) => {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(filters, null, 2), 'utf8');
    console.log('Настройки сохранены');
  } catch (error) {
    console.error('Ошибка сохранения настроек:', error.message);
  }
};

// Загружаем настройки при старте
let filters = loadFilters();
console.log('Загруженные настройки:', filters);

// public/index.html
const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Jackett Proxy</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-900 p-8">
  <div class="max-w-2xl mx-auto bg-slate-800 rounded-lg p-6">
    <h1 class="text-2xl font-bold text-white mb-6">Фильтры Jackett</h1>
    <div class="space-y-4">
      <div>
        <label class="block text-white/90 mb-2">Язык озвучки</label>
        <input id="language" type="text" placeholder="rus, eng" 
          class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
      </div>
      <div>
        <label class="block text-white/90 mb-2">Кодек</label>
        <input id="codec" type="text" placeholder="ac3, eac3" 
          class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
      </div>
      <div class="grid grid-cols-2 gap-4">
        <div>
          <label class="block text-white/90 mb-2">Мин. каналов</label>
          <input id="minChannels" type="number" placeholder="2" 
            class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
        </div>
        <div>
          <label class="block text-white/90 mb-2">Макс. каналов</label>
          <input id="maxChannels" type="number" placeholder="8" 
            class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
        </div>
      </div>
      <p class="text-white/50 text-xs -mt-2">Например: 2 (стерео), 6 (5.1), 8 (7.1)</p>
      <div>
        <label class="block text-white/90 mb-2">Озвучка (через запятую)</label>
        <input id="voiceName" type="text" placeholder="dub, Дубляж, Пифагор" 
          class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
        <p class="text-white/50 text-xs mt-1">Хотя бы одно совпадение (ИЛИ)</p>
      </div>
      <div>
        <label class="block text-white/90 mb-2">Исключить озвучку (через запятую)</label>
        <input id="excludeName" type="text" placeholder="original, eng" 
          class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
        <p class="text-white/50 text-xs mt-1">Исключает дорожки с любым совпадением</p>
      </div>
      <button onclick="save()" 
        class="w-full bg-purple-600 hover:bg-purple-700 text-white py-2 rounded font-semibold">
        Сохранить
      </button>
      <div id="status" class="text-green-400 text-center hidden">Сохранено</div>
    </div>
  </div>
  <script>
    async function load() {
      const res = await fetch('/api/filters');
      const data = await res.json();
      document.getElementById('language').value = data.language || '';
      document.getElementById('codec').value = data.codec || '';
      document.getElementById('minChannels').value = data.minChannels || '';
      document.getElementById('maxChannels').value = data.maxChannels || '';
      document.getElementById('voiceName').value = data.voiceName || '';
      document.getElementById('excludeName').value = data.excludeName || '';
    }
    async function save() {
      await fetch('/api/filters', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          language: document.getElementById('language').value,
          codec: document.getElementById('codec').value,
          minChannels: document.getElementById('minChannels').value,
          maxChannels: document.getElementById('maxChannels').value,
          voiceName: document.getElementById('voiceName').value,
          excludeName: document.getElementById('excludeName').value
        })
      });
      document.getElementById('status').classList.remove('hidden');
      setTimeout(() => document.getElementById('status').classList.add('hidden'), 2000);
    }
    load();
  </script>
</body>
</html>`;

app.get('/', (req, res) => res.send(html));

const parseAudioInfo = (ffprobe) => {
  if (!ffprobe || !Array.isArray(ffprobe)) return [];
  return ffprobe
    .filter(s => s.codec_type === 'audio')
    .map(s => ({
      codec: s.codec_name,
      language: s.tags?.language || s.tags?.title || 'unknown',
      title: s.tags?.title || '',
      channels: s.channels || 0
    }));
};

const extractVoiceNames = (item) => {
  const voices = [];
  if (item.info?.voices) voices.push(...item.info.voices);
  
  const audioInfo = parseAudioInfo(item.ffprobe);
  audioInfo.forEach(a => {
    if (a.title) voices.push(a.title);
    if (a.language && a.language !== 'unknown') voices.push(a.language);
  });
  
  const titleMatch = item.Title?.match(/\|(.*?)(?:\||$)/);
  if (titleMatch) voices.push(titleMatch[1].trim());
  
  return [...new Set(voices)];
};

const matchesFilters = (item) => {
  const audioInfo = parseAudioInfo(item.ffprobe);
  
  // Если нет фильтров - пропускаем все
  if (!filters.language && !filters.codec && !filters.voiceName && !filters.excludeName && !filters.minChannels && !filters.maxChannels) return true;
  
  // Начинаем со всех аудио-дорожек
  let candidateTracks = audioInfo;
  
  // Шаг 1: Фильтр по языку (если указан)
  if (filters.language) {
    candidateTracks = candidateTracks.filter(audio =>
      audio.language.toLowerCase().includes(filters.language.toLowerCase())
    );
  }
  
  // Шаг 2: Фильтр по кодеку (если указан)
  if (filters.codec) {
    candidateTracks = candidateTracks.filter(audio =>
      audio.codec.toLowerCase().includes(filters.codec.toLowerCase())
    );
  }
  
  // Шаг 3: Фильтр по количеству каналов (если указан)
  if (filters.minChannels || filters.maxChannels) {
    const minCh = filters.minChannels ? parseInt(filters.minChannels) : 0;
    const maxCh = filters.maxChannels ? parseInt(filters.maxChannels) : Infinity;
    
    candidateTracks = candidateTracks.filter(audio => {
      const channels = audio.channels || 0;
      return channels >= minCh && channels <= maxCh;
    });
  }
  
  // Шаг 4: Фильтр по включению имени озвучки (если указано)
  if (filters.voiceName) {
    const voiceNames = filters.voiceName.split(',').map(v => v.trim().toLowerCase()).filter(v => v);
    candidateTracks = candidateTracks.filter(audio => {
      const audioTitle = audio.title.toLowerCase();
      const audioLang = audio.language.toLowerCase();
      // Хотя бы одно из указанных имен должно совпадать
      return voiceNames.some(name => audioTitle.includes(name) || audioLang.includes(name));
    });
  }
  
  // Шаг 5: Фильтр по исключению имени озвучки (если указано)
  if (filters.excludeName) {
    const excludeNames = filters.excludeName.split(',').map(v => v.trim().toLowerCase()).filter(v => v);
    candidateTracks = candidateTracks.filter(audio => {
      const audioTitle = audio.title.toLowerCase();
      const audioLang = audio.language.toLowerCase();
      // Ни одно из исключаемых имен не должно совпадать
      return !excludeNames.some(name => audioTitle.includes(name) || audioLang.includes(name));
    });
  }
  
  // Если осталась хотя бы одна дорожка - элемент проходит
  return candidateTracks.length > 0;
};

app.get('/api/v2.0/indexers/all/results', async (req, res) => {
  try {
    const response = await axios.get('http://jac-red.ru/api/v2.0/indexers/all/results', {
      params: req.query,
      timeout: 30000
    });
    
    const data = response.data;
    
    if (filters.language || filters.codec || filters.voiceName) {
      data.Results = data.Results.filter(matchesFilters);
    }
    
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/filters', (req, res) => {
  res.json(filters);
});

app.post('/api/filters', (req, res) => {
  filters = { ...filters, ...req.body };
  saveFilters(filters); // Сохраняем настройки в файл
  res.json(filters);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});
