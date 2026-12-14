const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionsBitField,
} = require("discord.js");
const { getPlayer } = require("ziplayer");
const { saveStore, getGuildConfig } = require("./storage");
const { ensureVoicePlayer } = require("./music");

const EMBED_COLOR = 0xff8fab;

function toggleInList(list, item) {
  const idx = list.indexOf(item);
  if (idx >= 0) {
    list.splice(idx, 1);
    return false;
  }
  list.push(item);
  return true;
}

async function handleVoiceStateUpdate(oldState, newState) {
  const guild = newState.guild || oldState.guild;
  if (!guild) return;
  const cfg = getGuildConfig(guild.id);

  // 1. Auto-create temp room when user joins a channel named "Tạo room"
  if (newState.channel && /tạo\s*room/i.test(newState.channel.name) && !newState.member?.user?.bot) {
    try {
      const created = await guild.channels.create({
        name: `Phòng của ${newState.member.displayName}`,
        type: ChannelType.GuildVoice,
        parent: newState.channel.parentId || undefined,
      });
      cfg.tempRooms[created.id] = newState.member.id;
      saveStore();
      await newState.setChannel(created).catch(() => {});

      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Bảng Điều Khiển Phòng Thoại")
        .setDescription(`Chào <@${newState.member.id}>! Đây là phòng riêng của cậu.`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`room_lock_${created.id}`).setLabel("Khoá phòng").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`room_unlock_${created.id}`).setLabel("Mở khoá").setStyle(ButtonStyle.Success)
      );
      await created.send({ embeds: [embed], components: [row] }).catch(() => {});
    } catch (err) {
      console.error("[VoiceRoom] Lỗi tạo room:", err.message);
    }
  }

  // 2. Delete empty temp room
  if (oldState.channel && cfg.tempRooms[oldState.channel.id]) {
    if (oldState.channel.members.size === 0) {
      delete cfg.tempRooms[oldState.channel.id];
      saveStore();
      await oldState.channel.delete().catch(() => {});
    }
  }
}

async function handleRoomInteraction(interaction) {
  if (!interaction.isButton()) return false;
  if (!interaction.customId.startsWith("room_lock_") && !interaction.customId.startsWith("room_unlock_")) {
    return false;
  }

  const isLock = interaction.customId.startsWith("room_lock_");
  const channelId = interaction.customId.replace(/^room_(?:un)?lock_/, "");
  const cfg = getGuildConfig(interaction.guildId);
  const ownerId = cfg.tempRooms[channelId];

  if (ownerId && ownerId !== interaction.user.id) {
    await interaction.reply({ content: "Chỉ chủ phòng mới bấm được nút này nha!", ephemeral: true });
    return true;
  }

  const channel = interaction.guild.channels.cache.get(channelId);
  if (!channel) {
    await interaction.reply({ content: "Phòng này không còn tồn tại!", ephemeral: true });
    return true;
  }

  await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
    Connect: !isLock,
  });
  await interaction.reply({
    content: isLock ? "Đã **khoá** phòng thoại!" : "Đã **mở khoá** phòng thoại!",
    ephemeral: true,
  });
  return true;
}

async function handleAdminAndVoiceCommand(manager, message, cmd, args) {
  const cfg = getGuildConfig(message.guildId);
  const hasManageChannels = message.member?.permissions?.has(PermissionsBitField.Flags.ManageChannels);
  const hasManageGuild = message.member?.permissions?.has(PermissionsBitField.Flags.ManageGuild);

  switch (cmd) {
    case "join": {
      const { error } = await ensureVoicePlayer(manager, message);
      await message.reply(error || "Bé đã vào kênh thoại cắm cọc rồi nè!");
      return true;
    }

    case "leave": {
      const player = getPlayer(message.guildId);
      if (!player) {
        await message.reply("Bé đâu có đang ở trong phòng thoại nào đâu!");
        return true;
      }
      await player.stop();
      await player.destroy();
      await message.reply("Bé đã rời khỏi phòng thoại rồi nha!");
      return true;
    }

    case "fix": {
      const player = getPlayer(message.guildId);
      if (player) {
        await player.stop().catch(() => {});
        await player.destroy().catch(() => {});
      }
      await message.reply("Đã reset kết nối phát nhạc! Cậu gọi lại `!play` để phát tiếp nha.");
      return true;
    }

    case "setorder": {
      if (!hasManageChannels) {
        await message.reply("Cậu cần quyền Quản lý Kênh để dùng lệnh này nha!");
        return true;
      }
      const enabled = toggleInList(cfg.orderChannels, message.channelId);
      saveStore();
      await message.reply(
        enabled
          ? "Đã đặt kênh này làm **Kênh Order Nhạc** (gõ tên bài hoặc dán link YouTube sẽ tự phát)."
          : "Đã tắt chế độ **Kênh Order Nhạc** ở kênh này."
      );
      return true;
    }

    case "autovideo": {
      if (!hasManageChannels) {
        await message.reply("Cậu cần quyền Quản lý Kênh để dùng lệnh này nha!");
        return true;
      }
      const disabled = toggleInList(cfg.autoVideoDisabled, message.channelId);
      saveStore();
      await message.reply(disabled ? "Đã **tắt** Auto Video MP4 ở kênh này." : "Đã **bật** Auto Video MP4 ở kênh này.");
      return true;
    }

    case "autoyt": {
      if (!hasManageChannels) {
        await message.reply("Cậu cần quyền Quản lý Kênh để dùng lệnh này nha!");
        return true;
      }
      const disabled = toggleInList(cfg.autoYtDisabled, message.channelId);
      saveStore();
      await message.reply(disabled ? "Đã **tắt** tự động phát link YouTube ở kênh này." : "Đã **bật** tự động phát link YouTube ở kênh này.");
      return true;
    }

    case "lock": {
      if (!hasManageChannels) {
        await message.reply("Cậu không có quyền khoá kênh!");
        return true;
      }
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: false,
      });
      await message.reply("Đã khoá kênh chat này!");
      return true;
    }

    case "unlock": {
      if (!hasManageChannels) {
        await message.reply("Cậu không có quyền mở khoá kênh!");
        return true;
      }
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: true,
      });
      await message.reply("Đã mở khoá kênh chat này!");
      return true;
    }

    case "rename": {
      if (!hasManageChannels) {
        await message.reply("Cậu không có quyền đổi tên kênh!");
        return true;
      }
      const newName = args.join("-").trim();
      if (!newName) {
        await message.reply("Cú pháp: `!rename <tên kênh mới>`");
        return true;
      }
      await message.channel.setName(newName.slice(0, 100));
      await message.reply(`Đã đổi tên kênh thành **${newName}**!`);
      return true;
    }

    case "nick": {
      if (!message.member?.permissions?.has(PermissionsBitField.Flags.ManageNicknames)) {
        await message.reply("Cậu không có quyền đổi biệt danh!");
        return true;
      }
      const target = message.mentions.members.first() || message.member;
      const newNick = args.filter((a) => !a.startsWith("<@")).join(" ").trim();
      await target.setNickname(newNick || null);
      await message.reply(newNick ? `Đã đổi biệt danh cho <@${target.id}> thành **${newNick}**!` : `Đã xoá biệt danh của <@${target.id}>!`);
      return true;
    }

    case "role": {
      if (!message.member?.permissions?.has(PermissionsBitField.Flags.ManageRoles)) {
        await message.reply("Cậu không có quyền gán Role!");
        return true;
      }
      const target = message.mentions.members.first();
      const role = message.mentions.roles.first();
      if (!target || !role) {
        await message.reply("Cú pháp: `!role @user @role`");
        return true;
      }
      if (target.roles.cache.has(role.id)) {
        await target.roles.remove(role);
        await message.reply(`Đã gỡ role **${role.name}** khỏi <@${target.id}>!`);
      } else {
        await target.roles.add(role);
        await message.reply(`Đã cấp role **${role.name}** cho <@${target.id}>!`);
      }
      return true;
    }

    case "panel": {
      if (!hasManageGuild) {
        await message.reply("Chỉ Admin mới mở được Panel quản trị!");
        return true;
      }
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Bảng Điều Khiển Quản Trị")
        .setDescription(
          [
            "`!lock` / `!unlock` — Khoá / mở khoá kênh",
            "`!rename <tên>` — Đổi tên kênh",
            "`!nick @user <tên>` — Đổi biệt danh",
            "`!role @user @role` — Cấp / gỡ role",
            "`!setorder` / `!autovideo` / `!autoyt` — Bật tắt auto media",
            "`!setbaucua` / `!setcf` / `!chongtroi` — Quản lý sòng game",
          ].join("\n")
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    case "decor": {
      const theme = args.join(" ") || "Dễ thương";
      await message.reply(`Gợi ý trang trí kênh theo chủ đề **${theme}**: \`🌸・${theme.toLowerCase().replace(/\s+/g, "-")}\``);
      return true;
    }

    case "addgif": {
      const url = args[0];
      if (!url || !/^https?:\/\//i.test(url)) {
        await message.reply("Cú pháp: `!addgif <link gif>`");
        return true;
      }
      await message.reply(`Đã lưu GIF: ${url}`);
      return true;
    }

    default:
      return false;
  }
}

module.exports = {
  handleVoiceStateUpdate,
  handleRoomInteraction,
  handleAdminAndVoiceCommand,
};
