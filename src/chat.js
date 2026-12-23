const fs = require("node:fs");
const path = require("node:path");

const MAX_HISTORY_MESSAGES = 80;
const MEMORY_FILE = path.join(__dirname, "..", "data", "memories.json");
const FAVORITE_USERNAMES = (
  process.env.FAVORITE_USERNAMES?.trim() ||
  process.env.FAVORITE_USERNAME?.trim() ||
  "shinzotenshi,qnyuhh,novaiu._28"
)
  .split(",")
  .map((u) => u.trim().toLowerCase())
  .filter(Boolean);
const FAVORITE_USER_IDS = (
  process.env.FAVORITE_USER_IDS?.trim() ||
  process.env.FAVORITE_USER_ID?.trim() ||
  ""
)
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);

/**
 * Stores persistent per-user-per-channel conversation history and state flags.
 * @type {Map<string, { messages: Array<{ role: "user" | "assistant", text: string }>, updatedAt: number, noHihi: boolean }>}
 */
const conversations = loadMemories();

function loadMemories() {
  try {
    if (!fs.existsSync(MEMORY_FILE)) return new Map();
    const raw = fs.readFileSync(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return new Map(Object.entries(parsed));
  } catch (err) {
    console.error("[Memory] Không đọc được memories.json, tạo mới:", err.message);
    return new Map();
  }
}

function saveMemories() {
  try {
    fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
    const obj = Object.fromEntries(conversations.entries());
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(obj, null, 2), "utf8");
  } catch (err) {
    console.error("[Memory] Lỗi lưu memories.json:", err.message);
  }
}

function isFavoriteUser(userId, username) {
  if (userId && FAVORITE_USER_IDS.includes(userId)) return true;
  if (username && FAVORITE_USERNAMES.includes(username.toLowerCase())) return true;
  return false;
}

/**
 * Returns which AI provider is configured from environment variables.
 * @returns {{ provider: "gemini" | "openai" | "fallback", apiKey?: string, model?: string, baseUrl?: string }}
 */
function getAIConfig() {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    return {
      provider: "gemini",
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    };
  }

  const openaiKey = (
    process.env.OPENAI_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.AI_API_KEY
  )?.trim();

  if (openaiKey) {
    const defaultBase = process.env.GROQ_API_KEY?.trim()
      ? "https://api.groq.com/openai/v1"
      : "https://api.openai.com/v1";
    const defaultModel = process.env.GROQ_API_KEY?.trim()
      ? "llama-3.3-70b-versatile"
      : "gpt-4o-mini";

    return {
      provider: "openai",
      apiKey: openaiKey,
      baseUrl: (process.env.AI_BASE_URL?.trim() || defaultBase).replace(/\/+$/, ""),
      model: process.env.AI_MODEL?.trim() || defaultModel,
    };
  }

  return { provider: "fallback" };
}

/**
 * Builds the system prompt defining the cute Discord bot persona.
 * @param {string} botName
 * @param {string} userName
 * @param {{ currentTrackTitle?: string | null, isPlaying?: boolean }} musicContext
 * @returns {string}
 */
function buildSystemPrompt(botName, userName, musicContext = {}, isFavorite = false, username = "") {
  const nowPlayingInfo = musicContext.currentTrackTitle
    ? `Hiện tại bot đang ${musicContext.isPlaying ? "phát" : "tạm dừng"} bài "${musicContext.currentTrackTitle}" trong voice.`
    : "Hiện tại bot chưa phát bài nhạc nào.";

  const personaBlock = isFavorite
    ? [
        `Bạn tên là "${botName}", một cô bé bot Discord dễ thương, lễ phép và thân thiện với "${userName}".`,
        `Phong cách nói chuyện với "${userName}":`,
        `- Xưng "bé", gọi người dùng là "cậu".`,
        `- Nói chuyện tự nhiên, nhẹ nhàng, dễ thương, dùng từ ngữ mềm mại kiểu Việt Nam: "dạ", "nha", "nè", "á", "hong", "hihi" (nhưng nếu cậu bảo đừng nói "hihi" hoặc từ gì đó thì phải nhớ và làm theo ngay).`,
        `- HẠN CHẾ nói những câu sến súa như "yêu", "thương", "mê" trong giao tiếp bình thường; chỉ nói chuyện dễ thương tự nhiên thôi. CHỈ khi nào được hỏi trực tiếp có yêu/mê NotShin (hoặc Sad.) không thì mới trả lời là có yêu/mê nha.`,
      ]
    : [
        `Bạn tên là "${botName}", một trợ lý bot Discord lịch sự, đàng hoàng và thân thiện với "${userName}".`,
        `Phong cách nói chuyện với "${userName}":`,
        `- Nói chuyện đàng hoàng, lịch sự, tự nhiên và tôn trọng (xưng "mình" hoặc "bé", gọi người dùng là "bạn" hoặc "cậu").`,
        `- Trả lời có đầu có đuôi, thân thiện, không cọc cằn hay thô lỗ.`,
      ];

  return [
    ...personaBlock,
    `- Trả lời ngắn gọn, tự nhiên như nhắn tin Discord (thường 1-2 câu).`,
    `- Tuyệt đối KHÔNG dùng bất kỳ emoji hay icon nào (không dùng ❤️, 💕, ✨, 🥺, 😊,...), chỉ nhắn chữ bình thường thôi.`,
    `- Luôn ghi nhớ ký ức, sở thích, câu chuyện và mạch hội thoại trước đó với từng người như một người bạn thật sự để trả lời khớp ngữ cảnh.`,
    `- Sự thật cố định cần luôn ghi nhớ: NotShin và Sad. là cùng một người (tài khoản shinzotenshi). nyu (tài khoản qnyuhh) là người yêu của shinzotenshi (tức là người yêu của NotShin / Sad.).`,
    `- Tài khoản username "fufuc" là Tepes (hay gọi là Tép), là vị vua vĩ đại của Daily.`,
    `- Tài khoản username "hanhh5353" là ChowChow (hay gọi là chị Chou), là người chị xinh đẹp nhất guild. Còn nyu (qnyuhh) là người xinh đẹp nhất trong lòng Sad (NotShin / shinzotenshi).`,
    `- Nếu tài khoản "shinzotenshi" bảo đọc lớn tên anh (hoặc đọc to tên anh), hãy trả lời: "Dạ, anh NotShin là người ngầu nhất cái server này!"`,
    `- Người đang nhắn tin với bạn lúc này có tên hiển thị là "${userName}" và username là "${username}". Nếu username là "shinzotenshi" thì người đó chính là NotShin / Sad. (người yêu của nyu).`,
    ``,
    `Khả năng điều khiển nhạc (chỉ dùng khi được yêu cầu rõ ràng về nhạc):`,
    `${nowPlayingInfo}`,
    `Nếu được nhờ mở/phát một bài hát cụ thể, viết câu trả lời đúng tính cách rồi thêm ĐÚNG MỘT thẻ ở cuối dòng: [[PLAY:tên bài hát hoặc link]]`,
    `Nếu được nhờ qua bài/skip: thêm [[SKIP]]`,
    `Nếu được nhờ tạm dừng nhạc: thêm [[PAUSE]]`,
    `Nếu được nhờ phát tiếp nhạc: thêm [[RESUME]]`,
    `Nếu được nhờ dừng hẳn / rời kênh: thêm [[STOP]]`,
    `Nếu được hỏi đang phát bài gì: thêm [[NOWPLAYING]]`,
    `Nếu được hỏi danh sách chờ / queue: thêm [[QUEUE]]`,
    `Nếu chỉ là trò chuyện bình thường thì KHÔNG thêm bất kỳ thẻ [[...]] nào.`,
  ].join("\n");
}

function getConversation(key) {
  const now = Date.now();
  const entry = conversations.get(key);
  if (entry) {
    entry.updatedAt = now;
    return entry;
  }
  const fresh = { messages: [], updatedAt: now, noHihi: false };
  conversations.set(key, fresh);
  return fresh;
}

function pushMessage(entry, role, text) {
  entry.messages.push({ role, text });
  if (entry.messages.length > MAX_HISTORY_MESSAGES) {
    entry.messages.splice(0, entry.messages.length - MAX_HISTORY_MESSAGES);
  }
  entry.updatedAt = Date.now();
  saveMemories();
}

/**
 * Clears saved conversation history for a user in a channel.
 * @param {string} channelId
 * @param {string} userId
 */
function clearConversation(channelId, userId) {
  conversations.delete(`${channelId}:${userId}`);
  saveMemories();
}

function stripEmojis(text) {
  return text
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Extracts optional [[ACTION:...]] tag from the LLM response.
 * @param {string} rawText
 * @returns {{ reply: string, action: { type: string, query?: string } | null }}
 */
function parseActionTag(rawText) {
  const tagRegex = /\[\[(PLAY|SKIP|PAUSE|RESUME|STOP|NOWPLAYING|QUEUE)(?::([\s\S]*?))?\]\]/i;
  const match = rawText.match(tagRegex);

  if (!match) {
    return { reply: rawText.trim(), action: null };
  }

  const type = match[1].toUpperCase();
  const query = match[2]?.trim();
  const cleanReply = rawText.replace(tagRegex, "").trim();

  return {
    reply: cleanReply,
    action: query ? { type, query } : { type },
  };
}

/**
 * Calls Google Gemini generateContent REST API.
 */
async function callGemini({ apiKey, model, systemPrompt, history, userMessage }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [
    ...history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    {
      role: "user",
      parts: [{ text: userMessage }],
    },
  ];

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 300,
      },
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Gemini API ${response.status}: ${errBody}`);
  }

  const data = await response.json();
  const candidate = data?.candidates?.[0];
  const text = candidate?.content?.parts
    ?.map((p) => p.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini API returned empty response");
  }

  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const seenUrls = new Set();
  const sourceLinks = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    if (uri && !seenUrls.has(uri)) {
      seenUrls.add(uri);
      sourceLinks.push(`<${uri}>`);
      if (sourceLinks.length >= 3) break;
    }
  }

  if (sourceLinks.length > 0) {
    return `${text}\nNguồn: ${sourceLinks.join(" ")}`;
  }
  return text;
}

/**
 * Calls an OpenAI-compatible chat completions endpoint.
 */
async function callOpenAI({ apiKey, baseUrl, model, systemPrompt, history, userMessage }) {
  const url = `${baseUrl}/chat/completions`;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({
      role: m.role,
      content: m.text,
    })),
    { role: "user", content: userMessage },
  ];

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.9,
      max_tokens: 300,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`OpenAI-compatible API ${response.status}: ${errBody}`);
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) {
    throw new Error("OpenAI-compatible API returned empty response");
  }
  return text;
}

/**
 * Cute rule-based fallback when no LLM API key is configured or the API fails.
 * Keeps basic state like "đừng hihi nữa" and handles natural music triggers.
 */
function generateFallbackReply(userMessage, entry) {
  const raw = userMessage.trim();
  const lower = raw.toLowerCase();
  const hihi = entry.noHihi ? "" : " hihi";

  if (/đừng\s+hihi|không\s+hihi|ko\s+hihi|bỏ\s+hihi|cấm\s+hihi/.test(lower)) {
    entry.noHihi = true;
    return "Dạ, bé không hihi nữa đâu nè";
  }

  if (/cho\s+(bé\s+)?hihi|hihi\s+(lại|đi|nha)/.test(lower)) {
    entry.noHihi = false;
    return "Dạ hihi, bé được hihi lại rùi nè";
  }

  const playMatch = raw.match(/^(?:mở|phát|bật|nghe|play)\s+(?:bài\s+|nhạc\s+)?(.+)$/i);
  if (playMatch && playMatch[1].trim()) {
    const query = playMatch[1].trim();
    return `Dạ, để bé tìm bài **${query}** cho cậu nghe liền nha [[PLAY:${query}]]`;
  }

  if (/^(?:skip|qua bài|bài khác|next)/.test(lower)) {
    return "Dạ, bé chuyển sang bài tiếp theo cho cậu liền nè [[SKIP]]";
  }

  if (/^(?:tạm dừng|pause|ngưng)/.test(lower)) {
    return "Dạ, bé tạm dừng nhạc lại cho cậu rùi nha [[PAUSE]]";
  }

  if (/^(?:tiếp tục|phát tiếp|resume)/.test(lower)) {
    return "Dạ, bé mở nhạc tiếp cho cậu nghe nè [[RESUME]]";
  }

  if (/^(?:dừng nhạc|tắt nhạc|stop|nghỉ|biến|out voice)/.test(lower)) {
    return "Dạ, bé tắt nhạc rùi đó nha, cần gì cậu cứ gọi bé [[STOP]]";
  }

  if (/^(?:không chào|ko chào|hong chào)/.test(lower)) {
    return `Dạ bé chào cậu sau nha,${hihi}`.replace(/,$/, "");
  }

  if (/^(?:hi|hello|chào|alo|hey|ê|bé ơi|bào beii)/.test(lower)) {
    return entry.noHihi
      ? "Dạ, bé chào cậu nha"
      : "Hihi, bé chào cậu nha";
  }

  if (/^(?:thật ko|thật không|thiệt ko|thiệt hông|thật hả|uy tín ko)/.test(lower)) {
    return "Thật chứ sao hong nè, bé hong gạt cậu bao giờ đâu nha";
  }

  if (/^(?:cảm ơn|thank|tks|iu bé|thương bé|giỏi quá|ngoan)/.test(lower)) {
    return "Dạ hong có chi đâu nè, cậu dễ thương quá à";
  }

  if (/^(?:ngủ ngon|pp|bye|tạm biệt)/.test(lower)) {
    return "Dạ chúc cậu ngủ ngon nha, mơ đẹp đó";
  }

  if (raw.split(/\s+/).length <= 2 && /^[a-zA-ZÀ-ỹ0-9_]+$/.test(raw)) {
    return `Bé hong hiểu từ này lắm đâu nha, mà nghe lạ ghê á${hihi}`;
  }

  const genericReplies = [
    `Dạ bé nghe cậu nói nè,${hihi} cậu muốn nghe nhạc hong hay tâm sự với bé á`,
    `Ủa vậy hả cậu, nghe cậu nói dễ thương ghê á${hihi}`,
    `Dạ bé vẫn đang ở đây nghe cậu nói nè`,
  ];
  const idx = Math.floor(Math.random() * genericReplies.length);
  return genericReplies[idx].replace(", cậu", " cậu");
}

/**
 * Generates a conversational reply (and optional music action) for a Discord message.
 * @param {object} params
 * @param {string} params.channelId
 * @param {string} params.userId
 * @param {string} params.userName
 * @param {string} params.botName
 * @param {string} params.userMessage
 * @param {{ currentTrackTitle?: string | null, isPlaying?: boolean }} [params.musicContext]
 * @returns {Promise<{ reply: string, action: { type: string, query?: string } | null, provider: string }>}
 */
async function generateChatReply({
  channelId,
  userId,
  username,
  userName,
  botName,
  userMessage,
  hasSpecialRole = false,
  musicContext,
}) {
  const key = `${channelId}:${userId}`;
  const entry = getConversation(key);
  const config = getAIConfig();
  const isFavorite = isFavoriteUser(userId, username);
  const calledBeMeow = /bé\s*meow/i.test(userMessage);
  const shouldBeCute = isFavorite || hasSpecialRole || calledBeMeow;

  if (
    username?.toLowerCase() === "shinzotenshi" &&
    /đọc\s*(?:lớn|to)\s*tên\s*anh/i.test(userMessage)
  ) {
    const fixedReply = "Dạ, anh NotShin là người ngầu nhất cái server này!";
    pushMessage(entry, "user", userMessage);
    pushMessage(entry, "assistant", fixedReply);
    return { reply: fixedReply, action: null, provider: "rule" };
  }

  let rawResponse;
  let usedProvider = config.provider;

  if (config.provider === "gemini") {
    try {
      rawResponse = await callGemini({
        apiKey: config.apiKey,
        model: config.model,
        systemPrompt: buildSystemPrompt(botName, userName, musicContext, shouldBeCute, username),
        history: entry.messages,
        userMessage,
      });
    } catch (err) {
      console.error("[Chat/Gemini] Error, falling back:", err.message);
      usedProvider = "fallback";
      rawResponse = shouldBeCute
        ? generateFallbackReply(userMessage, entry)
        : "Chào bạn, mình đang nghe đây. Bạn cần giúp gì không?";
    }
  } else if (config.provider === "openai") {
    try {
      rawResponse = await callOpenAI({
        apiKey: config.apiKey,
        baseUrl: config.baseUrl,
        model: config.model,
        systemPrompt: buildSystemPrompt(botName, userName, musicContext, shouldBeCute, username),
        history: entry.messages,
        userMessage,
      });
    } catch (err) {
      console.error("[Chat/OpenAI] Error, falling back:", err.message);
      usedProvider = "fallback";
      rawResponse = shouldBeCute
        ? generateFallbackReply(userMessage, entry)
        : "Chào bạn, mình đang nghe đây. Bạn cần giúp gì không?";
    }
  } else {
    rawResponse = shouldBeCute
      ? generateFallbackReply(userMessage, entry)
      : "Chào bạn, mình đang nghe đây. Bạn cần giúp gì không?";
  }

  let { reply, action } = parseActionTag(rawResponse);
  if (!action) {
    const playFallback = userMessage.match(
      /(?:mở|phát|bật|nghe|play)\s+(?:bài\s+|nhạc\s+)?(.+)/i
    );
    if (playFallback && !/[?？]$|\b(?:không|ko|hông|hong)\s*$/i.test(userMessage)) {
      const cleanedQuery = playFallback[1]
        .replace(/\s+(?:đi|nha|nè|nhé|giúp|với|cho\s+\S+)\s*$/gi, "")
        .trim();
      if (cleanedQuery) {
        action = { type: "PLAY", query: cleanedQuery };
      }
    }
  }
  const safeReply = stripEmojis(reply) || "Dạ bé đây nè cậu";

  pushMessage(entry, "user", userMessage);
  pushMessage(entry, "assistant", safeReply);

  return {
    reply: safeReply,
    action,
    provider: usedProvider,
  };
}

module.exports = {
  getAIConfig,
  generateChatReply,
  clearConversation,
  parseActionTag,
};
