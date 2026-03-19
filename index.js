require('dotenv').config();
const { Client, GatewayIntentBits, REST, Routes, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const noblox = require('noblox.js');
const express = require('express');
const crypto = require('crypto');

// ==================== YAPILANDIRMA ====================
const TOKEN = process.env.TOKEN;
const COOKIE = process.env.COOKIE;
const GROUP_ID = parseInt(process.env.GROUP_ID);
const GUILD_ID = process.env.GUILD_ID;
const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;

const VERIFY_LOG = '1472672493817823292';
const RANK_LOG = '1472672493343998108';

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.DirectMessages
    ]
});

let rolesCache = [];
let robloxReady = false;
const verificationTokens = new Map();

// ==================== ROBLOX ====================
async function initRoblox() {
    try {
        await noblox.setCookie(COOKIE);
        const roles = await noblox.getRoles(GROUP_ID);
        rolesCache = roles.map(r => ({ id: r.id, name: r.name, rank: r.rank }));
        robloxReady = true;
        console.log(`✅ ${rolesCache.length} rol yüklendi.`);
    } catch (error) {
        console.error('❌ Roblox hatası:', error.message);
    }
}

// ==================== KOMUTLAR ====================
const commands = [
    {
        name: 'verify',
        description: 'Link ile doğrulama başlatır.',
        options: []
    },
    {
        name: 'update',
        description: 'Roblox rütbeni günceller.',
        options: []
    },
    {
        name: 'rütbelendir',
        description: 'Manuel rütbe değiştirir.',
        options: [
            { name: 'kullanıcı', description: 'Roblox kullanıcı adı', type: 3, required: true },
            { name: 'rütbe', description: 'Rütbe', type: 3, required: true, autocomplete: true },
            { name: 'sebep', description: 'Sebep', type: 3, required: false }
        ]
    },
    {
        name: 'kick',
        description: 'Kullanıcıyı gruptan atar.',
        options: [
            { name: 'kullanıcı', description: 'Roblox kullanıcı adı', type: 3, required: true },
            { name: 'sebep', description: 'Sebep', type: 3, required: false }
        ]
    },
    {
        name: 'duyuru',
        description: 'Duyuru yapar.',
        options: [
            { name: 'mesaj', description: 'Duyuru metni', type: 3, required: true }
        ]
    },
    {
        name: 'temizle',
        description: 'Mesaj siler.',
        options: [
            { name: 'miktar', description: '1-100', type: 4, required: true }
        ]
    },
    {
        name: 'kilitle',
        description: 'Kanalı kilitler.',
        options: [
            { name: 'kanal', description: 'Kanal', type: 7, required: false }
        ]
    }
];

// ==================== KOMUT KAYDI ====================
const rest = new REST({ version: '10' }).setToken(TOKEN);

async function registerCommands() {
    try {
        await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: commands });
        console.log('✅ Komutlar kaydedildi.');
    } catch (error) {
        console.error('❌ Komut kaydı hatası:', error.message);
    }
}

// ==================== WEB SUNUCUSU ====================
const app = express();
app.get('/verify/:token', async (req, res) => {
    const token = req.params.token;
    const data = verificationTokens.get(token);
    if (!data) return res.send('<h2>Link geçersiz veya süresi dolmuş.</h2>');

    const { memberId, guildId, username } = data;

    try {
        const guild = await client.guilds.fetch(guildId);
        const member = await guild.members.fetch(memberId);

        const robloxId = await noblox.getIdFromUsername(username);
        const rank = await noblox.getRankInGroup(GROUP_ID, robloxId);
        if (rank === 0) return res.send('<h2>Bu Roblox hesabı grupta değil.</h2>');

        const roleInfo = rolesCache.find(r => r.rank === rank);
        if (!roleInfo) return res.send('<h2>Rütbe bulunamadı.</h2>');

        const result = await assignRoles(member, username, roleInfo.name, rank);
        if (!result.success) return res.send(`<h2>Rol atama hatası: ${result.error}</h2>`);

        verificationTokens.delete(token);

        const embed = new EmbedBuilder()
            .setColor('#2ecc71')
            .setTitle('✅ Doğrulandı')
            .setDescription(`${member} doğrulandı.`)
            .addFields(
                { name: 'Roblox', value: `[${username}](https://roblox.com/users/${robloxId})` },
                { name: 'Rütbe', value: `${roleInfo.name} (${rank})` }
            )
            .setTimestamp();
        await sendLog(VERIFY_LOG, embed);

        res.send('<h2>✅ Doğrulama başarılı! Discord\'a dön.</h2>');
    } catch (error) {
        res.send(`<h2>Hata: ${error.message}</h2>`);
    }
});

app.listen(PORT, () => console.log(`✅ Web sunucusu port ${PORT}'de çalışıyor.`));

// ==================== ROL ATAMA ====================
async function assignRoles(member, robloxName, rankName, rankNumber) {
    try {
        const guild = member.guild;
        await guild.members.fetch();

        const mainRole = guild.roles.cache.find(r => r.name === 'Askeri Personel');
        if (!mainRole) return { success: false, error: 'Askeri Personel rolü yok.' };

        const rankRole = guild.roles.cache.find(r => r.name === rankName);
        if (!rankRole) return { success: false, error: `Sunucuda **${rankName}** rolü yok.` };

        const rolesToAdd = [mainRole, rankRole];
        const added = [mainRole.name, rankRole.name];

        if (rankNumber >= 1 && rankNumber <= 9) {
            const low = guild.roles.cache.find(r => r.name === 'Low Rank');
            if (low) { rolesToAdd.push(low); added.push(low.name); }
        } else if (rankNumber >= 10 && rankNumber <= 14) {
            const of = guild.roles.cache.find(r => r.name === 'Ordu Subayları');
            if (of) { rolesToAdd.push(of); added.push(of.name); }
        } else if (rankNumber >= 15 && rankNumber <= 19) {
            const gen = guild.roles.cache.find(r => r.name === 'Ordu Generalleri');
            if (gen) { rolesToAdd.push(gen); added.push(gen.name); }
        }

        const current = member.roles.cache;
        const newRoles = new Set(current.map(r => r.id));
        rolesToAdd.forEach(r => newRoles.add(r.id));

        await member.roles.set([...newRoles]);

        const newNick = `[${rankName}] ${robloxName}`;
        try { await member.setNickname(newNick); } catch {}

        return { success: true, added };
    } catch (error) {
        if (error.code === 50013) return { success: false, error: 'Bot yetkisi yetersiz. Bot rolünü en üste taşıyın ve "Rolleri Yönet" yetkisi verin.' };
        return { success: false, error: error.message };
    }
}

// ==================== DİSCORD OLAYLARI ====================
client.once('ready', async () => {
    console.log(`✅ ${client.user.tag} giriş yaptı.`);
    client.user.setPresence({ activities: [{ name: 'TAS Grup Yönetimi' }], status: 'online' });
    await initRoblox();
    await registerCommands();
});

// Autocomplete
client.on('interactionCreate', async (interaction) => {
    if (!interaction.isAutocomplete()) return;
    if (interaction.commandName === 'rütbelendir') {
        const focused = interaction.options.getFocused().toLowerCase();
        const filtered = rolesCache
            .filter(r => r.name.toLowerCase().includes(focused))
            .map(r => ({ name: r.name, value: r.id.toString() }))
            .slice(0, 25);
        await interaction.respond(filtered);
    }
});

// Buton + Modal
client.on('interactionCreate', async (interaction) => {
    if (interaction.isButton() && interaction.customId === 'verify_btn') {
        const modal = new ModalBuilder()
            .setCustomId('verify_modal')
            .setTitle('Roblox Kullanıcı Adı');
        const input = new TextInputBuilder()
            .setCustomId('username')
            .setLabel('Roblox kullanıcı adın')
            .setStyle(TextInputStyle.Short)
            .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId === 'verify_modal') {
        const username = interaction.fields.getTextInputValue('username');
        await interaction.deferReply({ ephemeral: false });

        const token = crypto.randomBytes(16).toString('hex');
        verificationTokens.set(token, {
            memberId: interaction.member.id,
            guildId: interaction.guildId,
            username
        });

        const link = `${BASE_URL}/verify/${token}`;
        try {
            await interaction.user.send(`🔗 Doğrulama linkin: ${link}`);
            await interaction.editReply('✅ Link DM\'den gönderildi!');
        } catch {
            await interaction.editReply(`❌ DM kapalı, link: ${link}`);
        }
    }
});

// Komut işleyici
client.on('interactionCreate', async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    await interaction.deferReply({ ephemeral: false });

    if (!robloxReady && !['temizle', 'duyuru', 'kilitle'].includes(interaction.commandName)) {
        return interaction.editReply({ embeds: [errorEmbed('Roblox bağlı değil.')] });
    }

    try {
        switch (interaction.commandName) {
            case 'verify':
                const embed = new EmbedBuilder()
                    .setColor('#3498db')
                    .setTitle('🔗 Roblox Hesabını Bağla')
                    .setDescription('Butona tıkla → kullanıcı adını gir → DM\'den linke tıkla.')
                    .setFooter({ text: `bugün saat ${new Date().toLocaleTimeString('tr-TR')}` });
                const btn = new ButtonBuilder()
                    .setCustomId('verify_btn')
                    .setLabel('Link Account')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('🔗');
                await interaction.editReply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(btn)] });
                break;

            case 'update':
                await handleUpdate(interaction);
                break;

            case 'rütbelendir':
                await handleRank(interaction);
                break;

            case 'kick':
                await handleKick(interaction);
                break;

            case 'duyuru':
                const msg = interaction.options.getString('mesaj');
                const annEmbed = new EmbedBuilder()
                    .setColor('#f1c40f')
                    .setTitle('📢 **DUYURU**')
                    .setDescription(`**${msg}**`)
                    .setFooter({ text: interaction.user.tag });
                await interaction.editReply({ embeds: [annEmbed] });
                await sendLog(VERIFY_LOG, annEmbed);
                break;

            case 'temizle':
                const amount = interaction.options.getInteger('miktar');
                if (amount < 1 || amount > 100) return interaction.editReply({ embeds: [errorEmbed('1-100 arası girin.')] });
                const deleted = await interaction.channel.bulkDelete(amount, true);
                await interaction.editReply(`✅ ${deleted.size} mesaj silindi.`);
                setTimeout(() => interaction.deleteReply(), 5000);
                break;

            case 'kilitle':
                const channel = interaction.options.getChannel('kanal') || interaction.channel;
                await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false });
                const lockEmbed = new EmbedBuilder()
                    .setColor('#e74c3c')
                    .setTitle('🔒 Kanal kilitlendi')
                    .setDescription(`${channel} herkese kapatıldı.`)
                    .setFooter({ text: interaction.user.tag });
                await interaction.editReply({ embeds: [lockEmbed] });
                await sendLog(VERIFY_LOG, lockEmbed);
                break;
        }
    } catch (error) {
        console.error(error);
        await interaction.editReply({ embeds: [errorEmbed(error.message)] });
    }
});

// ==================== UPDATE ====================
async function handleUpdate(interaction) {
    const member = interaction.member;
    const nick = member.nickname || member.user.username;
    let robloxName = nick.replace(/^\[.*?\]\s*/, ''); // [Rütbe] temizle

    let userId;
    try {
        userId = await noblox.getIdFromUsername(robloxName);
    } catch {
        return interaction.editReply({ embeds: [errorEmbed(`${robloxName} Roblox'ta yok.`)] });
    }

    const rank = await noblox.getRankInGroup(GROUP_ID, userId);
    if (rank === 0) return interaction.editReply({ embeds: [errorEmbed('Grup üyesi değil.')] });

    const roleInfo = rolesCache.find(r => r.rank === rank);
    if (!roleInfo) return interaction.editReply({ embeds: [errorEmbed('Rütbe cache\'te yok.')] });

    const result = await assignRoles(member, robloxName, roleInfo.name, rank);
    if (!result.success) return interaction.editReply({ embeds: [errorEmbed(result.error)] });

    const embed = new EmbedBuilder()
        .setColor('#3498db')
        .setTitle('✅ Güncellendi')
        .setDescription(`${member} güncellendi.`)
        .addFields(
            { name: 'Roblox', value: `[${robloxName}](https://roblox.com/users/${userId})`, inline: true },
            { name: 'Rütbe', value: `${roleInfo.name} (${rank})`, inline: true },
            { name: 'Verilen roller', value: result.added.join(', '), inline: false }
        )
        .setFooter({ text: `bugün saat ${new Date().toLocaleTimeString('tr-TR')}` });
    await interaction.editReply({ embeds: [embed] });
    await sendLog(VERIFY_LOG, embed);
}

// ==================== RÜTBE VER ====================
async function handleRank(interaction) {
    const username = interaction.options.getString('kullanıcı');
    const roleId = parseInt(interaction.options.getString('rütbe'));
    const reason = interaction.options.getString('sebep') || 'Belirtilmemiş';

    let userId;
    try {
        userId = await noblox.getIdFromUsername(username);
    } catch {
        return interaction.editReply({ embeds: [errorEmbed('Kullanıcı bulunamadı.')] });
    }

    const currentRank = await noblox.getRankInGroup(GROUP_ID, userId);
    if (currentRank === 0) return interaction.editReply({ embeds: [errorEmbed('Grupta değil.')] });

    const oldRole = rolesCache.find(r => r.rank === currentRank) || { name: '?', id: '?' };
    const newRole = rolesCache.find(r => r.id === roleId);
    if (!newRole) return interaction.editReply({ embeds: [errorEmbed('Rütbe cache\'te yok.')] });

    if (oldRole.id === newRole.id) return interaction.editReply({ embeds: [errorEmbed('Zaten aynı rütbe.')] });

    try {
        await noblox.setRank(GROUP_ID, userId, roleId);
    } catch (error) {
        return interaction.editReply({ embeds: [errorEmbed('Yetki hatası (hiyerarşi).')] });
    }

    const embed = new EmbedBuilder()
        .setColor('#2ecc71')
        .setTitle('✅ Rütbe verildi')
        .addFields(
            { name: 'Kullanıcı', value: `${username} (${userId})`, inline: true },
            { name: 'Eski', value: `${oldRole.name} (${oldRole.id})`, inline: true },
            { name: 'Yeni', value: `${newRole.name} (${newRole.id})`, inline: true },
            { name: 'Sebep', value: reason, inline: true }
        )
        .setFooter({ text: `bugün saat ${new Date().toLocaleTimeString('tr-TR')}` });
    await interaction.editReply({ embeds: [embed] });
    await sendLog(RANK_LOG, embed);
}

// ==================== KICK ====================
async function handleKick(interaction) {
    const username = interaction.options.getString('kullanıcı');
    const reason = interaction.options.getString('sebep') || 'Belirtilmemiş';

    let userId;
    try {
        userId = await noblox.getIdFromUsername(username);
    } catch {
        return interaction.editReply({ embeds: [errorEmbed('Kullanıcı yok.')] });
    }

    const currentRank = await noblox.getRankInGroup(GROUP_ID, userId);
    if (currentRank === 0) return interaction.editReply({ embeds: [errorEmbed('Zaten grupta değil.')] });

    try {
        await noblox.kick(GROUP_ID, userId);
    } catch (error) {
        return interaction.editReply({ embeds: [errorEmbed('Yetki hatası.')] });
    }

    const embed = new EmbedBuilder()
        .setColor('#e74c3c')
        .setTitle('👢 Kicklendi')
        .setDescription(`**${username}** (${userId}) kicklendi.`)
        .addFields({ name: 'Sebep', value: reason })
        .setFooter({ text: `bugün saat ${new Date().toLocaleTimeString('tr-TR')}` });
    await interaction.editReply({ embeds: [embed] });
    await sendLog(RANK_LOG, embed);
}

// ==================== LOG ====================
async function sendLog(channelId, embed) {
    try {
        const ch = await client.channels.fetch(channelId);
        if (ch) await ch.send({ embeds: [embed] });
    } catch (error) {
        console.error('Log hatası:', error.message);
    }
}

function errorEmbed(text) {
    return new EmbedBuilder().setColor('#e74c3c').setTitle('❌ Hata').setDescription(text).setTimestamp();
}

// ==================== BAŞLAT ====================
client.login(TOKEN);