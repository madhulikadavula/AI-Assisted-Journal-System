const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');

dotenv.config();

const User = require('./models/User');
const JournalEntry = require('./models/JournalEntry');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/journal-system';
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey123';

let mongoConnected = false;

async function connectMongo() {
  try {
    await mongoose.connect(MONGODB_URI);
    mongoConnected = true;
    console.log('MongoDB connected to', MONGODB_URI);
  } catch (err) {
    console.warn('MongoDB connection failed, falling back to in-memory MongoDB:', err.message);
    const memServer = await MongoMemoryServer.create();
    const uri = memServer.getUri();
    await mongoose.connect(uri);
    mongoConnected = true;
    console.log('MongoDB connected to in-memory URI', uri);
  }
}

function generateToken(user) {
  return jwt.sign({ id: user._id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
}

async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization token' });
  }

  const token = header.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required' });
  }

  const existing = await User.findOne({ username: username.trim() });
  if (existing) {
    return res.status(409).json({ error: 'Username already taken' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = new User({ username: username.trim(), passwordHash });
  await user.save();

  const token = generateToken(user);
  res.status(201).json({ token, username: user.username });
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'username and password are required' });
  }

  const user = await User.findOne({ username: username.trim() });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = generateToken(user);
  res.json({ token, username: user.username });
});

app.get('/api/journals', authMiddleware, async (req, res) => {
  const entries = await JournalEntry.find({ userId: req.user.id }).sort({ createdAt: -1 });
  res.json(entries);
});

app.get('/api/journals/:id', authMiddleware, async (req, res) => {
  const entry = await JournalEntry.findOne({ _id: req.params.id, userId: req.user.id });
  if (!entry) return res.status(404).json({ error: 'Entry not found' });
  res.json(entry);
});

app.post('/api/journals', authMiddleware, async (req, res) => {
  const { title, content, tags } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: 'title and content are required' });
  }

  const entry = new JournalEntry({ title, content, tags: tags || [], userId: req.user.id });
  await entry.save();
  res.status(201).json(entry);
});

app.put('/api/journals/:id', authMiddleware, async (req, res) => {
  const { title, content, tags } = req.body;
  const entry = await JournalEntry.findOne({ _id: req.params.id, userId: req.user.id });
  if (!entry) return res.status(404).json({ error: 'Entry not found' });

  if (title !== undefined) entry.title = title;
  if (content !== undefined) entry.content = content;
  if (tags !== undefined) entry.tags = tags;
  entry.updatedAt = Date.now();

  await entry.save();
  res.json(entry);
});

app.delete('/api/journals/:id', authMiddleware, async (req, res) => {
  const entry = await JournalEntry.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
  if (!entry) return res.status(404).json({ error: 'Entry not found' });
  res.json({ message: 'Deleted', entry });
});

app.get('/api/journals/search', authMiddleware, async (req, res) => {
  const q = (req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Query parameter q is required' });

  const regex = new RegExp(q, 'i');
  const entries = await JournalEntry.find({ userId: req.user.id, $or: [{ title: regex }, { content: regex }, { tags: regex }] });
  res.json(entries);
});

app.get('/api/journals/stats', authMiddleware, async (req, res) => {
  const entries = await JournalEntry.find({ userId: req.user.id });
  const total = entries.length;
  const byTag = entries.reduce((acc, entry) => {
    entry.tags.forEach(tag => { acc[tag] = (acc[tag] || 0) + 1; });
    return acc;
  }, {});
  res.json({ total, byTag });
});

async function analyzeText(text) {
  const lowerText = text.toLowerCase();
  const keywords = [...new Set((lowerText.match(/\b\w+\b/g) || [])
    .filter(w => w.length > 3)
    .sort((a, b) => lowerText.split(a).length - lowerText.split(b).length)
    .slice(0, 10))].slice(0, 5);

  const emotionMap = {
    calm: ['calm', 'relax', 'peace', 'serene'],
    happy: ['happy', 'joy', 'glad', 'smile'],
    sad: ['sad', 'down', 'tear', 'gloom'],
    anxious: ['anxious', 'nervous', 'worried', 'anxiety'],
  };

  let emotion = 'neutral';
  for (const [e, terms] of Object.entries(emotionMap)) {
    if (terms.some(t => lowerText.includes(t))) {
      emotion = e;
      break;
    }
  }

  const summary = `User wrote about ${keysToSentence(keywords)} and seemed ${emotion}.`;

  if (!process.env.OPENAI_API_KEY) {
    return { emotion, keywords, summary };
  }

  try {
    const prompt = `You are an AI assistant. Analyze the following journal text and return valid JSON with keys: emotion, keywords (array), summary.\nText: ${text}`;
    const response = await axios.post('https://api.openai.com/v1/completions', {
      model: 'text-davinci-003',
      prompt,
      max_tokens: 150,
      temperature: 0.7,
      top_p: 1,
      n: 1,
      stop: null,
    }, {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    });

    const raw = response.data.choices?.[0]?.text?.trim() || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        emotion: parsed.emotion || emotion,
        keywords: parsed.keywords || keywords,
        summary: parsed.summary || summary,
      };
    }
    return { emotion, keywords, summary };
  } catch (e) {
    return { emotion, keywords, summary };
  }
}

function keysToSentence(keys) {
  if (!keys || !keys.length) return 'no significant topics';
  if (keys.length === 1) return keys[0];
  return keys.slice(0, -1).join(', ') + ' and ' + keys[keys.length - 1];
}

app.post('/api/journal/analyze', async (req, res) => {
  const { text } = req.body;
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }

  try {
    const analysis = await analyzeText(text);
    res.json(analysis);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Analysis failed' });
  }
});

app.post('/api/journal', async (req, res) => {
  const { userId, ambience, text } = req.body;
  if (!userId || !ambience || !text) {
    return res.status(400).json({ error: 'userId, ambience, and text are required' });
  }

  const analysis = await analyzeText(text);

  const entry = new JournalEntry({
    userId,
    ambience,
    text,
    emotion: analysis.emotion,
    keywords: analysis.keywords,
    summary: analysis.summary,
  });

  await entry.save();
  res.status(201).json(entry);
});

app.get('/api/journal/:userId', async (req, res) => {
  const { userId } = req.params;
  const entries = await JournalEntry.find({ userId }).sort({ createdAt: -1 });
  res.json(entries);
});

app.get('/api/journal/insights/:userId', async (req, res) => {
  const { userId } = req.params;
  const entries = await JournalEntry.find({ userId });

  const totalEntries = entries.length;
  const ambienceCounts = entries.reduce((acc, item) => {
    acc[item.ambience] = (acc[item.ambience] || 0) + 1;
    return acc;
  }, {});

  const emotionCounts = entries.reduce((acc, item) => {
    if (item.emotion) acc[item.emotion] = (acc[item.emotion] || 0) + 1;
    return acc;
  }, {});

  const recentKeywords = [...new Set(entries.slice(0, 5).flatMap(e => e.keywords || []))];

  const topEmotion = Object.entries(emotionCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral';
  const mostUsedAmbience = Object.entries(ambienceCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown';

  res.json({ totalEntries, topEmotion, mostUsedAmbience, recentKeywords });
});

app.get('/', (req, res) => {
  res.send('AI-Assisted Journal System backend is running');
});

async function startServer() {
  await connectMongo();
  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
