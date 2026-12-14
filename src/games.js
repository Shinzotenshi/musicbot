const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionsBitField,
} = require("discord.js");
const { saveStore, getUserData, getGuildConfig } = require("./storage");
const { formatXu } = require("./economy");

const EMBED_COLOR = 0xff8fab;
const PULL_COST = 160;

const WUWA_5_STAR = ["Jinhsi", "Changli", "Camellya", "Shorekeeper", "Carlotta", "Zani", "Phoebe"];
const WUWA_4_STAR = ["Sanhua", "Danjin", "Mortefi", "Yangyang", "Chixia", "Baizhi", "Taoqi"];
const WUWA_3_STAR = ["Originite Sword", "Guardian Rectifier", "Voyager Broadblade", "Pistols of Night"];

const BAUCUA_FACES = [
  { id: "bau", label: "Bầu" },
  { id: "cua", label: "Cua" },
  { id: "tom", label: "Tôm" },
  { id: "ca", label: "Cá" },
  { id: "ga", label: "Gà" },
  { id: "nai", label: "Nai" },
];

const SLOT_SYMBOLS = ["7", "BAR", "CHERRY", "BELL", "GEM"];

function isAdmin(member) {
  return member?.permissions?.has(PermissionsBitField.Flags.ManageGuild);
}

function rollWuwaPull(u) {
  u.gachaPity5 += 1;
  u.gachaPity4 += 1;
  const r = Math.random();
  const rate5 = u.gachaPity5 >= 80 ? 1 : u.gachaPity5 >= 65 ? 0.15 : 0.008;

  if (r < rate5) {
    u.gachaPity5 = 0;
    const char = WUWA_5_STAR[Math.floor(Math.random() * WUWA_5_STAR.length)];
    u.wuwaCollection.push(`5★ ${char}`);
    return { rarity: 5, name: char };
  }
  if (u.gachaPity4 >= 10 || r < rate5 + 0.051) {
    u.gachaPity4 = 0;
    const char = WUWA_4_STAR[Math.floor(Math.random() * WUWA_4_STAR.length)];
    u.wuwaCollection.push(`4★ ${char}`);
    return { rarity: 4, name: char };
  }
  const item = WUWA_3_STAR[Math.floor(Math.random() * WUWA_3_STAR.length)];
  return { rarity: 3, name: item };
}

function buildBauCuaMessage() {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle("Sòng Bầu Cua Bảo Beii")
    .setDescription("Bấm nút bên dưới để cược **10% số dư ví** vào linh vật cậu chọn!\nTrúng 1 con: **x2**, 2 con: **x3**, 3 con: **x4**.");

  const row1 = new ActionRowBuilder().addComponents(
    BAUCUA_FACES.slice(0, 3).map((f) =>
      new ButtonBuilder().setCustomId(`baucua_${f.id}`).setLabel(f.label).setStyle(ButtonStyle.Primary)
    )
  );
  const row2 = new ActionRowBuilder().addComponents(
    BAUCUA_FACES.slice(3, 6).map((f) =>
      new ButtonBuilder().setCustomId(`baucua_${f.id}`).setLabel(f.label).setStyle(ButtonStyle.Secondary)
    )
  );
  return { embeds: [embed], components: [row1, row2] };
}

function buildCfBoardMessage() {
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setTitle("Sòng Tung Đồng Xu (Coin Flip)")
    .setDescription("Bấm nút bên dưới để nhập số xu cược và chọn Mặt Ngửa (H) / Mặt Sấp (T).\nChuỗi thắng nhân **x2..x10**, đánh **all** thắng **x3**!");

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("cf_open_modal").setLabel("Đặt Cược Ngay").setStyle(ButtonStyle.Success)
  );
  return { embeds: [embed], components: [row] };
}

async function playCoinFlip(userId, amountRaw, sideRaw) {
  const u = getUserData(userId);
  const isAll = String(amountRaw).toLowerCase() === "all";
  const bet = isAll ? u.xu : Number(amountRaw);

  if (!Number.isFinite(bet) || bet <= 0) {
    return { ok: false, text: "Số xu cược không hợp lệ!" };
  }
  if (u.xu < bet) {
    return { ok: false, text: `Ví cậu chỉ còn **${formatXu(u.xu)}**, không đủ để cược!` };
  }

  const pick = String(sideRaw || "h").toLowerCase().startsWith("t") ? "t" : "h";
  const result = Math.random() < 0.5 ? "h" : "t";
  const resultLabel = result === "h" ? "Ngửa (H)" : "Sấp (T)";

  if (pick === result) {
    u.cfStreak += 1;
    const mult = isAll ? 3 : Math.min(10, Math.max(2, u.cfStreak + 1));
    const profit = bet * (mult - 1);
    u.xu += profit;
    saveStore();
    return {
      ok: true,
      text: `Ra **${resultLabel}**! Cậu thắng **${formatXu(profit)}** (x${mult}, chuỗi ${u.cfStreak}). Ví: **${formatXu(u.xu)}**`,
    };
  } else {
    u.cfStreak = 0;
    u.xu -= bet;
    saveStore();
    return {
      ok: true,
      text: `Ra **${resultLabel}**! Cậu thua **${formatXu(bet)}** rồi. Ví còn: **${formatXu(u.xu)}**`,
    };
  }
}

async function handleGamesCommand(message, cmd, args) {
  const userId = message.author.id;
  const u = getUserData(userId);

  switch (cmd) {
    case "gacha": {
      const sub = (args[0] || "x1").toLowerCase();
      if (sub === "vi") {
        await message.reply(
          `Ví của cậu có **${formatXu(u.xu)}** | Pity 5★: **${u.gachaPity5}/80** | Pity 4★: **${u.gachaPity4}/10**`
        );
        return true;
      }
      const count = sub === "x10" ? 10 : 1;
      const totalCost = count * PULL_COST;
      if (u.xu < totalCost) {
        await message.reply(`Cần **${formatXu(totalCost)}** để quay x${count}, ví cậu chỉ có **${formatXu(u.xu)}**.`);
        return true;
      }
      u.xu -= totalCost;
      const results = [];
      for (let i = 0; i < count; i++) {
        results.push(rollWuwaPull(u));
      }
      saveStore();
      const lines = results.map((r) => `${r.rarity === 5 ? "[5★]" : r.rarity === 4 ? "[4★]" : "[3★]"} **${r.name}**`);
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Kết quả Gacha WuWa x${count}`)
        .setDescription(lines.join("\n"))
        .setFooter({ text: `Ví còn: ${formatXu(u.xu)} | Pity 5★: ${u.gachaPity5}/80` });
      await message.reply({ embeds: [embed] });
      return true;
    }

    case "setbaucua": {
      if (!isAdmin(message.member)) {
        await message.reply("Chỉ Admin mới mở được sòng Bầu Cua nha!");
        return true;
      }
      const sent = await message.channel.send(buildBauCuaMessage());
      const cfg = getGuildConfig(message.guildId);
      cfg.chongTroi[message.channelId] = { type: "baucua", messageId: sent.id, enabled: true };
      saveStore();
      return true;
    }

    case "setcf": {
      if (!isAdmin(message.member)) {
        await message.reply("Chỉ Admin mới mở được sòng Tung Đồng Xu nha!");
        return true;
      }
      const sent = await message.channel.send(buildCfBoardMessage());
      const cfg = getGuildConfig(message.guildId);
      cfg.chongTroi[message.channelId] = { type: "cf", messageId: sent.id, enabled: true };
      saveStore();
      return true;
    }

    case "chongtroi": {
      if (!isAdmin(message.member)) {
        await message.reply("Chỉ Admin mới dùng được lệnh này nha!");
        return true;
      }
      const cfg = getGuildConfig(message.guildId);
      const entry = cfg.chongTroi[message.channelId];
      if (!entry) {
        await message.reply("Kênh này chưa có bảng sòng cược nào (`!setbaucua` hoặc `!setcf`).");
        return true;
      }
      entry.enabled = !entry.enabled;
      saveStore();
      await message.reply(entry.enabled ? "Đã bật chế độ **Chống trôi** cho sòng cược kênh này." : "Đã tắt **Chống trôi** ở kênh này.");
      return true;
    }

    case "cf": {
      const res = await playCoinFlip(userId, args[0], args[1]);
      await message.reply(res.text);
      return true;
    }

    case "slot": {
      const isAll = String(args[0]).toLowerCase() === "all";
      const bet = isAll ? u.xu : Number(args[0]);
      if (!Number.isFinite(bet) || bet <= 0) {
        await message.reply("Cú pháp: `!slot <số xu | all>`");
        return true;
      }
      if (u.xu < bet) {
        await message.reply(`Ví cậu chỉ còn **${formatXu(u.xu)}**!`);
        return true;
      }
      const a = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      const b = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];
      const c = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];

      let msg;
      if (a === b && b === c) {
        u.slotStreak += 1;
        const mult = isAll ? 3 : Math.min(10, Math.max(2, u.slotStreak + 2));
        const profit = bet * (mult - 1);
        u.xu += profit;
        msg = `[ ${a} | ${b} | ${c} ] JACKPOT! Thắng **${formatXu(profit)}** (x${mult}). Ví: **${formatXu(u.xu)}**`;
      } else if (a === b || b === c || a === c) {
        u.slotStreak += 1;
        const profit = Math.floor(bet * 0.5);
        u.xu += profit;
        msg = `[ ${a} | ${b} | ${c} ] Trúng 2 ô! Lời **${formatXu(profit)}**. Ví: **${formatXu(u.xu)}**`;
      } else {
        u.slotStreak = 0;
        u.xu -= bet;
        msg = `[ ${a} | ${b} | ${c} ] Trượt rồi! Mất **${formatXu(bet)}**. Ví còn: **${formatXu(u.xu)}**`;
      }
      saveStore();
      await message.reply(msg);
      return true;
    }

    default:
      return false;
  }
}

async function handleGamesInteraction(interaction) {
  if (interaction.isButton()) {
    if (interaction.customId.startsWith("baucua_")) {
      const pick = interaction.customId.replace("baucua_", "");
      const u = getUserData(interaction.user.id);
      if (u.xu < 10) {
        await interaction.reply({ content: "Ví cậu dưới 10 Xu rồi, cày thêm đi nha!", ephemeral: true });
        return true;
      }
      const bet = Math.max(10, Math.floor(u.xu * 0.1));
      const dice = [0, 1, 2].map(() => BAUCUA_FACES[Math.floor(Math.random() * BAUCUA_FACES.length)]);
      const hits = dice.filter((d) => d.id === pick).length;
      const diceText = dice.map((d) => d.label).join(" - ");

      if (hits > 0) {
        const profit = bet * hits;
        u.xu += profit;
        saveStore();
        await interaction.reply({
          content: `Kết quả: **[${diceText}]** | Cậu cược **${formatXu(bet)}** trúng ${hits} con, lời **${formatXu(profit)}**! Ví: **${formatXu(u.xu)}**`,
          ephemeral: true,
        });
      } else {
        u.xu -= bet;
        saveStore();
        await interaction.reply({
          content: `Kết quả: **[${diceText}]** | Trượt rồi, mất **${formatXu(bet)}**! Ví còn: **${formatXu(u.xu)}**`,
          ephemeral: true,
        });
      }
      return true;
    }

    if (interaction.customId === "cf_open_modal") {
      const modal = new ModalBuilder().setCustomId("cf_modal_submit").setTitle("Cược Tung Đồng Xu");
      const amountInput = new TextInputBuilder()
        .setCustomId("cf_amount")
        .setLabel("Số xu cược (hoặc gõ 'all')")
        .setStyle(TextInputStyle.Short)
        .setRequired(true);
      const sideInput = new TextInputBuilder()
        .setCustomId("cf_side")
        .setLabel("Chọn mặt: h (Ngửa) hoặc t (Sấp)")
        .setStyle(TextInputStyle.Short)
        .setValue("h")
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(amountInput),
        new ActionRowBuilder().addComponents(sideInput)
      );
      await interaction.showModal(modal);
      return true;
    }
  }

  if (interaction.isModalSubmit() && interaction.customId === "cf_modal_submit") {
    const amount = interaction.fields.getTextInputValue("cf_amount");
    const side = interaction.fields.getTextInputValue("cf_side");
    const res = await playCoinFlip(interaction.user.id, amount, side);
    await interaction.reply({ content: res.text, ephemeral: true });
    return true;
  }

  return false;
}

async function handleChongTroiOnMessage(message) {
  const cfg = getGuildConfig(message.guildId);
  const entry = cfg.chongTroi[message.channelId];
  if (!entry || !entry.enabled) return;
  if (message.id === entry.messageId) return;

  try {
    const oldMsg = await message.channel.messages.fetch(entry.messageId).catch(() => null);
    if (oldMsg) await oldMsg.delete().catch(() => {});
    const payload = entry.type === "baucua" ? buildBauCuaMessage() : buildCfBoardMessage();
    const newMsg = await message.channel.send(payload);
    entry.messageId = newMsg.id;
    saveStore();
  } catch {
    // Ignore transient delete/send errors
  }
}

module.exports = {
  handleGamesCommand,
  handleGamesInteraction,
  handleChongTroiOnMessage,
};
