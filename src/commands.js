const {
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ComponentType,
} = require("discord.js");
const { getPlayer } = require("ziplayer");
const { saveStore, getGuildConfig } = require("./storage");
const {
  EMBED_COLOR,
  ensureVoicePlayer,
  playTrack,
  buildQueueEmbed,
  buildNowPlayingEmbed,
  parseTimeToMs,
  formatDuration,
} = require("./music");
const { clearConversation } = require("./chat");
const { handleAnimeCommand } = require("./media");
const { handleAdminAndVoiceCommand } = require("./admin");

const SUPPORTED_FILTERS = [
  "bassboost",
  "bassboost_high",
  "8D",
  "nightcore",
  "vaporwave",
  "lofi",
  "echo",
  "reverb",
  "karaoke",
  "trebleboost",
];

/**
 * Checks if the user is allowed to control the guild's active player
 * (must be in the same voice channel if bot is connected to voice).
 */
function checkSameVoice(message) {
  const botVoiceId = message.guild.members.me?.voice?.channelId;
  const userVoiceId = message.member?.voice?.channelId;
  if (!userVoiceId) {
    return "🥺 Cậu chưa vào kênh thoại nào hết á, vô voice trước rồi gọi bé nha 💕";
  }
  if (botVoiceId && botVoiceId !== userVoiceId) {
    return `🥺 Cậu qua kênh <#${botVoiceId}> với bé rồi hãy chỉnh nhạc nha!`;
  }
  return null;
}

/**
 * Executes a high-level music action triggered either by prefix command or natural chat.
 * @param {import("ziplayer").PlayerManager} manager
 * @param {import("discord.js").Message} message
 * @param {{ type: string, query?: string }} action
 * @param {{ fromChat?: boolean }} [options]
 */
async function executeMusicAction(manager, message, action, options = {}) {
  const { fromChat = false } = options;
  const player = getPlayer(message.guildId);

  switch (action.type) {
    case "PLAY": {
      const query = action.query?.trim() || message.attachments.first()?.url;
      if (!query) {
        return message.reply("Cậu muốn nghe bài gì thì ghi tên bài hoặc gửi link cho bé nha!");
      }

      // Direct URL or TTS plays immediately without selection menu
      if (/^(https?:\/\/|tts:)/i.test(query)) {
        const res = await playTrack(manager, message, query, { silentSuccess: fromChat });
        if (res.reply) {
          await message.reply(res.reply);
        }
        return;
      }

      if (!message.member?.voice?.channel) {
        return message.reply("Cậu chưa vào kênh thoại nào hết á, vô voice trước rồi gọi bé nha!");
      }

      let searchPlayer = getPlayer(message.guildId);
      if (!searchPlayer) {
        searchPlayer = await manager.create(message.guildId, {
          leaveOnEnd: false,
          leaveOnEmpty: true,
          leaveTimeout: 120_000,
          volume: 80,
          quality: "high",
          lowPerformance: true,
          preload: { enabled: false },
          crossfade: { enabled: false },
          smartTransition: { enabled: false },
          loudnessNormalization: { enabled: false },
          antiStuck: { enabled: true, maxRetries: 3, stuckTimeoutMs: 12000 },
          userdata: { channel: message.channel },
        });
        searchPlayer.autoPlay(true);
      }

      const searchResult = await searchPlayer.search(query, { requestedBy: message.author.id });
      const tracks = (searchResult?.tracks || []).slice(0, 5);
      if (tracks.length === 0) {
        return message.reply(`Bé tìm không thấy bài **${query}** đâu hết á, cậu thử tên khác nha!`);
      }

      const listText = tracks
        .map(
          (t, i) =>
            `\`${i + 1}.\` **${t.title}**\nKênh: ${t.author || "Không rõ"} | Thời lượng: ${
              t.isLive ? "Live" : formatDuration(t.duration)
            }`
        )
        .join("\n\n");

      const selectEmbed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Kết quả tìm kiếm cho: ${query}`)
        .setDescription(listText)
        .setFooter({ text: "Chọn bài trong menu bên dưới (hết hạn sau 30 giây)" });

      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId("music_select")
        .setPlaceholder("Chọn 1 bài hát để phát...")
        .addOptions(
          tracks.map((t, i) => ({
            label: `${i + 1}. ${t.title}`.slice(0, 100),
            description: `${t.author || "YouTube"} - ${
              t.isLive ? "Live" : formatDuration(t.duration)
            }`.slice(0, 100),
            value: String(i),
          }))
        );

      const row = new ActionRowBuilder().addComponents(selectMenu);
      const sentMsg = await message.reply({ embeds: [selectEmbed], components: [row] });

      const collector = sentMsg.createMessageComponentCollector({
        componentType: ComponentType.StringSelect,
        time: 30_000,
        filter: (i) => i.user.id === message.author.id,
      });

      collector.on("collect", async (interaction) => {
        await interaction.deferUpdate();
        const idx = Number(interaction.values[0]);
        const selectedTrack = tracks[idx];
        collector.stop("selected");

        const { player: voicePlayer, error } = await ensureVoicePlayer(manager, message);
        if (error) {
          await sentMsg.edit({ content: error, embeds: [], components: [] }).catch(() => {});
          return;
        }

        await sentMsg.delete().catch(() => {});
        await voicePlayer.play(selectedTrack, { requestedBy: message.author.id });
      });

      collector.on("end", async (_, reason) => {
        if (reason !== "selected") {
          const timeoutEmbed = EmbedBuilder.from(selectEmbed).setFooter({
            text: "Đã hết thời gian chọn bài (30 giây).",
          });
          await sentMsg.edit({ embeds: [timeoutEmbed], components: [] }).catch(() => {});
        }
      });
      return;
    }

    case "SKIP": {
      if (!player || !player.currentTrack) {
        return message.reply("🥺 Đâu có bài nào đang phát đâu mà qua bài nè cậu!");
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) return message.reply(voiceErr);

      const index = action.query && /^\d+$/.test(action.query) ? Number(action.query) - 1 : undefined;
      const ok = Number.isInteger(index) && index >= 0 ? await player.skip(index) : await player.skip();
      if (!fromChat) {
        await message.reply(ok ? "⏭️ Bé chuyển bài tiếp theo cho cậu rùi nè ✨" : "🥺 Hết bài tiếp theo để chuyển rồi cậu ơi!");
      } else if (!ok) {
        await message.reply("🥺 Hết bài tiếp theo để chuyển rồi cậu ơi!");
      }
      return;
    }

    case "PAUSE": {
      if (!player || !player.currentTrack) {
        return message.reply("🥺 Bé chưa phát bài nào hết á cậu ơi!");
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) return message.reply(voiceErr);

      const ok = await player.pause();
      if (!fromChat || !ok) {
        await message.reply(ok ? "⏸️ Bé tạm dừng nhạc lại cho cậu rùi nha 💕" : "🥺 Nhạc đang tạm dừng sẵn rùi nè cậu!");
      }
      return;
    }

    case "RESUME": {
      if (!player || !player.currentTrack) {
        return message.reply("🥺 Chưa có bài nào để phát tiếp hết á cậu!");
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) return message.reply(voiceErr);

      const ok = await player.resume();
      if (!fromChat || !ok) {
        await message.reply(ok ? "▶️ Bé mở nhạc lại cho cậu nghe tiếp nè 🎵" : "🎵 Nhạc vẫn đang phát bình thường mà cậu!");
      }
      return;
    }

    case "STOP": {
      if (!player) {
        return message.reply("🥺 Bé đâu có đang ở trong voice đâu nè!");
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) return message.reply(voiceErr);

      await player.stop();
      await player.destroy();
      if (!fromChat) {
        await message.reply("👋 Bé tắt nhạc và rời kênh thoại rùi nha, cần nghe lại cứ gọi bé 💕");
      }
      return;
    }

    case "QUEUE": {
      if (!player) {
        return message.reply("🎶 Hàng chờ đang trống trơn nè, cậu mở bài đi 💕");
      }
      const embed = buildQueueEmbed(player);
      return message.reply({ embeds: [embed] });
    }

    case "NOWPLAYING": {
      if (!player || !player.currentTrack) {
        return message.reply("🥺 Hiện tại bé chưa phát bài nào hết á!");
      }
      const embed = buildNowPlayingEmbed(player);
      return message.reply({ embeds: [embed] });
    }

    default:
      return;
  }
}

/**
 * Handles prefix commands (e.g. !play, !skip, !help).
 * @param {import("ziplayer").PlayerManager} manager
 * @param {import("discord.js").Message} message
 * @param {string} prefix
 * @param {string} botName
 * @returns {Promise<boolean>} true if message was handled as a command
 */
async function handlePrefixCommand(manager, message, prefix, botName) {
  if (!message.content.startsWith(prefix)) return false;

  const rawBody = message.content.slice(prefix.length).trim();
  if (!rawBody) return false;

  const [cmdRaw, ...rest] = rawBody.split(/\s+/);
  const cmd = cmdRaw.toLowerCase();
  const argsText = rest.join(" ").trim();
  const player = getPlayer(message.guildId);

  switch (cmd) {
    case "play":
    case "p":
    case "mở":
    case "phát":
      await executeMusicAction(manager, message, { type: "PLAY", query: argsText });
      return true;

    case "skip":
    case "s":
    case "next":
      await executeMusicAction(manager, message, { type: "SKIP", query: argsText });
      return true;

    case "pause":
    case "tạmdừng":
      await executeMusicAction(manager, message, { type: "PAUSE" });
      return true;

    case "resume":
    case "unpause":
    case "tiếptục":
      await executeMusicAction(manager, message, { type: "RESUME" });
      return true;

    case "stop":
    case "leave":
    case "dc":
    case "disconnect":
      await executeMusicAction(manager, message, { type: "STOP" });
      return true;

    case "queue":
    case "q":
    case "list":
      await executeMusicAction(manager, message, { type: "QUEUE" });
      return true;

    case "nowplaying":
    case "np":
    case "playing":
      await executeMusicAction(manager, message, { type: "NOWPLAYING" });
      return true;

    case "previous":
    case "prev":
    case "back": {
      if (!player) {
        await message.reply("🥺 Chưa có bài nào trước đó để quay lại hết á cậu!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      const ok = await player.previous();
      await message.reply(ok ? "⏮️ Bé phát lại bài trước cho cậu nè 🎵" : "🥺 Hong có bài trước đó trong lịch sử rồi cậu ơi!");
      return true;
    }

    case "volume":
    case "vol":
    case "v": {
      if (!player) {
        await message.reply("🥺 Bé chưa mở nhạc nên chưa chỉnh âm lượng được á!");
        return true;
      }
      if (!argsText) {
        await message.reply(`🔊 Âm lượng hiện tại của bé là **${player.volume}%** nha ✨`);
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      const vol = Number(argsText);
      if (!Number.isFinite(vol) || vol < 0 || vol > 200) {
        await message.reply("🥺 Cậu nhập âm lượng từ **0** đến **200** thôi nha!");
        return true;
      }
      player.setVolume(Math.round(vol));
      await message.reply(`🔊 Bé chỉnh âm lượng thành **${Math.round(vol)}%** cho cậu rùi nè 💕`);
      return true;
    }

    case "loop":
    case "l":
    case "repeat": {
      if (!player) {
        await message.reply("🥺 Bé chưa phát nhạc trong kênh nào hết á!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      const modeMap = {
        off: "off",
        "0": "off",
        tắt: "off",
        track: "track",
        song: "track",
        "1": "track",
        bài: "track",
        queue: "queue",
        all: "queue",
        "2": "queue",
        list: "queue",
      };
      const mode = modeMap[argsText.toLowerCase()];
      if (!mode) {
        await message.reply("🔁 Cậu chọn chế độ lặp nha: `off`, `track` (lặp 1 bài), hoặc `queue` (lặp cả danh sách) ✨");
        return true;
      }
      player.loop(mode);
      const label =
        mode === "off" ? "tắt lặp" : mode === "track" ? "lặp bài hiện tại" : "lặp cả hàng chờ";
      await message.reply(`🔁 Bé đã bật chế độ **${label}** cho cậu rùi nè 💕`);
      return true;
    }

    case "shuffle":
    case "mix":
    case "trộn": {
      if (!player || player.queueSize < 2) {
        await message.reply("🥺 Hàng chờ phải có ít nhất 2 bài mới trộn được á cậu!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      player.shuffle();
      await message.reply("🔀 Bé đã xáo trộn danh sách nhạc ngẫu nhiên cho cậu rùi nè ✨");
      return true;
    }

    case "autoplay":
    case "ap": {
      if (!player) {
        await message.reply("🥺 Bé chưa vào kênh thoại phát nhạc nào hết á!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      const nextState =
        argsText.toLowerCase() === "on" || argsText.toLowerCase() === "bật"
          ? true
          : argsText.toLowerCase() === "off" || argsText.toLowerCase() === "tắt"
          ? false
          : !player.autoPlay();
      player.autoPlay(nextState);
      await message.reply(
        nextState
          ? "✨ Bé đã bật **Tự động phát** (Autoplay) rùi nha, hết nhạc bé tự tìm bài hay cho cậu nghe tiếp 💕"
          : "🛑 Bé đã tắt **Tự động phát** rùi nè!"
      );
      return true;
    }

    case "seek": {
      if (!player || !player.currentTrack) {
        await message.reply("🥺 Đâu có bài nào đang phát đâu mà tua nè cậu!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      const ms = parseTimeToMs(argsText);
      if (ms === null) {
        await message.reply("🥺 Cậu nhập thời gian muốn tua ví dụ `1:30` hoặc `45` (giây) nha!");
        return true;
      }
      const ok = await player.seek(ms);
      await message.reply(ok ? `⏩ Bé đã tua tới **${argsText}** cho cậu rùi nè 🎵` : "🥺 Hong tua được đoạn này rồi cậu ơi!");
      return true;
    }

    case "filter":
    case "fx": {
      if (!player || !player.currentTrack) {
        await message.reply("🥺 Bé đang chưa phát bài nào nên chưa bật hiệu ứng được á!");
        return true;
      }
      const voiceErr = checkSameVoice(message);
      if (voiceErr) {
        await message.reply(voiceErr);
        return true;
      }
      if (!argsText) {
        await message.reply(
          `🎛️ Hiệu ứng hỗ trợ: ${SUPPORTED_FILTERS.map((f) => `\`${f}\``).join(", ")} hoặc \`clear\` để tắt hết nha ✨`
        );
        return true;
      }
      if (["clear", "off", "reset", "tắt"].includes(argsText.toLowerCase())) {
        await player.filter.clearFilters();
        await message.reply("🎛️ Bé đã tắt toàn bộ hiệu ứng âm thanh rùi nè 💕");
        return true;
      }
      const matched = SUPPORTED_FILTERS.find(
        (f) => f.toLowerCase() === argsText.toLowerCase()
      );
      if (!matched) {
        await message.reply(
          `🥺 Bé chưa có hiệu ứng \`${argsText}\` rồi! Cậu thử: ${SUPPORTED_FILTERS.map((f) => `\`${f}\``).join(", ")}`
        );
        return true;
      }
      await player.filter.applyFilter(matched);
      await message.reply(`🎛️ Bé đã bật hiệu ứng **${matched}** lên rùi nha ✨`);
      return true;
    }

    case "tts":
    case "say":
    case "nói": {
      if (!argsText) {
        await message.reply("🥺 Cậu muốn bé nói gì trong voice thì gõ sau lệnh nha!");
        return true;
      }
      await executeMusicAction(manager, message, {
        type: "PLAY",
        query: `tts:${argsText}`,
      });
      return true;
    }

    case "reset":
    case "forget": {
      clearConversation(message.channelId, message.author.id);
      await message.reply("✨ Bé đã quên đoạn trò chuyện cũ của tụi mình rồi nè, mình nói chuyện lại từ đầu nha 💕");
      return true;
    }

    case "help":
    case "menu":
    case "h":
    case "lenh": {
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`MENU TÍNH NĂNG TOÀN DIỆN • ${botName}`)
        .setDescription(
          `Dùng lệnh với prefix \`${prefix}\` hoặc **reply / @tag / gọi ${botName}** để trò chuyện!`
        )
        .addFields(
          {
            name: "1. Mở Nhạc & Voice",
            value: [
              `\`${prefix}play <tên/link>\` (\`${prefix}p\`) — Tìm top 5 YouTube hoặc phát link/playlist`,
              `\`${prefix}setorder\` / \`${prefix}tts <câu>\` / \`${prefix}fix\` / \`${prefix}join\` / \`${prefix}leave\``,
              `\`${prefix}queue\` (\`${prefix}q\`) / \`${prefix}skip\` (\`${prefix}s\`) / \`${prefix}stop\` (\`${prefix}dc\`)`,
            ].join("\n"),
          },
          {
            name: "2. Auto Video MP4 & Anime AI",
            value: [
              `Tự rút gọn/tải MP4 link TikTok, FB, IG, X, Threads, Reddit, Bilibili (\`${prefix}autovideo\`, \`${prefix}autoyt\`)`,
              `\`${prefix}anime\` / \`${prefix}anime season\` / \`${prefix}anime upcoming\``,
            ].join("\n"),
          }
        );

      const menuRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("menu_create_voice").setLabel("Tạo Voice Riêng").setStyle(ButtonStyle.Success)
      );

      await message.reply({ embeds: [embed], components: [menuRow] });
      return true;
    }

    case "anime":
      return await handleAnimeCommand(message, rest);

    default:
      return await handleAdminAndVoiceCommand(manager, message, cmd, rest);
  }
}

async function handleMenuInteraction(interaction) {
  if (interaction.isButton() && interaction.customId === "menu_create_voice") {
    const cfg = getGuildConfig(interaction.guildId);
    const created = await interaction.guild.channels.create({
      name: `Phòng của ${interaction.member.displayName}`,
      type: ChannelType.GuildVoice,
    });
    cfg.tempRooms[created.id] = interaction.user.id;
    saveStore();
    if (interaction.member?.voice?.channel) {
      await interaction.member.voice.setChannel(created).catch(() => {});
    }
    await interaction.reply({ content: `Đã tạo phòng thoại riêng <#${created.id}> cho cậu!`, ephemeral: true });
    return true;
  }

  return false;
}

module.exports = {
  executeMusicAction,
  handlePrefixCommand,
  handleMenuInteraction,
};
