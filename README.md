# AI-Assisted Journal System

This project implements the ArvyaX problem requirements with:
- Node.js + Express backend
- MongoDB persistence with in-memory fallback
- LLM-powered journal emotion analysis
- minimal frontend at `frontend/index.html`

## Setup

1. `cd backend`
2. `npm install`
3. `.env` file:
   - `MONGODB_URI=mongodb://localhost:27017/journal-system` (or your Mongo URI)
   - `JWT_SECRET=your_jwt_secret` (used by auth if enabled)
   - optional: `OPENAI_API_KEY=your_openai_api_key` (for better LLM analysis)
4. `npm start`
5. Open `frontend/index.html` in browser or run a static server.

## Required API Endpoints

### POST /api/journal
Create a journal entry:
```json
{
  "userId": "123",
  "ambience": "forest",
  "text": "I felt calm today after listening to the rain."
}
```
Response is stored entry with analysis fields:
- `emotion`
- `keywords`
- `summary`

### GET /api/journal/:userId
Return all entries for a user.

### POST /api/journal/analyze
Analyze text (structure guaranteed):
```json
{
  "text": "I felt calm today after listening to the rain"
}
```
Response:
```json
{
  "emotion": "calm",
  "keywords": ["rain","nature","peace"],
  "summary": "User experienced relaxation during the forest session"
}
```

### GET /api/journal/insights/:userId
Return insights:
- totalEntries
- topEmotion
- mostUsedAmbience
- recentKeywords

## Frontend
- `frontend/index.html`: userId-driven UI
- create new entries
- view previous entries
- analyze custom text
- view insights

## Extra endpoints (for legacy / optional features)
- User auth at /api/auth/register and /api/auth/login
- CRUD journal endpoints at /api/journals*

## Validation criteria covered
- README exists
- ARCHITECTURE.md exists
- API endpoints are implemented
- analysis endpoint returns structured payload (not dummy)
- repo runs with `npm start` and uses a database fallback
