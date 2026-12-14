const { ChannelType, PermissionsBitField } = require("discord.js");

/**
 * Checks if the message is a `meow tag ...` relay command.
 * @param {string} content
 * @returns {boolean}
 */
function isRelayTrigger(content) {
  return /^(?:bé\s+)?meow\b[\s,]+tag\b/i.test(content.trim());
}

/**
 * Extracts target user, target channel, and message content from natural Vietnamese text.
 * @param {string} content
 * @returns {{ userRaw: string, channelRaw: string | null, messageContent: string } | null}
 */
function parseRelayCommand(content) {
  const body = content.trim().replace(/^(?:bé\s+)?meow\b[\s,]+tag\b\s*/i, "");
  if (!body) return null;

  // Split around "với nội dung" or "nội dung" if present
  let head = body;
  let messageContent = "";
  const contentSplit = body.match(/^(.*?)\s+(?:với\s+)?nội\s+dung\s+([\s\S]+)$/i);
  if (contentSplit) {
    head = contentSplit[1].trim();
    messageContent = contentSplit[2].trim().replace(/^["“]|["”]$/g, "").trim();
  }

  // Extract channel phrase from head: "(trong|ở|sang|tới|vào) (kênh) <channel>"
  let userRaw = head;
  let channelRaw = null;
  const channelMatch = head.match(
    /^(.*?)\s+(?:trong|ở|sang|tới|vào)\s+(?:kênh\s+)?(<#\d+>|kênh\s+này|này|[^\s]+)\s*$/i
  );
  if (channelMatch) {
    userRaw = channelMatch[1].trim();
    channelRaw = channelMatch[2].trim();
  } else {
    // Also support "<user> kênh <channel>"
    const altChannelMatch = head.match(/^(.*?)\s+kênh\s+(<#\d+>|này|[^\s]+)\s*$/i);
    if (altChannelMatch) {
      userRaw = altChannelMatch[1].trim();
      channelRaw = altChannelMatch[2].trim();
    }
  }

  return {
    userRaw: userRaw.trim(),
    channelRaw,
    messageContent,
  };
}

/**
 * Resolves a guild member from a mention (<@id>) or approximate username/displayName.
 * @param {import("discord.js").Guild} guild
 * @param {string} userRaw
 * @returns {Promise<import("discord.js").GuildMember | null>}
 */
async function resolveTargetMember(guild, userRaw) {
  if (!userRaw) return null;

  const mentionMatch = userRaw.match(/^<@!?(\d+)>$/);
  if (mentionMatch) {
    return await guild.members.fetch(mentionMatch[1]).catch(() => null);
  }

  const query = userRaw.replace(/^@/, "").trim().toLowerCase();
  if (!query) return null;

  // Try searching via Discord API first, then fallback to cache
  const fetched = await guild.members.fetch({ query, limit: 5 }).catch(() => null);
  const pool = fetched && fetched.size > 0 ? fetched : guild.members.cache;

  return (
    pool.find(
      (m) =>
        m.displayName.toLowerCase() === query ||
        m.user.username.toLowerCase() === query
    ) ||
    pool.find(
      (m) =>
        m.displayName.toLowerCase().includes(query) ||
        m.user.username.toLowerCase().includes(query)
    ) ||
    null
  );
}

/**
 * Resolves a text channel from a mention (<#id>), "này", or partial name (supports emoji prefixes like 🍺・tavern).
 * @param {import("discord.js").Message} message
 * @param {string | null} channelRaw
 * @returns {import("discord.js").TextBasedChannel | null}
 */
function resolveTargetChannel(message, channelRaw) {
  if (!channelRaw) return null;

  if (/^(?:kênh\s+)?này$/i.test(channelRaw)) {
    return message.channel;
  }

  const mentionMatch = channelRaw.match(/^<#(\d+)>$/);
  if (mentionMatch) {
    const ch = message.guild.channels.cache.get(mentionMatch[1]);
    return ch && ch.isTextBased() ? ch : null;
  }

  const keyword = channelRaw.replace(/^#/, "").trim().toLowerCase();
  if (!keyword) return null;

  const textChannels = message.guild.channels.cache.filter(
    (c) =>
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
      c.isTextBased()
  );

  return (
    textChannels.find((c) => c.name.toLowerCase() === keyword) ||
    textChannels.find((c) => c.name.toLowerCase().includes(keyword)) ||
    null
  );
}

/**
 * Blocks @everyone and @here mentions in relayed content.
 * @param {string} text
 * @returns {string}
 */
function sanitizeRelayContent(text) {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1");
}

/**
 * Handles `meow tag ...` cross-channel mention & relay.
 * @param {import("discord.js").Message} message
 * @returns {Promise<boolean>} true if handled
 */
async function handleRelayMessage(message) {
  if (!isRelayTrigger(message.content)) return false;

  const isAdmin =
    message.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild) ||
    message.member?.permissions?.has(PermissionsBitField.Flags.ManageMessages) ||
    message.member?.permissions?.has(PermissionsBitField.Flags.Administrator);
  const isModChannel = message.channel.name?.toLowerCase().includes("moderator-only");

  if (!isAdmin && !isModChannel) {
    await message.reply(
      "Dạ tính năng chuyển tiếp tin nhắn này chỉ dành cho quản trị viên hoặc trong kênh #moderator-only thôi ạ."
    );
    return true;
  }

  const parsed = parseRelayCommand(message.content);
  if (!parsed || !parsed.userRaw) {
    await message.reply(
      'Dạ cậu dùng mẫu: `meow tag @tên sang kênh <tên kênh> với nội dung <tin nhắn>` nha!'
    );
    return true;
  }

  const targetMember = await resolveTargetMember(message.guild, parsed.userRaw);
  if (!targetMember) {
    await message.reply("Dạ bé tìm không thấy người này trong server ạ.");
    return true;
  }

  if (!parsed.channelRaw) {
    await message.reply({
      content: `Dạ cậu muốn bé qua kênh nào để nhắn cho <@${targetMember.id}> ạ?`,
      allowedMentions: { users: [] },
    });
    return true;
  }

  const targetChannel = resolveTargetChannel(message, parsed.channelRaw);
  if (!targetChannel) {
    await message.reply(
      `Dạ bé tìm không thấy kênh **${parsed.channelRaw}** trong server ạ, cậu nhập rõ tên kênh giúp bé nha!`
    );
    return true;
  }

  if (!parsed.messageContent) {
    await message.reply("Dạ cậu muốn bé nhắn nội dung gì cho bạn ấy ạ?");
    return true;
  }

  const botPerms = targetChannel.permissionsFor(message.guild.members.me);
  if (
    !botPerms?.has(PermissionsBitField.Flags.ViewChannel) ||
    !botPerms?.has(PermissionsBitField.Flags.SendMessages)
  ) {
    await message.reply(
      `Dạ bé không có quyền gửi tin nhắn ở kênh <#${targetChannel.id}> mất rồi ạ.`
    );
    return true;
  }

  const safeContent = sanitizeRelayContent(parsed.messageContent);
  await targetChannel.send({
    content: `<@${targetMember.id}> ${safeContent}`,
    allowedMentions: { users: [targetMember.id] },
  });

  await message.reply({
    content: `Dạ bé đã qua <#${targetChannel.id}> nhắn cho <@${targetMember.id}> rồi ạ!`,
    allowedMentions: { users: [] },
  });

  return true;
}

module.exports = {
  isRelayTrigger,
  parseRelayCommand,
  resolveTargetChannel,
  sanitizeRelayContent,
  handleRelayMessage,
};
