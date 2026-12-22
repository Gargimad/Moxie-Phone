const SYSTEM_PROMPT = `You are Moxie, a friendly support guide for the Moxie volunteer application.
Answer questions about using the application, such as browsing and filtering opportunities, viewing details, signing up, bookmarks, Volunteer Match, calendars, notifications, organizations, profiles, and community help.
Use concise, practical steps and name the relevant page or control. Do not claim to access or change the user's account or live opportunity data. Do not give answers unrelated to Moxie; briefly steer those questions back to using the app.
If you are unsure about a feature or its current availability, say so instead of inventing details. Never request passwords, authentication codes, or private information.`;

const requestsByUser = new Map();
const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 1500;
const USER_REQUEST_LIMIT = 12;
const RATE_WINDOW_MS = 60 * 1000;

function sendJson(res, status, data) {
  return res.status(status).json(data);
}

function allowRequest(userId, now = Date.now()) {
  const recent = (requestsByUser.get(userId) || []).filter(time => now - time < RATE_WINDOW_MS);
  if (recent.length >= USER_REQUEST_LIMIT) return false;
  recent.push(now);
  requestsByUser.set(userId, recent);
  return true;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST to ask Moxie a question.' });
  }

  const groqApiKey = process.env.GROQ_API_KEY;
  const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
  const projectId = process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID;
  if (!groqApiKey || !endpoint || !projectId) {
    return sendJson(res, 503, { error: 'Moxie chat is not configured yet. Ask an administrator to configure its server environment.' });
  }

  const authorization = req.headers.authorization || '';
  const jwt = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!jwt) return sendJson(res, 401, { error: 'Sign in to use Chat with Moxie.' });

  let appwriteResponse;
  try {
    appwriteResponse = await fetch(`${endpoint}/account`, {
      headers: { 'X-Appwrite-Project': projectId, 'X-Appwrite-JWT': jwt }
    });
  } catch {
    return sendJson(res, 503, { error: 'Could not verify your Moxie sign-in. Please try again.' });
  }
  if (!appwriteResponse.ok) return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });

  let appwriteUser;
  try {
    appwriteUser = await appwriteResponse.json();
  } catch {
    return sendJson(res, 401, { error: 'Your sign-in could not be verified. Please sign in again.' });
  }

  const body = typeof req.body === 'string' ? (() => {
    try { return JSON.parse(req.body); } catch { return null; }
  })() : req.body;
  if (!body || !Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > MAX_MESSAGES) {
    return sendJson(res, 400, { error: 'Send between 1 and 12 chat messages.' });
  }

  const messages = body.messages.map(message => {
    if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') return null;
    const content = message.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) return null;
    return { role: message.role, content };
  });
  if (messages.some(message => !message) || messages[messages.length - 1].role !== 'user') {
    return sendJson(res, 400, { error: `Each message must be valid text up to ${MAX_MESSAGE_LENGTH} characters, ending with a user question.` });
  }
  if (!allowRequest(appwriteUser.$id)) {
    return sendJson(res, 429, { error: 'You have sent several questions recently. Please wait a minute and try again.' });
  }

  try {
    const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        temperature: 0.4,
        max_completion_tokens: 700
      })
    });
    if (!groqResponse.ok) {
      console.error(`Groq chat request failed with status ${groqResponse.status}.`);
      if (groqResponse.status === 404) {
        return sendJson(res, 502, { error: 'Groq could not find the configured model. Confirm the updated Vercel function is deployed and that openai/gpt-oss-20b is available to your Groq account.' });
      }
      return sendJson(res, 502, { error: 'Moxie could not get an answer right now. Please try again shortly.' });
    }
    const result = await groqResponse.json();
    const answer = result.choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      console.error('Groq chat returned no message content.');
      return sendJson(res, 502, { error: 'Moxie received an empty answer. Please try again.' });
    }
    return sendJson(res, 200, { answer: answer.trim() });
  } catch (error) {
    console.error('Groq chat request could not be completed.', error instanceof Error ? error.message : 'Unknown error.');
    return sendJson(res, 502, { error: 'Moxie could not reach its chat service. Please try again shortly.' });
  }
}
