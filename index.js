const { Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { joinVoiceChannel, createAudioPlayer, createAudioResource, AudioPlayerStatus } = require('@discordjs/voice');
const play = require('play-dl');
const express = require('express');

// سيرفر ويب وهمي لمنع النوم 24 ساعة
const app = express();
app.get('/', (req, res) => res.send('البوت شغال بأعلى كفاءة 24 ساعة! 🚀'));
app.listen(process.env.PORT || 3000);

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const PREFIX = '!';
const queue = new Map();

client.once('ready', () => {
    console.log(`تم تشغيل البوت الاحترافي: ${client.user.tag}`);
});

// استقبال الأوامر النصية (عربي وإنجليزي بالاختصارات الجديدة)
client.on('messageCreate', async message => {
    if (message.author.bot || !message.content.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const command = args.shift().toLowerCase();
    const serverQueue = queue.get(message.guild.id);

    // أوامر التشغيل (!شغل أو !ش أو !play أو !p)
    if (command === 'play' || command === 'p' || command === 'شغل' || command === 'ش') {
        execute(message, serverQueue, args.join(' '));
    } 
    // أوامر التخطي (!تخطي أو !ت أو !skip أو !s)
    else if (command === 'skip' || command === 's' || command === 'تخطي' || command === 'ت') {
        skip(message, serverQueue);
    } 
    // أوامر الإيقاف (!ايقاف أو !ق أو !اطلع أو !stop || !dc)
    else if (command === 'stop' || command === 'dc' || command === 'ايقاف' || command === 'اطلع' || command === 'ق') {
        stop(message, serverQueue);
    }
});

async function execute(message, serverQueue, query) {
    const voiceChannel = message.member.voice.channel;
    if (!voiceChannel) return message.reply('لازم تدخل روم صوتي الأول يا غالي!');
    
    if (!query) return message.reply('اكتب اسم الأغنية أو الرابط (مثال: !ش عمرو دياب)');

    let videoInfo;
    try {
        const searchResult = await play.search(query, { limit: 1 });
        if (searchResult.length === 0) return message.reply('ملقيتش حاجة بالاسم ده.');
        videoInfo = searchResult[0];
    } catch (err) {
        console.error(err);
        return message.reply('حصلت مشكلة أثناء البحث.');
    }

    const song = { title: videoInfo.title, url: videoInfo.url, duration: videoInfo.durationRaw };

    if (!serverQueue) {
        const queueContruct = {
            textChannel: message.channel,
            voiceChannel: voiceChannel,
            connection: null,
            songs: [],
            player: null,
            isLooping: false
        };

        queue.set(message.guild.id, queueContruct);
        queueContruct.songs.push(song);

        try {
            const connection = joinVoiceChannel({
                channelId: voiceChannel.id,
                guildId: message.guild.id,
                adapterCreator: message.guild.voiceAdapterCreator,
            });

            queueContruct.connection = connection;
            playSong(message.guild, queueContruct.songs[0]);
        } catch (err) {
            console.log(err);
            queue.delete(message.guild.id);
            return message.reply('مش قادر أدخل الروم، اتأكد من الصلاحيات.');
        }
    } else {
        serverQueue.songs.push(song);
        return message.reply(`🎵 تم إضافة **${song.title}** إلى قائمة الانتظار.`);
    }
}

async function playSong(guild, song) {
    const serverQueue = queue.get(guild.id);
    if (!song) {
        setTimeout(() => {
            if (serverQueue && serverQueue.songs.length === 0) {
                serverQueue.connection.destroy();
                queue.delete(guild.id);
            }
        }, 60000); 
        return;
    }

    const player = createAudioPlayer();
    serverQueue.player = player;
    serverQueue.connection.subscribe(player);

    try {
        const stream = await play.stream(song.url);
        const resource = createAudioResource(stream.stream, { inputType: stream.type });
        player.play(resource);
        
        // بناء الـ Embed
        const embed = new EmbedBuilder()
            .setColor('#10a37f')
            .setTitle('🎶 مشغل الموسيقى الاحترافي')
            .setDescription(`**شغال دلوقتي:**\n[${song.title}](${song.url})\n\n**المدة:** \`${song.duration}\``)
            .setFooter({ text: `طلب بواسطة: سيرفرك المميز` });

        // إنشاء أزرار التحكم
        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder().setCustomId('pause_resume').setLabel('⏸️ Pause/Resume').setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId('skip').setLabel('⏭️ Skip').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('loop').setLabel('🔄 Loop').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId('stop').setLabel('🛑 Stop').setStyle(ButtonStyle.Danger)
            );

        const responseMessage = await serverQueue.textChannel.send({ embeds: [embed], components: [row] });

        const collector = responseMessage.createMessageComponentCollector({ time: 1800000 });

        collector.on('collect', async interaction => {
            if (!interaction.member.voice.channel) {
                return interaction.reply({ content: "لازم تكون في الروم الصوتي عشان تستخدم الأزرار!", ephemeral: true });
            }

            if (interaction.customId === 'pause_resume') {
                if (player.state.status === AudioPlayerStatus.Paused) {
                    player.unpause();
                    await interaction.reply({ content: "▶️ تم استئناف التشغيل.", ephemeral: true });
                } else {
                    player.pause();
                    await interaction.reply({ content: "⏸️ تم إيقاف التشغيل مؤقتاً.", ephemeral: true });
                }
            } else if (interaction.customId === 'skip') {
                if (serverQueue.player) serverQueue.player.stop();
                await interaction.reply({ content: "⏭️ تم تخطي الأغنية.", ephemeral: true });
            } else if (interaction.customId === 'loop') {
                serverQueue.isLooping = !serverQueue.isLooping;
                await interaction.reply({ content: serverQueue.isLooping ? "🔄 تم تفعيل وضع التكرار." : "➡️ تم إلغاء وضع التكرار.", ephemeral: true });
            } else if (interaction.customId === 'stop') {
                serverQueue.songs = [];
                if (serverQueue.player) serverQueue.player.stop();
                if (serverQueue.connection) serverQueue.connection.destroy();
                queue.delete(guild.id);
                await interaction.reply({ content: "🛑 تم إيقاف البوت ومغادرة الروم.", ephemeral: true });
            }
        });

    } catch (error) {
        console.error(error);
        serverQueue.textChannel.send('حصل خطأ تشغيل، بنتقل للي بعدها...');
        serverQueue.songs.shift();
        playSong(guild, serverQueue.songs[0]);
    }

    player.on(AudioPlayerStatus.Idle, () => {
        if (serverQueue.isLooping) {
            playSong(guild, serverQueue.songs[0]);
        } else {
            serverQueue.songs.shift();
            playSong(guild, serverQueue.songs[0]);
        }
    });
}

function skip(message, serverQueue) {
    if (!serverQueue || serverQueue.songs.length === 0) return message.reply('مفيش حاجة شغالة عشان أتخطاها!');
    if (serverQueue.player) serverQueue.player.stop();
    message.reply('⏭️ تم التخطّي بنجاح.');
}

function stop(message, serverQueue) {
    if (!serverQueue) return message.reply('البوت مش شغال أصلاً.');
    serverQueue.songs = [];
    if (serverQueue.player) serverQueue.player.stop();
    if (serverQueue.connection) serverQueue.connection.destroy();
    queue.delete(message.guild.id);
    message.reply('🛑 تم الإيقاف وخرجت من الروم.');
}

client.login(process.env.TOKEN);
