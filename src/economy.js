const { EmbedBuilder } = require("discord.js");
const { store, saveStore, getUserData } = require("./storage");

const EMBED_COLOR = 0xff8fab;
const DAILY_COOLDOWN = 20 * 60 * 60 * 1000;
const WORK_COOLDOWN = 5 * 60 * 1000;
const DEBT_DURATION = 24 * 60 * 60 * 1000;

function formatXu(n) {
  return Math.floor(n).toLocaleString("vi-VN") + " Xu";
}

function addXp(userId, amount = 10) {
  const u = getUserData(userId);
  u.xp += amount;
  const needed = u.level * 100;
  let leveledUp = false;
  while (u.xp >= u.level * 100) {
    u.xp -= u.level * 100;
    u.level += 1;
    u.xu += u.level * 200;
    leveledUp = true;
  }
  saveStore();
  return { leveledUp, level: u.level, needed };
}

async function handleEconomyCommand(message, cmd, args) {
  const userId = message.author.id;
  const u = getUserData(userId);
  const now = Date.now();

  switch (cmd) {
    case "newbie": {
      if (u.newbieClaimed) {
        await message.reply("Cậu đã nhận quà tân thủ 16,000 Xu rồi mà!");
        return true;
      }
      u.newbieClaimed = true;
      u.xu += 16000;
      saveStore();
      await message.reply(`Chúc mừng tân thủ! Cậu nhận được **16,000 Xu** khởi nghiệp. Số dư hiện tại: **${formatXu(u.xu)}**`);
      return true;
    }

    case "daily": {
      if (now - u.lastDaily < DAILY_COOLDOWN) {
        const remainH = Math.ceil((DAILY_COOLDOWN - (now - u.lastDaily)) / 3600000);
        await message.reply(`Cậu đã điểm danh hôm nay rồi, quay lại sau khoảng **${remainH} giờ** nữa nha!`);
        return true;
      }
      const reward = 2000 + u.level * 150;
      u.lastDaily = now;
      u.xu += reward;
      saveStore();
      await message.reply(`Điểm danh thành công! Cậu nhận được **${formatXu(reward)}**. Ví hiện tại: **${formatXu(u.xu)}**`);
      return true;
    }

    case "work":
    case "cay": {
      if (now - u.lastWork < WORK_COOLDOWN) {
        const remainS = Math.ceil((WORK_COOLDOWN - (now - u.lastWork)) / 1000);
        await message.reply(`Nghỉ tay chút đi cậu, **${remainS} giây** nữa mới cày tiếp được nha!`);
        return true;
      }
      const jobs = [
        "chạy grab ngoài nắng",
        "code dạo fix bug",
        "phục vụ quán trà sữa",
        "stream game tới sáng",
        "đi đào khoáng sản",
      ];
      const job = jobs[Math.floor(Math.random() * jobs.length)];
      const reward = 400 + Math.floor(Math.random() * 600);
      u.lastWork = now;
      u.xu += reward;
      saveStore();
      await message.reply(`Cậu vừa **${job}** và kiếm được **${formatXu(reward)}**! Ví: **${formatXu(u.xu)}**`);
      return true;
    }

    case "give": {
      const target = message.mentions.users.first();
      const amount = Number(args.find((a) => /^\d+$/.test(a)));
      if (!target || target.bot || !Number.isFinite(amount) || amount <= 0) {
        await message.reply("Cú pháp: `!give @user <số xu>` nha!");
        return true;
      }
      if (target.id === userId) {
        await message.reply("Tự chuyển cho mình làm gì vậy cậu?");
        return true;
      }
      if (u.xu < amount) {
        await message.reply(`Ví cậu không đủ! Hiện chỉ có **${formatXu(u.xu)}**.`);
        return true;
      }
      const receiver = getUserData(target.id);
      u.xu -= amount;
      receiver.xu += amount;
      saveStore();
      await message.reply(`Đã chuyển **${formatXu(amount)}** cho <@${target.id}> thành công!`);
      return true;
    }

    case "status":
    case "profile":
    case "lv": {
      const target = message.mentions.users.first() || message.author;
      const tu = getUserData(target.id);
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Hồ sơ của ${target.username}`)
        .setThumbnail(target.displayAvatarURL())
        .addFields(
          { name: "Cấp độ", value: `Level ${tu.level} (${tu.xp}/${tu.level * 100} XP)`, inline: true },
          { name: "Ví Xu", value: formatXu(tu.xu), inline: true },
          { name: "Nợ hiện tại", value: formatXu(tu.debt), inline: true },
          { name: "Chuỗi thắng CF", value: `${tu.cfStreak}`, inline: true },
          { name: "Chuỗi thắng Slot", value: `${tu.slotStreak}`, inline: true }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    case "rank":
    case "topxu":
    case "bxh": {
      const sorted = Object.entries(store.users)
        .sort(([, a], [, b]) => b.xu - a.xu)
        .slice(0, 10);
      const desc =
        sorted.length === 0
          ? "Chưa có đại gia nào trong server hết."
          : sorted
              .map(([id, data], idx) => `\`#${idx + 1}\` <@${id}> — **${formatXu(data.xu)}** (Lv.${data.level})`)
              .join("\n");
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Bảng Xếp Hạng Đại Gia")
        .setDescription(desc);
      await message.reply({ embeds: [embed] });
      return true;
    }

    case "vay": {
      const amount = Number(args[0]);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
        await message.reply("Cậu chỉ được vay từ **1** đến **50,000 Xu** thôi (`!vay <số xu>`).");
        return true;
      }
      if (u.debt > 0) {
        await message.reply(`Cậu đang nợ **${formatXu(u.debt)}**, trả hết rồi mới vay tiếp được nha!`);
        return true;
      }
      u.xu += amount;
      u.debt = Math.ceil(amount * 1.2);
      u.debtDueAt = now + DEBT_DURATION;
      saveStore();
      await message.reply(`Đã giải ngân **${formatXu(amount)}**! Tổng nợ cần trả (lãi 20%): **${formatXu(u.debt)}** trong 24h.`);
      return true;
    }

    case "trano": {
      if (u.debt <= 0) {
        await message.reply("Cậu đâu có nợ đồng nào đâu!");
        return true;
      }
      if (u.xu < u.debt) {
        await message.reply(`Cậu cần **${formatXu(u.debt)}** để trả nợ, hiện chỉ có **${formatXu(u.xu)}**.`);
        return true;
      }
      const paid = u.debt;
      u.xu -= paid;
      u.debt = 0;
      u.debtDueAt = 0;
      saveStore();
      await message.reply(`Đã trả sạch **${formatXu(paid)}** tiền nợ! Ví còn: **${formatXu(u.xu)}**.`);
      return true;
    }

    case "no": {
      if (u.debt <= 0) {
        await message.reply("Sổ nợ sạch bóng, cậu không nợ đồng nào!");
        return true;
      }
      const overdue = now > u.debtDueAt ? " (ĐÃ QUÁ HẠN!)" : "";
      await message.reply(`Cậu đang nợ **${formatXu(u.debt)}**${overdue}. Dùng \`!trano\` để thanh toán nha.`);
      return true;
    }

    case "doino": {
      const target = message.mentions.users.first();
      if (!target) {
        await message.reply("Cú pháp: `!doino @user`");
        return true;
      }
      const tu = getUserData(target.id);
      if (tu.debt <= 0) {
        await message.reply(`<@${target.id}> không có nợ nào hết!`);
        return true;
      }
      if (now < tu.debtDueAt) {
        await message.reply(`<@${target.id}> chưa quá hạn trả nợ nên chưa siết được nha!`);
        return true;
      }
      const seized = Math.min(tu.xu, tu.debt);
      tu.xu -= seized;
      tu.debt -= seized;
      if (tu.debt <= 0) tu.debtDueAt = 0;
      u.xu += Math.floor(seized * 0.2);
      saveStore();
      await message.reply(`Đã siết nợ **${formatXu(seized)}** từ <@${target.id}>! Thưởng công đòi nợ: **${formatXu(Math.floor(seized * 0.2))}**.`);
      return true;
    }

    default:
      return false;
  }
}

module.exports = {
  formatXu,
  addXp,
  handleEconomyCommand,
};
