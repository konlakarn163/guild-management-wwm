import { env } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";
import { supabaseAdmin } from "../lib/supabase.js";

interface GuildWarWindowOpenedPayload {
  dayId: string;
  weekId: string;
  openedByUserId: string;
}

type DiscordMessageType = "notice" | "command";

function formatDayLabel(dayId: string): string {
  const [yearText, monthText, dayText] = dayId.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day)
  ) {
    return dayId;
  }

  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

async function postDiscordMessage(
  content: string,
  type: DiscordMessageType,
  suppressEmbeds = true,
  webhookUrl = type === "command"
    ? env.DISCORD_COMMANDS_REPORT_WEBHOOK_URL
    : env.DISCORD_WEBHOOK_URL,
): Promise<void> {
  const useWorker = Boolean(env.DISCORD_WORKER_URL);

  if (!useWorker && !webhookUrl) {
    throw new HttpError(
      500,
      `Discord ${type} webhook URL is not configured in backend environment`,
    );
  }

  const mentionRoleId = env.DISCORD_NOTIFY_ROLE_ID;
  const discordPayload = {
    content,
    ...(suppressEmbeds ? { flags: 4 } : {}),
    allowed_mentions: mentionRoleId
      ? { parse: [], roles: [mentionRoleId] }
      : { parse: [] },
  };

  try {
    const response = await fetch(
      useWorker ? env.DISCORD_WORKER_URL! : webhookUrl!,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "DiscordBot (GuildManagementSystem, 1.0.0)",
        },
        body: JSON.stringify(
          useWorker ? { ...discordPayload, type } : discordPayload,
        ),
      },
    );

    if (!response.ok) {
      const body = await response.text();
      console.warn(
        "[DiscordNotifier] Failed to send message",
        response.status,
        body,
      );

      let cleanErrorMsg = body;
      if (body.trim().startsWith("<") || body.includes("<!doctype html>")) {
        if (response.status === 429) {
          cleanErrorMsg =
            "Discord/Cloudflare is rate limiting server IP (429 Too Many Requests). Please try again in 1-2 minutes.";
        } else {
          cleanErrorMsg = `Discord returned HTML error page (${response.status})`;
        }
      } else {
        try {
          const parsed = JSON.parse(body);
          if (parsed.message) {
            cleanErrorMsg = parsed.message;
          }
        } catch {
          // ignore json parse error
        }
      }

      throw new HttpError(
        response.status === 429 ? 429 : 500,
        `Discord API error (${response.status}): ${cleanErrorMsg}`,
      );
    }
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    console.warn("[DiscordNotifier] Failed to send message", error);
    throw new HttpError(
      500,
      error instanceof Error
        ? error.message
        : "Failed to post message to Discord",
    );
  }
}

async function postBotNoticeWithButtons(
  content: string,
  dayId: string,
): Promise<void> {
  const mentionRoleId = env.DISCORD_NOTIFY_ROLE_ID;
  const response = await fetch(env.DISCORD_WORKER_URL!, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-worker-secret": env.DISCORD_WORKER_SECRET!,
    },
    body: JSON.stringify({
      type: "bot_notice",
      content,
      flags: 4,
      allowed_mentions: mentionRoleId
        ? { parse: [], roles: [mentionRoleId] }
        : { parse: [] },
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 3,
              label: "ลงทะเบียนกิลด์วอร์",
              emoji: { name: "⚔️" },
              custom_id: `gw:register:${dayId}`,
            },
            {
              type: 2,
              style: 2,
              label: "ลงเป็นตัวสำรอง",
              emoji: { name: "🪑" },
              custom_id: `gw:reserve:${dayId}`,
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Worker bot_notice failed (${response.status}): ${await response.text()}`,
    );
  }
}

const CAPTURE_BUCKET = "discord-captures";

async function postDiscordImage(
  imageBase64: string,
  filename: string,
  content: string,
): Promise<void> {
  const { data: bucket } = await supabaseAdmin.storage.getBucket(CAPTURE_BUCKET);
  if (!bucket) {
    const { error: bucketError } = await supabaseAdmin.storage.createBucket(
      CAPTURE_BUCKET,
      { public: true },
    );
    if (bucketError && !/already exists/i.test(bucketError.message)) {
      throw new HttpError(500, `Failed to create storage bucket: ${bucketError.message}`);
    }
  }

  const objectPath = `${Date.now()}-${filename}`;
  const { error: uploadError } = await supabaseAdmin.storage
    .from(CAPTURE_BUCKET)
    .upload(objectPath, Buffer.from(imageBase64, "base64"), {
      contentType: "image/png",
    });
  if (uploadError) {
    throw new HttpError(500, `Failed to upload capture: ${uploadError.message}`);
  }

  const {
    data: { publicUrl },
  } = supabaseAdmin.storage.from(CAPTURE_BUCKET).getPublicUrl(objectPath);

  await postDiscordMessage(
    content ? `${content}\n${publicUrl}` : publicUrl,
    "notice",
    false,
  );
}

async function announceGuildWarWindow(dayId: string): Promise<void> {
  const mentionPrefix = env.DISCORD_NOTIFY_ROLE_ID
    ? `<@&${env.DISCORD_NOTIFY_ROLE_ID}> `
    : "@Meaw Meaw :cat: ";

  const content = [
    `${mentionPrefix}Guild War registration is now 🟢 OPEN (เปิดลงทะเบียนกิลด์วอร์) ${dayId} was opened now!!`,
    `ไปลงทะเบียนกันเถอะ!! Meow~ <https://meawmeaw-wwm.konlakarn.space/>`,
  ].join("\n");

  if (env.DISCORD_WORKER_URL && env.DISCORD_WORKER_SECRET) {
    try {
      await postBotNoticeWithButtons(content, dayId);
      return;
    } catch (error) {
      console.warn(
        "[DiscordNotifier] bot notice with buttons failed, falling back to webhook:",
        error,
      );
    }
  }

  await postDiscordMessage(content, "notice");
}

export const discordNotifierService = {
  announceGuildWarWindow,

  async notifyGuildWarWindowOpened(
    payload: GuildWarWindowOpenedPayload,
  ): Promise<void> {
    try {
      await announceGuildWarWindow(payload.dayId);
    } catch (error) {
      console.warn(
        "[DiscordNotifier] notifyGuildWarWindowOpened failed silently:",
        error,
      );
    }
  },

  async sendCustomNotice(
    message: string,
    mentionRole: boolean,
  ): Promise<void> {
    const mentionPrefix = mentionRole && env.DISCORD_NOTIFY_ROLE_ID
      ? `<@&${env.DISCORD_NOTIFY_ROLE_ID}> `
      : "";

    const content = mentionPrefix + message;
    await postDiscordMessage(content, "notice");
  },

  async sendNoticeImage(
    imageBase64: string,
    filename: string,
    message?: string,
  ): Promise<void> {
    await postDiscordImage(imageBase64, filename, message ?? "");
  },

  async sendCommandAnnouncement(message: string): Promise<void> {
    await postDiscordMessage(message, "command");
  },
};
