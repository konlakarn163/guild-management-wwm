const DISCORD_API = "https://discord.com/api/v10";
const BACKEND_TIMEOUT_MS = 25000;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

async function importDiscordPublicKey(publicKeyHex) {
  const raw = hexToBytes(publicKeyHex);
  try {
    return await crypto.subtle.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"]);
  } catch {
    return await crypto.subtle.importKey(
      "raw",
      raw,
      { name: "NODE-ED25519", namedCurve: "NODE-ED25519" },
      false,
      ["verify"],
    );
  }
}

async function verifyDiscordRequest(request, rawBody, publicKeyHex) {
  const signature = request.headers.get("X-Signature-Ed25519");
  const timestamp = request.headers.get("X-Signature-Timestamp");
  if (!signature || !timestamp) {
    return false;
  }

  try {
    const key = await importDiscordPublicKey(publicKeyHex);
    const algorithm = key.algorithm.name === "Ed25519" ? { name: "Ed25519" } : { name: "NODE-ED25519" };
    return await crypto.subtle.verify(
      algorithm,
      key,
      hexToBytes(signature),
      new TextEncoder().encode(timestamp + rawBody),
    );
  } catch {
    return false;
  }
}

async function editOriginalResponse(applicationId, interactionToken, content) {
  await fetch(`${DISCORD_API}/webhooks/${applicationId}/${interactionToken}/messages/@original`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
}

async function processGuildWarButton(env, interaction, action, dayId) {
  const discordUserId = interaction.member?.user?.id ?? interaction.user?.id;
  let message;

  try {
    const backendResponse = await fetch(`${env.BACKEND_URL}/api/discord/guild-war-button`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-worker-secret": env.WORKER_SHARED_SECRET,
      },
      body: JSON.stringify({ discordUserId, dayId, action }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    });

    if (backendResponse.ok) {
      const result = await backendResponse.json();
      message = result.message ?? "✅ เรียบร้อย";
    } else {
      message = `❌ ระบบมีปัญหา (${backendResponse.status}) ลองใหม่อีกครั้ง หรือลงผ่านเว็บแทนนะ`;
    }
  } catch {
    message = "⏳ เซิร์ฟเวอร์กำลังตื่นอยู่ ลองกดใหม่อีกครั้งในอีกสักครู่นะ Meow~";
  }

  await editOriginalResponse(interaction.application_id, interaction.token, message);
}

async function handleInteraction(request, env, ctx) {
  if (!env.DISCORD_PUBLIC_KEY || !env.BACKEND_URL || !env.WORKER_SHARED_SECRET) {
    return jsonResponse({ error: "Worker interaction secrets are not configured" }, 500);
  }

  const rawBody = await request.text();
  const isValid = await verifyDiscordRequest(request, rawBody, env.DISCORD_PUBLIC_KEY);
  if (!isValid) {
    return new Response("Bad request signature", { status: 401 });
  }

  const interaction = JSON.parse(rawBody);

  if (interaction.type === 1) {
    return jsonResponse({ type: 1 });
  }

  if (interaction.type === 3) {
    const [prefix, action, dayId] = String(interaction.data?.custom_id ?? "").split(":");
    if (prefix === "gw" && (action === "register" || action === "reserve") && dayId) {
      ctx.waitUntil(processGuildWarButton(env, interaction, action, dayId));
      return jsonResponse({ type: 5, data: { flags: 64 } });
    }
  }

  return jsonResponse({ type: 4, data: { content: "ไม่รู้จักปุ่มนี้", flags: 64 } });
}

async function sendBotNotice(env, request, discordPayload) {
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_NOTICE_CHANNEL_ID || !env.WORKER_SHARED_SECRET) {
    return jsonResponse({ error: "Worker bot secrets are not configured" }, 500);
  }

  if (request.headers.get("x-worker-secret") !== env.WORKER_SHARED_SECRET) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  return forwardToDiscord(`${DISCORD_API}/channels/${env.DISCORD_NOTICE_CHANNEL_ID}/messages`, discordPayload, {
    Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
  });
}

async function forwardToDiscord(url, discordPayload, extraHeaders = {}) {
  try {
    const discordResponse = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body: JSON.stringify(discordPayload),
    });

    return new Response(await discordResponse.text(), {
      status: discordResponse.status,
      headers: {
        "Content-Type": discordResponse.headers.get("Content-Type") ?? "text/plain; charset=utf-8",
      },
    });
  } catch (error) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : "Could not reach Discord" },
      502,
    );
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method Not Allowed" }, 405);
    }

    const { pathname } = new URL(request.url);
    if (pathname === "/interactions") {
      return handleInteraction(request, env, ctx);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Request body must be valid JSON" }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Request body must be a JSON object" }, 400);
    }

    const { type, ...discordPayload } = body;

    if (type === "bot_notice") {
      return sendBotNotice(env, request, discordPayload);
    }

    if (type !== "notice" && type !== "command") {
      return jsonResponse({ error: 'type must be "notice", "command" or "bot_notice"' }, 400);
    }

    if (!env.DISCORD_NOTICE_WEBHOOK_URL || !env.DISCORD_COMMAND_WEBHOOK_URL) {
      return jsonResponse({ error: "Worker secrets are not configured" }, 500);
    }

    const webhookUrl = type === "notice" ? env.DISCORD_NOTICE_WEBHOOK_URL : env.DISCORD_COMMAND_WEBHOOK_URL;
    return forwardToDiscord(webhookUrl, discordPayload);
  },
};
