const fs = require("node:fs");
const path = require("node:path");

const STORE_FILE = path.join(__dirname, "..", "data", "store.json");

const DEFAULT_DATA = {
  guilds: {},
  users: {},
};

let store = loadStore();

function loadStore() {
  try {
    if (!fs.existsSync(STORE_FILE)) {
      return structuredClone(DEFAULT_DATA);
    }
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      guilds: parsed.guilds || {},
      users: parsed.users || {},
    };
  } catch (err) {
    console.error("[Storage] Không đọc được store.json, tạo mới:", err.message);
    return structuredClone(DEFAULT_DATA);
  }
}

function saveStore() {
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
  } catch (err) {
    console.error("[Storage] Lỗi lưu store.json:", err.message);
  }
}

function getGuildConfig(guildId) {
  if (!store.guilds[guildId]) {
    store.guilds[guildId] = {
      orderChannels: [],
      autoVideoDisabled: [],
      autoYtDisabled: [],
      autoAiDisabled: [],
      chongTroi: {},
      ttsChannels: [],
      tempRooms: {},
    };
  }
  return store.guilds[guildId];
}

function getUserData(userId) {
  if (!store.users[userId]) {
    store.users[userId] = {
      xu: 0,
      xp: 0,
      level: 1,
      newbieClaimed: false,
      lastDaily: 0,
      lastWork: 0,
      cfStreak: 0,
      slotStreak: 0,
      debt: 0,
      debtDueAt: 0,
      gachaPity5: 0,
      gachaPity4: 0,
      wuwaCollection: [],
      wuwaUrl: "",
      wuwaStats: null,
    };
  }
  return store.users[userId];
}

module.exports = {
  store,
  saveStore,
  getGuildConfig,
  getUserData,
};
