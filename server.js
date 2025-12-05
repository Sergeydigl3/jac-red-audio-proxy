const express = require('express');
const axios = require('axios');
const app = express();

app.use(express.json());
app.use(express.static('public'));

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
      <div>
        <label class="block text-white/90 mb-2">Озвучка</label>
        <input id="voiceName" type="text" placeholder="Пифагор, Дубляж" 
          class="w-full px-4 py-2 bg-slate-700 text-white rounded border border-slate-600">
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
      document.getElementById('voiceName').value = data.voiceName || '';
    }
    async function save() {
      await fetch('/api/filters', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          language: document.getElementById('language').value,
          codec: document.getElementById('codec').value,
          voiceName: document.getElementById('voiceName').value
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

let filters = { language: '', codec: '', voiceName: '' };

const parseAudioInfo = (ffprobe) => {
  if (!ffprobe || !Array.isArray(ffprobe)) return [];
  return ffprobe
    .filter(s => s.codec_type === 'audio')
    .map(s => ({
      codec: s.codec_name,
      language: s.tags?.language || s.tags?.title || 'unknown',
      title: s.tags?.title || ''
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
  
  // Если нет фильтров - пропускаем
  if (!filters.language && !filters.codec && !filters.voiceName) return true;
  
  // Проверяем каждую аудио-дорожку
  for (const audio of audioInfo) {
    let matches = true;
    
    // Проверяем язык (если задан)
    if (filters.language) {
      if (!audio.language.toLowerCase().includes(filters.language.toLowerCase())) {
        matches = false;
      }
    }
    
    // Проверяем кодек (если задан)
    if (filters.codec) {
      if (!audio.codec.toLowerCase().includes(filters.codec.toLowerCase())) {
        matches = false;
      }
    }
    
    // Проверяем озвучку (если задана)
    if (filters.voiceName) {
      const voiceMatch = audio.title.toLowerCase().includes(filters.voiceName.toLowerCase()) ||
                         audio.language.toLowerCase().includes(filters.voiceName.toLowerCase());
      if (!voiceMatch) {
        matches = false;
      }
    }
    
    // Если нашли дорожку, которая подходит по всем критериям
    if (matches) return true;
  }
  
  // Дополнительно проверяем info.voices для озвучки
  if (filters.voiceName && item.info?.voices) {
    const voiceMatches = item.info.voices.some(v => 
      v.toLowerCase().includes(filters.voiceName.toLowerCase())
    );
    // Если озвучка совпадает, но язык/кодек не указаны - пропускаем
    if (voiceMatches && !filters.language && !filters.codec) return true;
  }
  
  return false;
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
  res.json(filters);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server v2 running on port ${PORT}`);
});
