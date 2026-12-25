require("dotenv").config();

const { Client, Events, GatewayIntentBits, ActivityType } = require("discord.js");
const { getPlayer } = require("ziplayer");
const { initMusicManager, handleMusicInteraction, ensureVoicePlayer, getRandomSeedQuery } = require("./src/music");
const { handlePrefixCommand, executeMusicAction, handleMenuInteraction } = require("./src/commands");
const { generateChatReply, getAIConfig } = require("./src/chat");
const { getGuildConfig } = require("./src/storage");
const { handleAutoVideoMessage } = require("./src/media");
const { handleVoiceStateUpdate, handleRoomInteraction } = require("./src/admin");
const { handleRelayMessage } = require("./src/relay");

const TOKEN = (process.env.TOKEN || process.env.DISCORD_TOKEN)?.trim();
const PREFIX = process.env.PREFIX?.trim() || "!";
const CHAT_CHANNEL_ID = process.env.CHAT_CHANNEL_ID?.trim() || "";

if (!TOKEN) {
  console.error("[Bot] Thiếu TOKEN trong file .env! Vui lòng thêm TOKEN=... vào .env.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent,
  ],
});

const musicManager = initMusicManager();

/**
 * Checks whether the bot should reply conversationally to this message
 * (replied to bot, @mentioned bot, or sent in configured CHAT_CHANNEL_ID).
 */
async function shouldReplyConversationally(message, botName) {
  if (CHAT_CHANNEL_ID && message.channelId === CHAT_CHANNEL_ID) {
    return true;
  }

  if (message.mentions.has(client.user, { ignoreEveryone: true, ignoreRoles: true })) {
    return true;
  }

  if (botName) {
    const escapedName = botName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const nameRegex = new RegExp(`(?<![\\p{L}\\p{N}_])${escapedName}(?![\\p{L}\\p{N}_])`, "iu");
    if (nameRegex.test(message.content)) {
      return true;
    }
  }

  if (message.reference?.messageId) {
    const referenced =
      message.channel.messages.cache.get(message.reference.messageId) ||
      (await message.channel.messages.fetch(message.reference.messageId).catch(() => null));

    if (referenced?.author?.id === client.user.id) {
      return true;
    }
  }

  return false;
}

client.once(Events.ClientReady, (readyClient) => {
  const ai = getAIConfig();
  const botName = process.env.BOT_NAME?.trim() || "Meow";

  console.log(`[Bot] Đã đăng nhập: ${readyClient.user.tag} (tên giao tiếp: ${botName})`);
  console.log(`[Bot] Prefix lệnh nhạc: ${PREFIX}`);
  if (ai.provider === "fallback") {
    console.log(
      "[Chat] Chưa cấu hình GEMINI_API_KEY hoặc OPENAI_API_KEY trong .env — đang dùng chế độ trả lời mẫu cơ bản. Thêm API key để trò chuyện AI tự nhiên hơn!"
    );
  } else {
    console.log(`[Chat] Đang dùng AI provider: ${ai.provider} (${ai.model})`);
  }

  readyClient.user.setActivity(`${PREFIX}help | Nhắn với bé nha`, {
    type: ActivityType.Listening,
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (await handleMusicInteraction(interaction)) return;
    if (await handleMenuInteraction(interaction)) return;
    if (await handleRoomInteraction(interaction)) return;
  } catch (err) {
    console.error("[Interaction] Error:", err);
  }
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  try {
    await handleVoiceStateUpdate(oldState, newState);
  } catch (err) {
    console.error("[VoiceState] Error:", err);
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || !message.guild) return;

  const botName = process.env.BOT_NAME?.trim() || "Meow";

  try {
    // 1. Handle prefix commands (e.g. !play, !skip, !menu)
    const handledCommand = await handlePrefixCommand(musicManager, message, PREFIX, botName);
    if (handledCommand) return;

    // 1.5. Handle cross-channel mention & relay (e.g. "meow tag @Sad sang kênh tavern với nội dung ...")
    const handledRelay = await handleRelayMessage(message);
    if (handledRelay) return;

    // 1.6. Handle 24h random music mode ("meow phát nhạc random [remix|drill|lofi] [24 tiếng]")
    const randomMatch = message.content
      .trim()
      .match(/^(?:bé\s+)?meow\b.*\b(?:phát|mở|bật|nghe|play)\s+nhạc\s+random(?:\s+(.+))?$/i);
    if (randomMatch) {
      const { player, error } = await ensureVoicePlayer(musicManager, message);
      if (error) {
        await message.reply(error);
        return;
      }
      const rawGenre = (randomMatch[1] || "")
        .replace(/\b(?:24\s*(?:tiếng|h|giờ)|đi|nha|nè|nhé|cho\s+\S+)\b/gi, "")
        .trim();
      player.userdata = {
        ...(player.userdata || {}),
        channel: message.channel,
        random24h: true,
        randomGenre: rawGenre || null,
      };
      player.autoPlay(true);
      const seed = getRandomSeedQuery(rawGenre || null);
      const label = rawGenre ? `thể loại **${rawGenre}**` : "ngẫu nhiên";
      await message.reply(`Đã bật chế độ phát nhạc random ${label} 24/24 cho bạn (khởi động với: **${seed}**). Dùng \`!stop\` khi muốn tắt nhé!`);
      await player.play(seed, { requestedBy: message.author.id });
      return;
    }

    // 2. Auto Video MP4 for TikTok/FB/IG/X/Threads/Reddit/Bilibili
    await handleAutoVideoMessage(message);

    // 3. Order Channel: auto-queue YouTube links or song names
    const guildCfg = getGuildConfig(message.guildId);
    if (guildCfg.orderChannels.includes(message.channelId) && !guildCfg.autoYtDisabled.includes(message.channelId)) {
      const text = message.content.trim();
      if (text) {
        await executeMusicAction(musicManager, message, { type: "PLAY", query: text });
        return;
      }
    }

    // 4. Handle natural conversation (reply to bot, @mention, calling bot name, or dedicated chat channel)
    const shouldChat = await shouldReplyConversationally(message, botName);
    if (!shouldChat) return;

    const mentionPattern = new RegExp(`<@!?${client.user.id}>`, "g");
    const cleanedText = message.content.replace(mentionPattern, "").trim();
    const userMessage = cleanedText || "Chào bé";
    const userName = message.member?.displayName || message.author.displayName || message.author.username;

    await message.channel.sendTyping().catch(() => {});

    const activePlayer = getPlayer(message.guildId);
    const hasSpecialRole = Boolean(
      message.member?.roles?.cache?.some((r) => /^(royals?|coordinator)$/i.test(r.name))
    );
    const { reply, action } = await generateChatReply({
      channelId: message.channelId,
      userId: message.author.id,
      username: message.author.username,
      userName,
      botName,
      userMessage,
      hasSpecialRole,
      musicContext: {
        currentTrackTitle: activePlayer?.currentTrack?.title || null,
        isPlaying: Boolean(activePlayer?.isPlaying),
      },
    });

    if (reply) {
      await message.reply({
        content: reply,
        allowedMentions: { repliedUser: false },
      });
    }

    if (action) {
      await executeMusicAction(musicManager, message, action, { fromChat: true });
    }
  } catch (err) {
    console.error("[Bot] Lỗi xử lý tin nhắn:", err);
  }
});

process.on("unhandledRejection", (reason) => {
  console.error("[Process] Unhandled Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught Exception:", err);
});

const http = require("node:http");

http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("Bot is alive!");
  })
  .listen(process.env.PORT || 3000, "0.0.0.0", () => {
    console.log(`Web server is running on port ${process.env.PORT || 3000}...`);
  });

client.login(TOKEN);