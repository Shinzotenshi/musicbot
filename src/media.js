const { EmbedBuilder } = require("discord.js");
const { store, saveStore, getUserData, getGuildConfig } = require("./storage");

const EMBED_COLOR = 0xff8fab;

const VIDEO_LINK_REGEX =
  /https?:\/\/(?:www\.|vm\.|vt\.)?(?:tiktok\.com|facebook\.com\/share\/[vr]|fb\.watch|instagram\.com\/(?:reel|p)|(?:twitter|x)\.com\/\w+\/status|threads\.net|reddit\.com\/r\/\w+\/comments|bilibili\.com\/video)\S+/i;

async function handleAutoVideoMessage(message) {
  const cfg = getGuildConfig(message.guildId);
  if (cfg.autoVideoDisabled.includes(message.channelId)) return false;

  const match = message.content.match(VIDEO_LINK_REGEX);
  if (!match) return false;

  const url = match[0];

  try {
    if (/tiktok\.com/i.test(url)) {
      const api = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`;
      const res = await fetch(api);
      const data = await res.json();
      const mp4 = data?.data?.play;
      if (mp4) {
        await message.reply({ content: `Video TikTok của cậu nè: ${mp4}` });
        return true;
      }
      await message.reply({ content: url.replace(/tiktok\.com/i, "vxtiktok.com") });
      return true;
    }

    if (/(?:twitter|x)\.com/i.test(url)) {
      await message.reply({ content: url.replace(/(?:twitter|x)\.com/i, "vxtwitter.com") });
      return true;
    }

    if (/instagram\.com/i.test(url)) {
      await message.reply({ content: url.replace(/instagram\.com/i, "ddinstagram.com") });
      return true;
    }

    if (/reddit\.com/i.test(url)) {
      await message.reply({ content: url.replace(/reddit\.com/i, "rxddit.com") });
      return true;
    }

    if (/threads\.net/i.test(url)) {
      await message.reply({ content: url.replace(/threads\.net/i, "vxthreads.net") });
      return true;
    }

    if (/facebook\.com\/share\/[vr]|fb\.watch/i.test(url)) {
      await message.reply({ content: `Link video Facebook gọn: <${url}>` });
      return true;
    }

    if (/bilibili\.com/i.test(url)) {
      await message.reply({ content: url.replace(/bilibili\.com/i, "vxbilibili.com") });
      return true;
    }
  } catch (err) {
    console.error("[AutoVideo] Error:", err.message);
  }
  return false;
}

async function handleAnimeCommand(message, args) {
  const sub = (args[0] || "top").toLowerCase();
  const endpoint =
    sub === "season"
      ? "https://api.jikan.moe/v4/seasons/now?limit=5"
      : sub === "upcoming"
      ? "https://api.jikan.moe/v4/seasons/upcoming?limit=5"
      : "https://api.jikan.moe/v4/top/anime?limit=5";

  try {
    const res = await fetch(endpoint);
    const json = await res.json();
    const list = json?.data || [];
    if (list.length === 0) {
      await message.reply("Không lấy được dữ liệu anime lúc này rồi cậu ơi!");
      return true;
    }
    const titleMap = {
      season: "Anime Đang Chiếu Mùa Này",
      upcoming: "Anime Sắp Ra Mắt",
      top: "Top Anime Đề Xuất",
    };
    const desc = list
      .map(
        (a, i) =>
          `\`${i + 1}.\` **[${a.title}](${a.url})** — Điểm: **${a.score || "N/A"}** | Tập: ${a.episodes || "?"}`
      )
      .join("\n");

    const embed = new EmbedBuilder()
      .setColor(EMBED_COLOR)
      .setTitle(titleMap[sub] || titleMap.top)
      .setDescription(desc);

    await message.reply({ embeds: [embed] });
  } catch (err) {
    console.error("[Anime] Error:", err.message);
    await message.reply("Lỗi khi tra cứu anime từ MyAnimeList rồi!");
  }
  return true;
}

async function handleWuwaCommand(message, args) {
  const sub = (args[0] || "help").toLowerCase();
  const target = message.mentions.users.first() || message.author;
  const u = getUserData(target.id);

  switch (sub) {
    case "help": {
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Wuthering Waves Tracker")
        .setDescription(
          [
            "`!wuwa import <link>` — Lưu link lịch sử convenes/tracker",
            "`!wuwa [@user]` — Xem hồ sơ WuWa & nhân vật đã quay",
            "`!wuwa vk [@user]` — Xem vũ khí/vật phẩm đã quay",
            "`!wuwa pity` — Xem pity 5★ và 4★ hiện tại",
            "`!wuwa top` — BXH người sở hữu nhiều 5★ nhất",
          ].join("\n")
        );
      await message.reply({ embeds: [embed] });
      return true;
    }

    case "import": {
      const link = args[1];
      if (!link || !/^https?:\/\//i.test(link)) {
        await message.reply("Cậu dán link WuWa tracker hợp lệ sau `!wuwa import <link>` nha!");
        return true;
      }
      const self = getUserData(message.author.id);
      self.wuwaUrl = link;
      saveStore();
      await message.reply("Đã lưu link WuWa Tracker của cậu thành công!");
      return true;
    }

    case "pity": {
      await message.reply(`Pity WuWa của <@${target.id}>: **5★: ${u.gachaPity5}/80** | **4★: ${u.gachaPity4}/10**`);
      return true;
    }

    case "vk": {
      const items = u.wuwaCollection.filter((x) => x.includes("3★") || x.includes("Sword") || x.includes("Rectifier"));
      await message.reply(
        items.length > 0
          ? `Vũ khí của <@${target.id}>: ${items.slice(-10).join(", ")}`
          : `<@${target.id}> chưa quay được vũ khí nào trong kho.`
      );
      return true;
    }

    case "top": {
      const sorted = Object.entries(store.users)
        .map(([id, data]) => ({
          id,
          fiveStars: (data.wuwaCollection || []).filter((c) => c.startsWith("5★")).length,
        }))
        .sort((a, b) => b.fiveStars - a.fiveStars)
        .slice(0, 10);
      const desc = sorted.map((s, i) => `\`#${i + 1}\` <@${s.id}> — **${s.fiveStars}** nhân vật 5★`).join("\n");
      const embed = new EmbedBuilder().setColor(EMBED_COLOR).setTitle("BXH Đại Gia WuWa 5★").setDescription(desc || "Chưa có dữ liệu.");
      await message.reply({ embeds: [embed] });
      return true;
    }

    default: {
      const chars = (u.wuwaCollection || []).slice(-15);
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`Hồ sơ WuWa của ${target.username}`)
        .addFields(
          { name: "Pity 5★ / 4★", value: `${u.gachaPity5}/80 | ${u.gachaPity4}/10`, inline: true },
          { name: "Link Tracker", value: u.wuwaUrl ? `[Đã liên kết](${u.wuwaUrl})` : "Chưa có", inline: true },
          { name: "Bộ sưu tập gần đây", value: chars.length > 0 ? chars.join(", ") : "Chưa quay lần nào" }
        );
      await message.reply({ embeds: [embed] });
      return true;
    }
  }
}

module.exports = {
  handleAutoVideoMessage,
  handleAnimeCommand,
  handleWuwaCommand,
};
