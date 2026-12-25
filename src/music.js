const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionsBitField,
} = require("discord.js");
const { PlayerManager, getPlayer } = require("ziplayer");
const {
  YouTubePlugin,
  SoundCloudPlugin,
  SpotifyPlugin,
  TTSPlugin,
  AttachmentsPlugin,
} = require("@ziplayer/plugin");
const ffmpegStatic = require("ffmpeg-static");

if (ffmpegStatic && !process.env.FFMPEG_PATH) {
  process.env.FFMPEG_PATH = ffmpegStatic;
}

const EMBED_COLOR = 0xff8fab;
const RANDOM_SEEDS = [
  "nhạc chill lofi việt nam",
  "nhạc trẻ hay nhất hiện nay",
  "lofi hip hop chill beats",
  "nhạc US UK chill",
  "indie việt nhẹ nhàng",
  "nhạc hoa lời việt chill",
];

function getRandomSeedQuery(genre) {
  if (genre) {
    const clean = genre.trim();
    const templates = [
      `nhạc ${clean} hay nhất`,
      `${clean} mix chill`,
      `top nhạc ${clean}`,
    ];
    return templates[Math.floor(Math.random() * templates.length)];
  }
  return RANDOM_SEEDS[Math.floor(Math.random() * RANDOM_SEEDS.length)];
}

/**
 * Formats milliseconds into mm:ss or hh:mm:ss.
 * @param {number} ms
 * @returns {string}
 */
function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "Live / Không rõ";
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

/**
 * Parses a seek position like "90", "1:30", or "1:02:03" into milliseconds.
 * @param {string} input
 * @returns {number | null}
 */
function parseTimeToMs(input) {
  if (!input) return null;
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const parts = trimmed.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return (parts[0] * 60 + parts[1]) * 1000;
  }
  if (parts.length === 3) {
    return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  }
  return null;
}

/**
 * Initializes the singleton ZiPlayer PlayerManager and wires guild notifications.
 * @returns {PlayerManager}
 */
function initMusicManager() {
  const manager = new PlayerManager({
    plugins: [
      new TTSPlugin({ defaultLang: "vi" }),
      new YouTubePlugin(),
      new SoundCloudPlugin(),
      new SpotifyPlugin(),
      new AttachmentsPlugin({ maxFileSize: 25 * 1024 * 1024 }),
    ],
    autoCleanup: true,
    enableSearchCache: true,
  });

  manager.on("trackStart", (player, track) => {
    const channel = player.userdata?.channel;
    if (!channel) return;

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle("🎵 Bé đang phát nhạc nè")
      .setDescription(`**[${track.title}](${track.url})**`)
      .addFields(
        {
          name: "⏱️ Thời lượng",
          value: track.isLive ? "🔴 Live" : formatDuration(track.duration),
          inline: true,
        },
        {
          name: "👤 Yêu cầu bởi",
          value: track.requestedBy ? `<@${track.requestedBy}>` : "Không rõ",
          inline: true,
        }
      );

    if (track.thumbnail) {
      embed.setThumbnail(track.thumbnail);
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("music_pause").setLabel("Tạm dừng").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("music_skip").setLabel("Qua bài").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music_stop").setLabel("Tắt nhạc").setStyle(ButtonStyle.Danger)
    );

    channel.send({ embeds: [embed], components: [row] }).catch(() => {});
  });

  manager.on("queueAdd", (player, track) => {
    const channel = player.userdata?.channel;
    if (!channel) return;
    // Avoid double-announcing when the player was idle and is about to emit trackStart.
    if (!player.currentTrack || player.currentTrack.id === track.id) return;

    channel
      .send(`➕ Bé đã thêm **${track.title}** vào hàng chờ cho cậu rùi nha 💕`)
      .catch(() => {});
  });

  manager.on("queueAddList", (player, tracks) => {
    const channel = player.userdata?.channel;
    if (!channel || !tracks?.length) return;

    channel
      .send(`📜 Bé đã thêm **${tracks.length}** bài từ playlist vào hàng chờ cho cậu nè ✨`)
      .catch(() => {});
  });

  manager.on("queueEnd", async (player) => {
    const channel = player.userdata?.channel;

    if (player.autoPlay() && player.previousTrack) {
      try {
        const related = await player.createRelatedTracks(player.previousTrack);
        if (related && related.length > 0) {
          await player.play(related[0], { requestedBy: player.previousTrack.requestedBy });
          return;
        }
      } catch (err) {
        console.error(`[Music/${player.guildId}] Autoplay fallback error:`, err.message);
      }
    }

    if (player.userdata?.random24h) {
      try {
        await player.play(getRandomSeedQuery(player.userdata.randomGenre), {
          requestedBy: player.previousTrack?.requestedBy || "random24h",
        });
        return;
      } catch (err) {
        console.error(`[Music/${player.guildId}] Random 24h fallback error:`, err.message);
      }
    }

    if (channel) {
      channel
        .send("Hết danh sách phát rồi nè, cậu muốn nghe thêm bài gì cứ gọi bé nha!")
        .catch(() => {});
    }
  });

  manager.on("playerError", (player, error, track) => {
    console.error(`[Music/${player.guildId}] Player error:`, error);
    const channel = player.userdata?.channel;
    if (!channel) return;

    const title = track?.title ? `**${track.title}**` : "bài này";
    channel
      .send(`🥺 Ui, bé gặp lỗi khi phát ${title} mất rồi... để bé thử bài khác hoặc cậu thử lại nha!`)
      .catch(() => {});
  });

  manager.on("connectionError", (player, error) => {
    console.error(`[Music/${player.guildId}] Connection error:`, error);
    const channel = player.userdata?.channel;
    if (!channel) return;

    channel
      .send("🥺 Kết nối voice của bé bị trục trặc mất tiêu rồi, cậu gọi bé vào lại nha!")
      .catch(() => {});
  });

  return manager;
}

/**
 * Ensures the user is in a voice channel the bot can join, and returns or creates a Player.
 * @param {PlayerManager} manager
 * @param {import("discord.js").Message} message
 * @returns {Promise<{ player?: import("ziplayer").Player, error?: string }>}
 */
async function ensureVoicePlayer(manager, message) {
  const voiceChannel = message.member?.voice?.channel;
  if (!voiceChannel) {
    return {
      error: "🥺 Cậu chưa vào kênh thoại nào hết á, vô voice trước rồi gọi bé nha 💕",
    };
  }

  const botMember = message.guild.members.me;
  const botVoiceId = botMember?.voice?.channelId;
  if (botVoiceId && botVoiceId !== voiceChannel.id) {
    return {
      error: `🥺 Bé đang ở trong kênh <#${botVoiceId}> mất rùi, cậu qua đó với bé nha!`,
    };
  }

  const perms = voiceChannel.permissionsFor(botMember);
  if (
    !perms?.has(PermissionsBitField.Flags.Connect) ||
    !perms?.has(PermissionsBitField.Flags.Speak)
  ) {
    return {
      error: "🥺 Bé hong có quyền **Kết nối** hoặc **Nói** trong kênh thoại này á, cậu cấp quyền cho bé nha!",
    };
  }

  let player = getPlayer(message.guildId);
  if (!player) {
    player = await manager.create(message.guildId, {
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
      ffmpegPath: ffmpegStatic || undefined,
      userdata: { channel: message.channel },
    });
    player.autoPlay(true);
  } else {
    player.userdata = { ...(player.userdata || {}), channel: message.channel };
  }

  if (!player.connection) {
    await player.connect(voiceChannel);
  }

  return { player };
}

/**
 * Plays a query or URL in the message author's voice channel.
 */
async function playTrack(manager, message, query, { silentSuccess = false } = {}) {
  const { player, error } = await ensureVoicePlayer(manager, message);
  if (error) {
    return { ok: false, reply: error };
  }

  try {
    const result = await player.play(query, { requestedBy: message.author.id });
    if (!result) {
      return {
        ok: false,
        reply: `🥺 Bé tìm hong thấy bài **${query}** đâu hết á, cậu thử tên khác hoặc gửi link cho bé nha!`,
      };
    }

    if (silentSuccess) {
      return { ok: true, reply: null };
    }
    return {
      ok: true,
      reply: `🔍 Để bé tìm **${query}** cho cậu nghe liền nha 🎵`,
    };
  } catch (err) {
    console.error("[Music] playTrack error:", err);
    return {
      ok: false,
      reply: "🥺 Bé hong mở được bài này rồi cậu ơi, cậu thử bài khác xem sao nha!",
    };
  }
}

/**
 * Builds an Embed showing the current track and upcoming queue.
 */
function buildQueueEmbed(player) {
  const current = player.currentTrack;
  const upcoming = player.upcomingTracks || [];

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle("🎶 Danh sách phát của bé nè");

  if (!current && upcoming.length === 0) {
    embed.setDescription("Hàng chờ đang trống trơn nè, cậu mở bài mới đi 💕");
    return embed;
  }

  const lines = [];
  if (current) {
    const time = player.getTime();
    lines.push(
      `**Đang phát:** [${current.title}](${current.url}) \`[${time.formatted.current} / ${time.formatted.total}]\``
    );
  }

  if (upcoming.length > 0) {
    const preview = upcoming
      .slice(0, 10)
      .map(
        (t, idx) =>
          `\`${idx + 1}.\` [${t.title}](${t.url}) \`(${t.isLive ? "Live" : formatDuration(t.duration)})\``
      )
      .join("\n");
    lines.push("", "**Tiếp theo:**", preview);
    if (upcoming.length > 10) {
      lines.push(`*...và còn ${upcoming.length - 10} bài nữa nha ✨*`);
    }
  } else {
    lines.push("", "*Chưa có bài nào trong hàng chờ tiếp theo nè.*");
  }

  embed.setDescription(lines.join("\n"));
  embed.setFooter({ text: `Âm lượng: ${player.volume}%` });
  return embed;
}

/**
 * Builds a Now Playing Embed.
 */
function buildNowPlayingEmbed(player) {
  const current = player.currentTrack;
  if (!current) return null;

  const time = player.getTime();
  const bar = player.getProgressBar({ size: 14 });
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle(player.isPaused ? "⏸️ Nhạc đang tạm dừng nè" : "🎵 Đang phát cho cậu nghe")
    .setDescription(`**[${current.title}](${current.url})**\n\n${bar}`)
    .addFields(
      { name: "⏱️ Tiến độ", value: `${time.formatted.current} / ${time.formatted.total}`, inline: true },
      { name: "🔊 Âm lượng", value: `${player.volume}%`, inline: true },
      {
        name: "👤 Yêu cầu bởi",
        value: current.requestedBy ? `<@${current.requestedBy}>` : "Không rõ",
        inline: true,
      }
    );

  if (current.thumbnail) {
    embed.setThumbnail(current.thumbnail);
  }
  return embed;
}

async function handleMusicInteraction(interaction) {
  if (!interaction.isButton()) return false;
  if (!["music_pause", "music_skip", "music_stop"].includes(interaction.customId)) return false;

  const player = getPlayer(interaction.guildId);
  if (!player) {
    await interaction.reply({ content: "Hiện tại không có bài nào đang phát!", ephemeral: true });
    return true;
  }

  const userVoiceId = interaction.member?.voice?.channelId;
  const botVoiceId = interaction.guild.members.me?.voice?.channelId;
  if (!userVoiceId || (botVoiceId && botVoiceId !== userVoiceId)) {
    await interaction.reply({ content: "Cậu cần ở cùng kênh thoại với bot mới bấm được nha!", ephemeral: true });
    return true;
  }

  if (interaction.customId === "music_pause") {
    if (player.isPaused) {
      await player.resume();
      await interaction.reply({ content: "Đã phát tiếp nhạc!", ephemeral: true });
    } else {
      await player.pause();
      await interaction.reply({ content: "Đã tạm dừng nhạc!", ephemeral: true });
    }
    return true;
  }

  if (interaction.customId === "music_skip") {
    const ok = await player.skip();
    await interaction.reply({ content: ok ? "Đã qua bài tiếp theo!" : "Hết bài để qua rồi!", ephemeral: true });
    return true;
  }

  if (interaction.customId === "music_stop") {
    await player.stop();
    await player.destroy();
    await interaction.reply({ content: "Đã tắt nhạc và rời kênh thoại!", ephemeral: true });
    return true;
  }

  return false;
}

module.exports = {
  EMBED_COLOR,
  initMusicManager,
  ensureVoicePlayer,
  playTrack,
  buildQueueEmbed,
  buildNowPlayingEmbed,
  parseTimeToMs,
  formatDuration,
  handleMusicInteraction,
  getRandomSeedQuery,
};
